"""High-speed multi-threaded Windows PC scanner and 3-stage duplicate detector."""
from __future__ import annotations

import hashlib
import json
import os
import queue
import re
import threading
import time
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from backend.categories import categorize_file
from backend.config import DB_PATH, DEFAULT_DUP_MIN_BYTES, HASH_CHUNK_SIZE, PARTIAL_HASH_BYTES
from backend.database import get_connection
from backend.safety import classify_safety_zone, is_windows_reparse_point

COPY_NAME_PATTERN = re.compile(
    r"(\(\d+\)| - copy| copy\b|_copy\b|\bduplicate\b)", re.IGNORECASE
)


def deduplicate_roots(roots: List[str]) -> List[str]:
    """Normalize and remove nested duplicate roots so nothing is double-counted."""
    normalized: List[str] = []
    for r in roots:
        p = os.path.normpath(r.strip())
        if len(p) == 2 and p[1] == ":":
            p = p + "\\"
        if os.path.exists(p) and os.path.isdir(p):
            normalized.append(p)

    # Sort shortest first so parent comes before child
    normalized.sort(key=lambda s: len(s))
    result: List[str] = []
    for candidate in normalized:
        cand_low = candidate.lower().rstrip("\\") + "\\"
        if any(
            cand_low == existing.lower().rstrip("\\") + "\\"
            or cand_low.startswith(existing.lower().rstrip("\\") + "\\")
            for existing in result
        ):
            continue
        result.append(candidate)
    return result


def compute_partial_hash(path: str, size_bytes: int) -> Optional[str]:
    """Read first 16 KB + last 16 KB and hash with BLAKE2b for fast filtering."""
    try:
        h = hashlib.blake2b(digest_size=16)
        with open(path, "rb") as f:
            head = f.read(PARTIAL_HASH_BYTES)
            h.update(head)
            if size_bytes > PARTIAL_HASH_BYTES:
                seek_pos = max(PARTIAL_HASH_BYTES, size_bytes - PARTIAL_HASH_BYTES)
                f.seek(seek_pos)
                tail = f.read(PARTIAL_HASH_BYTES)
                h.update(tail)
        return h.hexdigest()
    except OSError:
        return None


def compute_full_sha256(path: str, cancel_event: threading.Event) -> Optional[str]:
    """Stream full file through SHA-256."""
    try:
        h = hashlib.sha256()
        with open(path, "rb") as f:
            while not cancel_event.is_set():
                chunk = f.read(HASH_CHUNK_SIZE)
                if not chunk:
                    break
                h.update(chunk)
        if cancel_event.is_set():
            return None
        return h.hexdigest()
    except OSError:
        return None


def score_keep_original(path: str, mtime: float, safety_zone: str) -> Tuple[int, float, int]:
    """Higher score = better candidate to KEEP as the original file.

    Prefers:
    1. Protected or organized user folders (Documents, Pictures, Videos, Music)
    2. Not in Downloads/Desktop/Temp
    3. Filename without "(1)", "Copy", etc.
    4. Shorter cleaner path, then older modification time.
    """
    low = path.lower()
    name = os.path.basename(path)
    score = 0

    if safety_zone == "protected":
        score += 100
    elif safety_zone == "safe":
        score += 10

    if any(k in low for k in ("\\documents\\", "\\pictures\\", "\\videos\\", "\\music\\")):
        score += 25
    if any(k in low for k in ("\\downloads\\", "\\desktop\\", "\\temp\\", "\\tmp\\")):
        score -= 20
    if COPY_NAME_PATTERN.search(name):
        score -= 30

    # Return tuple where larger is better: (score, -mtime so older wins, -len(path))
    return (score, -mtime, -len(path))


class ScanManager:
    """Manages active scan execution, live progress reporting, and cancellation."""

    def __init__(self, db_path: Path = DB_PATH) -> None:
        self.db_path = db_path
        self._lock = threading.Lock()
        self._cancel_event = threading.Event()
        self._thread: Optional[threading.Thread] = None
        self._state: Dict[str, Any] = {
            "active": False,
            "scan_id": None,
            "name": "",
            "roots": [],
            "status": "idle",
            "phase": "idle",
            "files_scanned": 0,
            "folders_scanned": 0,
            "bytes_scanned": 0,
            "error_count": 0,
            "current_path": "",
            "started_at": None,
            "elapsed_seconds": 0.0,
            "files_per_sec": 0,
            "dup_progress": 0,
            "dup_total": 0,
            "dup_groups_found": 0,
            "dup_reclaimable_bytes": 0,
            "message": "",
        }

    def get_status(self) -> Dict[str, Any]:
        with self._lock:
            st = dict(self._state)
        if st["active"] and st["started_at"]:
            elapsed = max(0.1, time.time() - st["started_at"])
            st["elapsed_seconds"] = round(elapsed, 1)
            st["files_per_sec"] = int(st["files_scanned"] / elapsed)
        return st

    def is_running(self) -> bool:
        with self._lock:
            return bool(self._state["active"])

    def cancel(self) -> bool:
        with self._lock:
            if not self._state["active"]:
                return False
            self._cancel_event.set()
            self._state["message"] = "Cancelling scan..."
            return True

    def start_scan(
        self,
        roots: List[str],
        name: str = "PC Scan",
        detect_duplicates: bool = True,
        dup_min_bytes: int = DEFAULT_DUP_MIN_BYTES,
    ) -> Dict[str, Any]:
        clean_roots = deduplicate_roots(roots)
        if not clean_roots:
            raise ValueError("No valid accessible folders or drives were provided.")

        with self._lock:
            if self._state["active"]:
                raise RuntimeError("A scan is already running.")

            now = time.time()
            conn = get_connection(self.db_path)
            try:
                cur = conn.execute(
                    """
                    INSERT INTO scans (name, roots_json, status, phase, started_at)
                    VALUES (?, ?, 'running', 'scanning', ?)
                    """,
                    (name, json.dumps(clean_roots), now),
                )
                scan_id = int(cur.lastrowid)
                conn.commit()
            finally:
                conn.close()

            self._cancel_event.clear()
            self._state = {
                "active": True,
                "scan_id": scan_id,
                "name": name,
                "roots": clean_roots,
                "status": "running",
                "phase": "scanning",
                "files_scanned": 0,
                "folders_scanned": 0,
                "bytes_scanned": 0,
                "error_count": 0,
                "current_path": clean_roots[0],
                "started_at": now,
                "elapsed_seconds": 0.0,
                "files_per_sec": 0,
                "dup_progress": 0,
                "dup_total": 0,
                "dup_groups_found": 0,
                "dup_reclaimable_bytes": 0,
                "message": "Scanning drives and folders...",
            }

            self._thread = threading.Thread(
                target=self._run_scan_worker,
                args=(scan_id, clean_roots, detect_duplicates, dup_min_bytes),
                daemon=True,
                name=f"ag-clean-scan-{scan_id}",
            )
            self._thread.start()
            return dict(self._state)

    def _update_state(self, **kwargs: Any) -> None:
        with self._lock:
            self._state.update(kwargs)

    def _run_scan_worker(
        self,
        scan_id: int,
        roots: List[str],
        detect_duplicates: bool,
        dup_min_bytes: int,
    ) -> None:
        conn = get_connection(self.db_path)
        try:
            # --- PHASE 1: Multi-threaded filesystem walk ---
            root_set = {os.path.normpath(r) for r in roots}
            dir_queue: queue.Queue[str] = queue.Queue()
            for r in roots:
                dir_queue.put(os.path.normpath(r))

            # Thread-safe accumulators
            batch_lock = threading.Lock()
            pending_file_rows: List[Tuple[Any, ...]] = []
            # folder_direct[path] = [own_bytes, direct_files, direct_folders, cat_bytes_dict, parent_path, name, safety_zone]
            folder_direct: Dict[str, List[Any]] = {}
            counters = {"files": 0, "folders": 0, "bytes": 0, "errors": 0}
            active_workers_lock = threading.Lock()
            active_tasks = len(roots)
            all_done = threading.Event()

            # Pre-seed roots in folder_direct
            for r in roots:
                rn = os.path.normpath(r)
                zone, _ = classify_safety_zone(rn)
                folder_direct[rn] = [
                    0,
                    0,
                    0,
                    defaultdict(int),
                    None,
                    os.path.basename(rn.rstrip("\\")) or rn,
                    zone,
                ]

            def flush_rows_locked() -> None:
                if not pending_file_rows:
                    return
                rows_to_write = pending_file_rows[:]
                pending_file_rows.clear()
                conn.executemany(
                    """
                    INSERT INTO files (
                        scan_id, path, parent_path, name, extension,
                        category, subtype, size_bytes, mtime, safety_zone
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    rows_to_write,
                )
                conn.commit()

            def scan_dir_worker() -> None:
                nonlocal active_tasks
                while not self._cancel_event.is_set():
                    try:
                        current_dir = dir_queue.get(timeout=0.05)
                    except queue.Empty:
                        if all_done.is_set():
                            return
                        continue

                    local_files: List[Tuple[Any, ...]] = []
                    own_bytes = 0
                    direct_files = 0
                    direct_folders = 0
                    cat_bytes: Dict[str, int] = defaultdict(int)
                    local_errors = 0
                    subdirs: List[Tuple[str, str, str]] = []

                    try:
                        with os.scandir(current_dir) as it:
                            for entry in it:
                                if self._cancel_event.is_set():
                                    break
                                try:
                                    if is_windows_reparse_point(entry):
                                        continue
                                    entry_path = os.path.normpath(entry.path)
                                    if entry.is_dir(follow_symlinks=False):
                                        direct_folders += 1
                                        d_zone, _ = classify_safety_zone(entry_path)
                                        subdirs.append((entry_path, entry.name, d_zone))
                                    elif entry.is_file(follow_symlinks=False):
                                        st = entry.stat(follow_symlinks=False)
                                        size = int(st.st_size)
                                        mtime = float(st.st_mtime)
                                        ext = os.path.splitext(entry.name)[1].lower()
                                        f_zone, _ = classify_safety_zone(entry_path)
                                        cat, subtype = categorize_file(
                                            entry_path, ext, size, f_zone
                                        )
                                        own_bytes += size
                                        direct_files += 1
                                        cat_bytes[cat] += size
                                        local_files.append(
                                            (
                                                scan_id,
                                                entry_path,
                                                current_dir,
                                                entry.name,
                                                ext,
                                                cat,
                                                subtype,
                                                size,
                                                mtime,
                                                f_zone,
                                            )
                                        )
                                except OSError:
                                    local_errors += 1
                    except OSError:
                        local_errors += 1

                    # Register subdirs and push to queue
                    if subdirs and not self._cancel_event.is_set():
                        with active_workers_lock:
                            active_tasks += len(subdirs)
                        with batch_lock:
                            for sp, sname, szone in subdirs:
                                folder_direct[sp] = [
                                    0,
                                    0,
                                    0,
                                    defaultdict(int),
                                    current_dir,
                                    sname,
                                    szone,
                                ]
                        for sp, _, _ in subdirs:
                            dir_queue.put(sp)

                    # Commit stats for current_dir
                    with batch_lock:
                        f_entry = folder_direct.get(current_dir)
                        if f_entry is not None:
                            f_entry[0] = own_bytes
                            f_entry[1] = direct_files
                            f_entry[2] = direct_folders
                            f_entry[3] = cat_bytes

                        counters["files"] += direct_files
                        counters["folders"] += 1
                        counters["bytes"] += own_bytes
                        counters["errors"] += local_errors

                        if local_files:
                            pending_file_rows.extend(local_files)
                        if len(pending_file_rows) >= 5000:
                            flush_rows_locked()

                        if counters["folders"] % 40 == 0:
                            self._update_state(
                                files_scanned=counters["files"],
                                folders_scanned=counters["folders"],
                                bytes_scanned=counters["bytes"],
                                error_count=counters["errors"],
                                current_path=current_dir,
                            )

                    dir_queue.task_done()
                    with active_workers_lock:
                        active_tasks -= 1
                        if active_tasks <= 0:
                            all_done.set()

            num_workers = min(8, max(4, (os.cpu_count() or 4)))
            with ThreadPoolExecutor(max_workers=num_workers) as pool:
                futures = [pool.submit(scan_dir_worker) for _ in range(num_workers)]
                for f in futures:
                    f.result()

            with batch_lock:
                flush_rows_locked()

            self._update_state(
                files_scanned=counters["files"],
                folders_scanned=counters["folders"],
                bytes_scanned=counters["bytes"],
                error_count=counters["errors"],
            )

            if self._cancel_event.is_set():
                self._finalize_cancelled(conn, scan_id, counters)
                return

            # --- PHASE 2: Bottom-up Folder Aggregation ---
            self._update_state(
                phase="aggregating",
                message="Building folder hierarchy & treemap index...",
            )
            conn.execute(
                "UPDATE scans SET phase = 'aggregating' WHERE id = ?", (scan_id,)
            )
            conn.commit()

            # Roll up totals from deepest folders to roots
            sorted_paths = sorted(
                folder_direct.keys(),
                key=lambda p: p.count(os.sep),
                reverse=True,
            )

            # Totals: path -> [total_bytes, total_files, total_cat_dict]
            folder_totals: Dict[str, List[Any]] = {}
            for p in sorted_paths:
                own_b, d_files, d_folders, own_cats, parent_p, fname, fzone = folder_direct[p]
                tot = folder_totals.get(p)
                if tot is None:
                    total_b = own_b
                    total_f = d_files
                    total_cats = dict(own_cats)
                else:
                    total_b = tot[0] + own_b
                    total_f = tot[1] + d_files
                    total_cats = tot[2]
                    for ck, cv in own_cats.items():
                        total_cats[ck] = total_cats.get(ck, 0) + cv
                folder_totals[p] = [total_b, total_f, total_cats]

                # Propagate up to parent if parent is within this scan
                if parent_p is not None and parent_p in folder_direct:
                    ptot = folder_totals.get(parent_p)
                    if ptot is None:
                        folder_totals[parent_p] = [total_b, total_f, dict(total_cats)]
                    else:
                        ptot[0] += total_b
                        ptot[1] += total_f
                        pcats = ptot[2]
                        for ck, cv in total_cats.items():
                            pcats[ck] = pcats.get(ck, 0) + cv

            # Write folders table in chunks
            folder_rows: List[Tuple[Any, ...]] = []
            for p, fmeta in folder_direct.items():
                own_b, d_files, d_folders, _, parent_p, fname, fzone = fmeta
                total_b, total_f, total_cats = folder_totals[p]
                dominant = (
                    max(total_cats.items(), key=lambda kv: kv[1])[0]
                    if total_cats
                    else "other"
                )
                folder_rows.append(
                    (
                        scan_id,
                        p,
                        parent_p if p not in root_set else None,
                        fname,
                        total_b,
                        own_b,
                        total_f,
                        d_files,
                        d_folders,
                        dominant,
                        json.dumps(total_cats),
                        fzone,
                    )
                )
                if len(folder_rows) >= 5000:
                    conn.executemany(
                        """
                        INSERT OR REPLACE INTO folders (
                            scan_id, path, parent_path, name,
                            total_bytes, own_bytes, file_count,
                            direct_file_count, folder_count,
                            dominant_category, category_mix_json, safety_zone
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        folder_rows,
                    )
                    conn.commit()
                    folder_rows.clear()

            if folder_rows:
                conn.executemany(
                    """
                    INSERT OR REPLACE INTO folders (
                        scan_id, path, parent_path, name,
                        total_bytes, own_bytes, file_count,
                        direct_file_count, folder_count,
                        dominant_category, category_mix_json, safety_zone
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    folder_rows,
                )
                conn.commit()

            # Free large in-memory dicts before duplicate hashing
            folder_direct.clear()
            folder_totals.clear()

            if self._cancel_event.is_set():
                self._finalize_cancelled(conn, scan_id, counters)
                return

            # --- PHASE 3: 3-Stage Exact Duplicate Detection ---
            dup_groups_count = 0
            dup_reclaimable = 0
            if detect_duplicates:
                dup_groups_count, dup_reclaimable = self._detect_duplicates(
                    conn, scan_id, dup_min_bytes
                )

            if self._cancel_event.is_set():
                self._finalize_cancelled(conn, scan_id, counters)
                return

            # --- PHASE 4: Finalize Scan ---
            finished_at = time.time()
            conn.execute(
                """
                UPDATE scans
                SET status = 'completed',
                    phase = 'completed',
                    finished_at = ?,
                    total_files = ?,
                    total_folders = ?,
                    total_bytes = ?,
                    duplicate_groups = ?,
                    duplicate_reclaimable_bytes = ?,
                    error_count = ?
                WHERE id = ?
                """,
                (
                    finished_at,
                    counters["files"],
                    counters["folders"],
                    counters["bytes"],
                    dup_groups_count,
                    dup_reclaimable,
                    counters["errors"],
                    scan_id,
                ),
            )
            conn.commit()

            self._update_state(
                active=False,
                status="completed",
                phase="completed",
                dup_groups_found=dup_groups_count,
                dup_reclaimable_bytes=dup_reclaimable,
                message="Scan complete!",
            )

        except Exception as exc:
            conn.execute(
                """
                UPDATE scans
                SET status = 'failed', phase = 'failed', finished_at = ?, error_message = ?
                WHERE id = ?
                """,
                (time.time(), str(exc), scan_id),
            )
            conn.commit()
            self._update_state(
                active=False,
                status="failed",
                phase="failed",
                message=f"Scan failed: {exc}",
            )
        finally:
            conn.close()

    def _finalize_cancelled(
        self, conn: Any, scan_id: int, counters: Dict[str, int]
    ) -> None:
        conn.execute(
            """
            UPDATE scans
            SET status = 'cancelled',
                phase = 'cancelled',
                finished_at = ?,
                total_files = ?,
                total_folders = ?,
                total_bytes = ?,
                error_count = ?
            WHERE id = ?
            """,
            (
                time.time(),
                counters["files"],
                counters["folders"],
                counters["bytes"],
                counters["errors"],
                scan_id,
            ),
        )
        conn.commit()
        self._update_state(
            active=False,
            status="cancelled",
            phase="cancelled",
            message="Scan cancelled by user.",
        )

    def _detect_duplicates(
        self, conn: Any, scan_id: int, min_bytes: int
    ) -> Tuple[int, int]:
        """3-Stage Duplicate Detection: Size -> Partial Hash -> Full SHA-256."""
        self._update_state(
            phase="hashing_duplicates",
            message="Finding exact duplicate files (size grouping)...",
        )
        conn.execute(
            "UPDATE scans SET phase = 'hashing_duplicates' WHERE id = ?", (scan_id,)
        )
        conn.commit()

        # Stage 1: Same size_bytes in non-protected user/caution space
        candidate_sizes = conn.execute(
            """
            SELECT size_bytes, COUNT(*) as cnt
            FROM files
            WHERE scan_id = ?
              AND deleted = 0
              AND safety_zone != 'protected'
              AND size_bytes >= ?
            GROUP BY size_bytes
            HAVING cnt > 1
            ORDER BY (cnt - 1) * size_bytes DESC
            """,
            (scan_id, min_bytes),
        ).fetchall()

        if not candidate_sizes:
            return (0, 0)

        size_list = [r["size_bytes"] for r in candidate_sizes]
        candidates: List[Dict[str, Any]] = []
        for i in range(0, len(size_list), 500):
            chunk = size_list[i : i + 500]
            placeholders = ",".join("?" for _ in chunk)
            rows = conn.execute(
                f"""
                SELECT id, path, name, parent_path, category, size_bytes, mtime, safety_zone
                FROM files
                WHERE scan_id = ?
                  AND deleted = 0
                  AND safety_zone != 'protected'
                  AND size_bytes IN ({placeholders})
                """,
                [scan_id, *chunk],
            ).fetchall()
            candidates.extend(dict(r) for r in rows)

        total_candidates = len(candidates)
        self._update_state(
            dup_total=total_candidates,
            dup_progress=0,
            message=f"Fingerprinting {total_candidates:,} same-size files...",
        )

        # Stage 2: Partial hash (first 16 KB + last 16 KB)
        partial_groups: Dict[Tuple[int, str], List[Dict[str, Any]]] = defaultdict(list)
        for idx, item in enumerate(candidates):
            if self._cancel_event.is_set():
                return (0, 0)
            phash = compute_partial_hash(item["path"], item["size_bytes"])
            if phash:
                partial_groups[(item["size_bytes"], phash)].append(item)
            if idx % 250 == 0:
                self._update_state(dup_progress=idx, current_path=item["path"])

        full_candidates: List[Dict[str, Any]] = []
        for grp in partial_groups.values():
            if len(grp) > 1:
                full_candidates.extend(grp)

        if not full_candidates:
            return (0, 0)

        # Stage 3: Full SHA-256 verification
        self._update_state(
            dup_total=len(full_candidates),
            dup_progress=0,
            message=f"Verifying {len(full_candidates):,} duplicate candidates with SHA-256...",
        )
        full_groups: Dict[Tuple[int, str], List[Dict[str, Any]]] = defaultdict(list)
        sha_updates: List[Tuple[str, int]] = []
        for idx, item in enumerate(full_candidates):
            if self._cancel_event.is_set():
                return (0, 0)
            digest = compute_full_sha256(item["path"], self._cancel_event)
            if digest:
                full_groups[(item["size_bytes"], digest)].append(item)
                sha_updates.append((digest, item["id"]))
            if idx % 50 == 0:
                self._update_state(dup_progress=idx, current_path=item["path"])

        if sha_updates:
            conn.executemany("UPDATE files SET sha256 = ? WHERE id = ?", sha_updates)

        groups_found = 0
        total_reclaimable = 0

        for (file_size, sha256), items in full_groups.items():
            if len(items) < 2:
                continue
            # Pick best original to keep
            items.sort(
                key=lambda it: score_keep_original(
                    it["path"], it["mtime"], it["safety_zone"]
                ),
                reverse=True,
            )
            reclaimable = (len(items) - 1) * file_size
            groups_found += 1
            total_reclaimable += reclaimable

            cur = conn.execute(
                """
                INSERT INTO duplicate_groups (
                    scan_id, sha256, file_size, file_count,
                    reclaimable_bytes, category, sample_name
                ) VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    scan_id,
                    sha256,
                    file_size,
                    len(items),
                    reclaimable,
                    items[0]["category"],
                    items[0]["name"],
                ),
            )
            group_id = int(cur.lastrowid)

            item_rows = [
                (
                    group_id,
                    scan_id,
                    it["id"],
                    it["path"],
                    it["name"],
                    it["parent_path"],
                    it["mtime"],
                    it["safety_zone"],
                    1 if i == 0 else 0,
                )
                for i, it in enumerate(items)
            ]
            conn.executemany(
                """
                INSERT INTO duplicate_items (
                    group_id, scan_id, file_id, path, name,
                    parent_path, mtime, safety_zone, is_recommended_keep
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                item_rows,
            )

        conn.commit()
        self._update_state(
            dup_groups_found=groups_found,
            dup_reclaimable_bytes=total_reclaimable,
        )
        return (groups_found, total_reclaimable)


# Singleton manager used by FastAPI
scan_manager = ScanManager()
