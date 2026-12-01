"""Safe Chaos Organizer (Dry-Run Preview + Move), Windows Recycle Bin, and 1-Click Undo."""
from __future__ import annotations

import datetime
import json
import os
import shutil
import time
from collections import defaultdict
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple

from send2trash import send2trash

from backend.categories import CATEGORY_MAP, categorize_file
from backend.config import DB_PATH
from backend.database import (
    db_session,
    mark_paths_deleted_in_scans,
    update_moved_path_in_scans,
)
from backend.safety import (
    PROJECT_MARKER_FILES,
    classify_safety_zone,
    is_protected_path,
    is_windows_reparse_point,
)


def _is_software_project_dir(dir_path: str) -> bool:
    """Detect whether a directory is a code repository/project root."""
    try:
        with os.scandir(dir_path) as it:
            for entry in it:
                if entry.name in PROJECT_MARKER_FILES or entry.name == ".git":
                    return True
    except OSError:
        pass
    return False


def _sanitize_folder_segment(name: str) -> str:
    """Sanitize a folder name segment for Windows paths."""
    invalid = '<>:"/\\|?*'
    cleaned = "".join("_" if ch in invalid else ch for ch in name).strip(". ")
    return cleaned or "Other"


def _resolve_unique_dest(dest_path: str, reserved_lower: Set[str]) -> str:
    """Guarantee a unique destination path without overwriting existing or planned files."""
    norm = os.path.normpath(dest_path)
    if norm.lower() not in reserved_lower and not os.path.exists(norm):
        reserved_lower.add(norm.lower())
        return norm

    folder = os.path.dirname(norm)
    base, ext = os.path.splitext(os.path.basename(norm))
    counter = 1
    while True:
        candidate = os.path.join(folder, f"{base} ({counter}){ext}")
        if candidate.lower() not in reserved_lower and not os.path.exists(candidate):
            reserved_lower.add(candidate.lower())
            return candidate
        counter += 1


def preview_organize_plan(
    source_dirs: List[str],
    destination_dir: Optional[str] = None,
    strategy: str = "category",
    include_subfolders: bool = False,
    min_age_days: int = 0,
    exclude_categories: Optional[List[str]] = None,
) -> Dict[str, Any]:
    """Generate a complete Dry-Run organization preview without touching any files.

    Strategies:
    - 'category': <dest>/<Category>/<filename>
    - 'category_year': <dest>/<Category>/<YYYY>/<filename>
    - 'category_subtype': <dest>/<Category>/<Subtype>/<filename>
    """
    if strategy not in {"category", "category_year", "category_subtype"}:
        raise ValueError(f"Unsupported strategy: {strategy}")

    excluded = set(exclude_categories or [])
    cutoff_mtime = (time.time() - min_age_days * 86400) if min_age_days > 0 else None

    clean_sources: List[str] = []
    skipped: List[Dict[str, str]] = []

    for raw in source_dirs:
        p = os.path.normpath(raw.strip())
        if not os.path.exists(p) or not os.path.isdir(p):
            skipped.append({"path": p, "reason": "Folder does not exist"})
            continue
        protected, reason = is_protected_path(p)
        if protected:
            skipped.append({"path": p, "reason": f"Protected system path: {reason}"})
            continue
        clean_sources.append(p)

    if not clean_sources:
        raise ValueError("No valid, non-protected source folders selected.")

    if destination_dir:
        dest_root = os.path.normpath(destination_dir.strip())
        protected, reason = is_protected_path(dest_root)
        if protected:
            raise ValueError(f"Destination folder is protected: {reason}")
    else:
        dest_root = None  # In-place inside each source folder

    category_folder_names = {c.folder_name.lower() for c in CATEGORY_MAP.values()}
    reserved_lower: Set[str] = set()
    planned_moves: List[Dict[str, Any]] = []
    folder_summary: Dict[str, Dict[str, Any]] = defaultdict(
        lambda: {"folder": "", "category": "", "category_label": "", "color": "#94a3b8", "file_count": 0, "total_bytes": 0}
    )

    def collect_files(base_dir: str, current_dir: str, target_base: str) -> None:
        # Don't rip apart software project folders when scanning recursively
        if current_dir != base_dir and _is_software_project_dir(current_dir):
            skipped.append({"path": current_dir, "reason": "Skipped software project folder"})
            return

        try:
            entries = list(os.scandir(current_dir))
        except OSError as exc:
            skipped.append({"path": current_dir, "reason": f"Access denied: {exc}"})
            return

        for entry in entries:
            try:
                if is_windows_reparse_point(entry):
                    continue
                ep = os.path.normpath(entry.path)
                if entry.is_dir(follow_symlinks=False):
                    if include_subfolders:
                        # Avoid descending into already-created category folders in-place
                        if (
                            current_dir == base_dir
                            and dest_root is None
                            and entry.name.lower() in category_folder_names
                        ):
                            continue
                        zone, reason = classify_safety_zone(ep)
                        if zone == "protected":
                            skipped.append({"path": ep, "reason": f"Protected: {reason}"})
                            continue
                        collect_files(base_dir, ep, target_base)
                    continue

                if not entry.is_file(follow_symlinks=False):
                    continue

                # Skip hidden desktop.ini / thumbs.db
                if entry.name.lower() in {"desktop.ini", "thumbs.db", ".ds_store"}:
                    continue

                zone, reason = classify_safety_zone(ep)
                if zone == "protected":
                    skipped.append({"path": ep, "reason": f"Protected: {reason}"})
                    continue

                st = entry.stat(follow_symlinks=False)
                size = int(st.st_size)
                mtime = float(st.st_mtime)

                if cutoff_mtime is not None and mtime > cutoff_mtime:
                    skipped.append({"path": ep, "reason": f"Modified within last {min_age_days} days"})
                    continue

                ext = os.path.splitext(entry.name)[1].lower()
                cat_id, subtype = categorize_file(
                    ep, ext, size, zone, ignore_temp_path=True
                )
                if cat_id in excluded:
                    continue

                meta = CATEGORY_MAP.get(cat_id)
                cat_folder = meta.folder_name if meta else "Other"
                cat_label = meta.label if meta else cat_id.title()
                cat_color = meta.color if meta else "#94a3b8"

                if strategy == "category":
                    target_dir = os.path.join(target_base, cat_folder)
                elif strategy == "category_year":
                    year_str = str(datetime.datetime.fromtimestamp(mtime).year)
                    target_dir = os.path.join(target_base, cat_folder, year_str)
                else:
                    sub_seg = _sanitize_folder_segment(subtype)
                    target_dir = os.path.join(target_base, cat_folder, sub_seg)

                raw_dest = os.path.normpath(os.path.join(target_dir, entry.name))

                # Skip if already in exact target folder
                if os.path.dirname(ep).lower() == os.path.normpath(target_dir).lower():
                    continue

                final_dest = _resolve_unique_dest(raw_dest, reserved_lower)
                rel_folder = os.path.relpath(os.path.dirname(final_dest), target_base)

                planned_moves.append(
                    {
                        "source_path": ep,
                        "dest_path": final_dest,
                        "file_name": entry.name,
                        "category": cat_id,
                        "category_label": cat_label,
                        "category_color": cat_color,
                        "subtype": subtype,
                        "size_bytes": size,
                        "mtime": mtime,
                        "target_group": rel_folder,
                    }
                )

                fs = folder_summary[os.path.dirname(final_dest)]
                fs["folder"] = os.path.dirname(final_dest)
                fs["display_name"] = rel_folder
                fs["category"] = cat_id
                fs["category_label"] = cat_label
                fs["color"] = cat_color
                fs["file_count"] += 1
                fs["total_bytes"] += size
            except OSError as exc:
                skipped.append({"path": entry.path, "reason": str(exc)})

    for src in clean_sources:
        target_base = dest_root if dest_root else src
        collect_files(src, src, target_base)

    folders_list = sorted(
        folder_summary.values(), key=lambda x: x["total_bytes"], reverse=True
    )

    return {
        "strategy": strategy,
        "source_dirs": clean_sources,
        "destination_dir": dest_root,
        "total_files": len(planned_moves),
        "total_bytes": sum(m["size_bytes"] for m in planned_moves),
        "destination_folders": folders_list,
        "moves": planned_moves,
        "skipped_count": len(skipped),
        "skipped": skipped[:50],
    }


def _ensure_dir_tracked(target_dir: str, created_dirs: List[str], created_set: Set[str]) -> None:
    """Create target_dir and record any newly created directories for clean undo."""
    p = Path(target_dir)
    missing: List[Path] = []
    cur = p
    while not cur.exists():
        missing.append(cur)
        if cur.parent == cur:
            break
        cur = cur.parent
    for d in reversed(missing):
        d.mkdir(exist_ok=True)
        norm = os.path.normpath(str(d))
        if norm.lower() not in created_set:
            created_set.add(norm.lower())
            created_dirs.append(norm)


def execute_organize_plan(
    moves: List[Dict[str, Any]],
    description: str = "Organize files by category",
    db_path: Path = DB_PATH,
) -> Dict[str, Any]:
    """Safely execute approved file moves with full audit trail & Undo support."""
    if not moves:
        raise ValueError("No files selected to organize.")

    now = time.time()
    created_dirs: List[str] = []
    created_set: Set[str] = set()
    results: List[Dict[str, Any]] = []
    succeeded = 0
    failed = 0
    total_moved_bytes = 0

    for item in moves:
        src = os.path.normpath(str(item["source_path"]))
        dst = os.path.normpath(str(item["dest_path"]))

        # Server-side safety check (never trust client blindly)
        src_prot, src_reason = is_protected_path(src)
        dst_prot, dst_reason = is_protected_path(dst)
        if src_prot:
            failed += 1
            results.append(
                {
                    "source_path": src,
                    "dest_path": dst,
                    "size_bytes": 0,
                    "status": "failed",
                    "error": f"Blocked protected source: {src_reason}",
                }
            )
            continue
        if dst_prot:
            failed += 1
            results.append(
                {
                    "source_path": src,
                    "dest_path": dst,
                    "size_bytes": 0,
                    "status": "failed",
                    "error": f"Blocked protected destination: {dst_reason}",
                }
            )
            continue

        if not os.path.exists(src):
            failed += 1
            results.append(
                {
                    "source_path": src,
                    "dest_path": dst,
                    "size_bytes": 0,
                    "status": "failed",
                    "error": "Source file no longer exists",
                }
            )
            continue

        try:
            size = os.path.getsize(src)
            _ensure_dir_tracked(os.path.dirname(dst), created_dirs, created_set)
            # Re-verify collision at move time so we NEVER overwrite
            final_dst = _resolve_unique_dest(dst, set()) if os.path.exists(dst) else dst
            shutil.move(src, final_dst)
            update_moved_path_in_scans(src, final_dst, db_path)
            succeeded += 1
            total_moved_bytes += size
            results.append(
                {
                    "source_path": src,
                    "dest_path": final_dst,
                    "size_bytes": size,
                    "status": "done",
                    "error": None,
                }
            )
        except Exception as exc:
            failed += 1
            results.append(
                {
                    "source_path": src,
                    "dest_path": dst,
                    "size_bytes": 0,
                    "status": "failed",
                    "error": str(exc),
                }
            )

    batch_status = "completed" if failed == 0 else ("partial" if succeeded > 0 else "failed")

    with db_session(db_path) as conn:
        cur = conn.execute(
            """
            INSERT INTO action_batches (
                action_type, description, created_at, item_count,
                total_bytes, status, created_dirs_json
            ) VALUES ('organize', ?, ?, ?, ?, ?, ?)
            """,
            (
                description,
                now,
                succeeded,
                total_moved_bytes,
                batch_status,
                json.dumps(created_dirs),
            ),
        )
        batch_id = int(cur.lastrowid)
        conn.executemany(
            """
            INSERT INTO action_items (
                batch_id, source_path, dest_path, size_bytes, status, error
            ) VALUES (?, ?, ?, ?, ?, ?)
            """,
            [
                (
                    batch_id,
                    r["source_path"],
                    r["dest_path"],
                    r["size_bytes"],
                    r["status"],
                    r["error"],
                )
                for r in results
            ],
        )

    return {
        "batch_id": batch_id,
        "status": batch_status,
        "succeeded": succeeded,
        "failed": failed,
        "total_bytes": total_moved_bytes,
        "errors": [r for r in results if r["status"] == "failed"][:20],
    }


def send_to_recycle_bin(
    paths: List[str],
    description: str = "Moved files to Windows Recycle Bin",
    db_path: Path = DB_PATH,
) -> Dict[str, Any]:
    """Safely send non-protected files or folders to the Windows Recycle Bin."""
    if not paths:
        raise ValueError("No items selected.")

    now = time.time()
    deleted_paths: List[str] = []
    results: List[Dict[str, Any]] = []
    succeeded = 0
    failed = 0
    total_freed = 0

    for raw in paths:
        p = os.path.normpath(raw)
        protected, reason = is_protected_path(p)
        if protected:
            failed += 1
            results.append(
                {
                    "source_path": p,
                    "size_bytes": 0,
                    "status": "failed",
                    "error": f"Blocked protected path: {reason}",
                }
            )
            continue

        if not os.path.exists(p):
            failed += 1
            results.append(
                {
                    "source_path": p,
                    "size_bytes": 0,
                    "status": "failed",
                    "error": "Path does not exist",
                }
            )
            continue

        try:
            if os.path.isfile(p):
                size = os.path.getsize(p)
            else:
                size = 0
                for root, _, files in os.walk(p):
                    for fn in files:
                        try:
                            size += os.path.getsize(os.path.join(root, fn))
                        except OSError:
                            pass
            send2trash(p)
            deleted_paths.append(p)
            succeeded += 1
            total_freed += size
            results.append(
                {
                    "source_path": p,
                    "size_bytes": size,
                    "status": "done",
                    "error": None,
                }
            )
        except Exception as exc:
            failed += 1
            results.append(
                {
                    "source_path": p,
                    "size_bytes": 0,
                    "status": "failed",
                    "error": str(exc),
                }
            )

    if deleted_paths:
        mark_paths_deleted_in_scans(deleted_paths, db_path)

    batch_status = "completed" if failed == 0 else ("partial" if succeeded > 0 else "failed")

    with db_session(db_path) as conn:
        cur = conn.execute(
            """
            INSERT INTO action_batches (
                action_type, description, created_at, item_count, total_bytes, status
            ) VALUES ('recycle_bin', ?, ?, ?, ?, ?)
            """,
            (description, now, succeeded, total_freed, batch_status),
        )
        batch_id = int(cur.lastrowid)
        conn.executemany(
            """
            INSERT INTO action_items (
                batch_id, source_path, dest_path, size_bytes, status, error
            ) VALUES (?, ?, NULL, ?, ?, ?)
            """,
            [
                (batch_id, r["source_path"], r["size_bytes"], r["status"], r["error"])
                for r in results
            ],
        )

    return {
        "batch_id": batch_id,
        "status": batch_status,
        "succeeded": succeeded,
        "failed": failed,
        "freed_bytes": total_freed,
        "errors": [r for r in results if r["status"] == "failed"][:20],
    }


def undo_action_batch(batch_id: int, db_path: Path = DB_PATH) -> Dict[str, Any]:
    """Reverse an 'organize' action batch, moving files back to exact original paths."""
    with db_session(db_path) as conn:
        batch = conn.execute(
            "SELECT * FROM action_batches WHERE id = ?", (batch_id,)
        ).fetchone()
        if not batch:
            raise ValueError(f"Action batch #{batch_id} not found.")
        if batch["action_type"] != "organize":
            raise ValueError(
                "Only file organization batches can be auto-undone here. "
                "Deleted files can be restored from the Windows Recycle Bin."
            )
        if batch["status"] == "undone":
            raise ValueError("This batch has already been undone.")

        items = [
            dict(r)
            for r in conn.execute(
                """
                SELECT id, source_path, dest_path, size_bytes, status
                FROM action_items
                WHERE batch_id = ? AND status = 'done'
                ORDER BY id DESC
                """,
                (batch_id,),
            ).fetchall()
        ]
        created_dirs = json.loads(batch["created_dirs_json"] or "[]")

    restored = 0
    failed = 0
    errors: List[Dict[str, str]] = []
    undone_item_ids: List[int] = []

    for it in items:
        orig_src = it["source_path"]
        cur_dst = it["dest_path"]
        if not cur_dst or not os.path.exists(cur_dst):
            failed += 1
            errors.append({"path": cur_dst or "", "error": "Moved file not found at destination"})
            continue
        if os.path.exists(orig_src):
            failed += 1
            errors.append({"path": orig_src, "error": "A file already exists at the original path"})
            continue

        try:
            os.makedirs(os.path.dirname(orig_src), exist_ok=True)
            shutil.move(cur_dst, orig_src)
            update_moved_path_in_scans(cur_dst, orig_src, db_path)
            restored += 1
            undone_item_ids.append(it["id"])
        except Exception as exc:
            failed += 1
            errors.append({"path": cur_dst, "error": str(exc)})

    # Remove empty directories created during the original batch (deepest first)
    for d in sorted(created_dirs, key=lambda x: len(x), reverse=True):
        try:
            if os.path.isdir(d) and not os.listdir(d):
                os.rmdir(d)
        except OSError:
            pass

    now = time.time()
    new_status = "undone" if failed == 0 else "partial"
    with db_session(db_path) as conn:
        conn.execute(
            "UPDATE action_batches SET status = ?, undone_at = ? WHERE id = ?",
            (new_status, now, batch_id),
        )
        if undone_item_ids:
            placeholders = ",".join("?" for _ in undone_item_ids)
            conn.execute(
                f"UPDATE action_items SET status = 'undone' WHERE id IN ({placeholders})",
                undone_item_ids,
            )

    return {
        "batch_id": batch_id,
        "status": new_status,
        "restored": restored,
        "failed": failed,
        "errors": errors[:20],
    }


def list_action_batches(db_path: Path = DB_PATH) -> List[Dict[str, Any]]:
    with db_session(db_path) as conn:
        rows = conn.execute(
            """
            SELECT id, action_type, description, created_at, item_count,
                   total_bytes, status, undone_at
            FROM action_batches
            ORDER BY id DESC
            LIMIT 50
            """
        ).fetchall()
        return [dict(r) for r in rows]


def get_batch_items(batch_id: int, limit: int = 200, db_path: Path = DB_PATH) -> List[Dict[str, Any]]:
    with db_session(db_path) as conn:
        rows = conn.execute(
            """
            SELECT id, source_path, dest_path, size_bytes, status, error
            FROM action_items
            WHERE batch_id = ?
            ORDER BY id ASC
            LIMIT ?
            """,
            (batch_id, limit),
        ).fetchall()
        return [dict(r) for r in rows]
