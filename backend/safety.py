"""Windows path safety classification and protection guardrails.

System and application folders are always scanned so the user sees accurate disk
usage, but every move, organize, or delete action is strictly blocked for
protected paths at the backend level.
"""
from __future__ import annotations

import os
import sys
from pathlib import Path
from typing import Tuple

# Root-level Windows system/application folders (case-insensitive)
PROTECTED_ROOT_DIRS = {
    "windows",
    "program files",
    "program files (x86)",
    "programdata",
    "$recycle.bin",
    "system volume information",
    "recovery",
    "perflogs",
    "boot",
    "msocache",
    "config.msi",
    "documents and settings",
    "windows.old",
    "intel",
    "amd",
    "nvidia",
    "$windows.~bt",
    "$windows.~ws",
    "oneDriveTemp".lower(),
}

# Critical root-level system files
PROTECTED_ROOT_FILES = {
    "pagefile.sys",
    "hiberfil.sys",
    "swapfile.sys",
    "bootmgr",
    "bootnxt",
    "bootsect.bak",
    "dumpstack.log",
    "dumpstack.log.tmp",
}

# Protected user AppData subpaths (critical installed apps/OS state)
PROTECTED_APPDATA_PREFIXES = (
    "appdata\\local\\microsoft",
    "appdata\\local\\packages",
    "appdata\\local\\programs",
    "appdata\\local\\windowsapps",
    "appdata\\roaming\\microsoft",
    "appdata\\locallow\\microsoft",
)

# Developer / project folders that should NOT be auto-organized (caution zone)
DEV_PROJECT_DIRS = {
    ".git",
    ".hg",
    ".svn",
    "node_modules",
    ".venv",
    "venv",
    "__pycache__",
    ".pytest_cache",
    ".mypy_cache",
    ".tox",
    ".gradle",
    ".cargo",
    ".rustup",
    ".nuget",
    "site-packages",
    "bower_components",
}

# Developer cache folders surfaced as advisory reclaimable space
DEV_CACHE_DIR_NAMES = {
    "node_modules",
    "__pycache__",
    ".pytest_cache",
    ".mypy_cache",
    ".next",
    ".nuxt",
    ".parcel-cache",
    ".turbo",
    ".gradle",
    "obj",
}

# Known temp / cache directory indicators
TEMP_PATH_FRAGMENTS = (
    "\\appdata\\local\\temp\\",
    "\\windows\\temp\\",
    "\\inetcache\\",
    "\\cache\\",
    "\\caches\\",
    "\\code cache\\",
    "\\gpucache\\",
    "\\shadercache\\",
    "\\crashdumps\\",
    "\\crashpad\\",
    "\\nvidia\\dx_cache\\",
    "\\d3dscache\\",
)

# Project marker files that identify a directory as a software project
PROJECT_MARKER_FILES = {
    "package.json",
    "pyproject.toml",
    "Cargo.toml",
    "go.mod",
    "pom.xml",
    "build.gradle",
    "composer.json",
    ".gitignore",
}


def normalize_win_path(path: str) -> str:
    """Normalize path for consistent Windows comparison."""
    return os.path.normpath(path)


def classify_safety_zone(path: str) -> Tuple[str, str]:
    """Classify a path into ('protected' | 'caution' | 'safe', reason).

    - 'protected': Strictly read-only. Cannot be moved, organized, or deleted.
    - 'caution': AppData, code repositories, dev dependencies. Allowed only with
      explicit user selection, never auto-organized.
    - 'safe': User files/folders safe to organize or send to Recycle Bin.
    """
    norm = os.path.normpath(path)
    low = norm.lower()

    # Drive root itself (e.g. C:\) is protected from direct delete/move
    drive, rest = os.path.splitdrive(low)
    trimmed = rest.lstrip("\\")
    if not trimmed:
        return ("protected", "Drive root")

    parts = trimmed.split("\\")
    first = parts[0]

    # Top-level protected directories
    if first in PROTECTED_ROOT_DIRS:
        return ("protected", f"System folder ({first})")

    # Root-level critical system files
    if len(parts) == 1 and first in PROTECTED_ROOT_FILES:
        return ("protected", f"Critical system file ({first})")

    # Users root or user profile root itself
    if first == "users":
        if len(parts) <= 2:
            return ("protected", "User profile root")
        subpath = "\\".join(parts[2:])
        for pref in PROTECTED_APPDATA_PREFIXES:
            if subpath == pref or subpath.startswith(pref + "\\"):
                # Allow Temp inside AppData\Local\Temp as caution (cleanable)
                if "\\temp\\" in low or low.endswith("\\temp"):
                    return ("caution", "User temporary folder")
                return ("protected", "System/AppData protected directory")

        # User profile special folders root (e.g. C:\Users\Name\Desktop) cannot be deleted directly
        if len(parts) == 3 and parts[2] in {
            "appdata",
            "desktop",
            "documents",
            "downloads",
            "pictures",
            "videos",
            "music",
            "favorites",
            "links",
            "saved games",
            "contacts",
            "searches",
            "ntuser.dat",
        }:
            if parts[2] == "appdata":
                return ("caution", "Application data folder")
            if parts[2].startswith("ntuser"):
                return ("protected", "Windows user registry hive")

    # Dot-files / hidden system folders inside profile root
    if "appdata\\" in low:
        if "\\temp\\" in low or low.endswith("\\temp"):
            return ("caution", "Temporary cache folder")
        return ("caution", "Application data")

    # Check if inside dev/project internals
    for p in parts:
        if p in DEV_PROJECT_DIRS:
            if p == ".git":
                return ("protected", "Git repository internals")
            return ("caution", f"Developer dependency/cache ({p})")

    # Protect AG Clean's own binary/directory so user doesn't delete the running app
    try:
        if getattr(sys, "frozen", False):
            exe_path = str(Path(sys.executable).resolve()).lower()
            if low == exe_path:
                return ("protected", "AG Clean executable")
        else:
            app_root = str(Path(__file__).resolve().parent.parent).lower()
            if low == app_root or low.startswith(app_root + "\\"):
                return ("protected", "AG Clean application directory")
    except Exception:
        pass

    return ("safe", "User space")


def is_protected_path(path: str) -> Tuple[bool, str]:
    """Return (True, reason) if path must NEVER be modified/deleted."""
    zone, reason = classify_safety_zone(path)
    return (zone == "protected", reason)


def is_temp_or_cache_path(path: str) -> bool:
    """Return True if path resides inside a known temp or cache location."""
    low = os.path.normpath(path).lower() + "\\"
    return any(frag in low for frag in TEMP_PATH_FRAGMENTS)


def is_windows_reparse_point(entry: os.DirEntry) -> bool:
    """Detect Windows junctions/symlinks without following them to prevent loops."""
    try:
        if entry.is_symlink():
            return True
        st = entry.stat(follow_symlinks=False)
        attrs = getattr(st, "st_file_attributes", 0)
        # FILE_ATTRIBUTE_REPARSE_POINT = 0x0400
        return bool(attrs & 0x0400)
    except OSError:
        return True
