"""Analytics, space-saver insights, treemap tree queries, and duplicate queries."""
from __future__ import annotations

import json
import os
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

from backend.categories import CATEGORY_MAP, get_categories_metadata
from backend.config import DB_PATH
from backend.database import db_session
from backend.safety import DEV_CACHE_DIR_NAMES

DAY_SECONDS = 86400
OLD_INSTALLER_AGE_DAYS = 30
STALE_LARGE_AGE_DAYS = 180
STALE_LARGE_MIN_BYTES = 100 * 1024 * 1024  # 100 MB


def get_scan_overview(scan_id: int, db_path: Path = DB_PATH) -> Dict[str, Any]:
    """Build complete dashboard overview, category breakdown, largest items & insights."""
    now = time.time()
    installer_cutoff = now - OLD_INSTALLER_AGE_DAYS * DAY_SECONDS
    stale_cutoff = now - STALE_LARGE_AGE_DAYS * DAY_SECONDS

    with db_session(db_path) as conn:
        scan_row = conn.execute("SELECT * FROM scans WHERE id = ?", (scan_id,)).fetchone()
        if not scan_row:
            raise ValueError(f"Scan {scan_id} not found")
        scan = dict(scan_row)
        scan["roots"] = json.loads(scan.pop("roots_json", "[]"))

        # Active (non-deleted) totals
        totals = conn.execute(
            """
            SELECT COUNT(*) AS file_count, COALESCE(SUM(size_bytes), 0) AS total_bytes
            FROM files
            WHERE scan_id = ? AND deleted = 0
            """,
            (scan_id,),
        ).fetchone()
        active_files = int(totals["file_count"])
        active_bytes = int(totals["total_bytes"])

        # Safety zone breakdown
        zone_rows = conn.execute(
            """
            SELECT safety_zone, COUNT(*) AS file_count, COALESCE(SUM(size_bytes), 0) AS total_bytes
            FROM files
            WHERE scan_id = ? AND deleted = 0
            GROUP BY safety_zone
            """,
            (scan_id,),
        ).fetchall()
        safety_zones = {
            r["safety_zone"]: {
                "file_count": int(r["file_count"]),
                "total_bytes": int(r["total_bytes"]),
            }
            for r in zone_rows
        }

        # Category breakdown
        cat_rows = conn.execute(
            """
            SELECT category, COUNT(*) AS file_count, COALESCE(SUM(size_bytes), 0) AS total_bytes
            FROM files
            WHERE scan_id = ? AND deleted = 0
            GROUP BY category
            ORDER BY total_bytes DESC
            """,
            (scan_id,),
        ).fetchall()
        categories = []
        for r in cat_rows:
            cid = r["category"]
            meta = CATEGORY_MAP.get(cid)
            tbytes = int(r["total_bytes"])
            categories.append(
                {
                    "id": cid,
                    "label": meta.label if meta else cid.title(),
                    "color": meta.color if meta else "#94a3b8",
                    "description": meta.description if meta else "",
                    "file_count": int(r["file_count"]),
                    "total_bytes": tbytes,
                    "percent": round((tbytes / active_bytes) * 100, 1) if active_bytes > 0 else 0.0,
                }
            )

        # Top 15 largest files
        largest_files = [
            dict(r)
            for r in conn.execute(
                """
                SELECT id, path, parent_path, name, extension, category, subtype,
                       size_bytes, mtime, safety_zone
                FROM files
                WHERE scan_id = ? AND deleted = 0
                ORDER BY size_bytes DESC
                LIMIT 15
                """,
                (scan_id,),
            ).fetchall()
        ]

        # Top root / notable folders
        root_folders = [
            dict(r)
            for r in conn.execute(
                """
                SELECT path, parent_path, name, total_bytes, own_bytes, file_count,
                       direct_file_count, folder_count, dominant_category, safety_zone
                FROM folders
                WHERE scan_id = ? AND parent_path IS NULL
                ORDER BY total_bytes DESC
                """,
                (scan_id,),
            ).fetchall()
        ]

        # --- Space Saver Buckets ---
        # 1. Active Duplicates
        dup_stats = conn.execute(
            """
            SELECT COUNT(*) AS group_count,
                   COALESCE(SUM(reclaimable_bytes), 0) AS reclaimable_bytes,
                   COALESCE(SUM(file_count - 1), 0) AS redundant_files
            FROM duplicate_groups
            WHERE scan_id = ? AND file_count > 1
            """,
            (scan_id,),
        ).fetchone()

        # 2. Old Installers & Disk Images (> 30 days, non-protected)
        inst_stats = conn.execute(
            """
            SELECT COUNT(*) AS file_count, COALESCE(SUM(size_bytes), 0) AS total_bytes
            FROM files
            WHERE scan_id = ?
              AND deleted = 0
              AND safety_zone != 'protected'
              AND category = 'installers'
              AND mtime <= ?
            """,
            (scan_id, installer_cutoff),
        ).fetchone()

        # 3. Temp, Cache & Logs (non-protected)
        temp_stats = conn.execute(
            """
            SELECT COUNT(*) AS file_count, COALESCE(SUM(size_bytes), 0) AS total_bytes
            FROM files
            WHERE scan_id = ?
              AND deleted = 0
              AND safety_zone != 'protected'
              AND category = 'temp'
            """,
            (scan_id,),
        ).fetchone()

        # 4. Large Stale Files (>= 100 MB, untouched >= 180 days, safe user zone)
        stale_stats = conn.execute(
            """
            SELECT COUNT(*) AS file_count, COALESCE(SUM(size_bytes), 0) AS total_bytes
            FROM files
            WHERE scan_id = ?
              AND deleted = 0
              AND safety_zone = 'safe'
              AND size_bytes >= ?
              AND mtime <= ?
            """,
            (scan_id, STALE_LARGE_MIN_BYTES, stale_cutoff),
        ).fetchone()

        # 5. Chaotic Folders (safe zone, many direct files across multiple categories)
        chaotic_rows = conn.execute(
            """
            SELECT path, name, own_bytes, direct_file_count, category_mix_json
            FROM folders
            WHERE scan_id = ?
              AND safety_zone = 'safe'
              AND direct_file_count >= 12
            ORDER BY direct_file_count DESC
            LIMIT 40
            """,
            (scan_id,),
        ).fetchall()
        chaotic_folders = []
        for r in chaotic_rows:
            mix = json.loads(r["category_mix_json"] or "{}")
            cat_count = len([k for k, v in mix.items() if v > 0])
            is_known_inbox = r["name"].lower() in {"downloads", "desktop"}
            if cat_count >= 3 or (is_known_inbox and r["direct_file_count"] >= 8):
                chaotic_folders.append(
                    {
                        "path": r["path"],
                        "name": r["name"],
                        "own_bytes": int(r["own_bytes"]),
                        "direct_file_count": int(r["direct_file_count"]),
                        "category_count": cat_count,
                    }
                )

        # 6. Developer Caches (advisory)
        dev_placeholders = ",".join("?" for _ in DEV_CACHE_DIR_NAMES)
        dev_stats = conn.execute(
            f"""
            SELECT COUNT(*) AS folder_count, COALESCE(SUM(total_bytes), 0) AS total_bytes
            FROM folders
            WHERE scan_id = ?
              AND safety_zone != 'protected'
              AND LOWER(name) IN ({dev_placeholders})
              AND total_bytes > 0
            """,
            [scan_id, *DEV_CACHE_DIR_NAMES],
        ).fetchone()

        # 7. Empty Folders (safe zone)
        empty_stats = conn.execute(
            """
            SELECT COUNT(*) AS folder_count
            FROM folders
            WHERE scan_id = ?
              AND safety_zone = 'safe'
              AND file_count = 0
              AND folder_count = 0
              AND parent_path IS NOT NULL
            """,
            (scan_id,),
        ).fetchone()

        dup_bytes = int(dup_stats["reclaimable_bytes"])
        inst_bytes = int(inst_stats["total_bytes"])
        temp_bytes = int(temp_stats["total_bytes"])
        stale_bytes = int(stale_stats["total_bytes"])
        dev_bytes = int(dev_stats["total_bytes"])

        # Reclaimable high-confidence space (duplicates + temp + old installers)
        quick_reclaimable_bytes = dup_bytes + inst_bytes + temp_bytes

        # Compute Health / Tidiness Score (0-100)
        safe_bytes = max(1, safety_zones.get("safe", {}).get("total_bytes", active_bytes))
        waste_ratio = min(1.0, quick_reclaimable_bytes / max(1, safe_bytes))
        clutter_penalty = min(25, len(chaotic_folders) * 4)
        waste_penalty = min(55, int(waste_ratio * 140))
        dup_penalty = min(20, int(dup_stats["group_count"] > 0) * 5 + min(15, int(dup_stats["group_count"]) // 10))
        health_score = max(10, min(100, 100 - waste_penalty - clutter_penalty - dup_penalty))

        insights = {
            "quick_reclaimable_bytes": quick_reclaimable_bytes,
            "health_score": health_score,
            "duplicates": {
                "group_count": int(dup_stats["group_count"]),
                "redundant_files": int(dup_stats["redundant_files"]),
                "reclaimable_bytes": dup_bytes,
            },
            "old_installers": {
                "file_count": int(inst_stats["file_count"]),
                "total_bytes": inst_bytes,
            },
            "temp_bloat": {
                "file_count": int(temp_stats["file_count"]),
                "total_bytes": temp_bytes,
            },
            "stale_large": {
                "file_count": int(stale_stats["file_count"]),
                "total_bytes": stale_bytes,
            },
            "chaotic_folders": {
                "folder_count": len(chaotic_folders),
                "folders": chaotic_folders[:10],
            },
            "dev_caches": {
                "folder_count": int(dev_stats["folder_count"]),
                "total_bytes": dev_bytes,
            },
            "empty_folders": {
                "folder_count": int(empty_stats["folder_count"]),
            },
        }

        return {
            "scan": scan,
            "summary": {
                "active_files": active_files,
                "active_bytes": active_bytes,
                "total_folders": scan["total_folders"],
                "safety_zones": safety_zones,
            },
            "categories": categories,
            "category_taxonomy": get_categories_metadata(),
            "largest_files": largest_files,
            "root_folders": root_folders,
            "insights": insights,
        }


def get_folder_node(
    scan_id: int, folder_path: Optional[str] = None, db_path: Path = DB_PATH
) -> Dict[str, Any]:
    """Return folder details, breadcrumbs, child folders, and direct files for Treemap/Explorer."""
    with db_session(db_path) as conn:
        if not folder_path:
            roots = [
                dict(r)
                for r in conn.execute(
                    """
                    SELECT path, parent_path, name, total_bytes, own_bytes, file_count,
                           direct_file_count, folder_count, dominant_category,
                           category_mix_json, safety_zone
                    FROM folders
                    WHERE scan_id = ? AND parent_path IS NULL
                    ORDER BY total_bytes DESC
                    """,
                    (scan_id,),
                ).fetchall()
            ]
            for r in roots:
                r["category_mix"] = json.loads(r.pop("category_mix_json", "{}"))
            total_b = sum(r["total_bytes"] for r in roots)
            total_f = sum(r["file_count"] for r in roots)
            return {
                "current": {
                    "path": "",
                    "name": "All Scanned Locations",
                    "parent_path": None,
                    "total_bytes": total_b,
                    "own_bytes": 0,
                    "file_count": total_f,
                    "direct_file_count": 0,
                    "folder_count": len(roots),
                    "dominant_category": "other",
                    "safety_zone": "safe",
                },
                "breadcrumbs": [],
                "child_folders": roots,
                "direct_files": [],
            }

        norm = os.path.normpath(folder_path)
        if len(norm) == 2 and norm[1] == ":":
            norm += "\\"

        cur_row = conn.execute(
            """
            SELECT path, parent_path, name, total_bytes, own_bytes, file_count,
                   direct_file_count, folder_count, dominant_category,
                   category_mix_json, safety_zone
            FROM folders
            WHERE scan_id = ? AND path = ?
            """,
            (scan_id, norm),
        ).fetchone()
        if not cur_row:
            raise ValueError(f"Folder not found in scan: {norm}")

        current = dict(cur_row)
        current["category_mix"] = json.loads(current.pop("category_mix_json", "{}"))

        # Build breadcrumb chain walking parent_path up to root
        breadcrumbs = [{"name": current["name"], "path": current["path"]}]
        p = current["parent_path"]
        guard = 0
        while p and guard < 64:
            guard += 1
            prow = conn.execute(
                "SELECT path, parent_path, name FROM folders WHERE scan_id = ? AND path = ?",
                (scan_id, p),
            ).fetchone()
            if not prow:
                break
            breadcrumbs.append({"name": prow["name"], "path": prow["path"]})
            p = prow["parent_path"]
        breadcrumbs.reverse()

        children = [
            dict(r)
            for r in conn.execute(
                """
                SELECT path, parent_path, name, total_bytes, own_bytes, file_count,
                       direct_file_count, folder_count, dominant_category,
                       category_mix_json, safety_zone
                FROM folders
                WHERE scan_id = ? AND parent_path = ?
                ORDER BY total_bytes DESC
                LIMIT 200
                """,
                (scan_id, norm),
            ).fetchall()
        ]
        for c in children:
            c["category_mix"] = json.loads(c.pop("category_mix_json", "{}"))

        direct_files = [
            dict(r)
            for r in conn.execute(
                """
                SELECT id, path, parent_path, name, extension, category, subtype,
                       size_bytes, mtime, safety_zone
                FROM files
                WHERE scan_id = ? AND deleted = 0 AND parent_path = ?
                ORDER BY size_bytes DESC
                LIMIT 250
                """,
                (scan_id, norm),
            ).fetchall()
        ]

        return {
            "current": current,
            "breadcrumbs": breadcrumbs,
            "child_folders": children,
            "direct_files": direct_files,
        }


def query_files(
    scan_id: int,
    category: Optional[str] = None,
    extension: Optional[str] = None,
    safety_zone: Optional[str] = None,
    search: Optional[str] = None,
    min_bytes: int = 0,
    sort_by: str = "size_bytes",
    sort_dir: str = "desc",
    limit: int = 100,
    offset: int = 0,
    db_path: Path = DB_PATH,
) -> Dict[str, Any]:
    """Filtered, paginated file browser query."""
    allowed_sorts = {
        "size_bytes": "size_bytes",
        "name": "name",
        "mtime": "mtime",
        "category": "category",
    }
    col = allowed_sorts.get(sort_by, "size_bytes")
    direction = "ASC" if sort_dir.lower() == "asc" else "DESC"

    clauses = ["scan_id = ?", "deleted = 0"]
    params: List[Any] = [scan_id]

    if category and category != "all":
        clauses.append("category = ?")
        params.append(category)
    if extension:
        ext = extension.lower()
        if not ext.startswith("."):
            ext = "." + ext
        clauses.append("extension = ?")
        params.append(ext)
    if safety_zone and safety_zone != "all":
        clauses.append("safety_zone = ?")
        params.append(safety_zone)
    if min_bytes > 0:
        clauses.append("size_bytes >= ?")
        params.append(min_bytes)
    if search:
        clauses.append("(LOWER(name) LIKE ? OR LOWER(path) LIKE ?)")
        like = f"%{search.lower()}%"
        params.extend([like, like])

    where_sql = " AND ".join(clauses)

    with db_session(db_path) as conn:
        agg = conn.execute(
            f"SELECT COUNT(*) AS total_count, COALESCE(SUM(size_bytes), 0) AS total_bytes FROM files WHERE {where_sql}",
            params,
        ).fetchone()

        rows = conn.execute(
            f"""
            SELECT id, path, parent_path, name, extension, category, subtype,
                   size_bytes, mtime, safety_zone
            FROM files
            WHERE {where_sql}
            ORDER BY {col} {direction}
            LIMIT ? OFFSET ?
            """,
            [*params, limit, offset],
        ).fetchall()

        # Also return top extensions for this filter slice
        ext_rows = conn.execute(
            f"""
            SELECT extension, COUNT(*) AS cnt, COALESCE(SUM(size_bytes), 0) AS bytes
            FROM files
            WHERE {where_sql} AND extension != ''
            GROUP BY extension
            ORDER BY bytes DESC
            LIMIT 12
            """,
            params,
        ).fetchall()

        return {
            "total_count": int(agg["total_count"]),
            "total_bytes": int(agg["total_bytes"]),
            "items": [dict(r) for r in rows],
            "top_extensions": [dict(r) for r in ext_rows],
        }


def query_duplicates(
    scan_id: int,
    category: Optional[str] = None,
    search: Optional[str] = None,
    min_bytes: int = 0,
    limit: int = 60,
    offset: int = 0,
    db_path: Path = DB_PATH,
) -> Dict[str, Any]:
    """Return exact duplicate file groups with their member items."""
    clauses = ["scan_id = ?", "file_count > 1"]
    params: List[Any] = [scan_id]

    if category and category != "all":
        clauses.append("category = ?")
        params.append(category)
    if min_bytes > 0:
        clauses.append("file_size >= ?")
        params.append(min_bytes)
    if search:
        clauses.append("LOWER(sample_name) LIKE ?")
        params.append(f"%{search.lower()}%")

    where_sql = " AND ".join(clauses)

    with db_session(db_path) as conn:
        summary = conn.execute(
            f"""
            SELECT COUNT(*) AS group_count,
                   COALESCE(SUM(reclaimable_bytes), 0) AS reclaimable_bytes,
                   COALESCE(SUM(file_count - 1), 0) AS redundant_files
            FROM duplicate_groups
            WHERE {where_sql}
            """,
            params,
        ).fetchone()

        groups = [
            dict(r)
            for r in conn.execute(
                f"""
                SELECT id, sha256, file_size, file_count, reclaimable_bytes, category, sample_name
                FROM duplicate_groups
                WHERE {where_sql}
                ORDER BY reclaimable_bytes DESC
                LIMIT ? OFFSET ?
                """,
                [*params, limit, offset],
            ).fetchall()
        ]

        if groups:
            gids = [g["id"] for g in groups]
            placeholders = ",".join("?" for _ in gids)
            item_rows = conn.execute(
                f"""
                SELECT id, group_id, file_id, path, name, parent_path, mtime,
                       safety_zone, is_recommended_keep
                FROM duplicate_items
                WHERE group_id IN ({placeholders}) AND deleted = 0
                ORDER BY is_recommended_keep DESC, mtime ASC
                """,
                gids,
            ).fetchall()
            by_group: Dict[int, List[Dict[str, Any]]] = {gid: [] for gid in gids}
            for r in item_rows:
                by_group[r["group_id"]].append(dict(r))
            for g in groups:
                g["items"] = by_group.get(g["id"], [])

        return {
            "group_count": int(summary["group_count"]),
            "reclaimable_bytes": int(summary["reclaimable_bytes"]),
            "redundant_files": int(summary["redundant_files"]),
            "groups": groups,
        }


def get_space_saver_bucket(
    scan_id: int,
    bucket: str,
    limit: int = 120,
    offset: int = 0,
    db_path: Path = DB_PATH,
) -> Dict[str, Any]:
    """Return actionable items for a specific Space Saver bucket."""
    now = time.time()
    installer_cutoff = now - OLD_INSTALLER_AGE_DAYS * DAY_SECONDS
    stale_cutoff = now - STALE_LARGE_AGE_DAYS * DAY_SECONDS

    with db_session(db_path) as conn:
        if bucket == "old_installers":
            agg = conn.execute(
                """
                SELECT COUNT(*) AS cnt, COALESCE(SUM(size_bytes), 0) AS bytes
                FROM files
                WHERE scan_id = ? AND deleted = 0 AND safety_zone != 'protected'
                  AND category = 'installers' AND mtime <= ?
                """,
                (scan_id, installer_cutoff),
            ).fetchone()
            rows = conn.execute(
                """
                SELECT id, path, parent_path, name, extension, category, subtype,
                       size_bytes, mtime, safety_zone
                FROM files
                WHERE scan_id = ? AND deleted = 0 AND safety_zone != 'protected'
                  AND category = 'installers' AND mtime <= ?
                ORDER BY size_bytes DESC
                LIMIT ? OFFSET ?
                """,
                (scan_id, installer_cutoff, limit, offset),
            ).fetchall()
            return {
                "bucket": bucket,
                "kind": "files",
                "total_count": int(agg["cnt"]),
                "total_bytes": int(agg["bytes"]),
                "items": [dict(r) for r in rows],
            }

        if bucket == "temp_bloat":
            agg = conn.execute(
                """
                SELECT COUNT(*) AS cnt, COALESCE(SUM(size_bytes), 0) AS bytes
                FROM files
                WHERE scan_id = ? AND deleted = 0 AND safety_zone != 'protected'
                  AND category = 'temp'
                """,
                (scan_id,),
            ).fetchone()
            rows = conn.execute(
                """
                SELECT id, path, parent_path, name, extension, category, subtype,
                       size_bytes, mtime, safety_zone
                FROM files
                WHERE scan_id = ? AND deleted = 0 AND safety_zone != 'protected'
                  AND category = 'temp'
                ORDER BY size_bytes DESC
                LIMIT ? OFFSET ?
                """,
                (scan_id, limit, offset),
            ).fetchall()
            return {
                "bucket": bucket,
                "kind": "files",
                "total_count": int(agg["cnt"]),
                "total_bytes": int(agg["bytes"]),
                "items": [dict(r) for r in rows],
            }

        if bucket == "stale_large":
            agg = conn.execute(
                """
                SELECT COUNT(*) AS cnt, COALESCE(SUM(size_bytes), 0) AS bytes
                FROM files
                WHERE scan_id = ? AND deleted = 0 AND safety_zone = 'safe'
                  AND size_bytes >= ? AND mtime <= ?
                """,
                (scan_id, STALE_LARGE_MIN_BYTES, stale_cutoff),
            ).fetchone()
            rows = conn.execute(
                """
                SELECT id, path, parent_path, name, extension, category, subtype,
                       size_bytes, mtime, safety_zone
                FROM files
                WHERE scan_id = ? AND deleted = 0 AND safety_zone = 'safe'
                  AND size_bytes >= ? AND mtime <= ?
                ORDER BY size_bytes DESC
                LIMIT ? OFFSET ?
                """,
                (scan_id, STALE_LARGE_MIN_BYTES, stale_cutoff, limit, offset),
            ).fetchall()
            return {
                "bucket": bucket,
                "kind": "files",
                "total_count": int(agg["cnt"]),
                "total_bytes": int(agg["bytes"]),
                "items": [dict(r) for r in rows],
            }

        if bucket == "dev_caches":
            placeholders = ",".join("?" for _ in DEV_CACHE_DIR_NAMES)
            agg = conn.execute(
                f"""
                SELECT COUNT(*) AS cnt, COALESCE(SUM(total_bytes), 0) AS bytes
                FROM folders
                WHERE scan_id = ? AND safety_zone != 'protected'
                  AND LOWER(name) IN ({placeholders}) AND total_bytes > 0
                """,
                [scan_id, *DEV_CACHE_DIR_NAMES],
            ).fetchone()
            rows = conn.execute(
                f"""
                SELECT path, parent_path, name, total_bytes AS size_bytes, file_count, safety_zone
                FROM folders
                WHERE scan_id = ? AND safety_zone != 'protected'
                  AND LOWER(name) IN ({placeholders}) AND total_bytes > 0
                ORDER BY total_bytes DESC
                LIMIT ? OFFSET ?
                """,
                [scan_id, *DEV_CACHE_DIR_NAMES, limit, offset],
            ).fetchall()
            return {
                "bucket": bucket,
                "kind": "folders",
                "total_count": int(agg["cnt"]),
                "total_bytes": int(agg["bytes"]),
                "items": [dict(r) for r in rows],
            }

        if bucket == "empty_folders":
            agg = conn.execute(
                """
                SELECT COUNT(*) AS cnt
                FROM folders
                WHERE scan_id = ? AND safety_zone = 'safe'
                  AND file_count = 0 AND folder_count = 0 AND parent_path IS NOT NULL
                """,
                (scan_id,),
            ).fetchone()
            rows = conn.execute(
                """
                SELECT path, parent_path, name, 0 AS size_bytes, safety_zone
                FROM folders
                WHERE scan_id = ? AND safety_zone = 'safe'
                  AND file_count = 0 AND folder_count = 0 AND parent_path IS NOT NULL
                ORDER BY path ASC
                LIMIT ? OFFSET ?
                """,
                (scan_id, limit, offset),
            ).fetchall()
            return {
                "bucket": bucket,
                "kind": "folders",
                "total_count": int(agg["cnt"]),
                "total_bytes": 0,
                "items": [dict(r) for r in rows],
            }

        raise ValueError(f"Unknown space-saver bucket: {bucket}")
