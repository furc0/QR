"""Catalogue editing endpoints. All writes are scoped to the active project."""
import json
import sqlite3
import uuid
from pathlib import Path
from typing import Literal

from fastapi import Depends, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from .main import app, connect, current_user, org_for, project_admin, stamp, Part, FILES
from .features import MODELS


class PartEdit(Part):
    expected_revision: int = Field(ge=1)
    summary: str = Field(default="Редактирование карточки", max_length=500)


def require_part(db, pid, oid):
    row = db.execute("SELECT * FROM parts WHERE id=? AND organization_id=?", (pid, oid)).fetchone()
    if row is None:
        raise HTTPException(404, "Карточка не найдена")
    return row


@app.put("/api/parts/{pid}")
def edit_part(pid: str, data: PartEdit, user=Depends(current_user)):
    oid = org_for(user)
    values = data.model_dump(exclude={"expected_revision", "summary"})
    values["part_code"] = values["part_code"].strip()
    values["title"] = values["title"].strip()
    if not values["part_code"] or not values["title"] or data.kind not in ("part", "assembly"):
        raise HTTPException(400, "Проверьте обозначение, наименование и тип")
    with connect() as db:
        db.execute("BEGIN IMMEDIATE")
        old = require_part(db, pid, oid)
        if old["revision"] != data.expected_revision:
            raise HTTPException(409, "Карточка изменена другим пользователем. Обновите страницу.")
        if data.category_id and not db.execute("SELECT 1 FROM categories WHERE id=? AND organization_id=?", (data.category_id, oid)).fetchone():
            raise HTTPException(404, "Категория не найдена")
        if data.kind == "part" and db.execute("SELECT 1 FROM bom_items WHERE assembly_part_id=? AND organization_id=?", (pid, oid)).fetchone():
            raise HTTPException(409, "Сначала исключите компоненты из сборки")
        if all(old[k] == v for k, v in values.items()):
            return {"id": pid, "revision": old["revision"]}
        revision = old["revision"] + 1
        try:
            db.execute("UPDATE parts SET part_code=?,title=?,description=?,kind=?,material=?,mass=?,dimensions=?,category_id=?,revision=?,updated_at=? WHERE id=? AND organization_id=?",
                       tuple(values[k] for k in ("part_code", "title", "description", "kind", "material", "mass", "dimensions", "category_id")) + (revision, stamp(), pid, oid))
        except sqlite3.IntegrityError as exc:
            raise HTTPException(409, "Обозначение уже используется") from exc
        db.execute("INSERT INTO revisions VALUES(?,?,?,?,?,?)", (str(uuid.uuid4()), pid, revision, json.dumps(values, ensure_ascii=False), data.summary.strip() or "Редактирование карточки", stamp()))
    return {"id": pid, "revision": revision}


@app.get("/api/parts/{pid}/revisions")
def revisions(pid: str, user=Depends(current_user)):
    with connect() as db:
        require_part(db, pid, org_for(user))
        return [dict(r) for r in db.execute("SELECT revision,summary,created_at FROM revisions WHERE part_id=? ORDER BY revision DESC", (pid,))]


@app.get("/api/parts/{pid}/tree")
def assembly_tree(pid: str, user=Depends(current_user)):
    oid = org_for(user)
    with connect() as db:
        require_part(db, pid, oid)
        rows = db.execute("""WITH RECURSIVE reachable(id) AS (
            SELECT ? UNION SELECT b.component_part_id FROM bom_items b JOIN reachable r ON r.id=b.assembly_part_id
            JOIN parts p ON p.id=b.component_part_id AND p.organization_id=? WHERE b.organization_id=?)
            SELECT b.*,p.part_code,p.title,p.kind FROM bom_items b JOIN reachable r ON r.id=b.assembly_part_id
            JOIN parts p ON p.id=b.component_part_id AND p.organization_id=? WHERE b.organization_id=?
            ORDER BY b.position_no,b.id""", (pid, oid, oid, oid, oid)).fetchall()
    return [dict(r) for r in rows]


class BomEdit(BaseModel):
    quantity: float = Field(gt=0, allow_inf_nan=False)
    unit_code: str = Field(min_length=1, max_length=30)
    position_no: int = Field(ge=0)


@app.patch("/api/parts/{pid}/bom/{bid}")
def edit_bom(pid: str, bid: str, data: BomEdit, user=Depends(current_user)):
    with connect() as db:
        result = db.execute("UPDATE bom_items SET quantity=?,unit_code=?,position_no=? WHERE id=? AND assembly_part_id=? AND organization_id=?", (data.quantity, data.unit_code, data.position_no, bid, pid, org_for(user)))
        if result.rowcount != 1:
            raise HTTPException(404, "Позиция не найдена")
    return {"id": bid}


@app.delete("/api/parts/{pid}/bom/{bid}")
def remove_bom(pid: str, bid: str, user=Depends(current_user)):
    with connect() as db:
        result = db.execute("DELETE FROM bom_items WHERE id=? AND assembly_part_id=? AND organization_id=?", (bid, pid, org_for(user)))
        if result.rowcount != 1:
            raise HTTPException(404, "Позиция не найдена")
    return {"removed": True}


class ProjectEdit(BaseModel):
    name: str = Field(min_length=1, max_length=120)


@app.patch("/api/project")
def rename_project(data: ProjectEdit, user=Depends(project_admin)):
    name = data.name.strip()
    if not name:
        raise HTTPException(400, "Введите название проекта")
    with connect() as db:
        db.execute("UPDATE organizations SET name=? WHERE id=?", (name, org_for(user)))
    return {"id": org_for(user), "name": name}


class ModelBatch(BaseModel):
    ids: list[str] = Field(min_length=1, max_length=500)
    action: Literal["move", "delete"]
    target_part_id: str | None = None


@app.post("/api/parts/{pid}/models/batch")
def model_batch(pid: str, data: ModelBatch, user=Depends(current_user)):
    oid = org_for(user)
    ids = list(dict.fromkeys(data.ids))
    placeholders = ",".join("?" for _ in ids)
    with connect() as db:
        db.execute("BEGIN IMMEDIATE")
        require_part(db, pid, oid)
        rows = db.execute(f"SELECT id,storage_path FROM part_models WHERE part_id=? AND organization_id=? AND id IN ({placeholders})", (pid, oid, *ids)).fetchall()
        if len(rows) != len(ids):
            raise HTTPException(404, "Одна или несколько моделей не найдены")
        if data.action == "move":
            if not data.target_part_id or data.target_part_id == pid:
                raise HTTPException(400, "Выберите другую карточку")
            require_part(db, data.target_part_id, oid)
            db.execute(f"UPDATE part_models SET part_id=? WHERE part_id=? AND organization_id=? AND id IN ({placeholders})", (data.target_part_id, pid, oid, *ids))
        else:
            db.execute(f"DELETE FROM part_models WHERE part_id=? AND organization_id=? AND id IN ({placeholders})", (pid, oid, *ids))
    # Remove only files in the managed vault, after the metadata transaction commits.
    failures = 0
    if data.action == "delete":
        for row in rows:
            try:
                path = Path(row["storage_path"]).resolve()
                if MODELS not in path.parents:
                    failures += 1
                    continue
                path.unlink(missing_ok=True)
            except OSError:
                failures += 1
    return {"count": len(ids), "cleanup_failures": failures}


@app.get("/api/documents/{did}/preview")
def document_preview(did: str, user=Depends(current_user)):
    with connect() as db:
        row = db.execute("""SELECT v.storage_path FROM documents d JOIN document_versions v ON v.document_id=d.id
            WHERE d.id=? AND d.organization_id=? ORDER BY v.version_number DESC LIMIT 1""", (did, org_for(user))).fetchone()
    if not row:
        raise HTTPException(404, "Документ не найден")
    path = Path(row["storage_path"]).resolve()
    if FILES not in path.parents or not path.is_file():
        raise HTTPException(404, "Файл отсутствует")
    with path.open("rb") as stream:
        head = stream.read(16)
    mime = ("application/pdf" if head.startswith(b"%PDF-") else
            "image/png" if head.startswith(bytes.fromhex("89504e470d0a1a0a")) else
            "image/jpeg" if head.startswith(bytes.fromhex("ffd8ff")) else None)
    if not mime:
        raise HTTPException(415, "Предпросмотр доступен для PDF, PNG и JPEG. Скачайте исходный файл.")
    return FileResponse(path, media_type=mime, headers={"X-Content-Type-Options": "nosniff"})
