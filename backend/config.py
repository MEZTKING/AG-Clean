"""Application configuration and directory paths."""
from __future__ import annotations

import os
from pathlib import Path

APP_NAME = "AG Clean"
APP_VERSION = "1.0.0"

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "data"
DATA_DIR.mkdir(parents=True, exist_ok=True)

DB_PATH = DATA_DIR / "ag_clean.db"
FRONTEND_DIST_DIR = ROOT_DIR / "frontend" / "dist"

DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = int(os.environ.get("AG_CLEAN_PORT", "8765"))

# Default minimum file size (in bytes) for duplicate hashing (100 KB)
DEFAULT_DUP_MIN_BYTES = 100 * 1024
# Chunk size for streaming SHA-256 hashing (1 MB)
HASH_CHUNK_SIZE = 1024 * 1024
# Partial hash sample size (first 16 KB + last 16 KB)
PARTIAL_HASH_BYTES = 16 * 1024
