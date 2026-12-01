"""SQLite persistence layer for scans, files, folders, duplicates, and undo logs."""
from __future__ import annotations

import json
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Dict, Generator, List, Optional

from backend.config import DB_PATH


def get_connection(db_path: Path = DB_PATH) -> sqlite3.Connection:
    """Open a configured SQLite connection with WAL mode and row factory."""
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(db_path), timeout=30.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode = WAL")
    conn.execute("PRAGMA synchronous = NORMAL")
    conn.execute("PRAGMA temp_store = MEMORY")
    conn.execute("PRAGMA cache_size = -64000")
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


@contextmanager
def db_session(db_path: Path = DB_PATH) -> Generator[sqlite3.Connection, None, None]:
    conn = get_connection(db_path)
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db(db_path: Path = DB_PATH) -> None:
    """Create all tables and indexes if they do not exist."""
    with db_session(db_path) as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS scans (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                roots_json TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'running',
                phase TEXT NOT NULL DEFAULT 'scanning',
                started_at REAL NOT NULL,
                finished_at REAL,
                total_files INTEGER NOT NULL DEFAULT 0,
                total_folders INTEGER NOT NULL DEFAULT 0,
                total_bytes INTEGER NOT NULL DEFAULT 0,
                duplicate_groups INTEGER NOT NULL DEFAULT 0,
                duplicate_reclaimable_bytes INTEGER NOT NULL DEFAULT 0,
                error_count INTEGER NOT NULL DEFAULT 0,
                error_message TEXT
            );

            CREATE TABLE IF NOT EXISTS files (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                scan_id INTEGER NOT NULL,
                path TEXT NOT NULL,
                parent_path TEXT NOT NULL,
                name TEXT NOT NULL,
                extension TEXT NOT NULL,
                category TEXT NOT NULL,
                subtype TEXT NOT NULL,
                size_bytes INTEGER NOT NULL,
                mtime REAL NOT NULL,
                safety_zone TEXT NOT NULL,
                sha256 TEXT,
                deleted INTEGER NOT NULL DEFAULT 0,
                FOREIGN KEY (scan_id) REFERENCES scans(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS folders (
                scan_id INTEGER NOT NULL,
                path TEXT NOT NULL,
                parent_path TEXT,
                name TEXT NOT NULL,
                total_bytes INTEGER NOT NULL DEFAULT 0,
                own_bytes INTEGER NOT NULL DEFAULT 0,
                file_count INTEGER NOT NULL DEFAULT 0,
                direct_file_count INTEGER NOT NULL DEFAULT 0,
                folder_count INTEGER NOT NULL DEFAULT 0,
                dominant_category TEXT NOT NULL DEFAULT 'other',
                category_mix_json TEXT NOT NULL DEFAULT '{}',
                safety_zone TEXT NOT NULL DEFAULT 'safe',
                PRIMARY KEY (scan_id, path),
                FOREIGN KEY (scan_id) REFERENCES scans(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS duplicate_groups (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                scan_id INTEGER NOT NULL,
                sha256 TEXT NOT NULL,
                file_size INTEGER NOT NULL,
                file_count INTEGER NOT NULL,
                reclaimable_bytes INTEGER NOT NULL,
                category TEXT NOT NULL,
                sample_name TEXT NOT NULL,
                FOREIGN KEY (scan_id) REFERENCES scans(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS duplicate_items (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                group_id INTEGER NOT NULL,
                scan_id INTEGER NOT NULL,
                file_id INTEGER NOT NULL,
                path TEXT NOT NULL,
                name TEXT NOT NULL,
                parent_path TEXT NOT NULL,
                mtime REAL NOT NULL,
                safety_zone TEXT NOT NULL,
                is_recommended_keep INTEGER NOT NULL DEFAULT 0,
                deleted INTEGER NOT NULL DEFAULT 0,
                FOREIGN KEY (group_id) REFERENCES duplicate_groups(id) ON DELETE CASCADE,
                FOREIGN KEY (scan_id) REFERENCES scans(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS action_batches (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                action_type TEXT NOT NULL,
                description TEXT NOT NULL,
                created_at REAL NOT NULL,
                item_count INTEGER NOT NULL DEFAULT 0,
                total_bytes INTEGER NOT NULL DEFAULT 0,
                status TEXT NOT NULL DEFAULT 'completed',
                undone_at REAL,
                created_dirs_json TEXT NOT NULL DEFAULT '[]'
            );

            CREATE TABLE IF NOT EXISTS action_items (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                batch_id INTEGER NOT NULL,
                source_path TEXT NOT NULL,
                dest_path TEXT,
                size_bytes INTEGER NOT NULL DEFAULT 0,
                status TEXT NOT NULL DEFAULT 'done',
                error TEXT,
                FOREIGN KEY (batch_id) REFERENCES action_batches(id) ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS idx_files_scan_size
                ON files(scan_id, deleted, size_bytes DESC);
            CREATE INDEX IF NOT EXISTS idx_files_scan_cat
                ON files(scan_id, deleted, category, size_bytes DESC);
            CREATE INDEX IF NOT EXISTS idx_files_scan_parent
                ON files(scan_id, deleted, parent_path);
            CREATE INDEX IF NOT EXISTS idx_files_scan_path
                ON files(scan_id, path);
            CREATE INDEX IF NOT EXISTS idx_folders_scan_parent
                ON folders(scan_id, parent_path, total_bytes DESC);
            CREATE INDEX IF NOT EXISTS idx_dup_groups_scan
                ON duplicate_groups(scan_id, reclaimable_bytes DESC);
            CREATE INDEX IF NOT EXISTS idx_dup_items_group
                ON duplicate_items(group_id, deleted);
            CREATE INDEX IF NOT EXISTS idx_action_items_batch
                ON action_items(batch_id);
            """
        )


def list_scans(db_path: Path = DB_PATH) -> List[Dict[str, Any]]:
    with db_session(db_path) as conn:
        rows = conn.execute(
            "SELECT * FROM scans ORDER BY id DESC LIMIT 25"
        ).fetchall()
        result = []
        for r in rows:
            d = dict(r)
            d["roots"] = json.loads(d.pop("roots_json", "[]"))
            result.append(d)
        return result


def get_scan(scan_id: int, db_path: Path = DB_PATH) -> Optional[Dict[str, Any]]:
    with db_session(db_path) as conn:
        row = conn.execute("SELECT * FROM scans WHERE id = ?", (scan_id,)).fetchone()
        if not row:
            return None
        d = dict(row)
        d["roots"] = json.loads(d.pop("roots_json", "[]"))
        return d


def delete_scan(scan_id: int, db_path: Path = DB_PATH) -> bool:
    with db_session(db_path) as conn:
        cur = conn.execute("DELETE FROM scans WHERE id = ?", (scan_id,))
        return cur.rowcount > 0


def mark_paths_deleted_in_scans(paths: List[str], db_path: Path = DB_PATH) -> None:
    """Soft-mark deleted files across saved scans so UI reflects freed space immediately."""
    if not paths:
        return
    with db_session(db_path) as conn:
        for chunk_start in range(0, len(paths), 400):
            chunk = paths[chunk_start : chunk_start + 400]
            placeholders = ",".join("?" for _ in chunk)
            conn.execute(
                f"UPDATE files SET deleted = 1 WHERE path IN ({placeholders})",
                chunk,
            )
            conn.execute(
                f"UPDATE duplicate_items SET deleted = 1 WHERE path IN ({placeholders})",
                chunk,
            )
        # Recompute active duplicate group counts / reclaimable bytes
        conn.execute(
            """
            UPDATE duplicate_groups
            SET file_count = (
                    SELECT COUNT(*) FROM duplicate_items di
                    WHERE di.group_id = duplicate_groups.id AND di.deleted = 0
                ),
                reclaimable_bytes = MAX(
                    0,
                    (
                        (SELECT COUNT(*) FROM duplicate_items di
                         WHERE di.group_id = duplicate_groups.id AND di.deleted = 0) - 1
                    ) * file_size
                )
            """
        )


def update_moved_path_in_scans(old_path: str, new_path: str, db_path: Path = DB_PATH) -> None:
    """Update moved file paths in saved scans so browsing stays accurate."""
    import os

    new_parent = os.path.dirname(new_path)
    new_name = os.path.basename(new_path)
    with db_session(db_path) as conn:
        conn.execute(
            "UPDATE files SET path = ?, parent_path = ?, name = ? WHERE path = ?",
            (new_path, new_parent, new_name, old_path),
        )
        conn.execute(
            "UPDATE duplicate_items SET path = ?, parent_path = ?, name = ? WHERE path = ?",
            (new_path, new_parent, new_name, old_path),
        )
