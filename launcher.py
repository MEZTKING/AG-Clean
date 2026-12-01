"""1-click Desktop Window Launcher for AG Clean.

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

ROOT_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT_DIR))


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


def open_desktop_window(url: str) -> None:
    browser = find_chromium_app_browser()
    if browser:
        try:
            subprocess.Popen(
                [
                    browser,
                    f"--app={url}",
                    "--window-size=1440,920",
                ],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            return
        except Exception:
            pass
    webbrowser.open(url)


def main() -> None:
    parser = argparse.ArgumentParser(description="Launch AG Clean Desktop App")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--no-browser", action="store_true")
    args = parser.parse_args()

    port = find_available_port(args.port)
    url = f"http://127.0.0.1:{port}"

    config = uvicorn.Config(
        "backend.main:app",
        host="127.0.0.1",
        port=port,
        log_level="warning",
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
    print("  Press Ctrl+C in this window to stop AG Clean.")
    print("============================================================")

    if not args.no_browser:
        open_desktop_window(url)

    try:
        while thread.is_alive():
            time.sleep(0.5)
    except KeyboardInterrupt:
        print("\nShutting down AG Clean...")
        server.should_exit = True
        thread.join(timeout=5)


if __name__ == "__main__":
    main()
