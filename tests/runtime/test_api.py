from fastapi.testclient import TestClient
from qr_server.main import app

client = TestClient(app)
token = None

def auth():
    return {"Authorization": "Bearer " + token}

def create_part(code, title, kind="part"):
    r = client.post("/api/parts", headers=auth(), json={
        "part_code": code, "title": title, "kind": kind,
        "description": "", "material": "Сталь", "mass": "1.2", "dimensions": "10x20x30"
    })
    assert r.status_code == 200, r.text
    return r.json()["id"]

def test_first_run_auth_catalog_and_tenant_code_uniqueness():
    global token
    assert client.get("/api/health").json()["status"] == "ok"
    assert client.get("/api/setup-status").json()["setup_required"] is True
    r = client.post("/api/setup", json={
        "email": "admin@example.test", "display_name": "Admin",
        "password": "correct horse battery", "organization_name": "Test Org"
    })
    assert r.status_code == 200, r.text
    token = r.json()["token"]
    assert client.get("/api/me", headers=auth()).status_code == 200

    part_id = create_part("A-001", "Test bracket")
    assert client.get("/api/parts", headers=auth()).json()[0]["id"] == part_id
    duplicate = client.post("/api/parts", headers=auth(), json={
        "part_code": "A-001", "title": "Duplicate", "kind": "part"
    })
    assert duplicate.status_code == 409

    login = client.post("/api/login", json={
        "email": "admin@example.test", "password": "correct horse battery"
    })
    assert login.status_code == 200
    assert client.post("/api/login", json={
        "email": "admin@example.test", "password": "wrong password"
    }).status_code == 401

def test_bom_rejects_cycles_and_accepts_valid_rows():
    a = create_part("ASM-A", "Assembly A", "assembly")
    b = create_part("ASM-B", "Assembly B", "assembly")
    leaf = create_part("P-LEAF", "Leaf component")
    valid = client.post("/api/parts/" + a + "/bom", headers=auth(),
                        json={"component_part_id": leaf, "quantity": 2, "unit_code": "шт.", "position_no": 1})
    assert valid.status_code == 200, valid.text
    assert client.post("/api/parts/" + a + "/bom", headers=auth(),
                       json={"component_part_id": b, "quantity": 1}).status_code == 200
    cycle = client.post("/api/parts/" + b + "/bom", headers=auth(),
                        json={"component_part_id": a, "quantity": 1})
    assert cycle.status_code == 409

def test_file_upload_and_download():
    part_id = create_part("FILE-01", "Drawing holder")
    uploaded = client.post("/api/parts/" + part_id + "/documents", headers=auth(),
                           files={"file": ("drawing.txt", b"QR test drawing", "text/plain")})
    assert uploaded.status_code == 200, uploaded.text
    doc_id = uploaded.json()["document_id"]
    downloaded = client.get("/api/documents/" + doc_id + "/download", headers=auth())
    assert downloaded.status_code == 200
    assert downloaded.content == b"QR test drawing"


def test_categories_share_links_and_3d_model_upload():
    part_id = create_part("CAT-3D-01", "Rotor support")
    created = client.post("/api/categories", headers=auth(), json={"name": "Кронштейны"})
    assert created.status_code == 200, created.text
    category_id = created.json()["id"]
    assigned = client.patch("/api/parts/" + part_id + "/category", headers=auth(),
                            json={"category_id": category_id})
    assert assigned.status_code == 200
    detail = client.get("/api/parts/" + part_id, headers=auth()).json()["part"]
    assert detail["category_id"] == category_id

    share = client.get("/api/parts/" + part_id + "/share", headers=auth())
    assert share.status_code == 200
    assert share.json()["url"] == "/parts/" + part_id
    assert client.get("/parts/" + part_id).status_code == 200

    model = client.post("/api/parts/" + part_id + "/models", headers=auth(),
                        files={"file": ("sample.stl", b"solid test\\nendsolid test", "model/stl")})
    assert model.status_code == 200, model.text
    assert model.json()["size_bytes"] == len(b"solid test\\nendsolid test")
    model_id = model.json()["id"]
    listing = client.get("/api/parts/" + part_id + "/models", headers=auth())
    assert listing.status_code == 200
    assert listing.json()[0]["file_format"] == "STL"
    download = client.get("/api/models/" + model_id + "/download", headers=auth())
    assert download.status_code == 200
    assert download.content == b"solid test\\nendsolid test"

    deleted = client.delete("/api/categories/" + category_id, headers=auth())
    assert deleted.status_code == 200
    assert deleted.json()["parts_preserved"] is True
    assert client.get("/api/parts/" + part_id, headers=auth()).json()["part"]["category_id"] is None


def test_category_names_are_unique_case_insensitively_and_rename_conflicts():
    first = client.post("/api/categories", headers=auth(), json={"name": "Корпус"})
    assert first.status_code == 200
    duplicate = client.post("/api/categories", headers=auth(), json={"name": " корпус "})
    assert duplicate.status_code == 409
    second = client.post("/api/categories", headers=auth(), json={"name": "Втулки"})
    assert second.status_code == 200
    conflict = client.patch("/api/categories/" + second.json()["id"], headers=auth(),
                            json={"name": "КОРПУС"})
    assert conflict.status_code == 409

def test_model_upload_rejects_unsupported_and_empty_files():
    part_id = create_part("MODEL-VALIDATION", "Model validation")
    unsupported = client.post("/api/parts/" + part_id + "/models", headers=auth(),
                              files={"file": ("model.exe", b"nope", "application/octet-stream")})
    assert unsupported.status_code == 415
    empty = client.post("/api/parts/" + part_id + "/models", headers=auth(),
                        files={"file": ("empty.stl", b"", "model/stl")})
    assert empty.status_code == 400

def test_part_creation_assigns_category_atomically():
    category = client.post("/api/categories", headers=auth(), json={"name": "Кронштейны"})
    assert category.status_code == 200
    created = client.post("/api/parts", headers=auth(), json={
        "part_code": "ATOMIC-CAT-01", "title": "Support", "kind": "part",
        "category_id": category.json()["id"]
    })
    assert created.status_code == 200, created.text
    detail = client.get("/api/parts/" + created.json()["id"], headers=auth()).json()["part"]
    assert detail["category_id"] == category.json()["id"]
    invalid = client.post("/api/parts", headers=auth(), json={
        "part_code": "ATOMIC-CAT-02", "title": "Wrong category", "category_id": "not-in-this-org"
    })
    assert invalid.status_code == 404


def test_detail_deep_link_and_bundled_viewer_assets():
    part_id = create_part("DETAIL-PAGE-01", "Direct link test")
    page = client.get("/parts/" + part_id)
    assert page.status_code == 200
    assert 'id="model-view"' in page.text
    assert 'id="model-dimensions"' in page.text
    assert "/vendor/three/three.min.js" in page.text
    assert "/vendor/occt/occt-import-js.js" in page.text
    assert "cdn.jsdelivr.net" not in page.text
    assert client.get("/vendor/three/three.min.js").status_code == 200
    assert client.get("/vendor/three/STLLoader.js").status_code == 200
    assert client.get("/vendor/occt/occt-import-js.js").status_code == 200


def test_catalogue_boot_assets():
    for path in ("/", "/parts/example"):
        page = client.get(path)
        assert 'id="boot"' in page.text
        assert page.headers["cache-control"] == "no-cache"
    script = client.get("/app.js?v=2")
    assert script.status_code == 200
    assert "javascript" in script.headers["content-type"]
    assert script.headers["cache-control"] == "no-cache"


def test_private_sections_require_authentication_and_are_not_cached():
    for path in ("/api/me", "/api/parts", "/api/categories", "/api/project/users",
                 "/api/parts/sample", "/api/parts/sample/models",
                 "/api/documents/sample/download", "/api/models/sample/download"):
        response = client.get(path)
        assert response.status_code == 401, path
        assert response.headers["cache-control"] == "no-store"

def test_catalog_editors_and_nested_bom():
    a = create_part("EDIT-ASM", "Assembly", "assembly")
    r = client.post("/api/parts", headers=auth(), json={"part_code":"EDIT-SUB","title":"Subassembly","kind":"assembly","parent_id":a})
    assert r.status_code == 200, r.text
    sub = r.json()["id"]
    r = client.post("/api/parts", headers=auth(), json={"part_code":"EDIT-LEAF","title":"Leaf","parent_id":sub,"quantity":3})
    assert r.status_code == 200, r.text
    leaf = r.json()["id"]
    tree = client.get("/api/parts/"+a+"/tree", headers=auth()).json()
    assert {x["component_part_id"] for x in tree} == {sub,leaf}
    row = next(x for x in tree if x["component_part_id"] == leaf)
    assert row["quantity"] == 3
    data = {"part_code":"EDIT-LEAF","title":"New leaf","description":"First\\nSecond","expected_revision":1}
    r = client.put("/api/parts/"+leaf, headers=auth(), json=data)
    assert r.status_code == 200, r.text
    assert r.json()["revision"] == 2
    assert client.put("/api/parts/"+leaf, headers=auth(), json=data).status_code == 409
    assert len(client.get("/api/parts/"+leaf+"/revisions", headers=auth()).json()) == 2
    assert client.patch("/api/parts/"+sub+"/bom/"+row["id"], headers=auth(), json={"quantity":5,"unit_code":"шт.","position_no":2}).status_code == 200
    assert client.delete("/api/parts/"+sub+"/bom/"+row["id"], headers=auth()).status_code == 200
    assert client.get("/api/parts/"+leaf, headers=auth()).status_code == 200
    assert client.patch("/api/project",headers=auth(),json={"name":"Edited project"}).status_code == 200

def test_model_batch_and_document_preview():
    a = create_part("BATCH-1", "Source")
    b = create_part("BATCH-2", "Target")
    mid = client.post("/api/parts/"+a+"/models", headers=auth(), files={"file":("test.stl",b"solid test","model/stl")}).json()["id"]
    path = "/api/parts/"+a+"/models/batch"
    assert client.post(path,headers=auth(),json={"ids":[mid,"missing"],"action":"move","target_part_id":b}).status_code == 404
    assert client.post(path,headers=auth(),json={"ids":[mid],"action":"move","target_part_id":b}).status_code == 200
    assert client.get("/api/parts/"+a+"/models",headers=auth()).json() == []
    assert client.get("/api/models/"+mid+"/download",headers=auth()).content == b"solid test"
    assert client.post("/api/parts/"+b+"/models/batch",headers=auth(),json={"ids":[mid],"action":"delete"}).status_code == 200
    assert client.get("/api/models/"+mid+"/download",headers=auth()).status_code == 404
    doc = client.post("/api/parts/"+a+"/documents",headers=auth(),files={"file":("drawing.pdf",b"%PDF-1.4","application/pdf")}).json()["document_id"]
    assert client.get("/api/documents/"+doc+"/preview",headers=auth()).headers["content-type"] == "application/pdf"
    assert client.get("/api/documents/"+doc+"/preview").status_code == 401
