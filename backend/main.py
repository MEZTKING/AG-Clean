"""FastAPI application for AG Clean."""
from __future__ import annotations

import os
import subprocess
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from backend.categories import get_categories_metadata
from backend.config import APP_NAME, APP_VERSION, DEFAULT_DUP_MIN_BYTES, FRONTEND_DIST_DIR
from backend.database import delete_scan, get_scan, init_db, list_scans
from backend.drives import browse_directory, list_drives, list_user_folders
from backend.insights import (
    get_folder_node,
    get_scan_overview,
    get_space_saver_bucket,
    query_duplicates,
    query_files,
)
from backend.organizer import (
    execute_organize_plan,
    get_batch_items,
    list_action_batches,
    preview_organize_plan,
    send_to_recycle_bin,
    undo_action_batch,
)
from backend.scanner import scan_manager

init_db()

app = FastAPI(title=APP_NAME, version=APP_VERSION)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


# --- Pydantic Request Schemas ---
class StartScanRequest(BaseModel):
    roots: List[str] = Field(..., min_length=1)
    name: str = "PC Scan"
    detect_duplicates: bool = True
    dup_min_bytes: int = DEFAULT_DUP_MIN_BYTES


class OrganizePreviewRequest(BaseModel):
    source_dirs: List[str] = Field(..., min_length=1)
    destination_dir: Optional[str] = None
    strategy: str = "category"
    include_subfolders: bool = False
    min_age_days: int = 0
    exclude_categories: List[str] = Field(default_factory=list)


class OrganizeMoveItem(BaseModel):
    source_path: str
    dest_path: str


class OrganizeApplyRequest(BaseModel):
    moves: List[OrganizeMoveItem] = Field(..., min_length=1)
    description: str = "Organize files by category"


class RecycleBinRequest(BaseModel):
    paths: List[str] = Field(..., min_length=1)
    description: str = "Moved files to Windows Recycle Bin"


class RevealRequest(BaseModel):
    path: str


# --- Health & System Endpoints ---
@app.get("/api/health")
def api_health() -> Dict[str, Any]:
    return {
        "status": "ok",
        "app": APP_NAME,
        "version": APP_VERSION,
        "scan_active": scan_manager.is_running(),
    }


@app.get("/api/system/drives")
def api_system_drives() -> Dict[str, Any]:
    return {
        "drives": list_drives(),
        "user_folders": list_user_folders(),
        "categories": get_categories_metadata(),
    }


@app.get("/api/fs/browse")
def api_fs_browse(path: Optional[str] = Query(default=None)) -> Dict[str, Any]:
    return browse_directory(path)


@app.post("/api/fs/reveal")
def api_fs_reveal(req: RevealRequest) -> Dict[str, Any]:
    """Open Windows File Explorer highlighting the requested file or folder."""
    norm = os.path.normpath(req.path)
    if not os.path.exists(norm):
        raise HTTPException(status_code=404, detail="Path does not exist on disk")
    try:
        if os.name == "nt":
            if os.path.isfile(norm):
                subprocess.Popen(["explorer", "/select,", norm])
            else:
                subprocess.Popen(["explorer", norm])
        return {"ok": True, "path": norm}
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


# --- Scan Lifecycle Endpoints ---
@app.get("/api/scans")
def api_list_scans() -> Dict[str, Any]:
    return {"scans": list_scans(), "active_status": scan_manager.get_status()}


@app.get("/api/scans/status")
def api_scan_status() -> Dict[str, Any]:
    return scan_manager.get_status()


@app.post("/api/scans/start")
def api_start_scan(req: StartScanRequest) -> Dict[str, Any]:
    try:
        return scan_manager.start_scan(
            roots=req.roots,
            name=req.name,
            detect_duplicates=req.detect_duplicates,
            dup_min_bytes=req.dup_min_bytes,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except RuntimeError as exc:
        raise HTTPException(status_code=409, detail=str(exc))


@app.post("/api/scans/cancel")
def api_cancel_scan() -> Dict[str, Any]:
    cancelled = scan_manager.cancel()
    return {"cancelled": cancelled, "status": scan_manager.get_status()}


@app.delete("/api/scans/{scan_id}")
def api_delete_scan(scan_id: int) -> Dict[str, Any]:
    st = scan_manager.get_status()
    if st["active"] and st["scan_id"] == scan_id:
        raise HTTPException(status_code=409, detail="Cannot delete a scan while it is running")
    ok = delete_scan(scan_id)
    if not ok:
        raise HTTPException(status_code=404, detail="Scan not found")
    return {"deleted": True, "scan_id": scan_id}


# --- Scan Analytics & Exploration Endpoints ---
@app.get("/api/scans/{scan_id}/overview")
def api_scan_overview(scan_id: int) -> Dict[str, Any]:
    try:
        return get_scan_overview(scan_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@app.get("/api/scans/{scan_id}/tree")
def api_scan_tree(
    scan_id: int, path: Optional[str] = Query(default=None)
) -> Dict[str, Any]:
    if not get_scan(scan_id):
        raise HTTPException(status_code=404, detail="Scan not found")
    try:
        return get_folder_node(scan_id, path)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@app.get("/api/scans/{scan_id}/files")
def api_scan_files(
    scan_id: int,
    category: Optional[str] = None,
    extension: Optional[str] = None,
    safety_zone: Optional[str] = None,
    search: Optional[str] = None,
    min_bytes: int = 0,
    sort_by: str = "size_bytes",
    sort_dir: str = "desc",
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
) -> Dict[str, Any]:
    if not get_scan(scan_id):
        raise HTTPException(status_code=404, detail="Scan not found")
    return query_files(
        scan_id=scan_id,
        category=category,
        extension=extension,
        safety_zone=safety_zone,
        search=search,
        min_bytes=min_bytes,
        sort_by=sort_by,
        sort_dir=sort_dir,
        limit=limit,
        offset=offset,
    )


@app.get("/api/scans/{scan_id}/duplicates")
def api_scan_duplicates(
    scan_id: int,
    category: Optional[str] = None,
    search: Optional[str] = None,
    min_bytes: int = 0,
    limit: int = Query(default=60, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
) -> Dict[str, Any]:
    if not get_scan(scan_id):
        raise HTTPException(status_code=404, detail="Scan not found")
    return query_duplicates(
        scan_id=scan_id,
        category=category,
        search=search,
        min_bytes=min_bytes,
        limit=limit,
        offset=offset,
    )


@app.get("/api/scans/{scan_id}/space-saver/{bucket}")
def api_space_saver_bucket(
    scan_id: int,
    bucket: str,
    limit: int = Query(default=120, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
) -> Dict[str, Any]:
    if not get_scan(scan_id):
        raise HTTPException(status_code=404, detail="Scan not found")
    try:
        return get_space_saver_bucket(scan_id, bucket, limit=limit, offset=offset)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


# --- Safe Organizer, Recycle Bin & Undo Endpoints ---
@app.post("/api/organize/preview")
def api_organize_preview(req: OrganizePreviewRequest) -> Dict[str, Any]:
    try:
        return preview_organize_plan(
            source_dirs=req.source_dirs,
            destination_dir=req.destination_dir,
            strategy=req.strategy,
            include_subfolders=req.include_subfolders,
            min_age_days=req.min_age_days,
            exclude_categories=req.exclude_categories,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/organize/apply")
def api_organize_apply(req: OrganizeApplyRequest) -> Dict[str, Any]:
    try:
        return execute_organize_plan(
            moves=[m.model_dump() for m in req.moves],
            description=req.description,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/actions/recycle-bin")
def api_recycle_bin(req: RecycleBinRequest) -> Dict[str, Any]:
    try:
        return send_to_recycle_bin(paths=req.paths, description=req.description)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.get("/api/actions/batches")
def api_list_batches() -> Dict[str, Any]:
    return {"batches": list_action_batches()}


@app.get("/api/actions/batches/{batch_id}/items")
def api_batch_items(batch_id: int) -> Dict[str, Any]:
    return {"batch_id": batch_id, "items": get_batch_items(batch_id)}


@app.post("/api/actions/batches/{batch_id}/undo")
def api_undo_batch(batch_id: int) -> Dict[str, Any]:
    try:
        return undo_action_batch(batch_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


# --- Serve Built Frontend (SPA) ---
if FRONTEND_DIST_DIR.exists() and (FRONTEND_DIST_DIR / "index.html").exists():
    assets_dir = FRONTEND_DIST_DIR / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.get("/{full_path:path}")
    def serve_spa(full_path: str) -> FileResponse:
        candidate = FRONTEND_DIST_DIR / full_path
        if full_path and candidate.exists() and candidate.is_file():
            return FileResponse(str(candidate))
        return FileResponse(str(FRONTEND_DIST_DIR / "index.html"))
