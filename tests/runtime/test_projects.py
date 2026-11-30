from fastapi.testclient import TestClient
from qr_server import features, main


def test_membership_roles_and_catalogue_switch(tmp_path, monkeypatch):
    monkeypatch.setattr(main, "DB", tmp_path / "projects.db")
    main.init()
    features.migrate()
    api = TestClient(main.app)

    def headers(response):
        return {"Authorization": "Bearer " + response.json()["token"]}

    admin = headers(api.post("/api/setup", json=dict(display_name="Admin", email="owner@test.org",
                    password="admin-password", organization_name="Original")))
    original = api.get("/api/me", headers=admin).json()["active_project_id"]
    part = api.post("/api/parts", headers=admin, json={"part_code": "01", "title": "Original part"}).json()["id"]
    account = dict(email="worker@test.org", display_name="Worker", password="worker-password")
    assert api.post("/api/project/users", headers=admin, json=account).status_code == 201
    worker = headers(api.post("/api/login", json=account))
    pid = api.post("/api/projects", headers=admin, json={"name": "Second"}).json()["id"]
    select = f"/api/projects/{pid}/select"
    assert api.post(select, headers=worker).status_code == 403
    second_admin = headers(api.post(select, headers=admin))
    assert api.get("/api/parts", headers=second_admin).json() == []
    assert api.get("/api/parts/" + part, headers=second_admin).status_code == 404
    assert api.get("/api/parts/" + part, headers=admin).status_code == 200
    assert api.post("/api/project/users", headers=second_admin, json=account).status_code == 409
    assert api.post("/api/project/members", headers=second_admin, json={"email": account["email"]}).status_code == 201
    second_worker = headers(api.post(select, headers=worker))
    info = api.get("/api/me", headers=second_worker).json()
    assert info["active_project_id"] == pid
    assert {row["id"] for row in info["organizations"]} == {original, pid}
    assert api.get("/api/project/users", headers=second_worker).status_code == 403
    assert api.post("/api/project/users", headers=second_worker, json=account).status_code == 403
    assert api.post("/api/projects", headers=second_worker, json={"name":"Blocked"}).status_code == 403
    assert len(api.get("/api/project/users", headers=second_admin).json()) == 2


def test_single_permanent_link(tmp_path, monkeypatch):
    monkeypatch.setattr(main, "DB", tmp_path / "album.db")
    monkeypatch.setattr(features, "DATA", tmp_path)
    monkeypatch.delenv("QR_SHARE_ORIGIN", raising=False)
    main.init()
    features.migrate()
    features.migrate_0002_short_links()
    api = TestClient(main.app)

    def auth(response):
        return {"Authorization": "Bearer " + response.json()["token"]}

    admin = auth(api.post("/api/setup", json=dict(display_name="Owner", organization_name="First",
                  email="owner@qr.test", password="some-password")))
    second = api.post("/api/projects", headers=admin, json={"name":"Second"}).json()["id"]
    second_admin = auth(api.post(f"/api/projects/{second}/select", headers=admin))
    part = api.post("/api/parts", headers=second_admin, json={"part_code":"1","title":"Fixture"}).json()["id"]
    path = f"/api/parts/{part}/share"
    assert api.get(path, headers=second_admin).json()["permalink"] is None
    (tmp_path / "share-origin.txt").write_text("https://qr.example.test")
    link = api.get(path, headers=second_admin).json()["permalink"]
    code = link.rsplit("/", 1)[1]
    assert len(code) == 8 and link == "https://qr.example.test/s/" + code
    assert api.get("/s/" + code).status_code == 200
    resolve = "/api/shared/" + code
    assert api.get(resolve).status_code == 401
    assert api.get(resolve, headers=admin).json() == {"part_id":part,"project_id":second}
    account = dict(email="member@qr.test", display_name="Member", password="some-password")
    api.post("/api/project/users", headers=admin, json=account).raise_for_status()
    assert api.get(resolve, headers=auth(api.post("/api/login",json=account))).status_code == 404
    for revision in (b"initial", b"updated"):
        api.post(f"/api/parts/{part}/documents", headers=second_admin,
                 files={"file":("drawing.pdf", revision)}).raise_for_status()
    (tmp_path / "share-origin.txt").unlink()
    main.init()
    features.migrate_0002_short_links()
    assert TestClient(main.app).get(path, headers=second_admin).json()["permalink"] == link


def test_individual_permissions_and_revocation(tmp_path, monkeypatch):
    monkeypatch.setattr(main, "DB", tmp_path / "permissions.db")
    main.init()
    features.migrate()
    api = TestClient(main.app)
    def auth(response):
        assert response.status_code < 300, response.text
        return {"Authorization":"Bearer "+response.json()["token"]}
    admin = auth(api.post("/api/setup",json={"email":"owner@permissions.test","display_name":"Owner",
        "password":"owner-password","organization_name":"First"}))
    owner_id = api.get("/api/me",headers=admin).json()["user"]["id"]
    account = {"email":"worker@permissions.test","display_name":"Worker","password":"worker-password"}
    uid = api.post("/api/project/users",headers=admin,json=account).json()["id"]
    worker = auth(api.post("/api/login",json=account))
    access = "/api/project/users/"+uid+"/access"
    create = {"part_code":"P1","title":"Part"}
    p = api.post("/api/parts",headers=admin,json=create).json()["id"]
    asm = api.post("/api/parts",headers=admin,json={"part_code":"A1","title":"Assembly","kind":"assembly"}).json()["id"]
    part = "/api/parts/"+p
    bom = "/api/parts/"+asm+"/bom"
    bid = api.post(bom,headers=admin,json={"component_part_id":p,"quantity":1}).json()["id"]
    mid = api.post(part+"/models",headers=admin,files={"file":("part.stl",b"solid test")}).json()["id"]
    edit = {**create,"title":"Updated","expected_revision":1}
    model = "/api/models/"+mid
    assert api.get(part,headers=worker).status_code == 200
    assert api.get(model+"/download",headers=worker).status_code == 200
    assert api.get("/api/me",headers=worker).json()["permissions"] == []
    denied = [
        ("POST","/api/parts",{"part_code":"P2","title":"Second"}),
        ("PUT",part,edit),
        ("POST",bom,{"component_part_id":p,"quantity":1}),
        ("PATCH",bom+"/"+bid,{"quantity":2,"unit_code":"шт.","position_no":1}),
        ("DELETE",bom+"/"+bid,None),
        ("POST","/api/categories",{"name":"Category"}),
        ("PATCH",part+"/category",{"category_id":None}),
        ("PATCH",model,{"filename":"changed.stl"}),
        ("POST",part+"/models/batch",{"ids":[mid],"action":"move","target_part_id":asm}),
        ("POST",part+"/models/batch",{"ids":[mid],"action":"delete"}),
        ("PATCH","/api/project",{"name":"Blocked"}),
        ("PATCH",access,{"role":"admin","permissions":[]}),
    ]
    for method,path,payload in denied:
        assert api.request(method,path,headers=worker,json=payload).status_code == 403, path
    for method,path in [("POST",part+"/models"),("PUT",model+"/file"),("POST",part+"/documents")]:
        assert api.request(method,path,headers=worker,files={"file":("file.stl",b"test")}).status_code == 403
    assert api.patch(access,headers=admin,json={"permissions":["invalid"]}).status_code == 400
    assert api.patch("/api/project/users/"+owner_id+"/access",headers=admin,json={"role":"member"}).status_code == 409
    assert api.patch(access,headers=admin,json={"permissions":["card_edit","card_create"]}).status_code == 200
    assert api.put(part,headers=worker,json=edit).status_code == 200
    assert api.post("/api/parts",headers=worker,json={"part_code":"P2","title":"Second"}).status_code == 200
    assert api.post("/api/parts",headers=worker,json={"part_code":"P3","title":"Child","parent_id":asm}).status_code == 403
    assert api.post(bom,headers=worker,json={"component_part_id":p,"quantity":1}).status_code == 403
    assert api.patch(access,headers=admin,json={"permissions":["bom_edit","model_move","document_upload"]}).status_code == 200
    assert api.put(part,headers=worker,json={**edit,"expected_revision":2}).status_code == 403
    assert api.patch(bom+"/"+bid,headers=worker,json={"quantity":2,"unit_code":"шт.","position_no":1}).status_code == 200
    assert api.post(part+"/models/batch",headers=worker,json={"ids":[mid],"action":"delete"}).status_code == 403
    assert api.post(part+"/models/batch",headers=worker,json={"ids":[mid],"action":"move","target_part_id":asm}).status_code == 200
    assert api.post(part+"/documents",headers=worker,files={"file":("drawing.pdf",b"%PDF-1.4")}).status_code == 200
    second = api.post("/api/projects",headers=admin,json={"name":"Second"}).json()["id"]
    other_admin = auth(api.post("/api/projects/"+second+"/select",headers=admin))
    assert api.patch(access,headers=other_admin,json={"permissions":[]}).status_code == 404
    assert api.post("/api/project/members",headers=other_admin,json={"email":account["email"],"permissions":["model_delete"]}).status_code == 201
    other_worker = auth(api.post("/api/projects/"+second+"/select",headers=worker))
    assert api.get("/api/me",headers=other_worker).json()["permissions"] == ["model_delete"]
    assert set(api.get("/api/me",headers=worker).json()["permissions"]) == {"bom_edit","model_move","document_upload"}
    assert api.patch(access,headers=admin,json={"role":"admin"}).status_code == 200
    assert api.get("/api/project/users",headers=worker).status_code == 200
    assert api.patch(access,headers=admin,json={"role":"member","permissions":[]}).status_code == 200
    assert api.get("/api/project/users",headers=worker).status_code == 403
    assert api.get("/api/me",headers=worker).json()["permissions"] == []
    main.init()
    assert api.get("/api/me",headers=other_worker).json()["permissions"] == ["model_delete"]
