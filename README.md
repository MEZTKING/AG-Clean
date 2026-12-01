# AG Clean — PC Storage Analyzer, Duplicate Finder & Smart Organizer

**AG Clean** is a fast, local Windows application that scans your entire PC (all drives or specific folders), visualizes exactly what is consuming disk space, finds exact duplicate files via SHA-256, highlights space-saving opportunities, and safely organizes chaotic folders with **Dry-Run Previews**, **Windows Recycle Bin deletion**, and **1-Click Undo**.

## Key Features

- **Smart Full-PC Scanner**: Multi-threaded Windows `os.scandir` engine with SQLite persistence. Automatically skips junctions/reparse points to prevent infinite loops and scans all drives while **locking system/program folders** (`Windows`, `Program Files`, `ProgramData`, `$Recycle.Bin`, `.git`, etc.) from moving or deleting.
- **Interactive Squarified Treemap & Folder Explorer**: Visual tile map sized proportionally to disk usage. Click any folder to drill down, inspect category mixes, jump straight to Windows Explorer, or launch the Organizer on that folder.
- **Automatic File Categorization**: Classifies files into 12 clear categories (Videos, Images & Photos, Audio, Documents, Archives, Installers & Disk Images, Code & Projects, 3D/Design/Fonts, Databases, Temp/Cache/Logs, System & Apps, Other) with extension-level drill-down.
- **3-Stage Exact Duplicate Finder**: Ultra-fast deduplication pipeline (Exact Size -> Partial BLAKE2b Head/Tail Hash -> Full SHA-256) with smart **Recommended Keep** original selection and 1-click **Smart Select Copies**.
- **Space Saver Hub**: Surfaces Old Installers & ISOs (>30 days), Temp/Cache/Log bloat, Large Untouched Files (>=100 MB, >6 months old), Developer Caches (`node_modules`, `__pycache__`, etc.), and Empty Folders.
- **Safe Chaos Organizer + 1-Click Undo**:
  - Choose chaotic folders (Downloads, Desktop, or auto-detected cluttered folders).
  - Organize **By Category**, **By Category + Year**, or **By Category + File Type**.
  - Review every planned move in **Dry-Run Preview** before touching disk.
  - Automatically skips code projects (`package.json`, `.git`, `pyproject.toml`, etc.) and never overwrites existing files.
  - Reverse any organization batch in 1 click from **History & Undo**.
  - All deletions go strictly to the **Windows Recycle Bin**.

## Option 1: Standalone Windows `.exe` (No Python or Node Required)

1. Download **`AG-Clean.exe`** from the [GitHub Releases](https://github.com/MEZTKING/AG-Clean/releases) page.
2. Double-click **`AG-Clean.exe`** — it launches directly into a standalone desktop app window and saves scan snapshots safely in `%LOCALAPPDATA%\AG Clean\data`.

### Build the `.exe` Yourself
Double-click **`build_exe.bat`** or run:
```powershell
.\.venv\Scripts\python.exe scripts\build_exe.py
```
This builds the React UI, generates the app icon (`assets/ag_clean.ico`), and packages a single-file **`dist\AG-Clean.exe`**.

## Option 2: Run From Source

Double-click **`AG Clean.bat`** in this folder (on a fresh clone, it automatically creates `.venv`, installs dependencies, and builds the React UI), or run from PowerShell:

```powershell
.\.venv\Scripts\python.exe launcher.py
```

This starts the local server on `http://127.0.0.1:8765` and automatically opens AG Clean in a standalone desktop app window.

### Requirements (Run From Source / Build EXE)
- Windows 10 / 11
- Python 3.11+
- Node.js 18+ (only needed once to build `frontend/dist`)

## Development & Testing

Run backend automated tests:
```powershell
.\.venv\Scripts\python.exe -m pytest -v
```

Rebuild the frontend after UI edits:
```powershell
cd frontend
npm run build
```
