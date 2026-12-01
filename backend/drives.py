"""Windows drive enumeration, disk space stats, and standard user folders."""
from __future__ import annotations

import ctypes
import os
import shutil
from pathlib import Path
from typing import Any, Dict, List

DRIVE_TYPES = {
    0: "Unknown",
    1: "No Root",
    2: "Removable",
    3: "Local Disk",
    4: "Network",
    5: "CD-ROM",
    6: "RAM Disk",
}


def list_drives() -> List[Dict[str, Any]]:
    """Enumerate all accessible Windows drives with total/used/free space."""
    drives: List[Dict[str, Any]] = []
    if os.name == "nt":
        kernel32 = ctypes.windll.kernel32
        bitmask = kernel32.GetLogicalDrives()
        for i in range(26):
            if not (bitmask & (1 << i)):
                continue
            letter = chr(65 + i)
            root = f"{letter}:\\"
            dtype = kernel32.GetDriveTypeW(root)
            # Skip CD-ROM / non-mounted if unreadable
            if dtype in (0, 1, 5):
                continue
            try:
                usage = shutil.disk_usage(root)
            except OSError:
                continue

            vol_buf = ctypes.create_unicode_buffer(261)
            fs_buf = ctypes.create_unicode_buffer(261)
            label = ""
            fs_name = ""
            try:
                ok = kernel32.GetVolumeInformationW(
                    root, vol_buf, 261, None, None, None, fs_buf, 261
                )
                if ok:
                    label = vol_buf.value or ""
                    fs_name = fs_buf.value or ""
            except Exception:
                pass

            used_pct = round((usage.used / usage.total) * 100, 1) if usage.total > 0 else 0.0
            drives.append(
                {
                    "letter": letter,
                    "path": root,
                    "label": label or DRIVE_TYPES.get(dtype, "Local Disk"),
                    "drive_type": DRIVE_TYPES.get(dtype, "Local Disk"),
                    "filesystem": fs_name,
                    "total_bytes": usage.total,
                    "used_bytes": usage.used,
                    "free_bytes": usage.free,
                    "used_percent": used_pct,
                    "is_system_drive": letter.upper() == os.environ.get("SystemDrive", "C:")[0].upper(),
                }
            )
    else:
        usage = shutil.disk_usage("/")
        drives.append(
            {
                "letter": "/",
                "path": "/",
                "label": "Root",
                "drive_type": "Local Disk",
                "filesystem": "",
                "total_bytes": usage.total,
                "used_bytes": usage.used,
                "free_bytes": usage.free,
                "used_percent": round((usage.used / usage.total) * 100, 1) if usage.total else 0.0,
                "is_system_drive": True,
            }
        )
    return drives


def list_user_folders() -> List[Dict[str, Any]]:
    """Return common Windows user folders for quick scan / organize presets."""
    home = Path.home()
    candidates = [
        ("Downloads", home / "Downloads", "downloads"),
        ("Desktop", home / "Desktop", "desktop"),
        ("Documents", home / "Documents", "documents"),
        ("Pictures", home / "Pictures", "pictures"),
        ("Videos", home / "Videos", "videos"),
        ("Music", home / "Music", "music"),
    ]

    # Check OneDrive Desktop/Documents if present
    onedrive = os.environ.get("OneDrive")
    if onedrive:
        od_path = Path(onedrive)
        if od_path.exists():
            candidates.append(("OneDrive", od_path, "cloud"))

    result: List[Dict[str, Any]] = []
    seen = set()
    for name, p, icon in candidates:
        norm = os.path.normpath(str(p))
        if norm.lower() in seen or not p.exists() or not p.is_dir():
            continue
        seen.add(norm.lower())
        result.append({"name": name, "path": norm, "icon": icon})
    return result


def browse_directory(path: str | None = None) -> Dict[str, Any]:
    """List subdirectories of a given path for the UI folder picker."""
    if not path:
        drives = list_drives()
        return {
            "current": "",
            "parent": None,
            "entries": [
                {
                    "name": f"{d['label']} ({d['letter']}:)",
                    "path": d["path"],
                    "is_drive": True,
                }
                for d in drives
            ],
        }

    norm = os.path.normpath(path)
    p = Path(norm)
    if not p.exists() or not p.is_dir():
        return {"current": norm, "parent": None, "entries": [], "error": "Folder does not exist"}

    parent = str(p.parent) if str(p.parent) != norm else ""
    entries = []
    try:
        with os.scandir(norm) as it:
            for entry in it:
                try:
                    if entry.is_dir(follow_symlinks=False):
                        entries.append(
                            {
                                "name": entry.name,
                                "path": os.path.normpath(entry.path),
                                "is_drive": False,
                            }
                        )
                except OSError:
                    continue
    except OSError as exc:
        return {"current": norm, "parent": parent, "entries": [], "error": str(exc)}

    entries.sort(key=lambda e: e["name"].lower())
    return {"current": norm, "parent": parent, "entries": entries}
