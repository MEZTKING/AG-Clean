"""Build standalone AG-Clean.exe (frontend + icon + PyInstaller onefile bundle)."""
from __future__ import annotations

import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def run(cmd: list[str], cwd: Path = ROOT) -> None:
    print(f"\n>>> {' '.join(cmd)}")
    subprocess.run(cmd, cwd=str(cwd), check=True)


def main() -> None:
    frontend_dir = ROOT / "frontend"
    npm = shutil.which("npm.cmd") or shutil.which("npm")
    if not npm:
        raise SystemExit("Node.js / npm is required to build the frontend.")

    if not (frontend_dir / "node_modules").exists():
        run([npm, "install"], cwd=frontend_dir)
    run([npm, "run", "build"], cwd=frontend_dir)

    # Generate app icon
    run([sys.executable, str(ROOT / "scripts" / "make_icon.py")])

    # Build standalone .exe via PyInstaller
    run(
        [
            sys.executable,
            "-m",
            "PyInstaller",
            "--noconfirm",
            "--clean",
            str(ROOT / "AG-Clean.spec"),
        ]
    )

    exe_path = ROOT / "dist" / "AG-Clean.exe"
    if not exe_path.exists():
        raise SystemExit("Build finished without producing dist/AG-Clean.exe")

    size_mb = exe_path.stat().st_size / (1024 * 1024)
    print("\n============================================================")
    print(f"  SUCCESS: Built {exe_path}")
    print(f"  Size: {size_mb:.1f} MB (standalone single-file Windows .exe)")
    print("============================================================")


if __name__ == "__main__":
    main()
