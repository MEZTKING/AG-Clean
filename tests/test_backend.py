"""End-to-end automated tests for AG Clean backend."""
from __future__ import annotations

import os
import shutil
import tempfile
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend.categories import categorize_file
from backend.database import init_db
from backend.insights import (
    get_folder_node,
    get_scan_overview,
    get_space_saver_bucket,
    query_duplicates,
    query_files,
)
from backend.organizer import (
    execute_organize_plan,
    preview_organize_plan,
    send_to_recycle_bin,
    undo_action_batch,
)
from backend.safety import classify_safety_zone, is_protected_path
from backend.scanner import ScanManager


@pytest.fixture
def user_space_dir() -> Path:
    """Create a temporary user-space folder outside AppData\\Local\\Temp and AG Clean root."""
    base = Path.home() / ".ag_clean_pytest_sandbox"
    base.mkdir(parents=True, exist_ok=True)
    d = Path(tempfile.mkdtemp(dir=str(base)))
    try:
        yield d
    finally:
        shutil.rmtree(d, ignore_errors=True)
        try:
            if base.exists() and not any(base.iterdir()):
                base.rmdir()
        except OSError:
            pass


def test_safety_classification() -> None:
    assert is_protected_path(r"C:\Windows\System32\cmd.exe")[0] is True
    assert is_protected_path(r"C:\Program Files\App\app.exe")[0] is True
    assert is_protected_path(r"C:\Program Files (x86)\Tool\tool.dll")[0] is True
    assert is_protected_path(r"C:\$Recycle.Bin\file")[0] is True
    assert is_protected_path(r"C:\pagefile.sys")[0] is True
    assert is_protected_path(r"D:\Projects\myrepo\.git\HEAD")[0] is True

    zone, _ = classify_safety_zone(r"C:\Users\Alex\Downloads\vacation.mp4")
    assert zone == "safe"

    zone_nm, _ = classify_safety_zone(r"D:\Work\webapp\node_modules\react\index.js")
    assert zone_nm == "caution"


def test_categorization() -> None:
    assert categorize_file(r"D:\Media\clip.mp4", ".mp4", 50_000_000, "safe")[0] == "videos"
    assert categorize_file(r"D:\Photos\pic.jpg", ".jpg", 2_000_000, "safe")[0] == "images"
    assert categorize_file(r"D:\Docs\report.pdf", ".pdf", 500_000, "safe")[0] == "documents"
    assert categorize_file(r"D:\Downloads\setup.msi", ".msi", 40_000_000, "safe")[0] == "installers"
    # .ts disambiguation: small = TypeScript, large >= 5 MB = Video Stream
    assert categorize_file(r"D:\Code\app.ts", ".ts", 4_000, "safe")[0] == "code"
    assert categorize_file(r"D:\Videos\capture.ts", ".ts", 20_000_000, "safe")[0] == "videos"
    # Protected system file
    assert categorize_file(r"C:\Windows\System32\kernel32.dll", ".dll", 1_000_000, "protected")[0] == "system"


def _make_sample_chaos(root: Path) -> Path:
    """Create a realistic chaotic test directory with duplicates, old installers, media, and empty folders."""
    messy = root / "Downloads"
    docs = root / "Documents"
    empty = root / "EmptyDir"
    messy.mkdir(parents=True)
    docs.mkdir(parents=True)
    empty.mkdir(parents=True)

    # Duplicate content (250 KB) in Documents (original) and Downloads (copy)
    dup_bytes = b"A" * 250_000
    orig_pdf = docs / "Quarterly_Report.pdf"
    copy_pdf = messy / "Quarterly_Report (1).pdf"
    orig_pdf.write_bytes(dup_bytes)
    copy_pdf.write_bytes(dup_bytes)

    # Make original older so it's strongly preferred
    old_ts = time.time() - 90 * 86400
    os.utime(orig_pdf, (old_ts, old_ts))

    # Old installer (60 days old)
    old_exe = messy / "old_app_setup.exe"
    old_exe.write_bytes(b"MZ" + b"0" * 180_000)
    inst_ts = time.time() - 60 * 86400
    os.utime(old_exe, (inst_ts, inst_ts))

    # Media & temp files in messy folder
    (messy / "holiday.jpg").write_bytes(b"JPG" * 40_000)
    (messy / "recording.mp4").write_bytes(b"MP4" * 80_000)
    (messy / "archive.zip").write_bytes(b"ZIP" * 30_000)
    (messy / "debug.log").write_bytes(b"LOG" * 10_000)
    (messy / "notes.txt").write_bytes(b"hello world")

    return root


def test_full_scan_duplicates_tree_and_insights(tmp_path: Path, user_space_dir: Path) -> None:
    db_file = tmp_path / "test.db"
    init_db(db_file)
    sample_root = _make_sample_chaos(user_space_dir / "pc_sample")

    mgr = ScanManager(db_path=db_file)
    st = mgr.start_scan(
        roots=[str(sample_root)],
        name="Unit Test Scan",
        detect_duplicates=True,
        dup_min_bytes=10_000,
    )
    scan_id = st["scan_id"]

    # Wait for background scan thread to finish
    deadline = time.time() + 15
    while mgr.is_running() and time.time() < deadline:
        time.sleep(0.05)

    final_st = mgr.get_status()
    assert final_st["status"] == "completed", final_st
    assert final_st["files_scanned"] == 8
    assert final_st["dup_groups_found"] == 1
    assert final_st["dup_reclaimable_bytes"] == 250_000

    # Overview & Insights
    overview = get_scan_overview(scan_id, db_path=db_file)
    assert overview["summary"]["active_files"] == 8
    assert overview["insights"]["duplicates"]["group_count"] == 1
    assert overview["insights"]["old_installers"]["file_count"] == 1
    assert overview["insights"]["temp_bloat"]["file_count"] == 1
    assert overview["insights"]["empty_folders"]["folder_count"] == 1

    # Duplicate smart recommendation should pick Documents\Quarterly_Report.pdf
    dups = query_duplicates(scan_id, db_path=db_file)
    assert dups["group_count"] == 1
    items = dups["groups"][0]["items"]
    assert len(items) == 2
    keep = [it for it in items if it["is_recommended_keep"] == 1][0]
    assert keep["name"] == "Quarterly_Report.pdf"

    # Folder tree rollup
    root_node = get_folder_node(scan_id, None, db_path=db_file)
    assert len(root_node["child_folders"]) == 1
    sample_node = get_folder_node(scan_id, str(sample_root), db_path=db_file)
    assert len(sample_node["child_folders"]) == 3
    assert sample_node["current"]["total_bytes"] == overview["summary"]["active_bytes"]

    # File query filtering
    vids = query_files(scan_id, category="videos", db_path=db_file)
    assert vids["total_count"] == 1
    assert vids["items"][0]["name"] == "recording.mp4"

    # Space saver bucket
    old_inst = get_space_saver_bucket(scan_id, "old_installers", db_path=db_file)
    assert old_inst["total_count"] == 1
    assert old_inst["items"][0]["name"] == "old_app_setup.exe"


def test_organize_dry_run_apply_and_undo(tmp_path: Path, user_space_dir: Path) -> None:
    db_file = tmp_path / "org.db"
    init_db(db_file)
    sample_root = _make_sample_chaos(user_space_dir / "org_sample")
    downloads = sample_root / "Downloads"

    # Preview organize by category
    plan = preview_organize_plan(
        source_dirs=[str(downloads)],
        destination_dir=None,
        strategy="category",
        include_subfolders=False,
    )
    assert plan["total_files"] == 7
    dest_folders = {Path(m["dest_path"]).parent.name for m in plan["moves"]}
    assert "Images" in dest_folders
    assert "Videos" in dest_folders
    assert "Documents" in dest_folders
    assert "Installers" in dest_folders
    assert "Archives" in dest_folders

    # Nothing moved yet during Dry-Run!
    assert (downloads / "holiday.jpg").exists()

    # Apply organization
    res = execute_organize_plan(
        moves=plan["moves"],
        description="Organize test Downloads",
        db_path=db_file,
    )
    assert res["status"] == "completed"
    assert res["succeeded"] == 7
    assert not (downloads / "holiday.jpg").exists()
    assert (downloads / "Images" / "holiday.jpg").exists()
    assert (downloads / "Videos" / "recording.mp4").exists()

    # 1-Click Undo should restore everything and remove empty category dirs
    undo_res = undo_action_batch(res["batch_id"], db_path=db_file)
    assert undo_res["status"] == "undone"
    assert undo_res["restored"] == 7
    assert (downloads / "holiday.jpg").exists()
    assert (downloads / "recording.mp4").exists()
    assert not (downloads / "Images").exists()
    assert not (downloads / "Videos").exists()


def test_protected_path_strictly_blocked(tmp_path: Path) -> None:
    db_file = tmp_path / "prot.db"
    init_db(db_file)

    with pytest.raises(ValueError):
        preview_organize_plan(source_dirs=[r"C:\Windows"])

    res = send_to_recycle_bin([r"C:\Windows\System32\cmd.exe"], db_path=db_file)
    assert res["succeeded"] == 0
    assert res["failed"] == 1
    assert "Protected" in res["errors"][0]["error"] or "protected" in res["errors"][0]["error"].lower()


def test_fastapi_health_drives_and_spa() -> None:
    from backend.main import app

    client = TestClient(app)
    r = client.get("/api/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"

    d = client.get("/api/system/drives")
    assert d.status_code == 200
    payload = d.json()
    assert len(payload["drives"]) >= 1
    assert len(payload["categories"]) >= 10

    # Verify bundled React frontend serves cleanly
    spa = client.get("/")
    assert spa.status_code == 200
    assert "AG Clean" in spa.text
    assert '<div id="root"></div>' in spa.text
