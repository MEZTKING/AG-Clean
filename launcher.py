"""1-click Desktop Window Launcher for AG Clean (source & standalone .exe).

Starts the local FastAPI backend + bundled React UI and opens it in a standalone
desktop app window (Edge/Chrome --app mode) with graceful fallback to default browser.
"""
from __future__ import annotations

import argparse
import os
import shutil
import socket
import subprocess
import sys
import threading
import time
import urllib.request
import webbrowser
from pathlib import Path

import uvicorn

if not getattr(sys, "frozen", False):
    ROOT_DIR = Path(__file__).resolve().parent
    sys.path.insert(0, str(ROOT_DIR))
else:
    # In --noconsole Windows .exe builds, stdout/stderr can be None.
    if sys.stdout is None:
        sys.stdout = open(os.devnull, "w", encoding="utf-8")
    if sys.stderr is None:
        sys.stderr = open(os.devnull, "w", encoding="utf-8")

from backend.config import DATA_DIR, IS_FROZEN
from backend.main import app as fastapi_app


def find_available_port(preferred: int = 8765) -> int:
    for port in range(preferred, preferred + 50):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            try:
                s.bind(("127.0.0.1", port))
                return port
            except OSError:
                continue
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def wait_for_health(url: str, timeout: float = 15.0) -> bool:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=1.5) as resp:
                if resp.status == 200:
                    return True
        except Exception:
            time.sleep(0.15)
    return False


def find_chromium_app_browser() -> str | None:
    """Locate Microsoft Edge or Google Chrome for standalone --app window mode."""
    candidates = [
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    ]
    local_app = os.environ.get("LOCALAPPDATA")
    if local_app:
        candidates.append(os.path.join(local_app, r"Google\Chrome\Application\chrome.exe"))
        candidates.append(os.path.join(local_app, r"Microsoft\Edge\Application\msedge.exe"))

    for c in candidates:
        if os.path.exists(c):
            return c
    for cmd in ("msedge", "chrome"):
        found = shutil.which(cmd)
        if found:
            return found
    return None


def open_desktop_window(url: str) -> subprocess.Popen | None:
    browser = find_chromium_app_browser()
    if browser:
        try:
            profile_dir = DATA_DIR / "app-profile"
            profile_dir.mkdir(parents=True, exist_ok=True)
            return subprocess.Popen(
                [
                    browser,
                    f"--app={url}",
                    f"--user-data-dir={profile_dir}",
                    "--window-size=1440,920",
                    "--no-first-run",
                    "--no-default-browser-check",
                ],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
        except Exception:
            pass
    webbrowser.open(url)
    return None


def main() -> None:
    parser = argparse.ArgumentParser(description="Launch AG Clean Desktop App")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--no-browser", action="store_true")
    args = parser.parse_args()

    port = find_available_port(args.port)
    url = f"http://127.0.0.1:{port}"

    config = uvicorn.Config(
        fastapi_app,
        host="127.0.0.1",
        port=port,
        log_level="warning",
        log_config=None if IS_FROZEN else uvicorn.config.LOGGING_CONFIG,
    )
    server = uvicorn.Server(config)

    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()

    if not wait_for_health(f"{url}/api/health"):
        print("Failed to start AG Clean backend server.", file=sys.stderr)
        sys.exit(1)

    print("============================================================")
    print("  AG Clean — PC Storage Analyzer & Smart Organizer")
    print(f"  Running locally at: {url}")
    print("  Safe Mode Active: Recycle Bin + Protected System Guardrails")
    print("  Close the AG Clean window or press Ctrl+C to exit.")
    print("============================================================")

    browser_proc = None
    launch_time = time.time()
    if not args.no_browser:
        browser_proc = open_desktop_window(url)

    try:
        while thread.is_alive():
            if browser_proc is not None and browser_proc.poll() is not None:
                # If our dedicated app window ran for >3s and was closed by the user,
                # exit the local server cleanly so no background process lingers.
                if time.time() - launch_time > 3.0:
                    server.should_exit = True
                    break
                # Otherwise Edge/Chrome handed off to an existing process; keep serving.
                browser_proc = None
            time.sleep(0.4)
    except KeyboardInterrupt:
        print("\nShutting down AG Clean...")
        server.should_exit = True

    thread.join(timeout=5)


if __name__ == "__main__":
    main()
