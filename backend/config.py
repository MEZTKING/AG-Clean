"""Application configuration and directory paths."""
from __future__ import annotations

import os
import sys
from pathlib import Path

APP_NAME = "AG Clean"
APP_VERSION = "1.0.0"

IS_FROZEN = bool(getattr(sys, "frozen", False))

if IS_FROZEN:
    # PyInstaller extraction directory for bundled assets (frontend/dist)
    BUNDLE_DIR = Path(getattr(sys, "_MEIPASS", Path(sys.executable).resolve().parent))
    ROOT_DIR = Path(sys.executable).resolve().parent
    # Store persistent SQLite scan database in %LOCALAPPDATA%\AG Clean\data
    _local_app = os.environ.get("LOCALAPPDATA")
    DATA_DIR = (Path(_local_app) / "AG Clean" / "data") if _local_app else (ROOT_DIR / "data")
else:
    ROOT_DIR = Path(__file__).resolve().parent.parent
    BUNDLE_DIR = ROOT_DIR
    DATA_DIR = ROOT_DIR / "data"

DATA_DIR.mkdir(parents=True, exist_ok=True)

DB_PATH = DATA_DIR / "ag_clean.db"
FRONTEND_DIST_DIR = BUNDLE_DIR / "frontend" / "dist"

DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = int(os.environ.get("AG_CLEAN_PORT", "8765"))

# Default minimum file size (in bytes) for duplicate hashing (100 KB)
DEFAULT_DUP_MIN_BYTES = 100 * 1024
# Chunk size for streaming SHA-256 hashing (1 MB)
HASH_CHUNK_SIZE = 1024 * 1024
# Partial hash sample size (first 16 KB + last 16 KB)
PARTIAL_HASH_BYTES = 16 * 1024
