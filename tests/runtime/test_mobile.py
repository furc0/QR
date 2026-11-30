import uuid
from fastapi.testclient import TestClient
from qr_server.main import app, connect
from qr_server.mobile import migrate_0003_mobile, migrate_0004_immutable_card_numbers
import sqlite3
import pytest
import zxingcpp
from PIL import Image
import io

client = TestClient(app)

def test_mobile_number_and_permissions():
    email = "mobile-" + uuid.uuid4().hex + "@example.test"
    # Existing suite initializes the database. Use a separate organization.
    from qr_server.main import pw_hash, stamp, make_token
    uid, oid = str(uuid.uuid4()), str(uuid.uuid4())
    with connect() as c:
        c.execute("INSERT INTO users VALUES(?,?,?,?,?)",(uid,email,"Mobile",pw_hash("test-password"),stamp()))
        c.execute("INSERT INTO organizations VALUES(?,?,?)",(oid,"Mobile Test",stamp()))
        c.execute("INSERT INTO memberships VALUES(?,?,?)",(uid,oid,"admin"))
    h = {"Authorization":"Bearer "+make_token(uid,oid)}
    p = client.post("/api/parts",headers=h,json={"part_code":"MOBILE","title":"Test"}).json()["id"]
    endpoint = f"/api/mobile/parts/{p}/number"
    n = client.get(endpoint,headers=h).json()["number"]
    migrate_0003_mobile()
    assert client.get(endpoint,headers=h).json()["number"] == n
    info = client.get("/api/mobile/info").json()
    assert info["catalogue_id"] == client.get("/api/mobile/info").json()["catalogue_id"]
    assert client.get("/api/mobile/resolve/"+n,headers=h).json()["part_id"] == p
    assert client.get("/api/mobile/resolve/"+n).status_code == 401
    assert client.get("/n/"+n).status_code == 200
    for kind in ("qr","datamatrix"):
        for ext in ("svg","png","pdf"):
            r = client.get(f"/api/mobile/parts/{p}/label/{kind}/{ext}",headers=h)
            assert r.status_code == 200, r.text
            if ext == "png":
                assert zxingcpp.read_barcode(Image.open(io.BytesIO(r.content))).text == n
    with connect() as c:
        c.execute("DELETE FROM memberships WHERE user_id=? AND organization_id=?",(uid,oid))
    assert client.get("/api/mobile/resolve/"+n,headers=h).status_code in (401,403,404)


def test_presence_requires_login():
    assert client.get("/api/mobile/presence").status_code == 401
    assert client.post("/api/mobile/heartbeat",json={"device":str(uuid.uuid4())}).status_code == 401


def test_pairing_requires_login():
    assert client.get("/api/mobile/pairing").status_code == 401


def test_card_identity_survives_full_edit_and_file_replacement():
    from qr_server.main import pw_hash, stamp, make_token
    uid, oid = str(uuid.uuid4()), str(uuid.uuid4())
    with connect() as c:
        c.execute("INSERT INTO users VALUES(?,?,?,?,?)",(uid,uid+"@example.test","Editor",pw_hash("test-password"),stamp()))
        c.execute("INSERT INTO organizations VALUES(?,?,?)",(oid,"Identity Test",stamp()))
        c.execute("INSERT INTO memberships VALUES(?,?,?)",(uid,oid,"admin"))
    h = {"Authorization":"Bearer "+make_token(uid,oid)}
    create = {"part_code":"BEFORE","title":"Before"}
    assert client.post("/api/parts",headers=h,json={**create,"number":"123456"}).status_code == 422
    p = client.post("/api/parts",headers=h,json=create).json()["id"]
    endpoint = f"/api/mobile/parts/{p}/number"
    n = client.get(endpoint,headers=h).json()["number"]
    label = f"/api/mobile/parts/{p}/label/qr/svg"
    old_label = client.get(label,headers=h).content
    cat = client.post("/api/categories",headers=h,json={"name":"Edited"}).json()["id"]
    payload = {"part_code":"AFTER","title":"After","kind":"assembly","category_id":cat,
               "material":"Steel","mass":"3 kg","dimensions":"1 x 2","description":"New description","expected_revision":1}
    path = "/api/parts/"+p
    for field in ("number","card_number","id","organization_id","revision"):
        assert client.put(path,headers=h,json={**payload,field:"987654"}).status_code == 422
    r = client.put(path,headers=h,json=payload)
    assert r.status_code == 200, r.text
    assert r.json()["revision"] == 2
    assert client.get(path,headers=h).json()["part"]["part_code"] == "AFTER"
    m = client.post(path+"/models",headers=h,files={"file":("old.stl",b"old model")}).json()["id"]
    assert client.patch("/api/models/"+m,headers=h,json={"filename":"renamed.stl"}).status_code == 200
    assert client.patch("/api/models/"+m,headers=h,json={"filename":"renamed.step"}).status_code == 400
    assert client.put("/api/models/"+m+"/file",headers=h,files={"file":("empty.step",b"")}).status_code == 400
    assert client.get("/api/models/"+m+"/download",headers=h).content == b"old model"
    assert client.put("/api/models/"+m+"/file",headers=h,files={"file":("new.step",b"new model")}).status_code == 200
    assert client.get("/api/models/"+m+"/download",headers=h).content == b"new model"
    assert client.get(path+"/models",headers=h).json()[0]["id"] == m
    with pytest.raises(sqlite3.IntegrityError):
        with connect() as c:
            c.execute("UPDATE card_numbers SET number=number+100000 WHERE part_id=?", (p,))
    with pytest.raises(sqlite3.IntegrityError):
        with connect() as c:
            c.execute("DELETE FROM card_numbers WHERE part_id=?", (p,))
    migrate_0003_mobile()
    migrate_0004_immutable_card_numbers()
    assert client.get(endpoint,headers=h).json()["number"] == n
    assert client.get(label,headers=h).content == old_label
    assert client.get("/api/mobile/resolve/"+n,headers=h).json()["part_id"] == p
