"""File categorization taxonomy, colors, subtypes, and metadata."""
from __future__ import annotations

from dataclasses import dataclass
from typing import Dict, List, Tuple

from backend.safety import is_temp_or_cache_path


@dataclass(frozen=True)
class CategoryMeta:
    id: str
    label: str
    folder_name: str
    color: str
    description: str


CATEGORIES: List[CategoryMeta] = [
    CategoryMeta("videos", "Videos", "Videos", "#8b5cf6", "Movies, screen recordings, clips"),
    CategoryMeta("images", "Images & Photos", "Images", "#ec4899", "Photos, screenshots, graphics"),
    CategoryMeta("audio", "Audio & Music", "Audio", "#14b8a6", "Music, podcasts, voice memos"),
    CategoryMeta("documents", "Documents", "Documents", "#3b82f6", "PDFs, Word, Excel, PowerPoint, text"),
    CategoryMeta("archives", "Archives", "Archives", "#f59e0b", "ZIP, RAR, 7z, compressed backups"),
    CategoryMeta("installers", "Installers & Disk Images", "Installers", "#f97316", "EXE setups, MSI, ISO, disk images"),
    CategoryMeta("code", "Code & Projects", "Code", "#10b981", "Source code, configs, notebooks"),
    CategoryMeta("design", "3D, Design & Fonts", "Design & 3D", "#d946ef", "Blender, Figma, CAD, fonts"),
    CategoryMeta("databases", "Databases & Backups", "Databases", "#06b6d4", "SQLite, dumps, backup files"),
    CategoryMeta("temp", "Temp, Cache & Logs", "Temp & Logs", "#ef4444", "Temporary files, logs, partial downloads"),
    CategoryMeta("system", "System & Apps", "System", "#64748b", "Windows OS, DLLs, installed programs"),
    CategoryMeta("other", "Other Files", "Other", "#94a3b8", "Uncategorized or specialized formats"),
]

CATEGORY_MAP: Dict[str, CategoryMeta] = {c.id: c for c in CATEGORIES}

EXTENSION_TO_CATEGORY: Dict[str, Tuple[str, str]] = {
    # Videos
    ".mp4": ("videos", "MP4 Video"),
    ".mkv": ("videos", "MKV Video"),
    ".avi": ("videos", "AVI Video"),
    ".mov": ("videos", "QuickTime Video"),
    ".wmv": ("videos", "WMV Video"),
    ".webm": ("videos", "WebM Video"),
    ".flv": ("videos", "Flash Video"),
    ".m4v": ("videos", "M4V Video"),
    ".mpg": ("videos", "MPEG Video"),
    ".mpeg": ("videos", "MPEG Video"),
    ".ts": ("videos", "Video Stream"),
    ".3gp": ("videos", "Mobile Video"),
    ".vob": ("videos", "DVD Video"),
    ".mts": ("videos", "AVCHD Video"),
    # Images
    ".jpg": ("images", "JPEG Photo"),
    ".jpeg": ("images", "JPEG Photo"),
    ".png": ("images", "PNG Image"),
    ".gif": ("images", "GIF Animation"),
    ".webp": ("images", "WebP Image"),
    ".bmp": ("images", "Bitmap Image"),
    ".svg": ("images", "SVG Vector"),
    ".heic": ("images", "HEIC Photo"),
    ".heif": ("images", "HEIF Photo"),
    ".tiff": ("images", "TIFF Image"),
    ".tif": ("images", "TIFF Image"),
    ".ico": ("images", "Icon"),
    ".raw": ("images", "RAW Photo"),
    ".cr2": ("images", "Canon RAW"),
    ".cr3": ("images", "Canon RAW"),
    ".nef": ("images", "Nikon RAW"),
    ".arw": ("images", "Sony RAW"),
    ".dng": ("images", "DNG RAW"),
    ".avif": ("images", "AVIF Image"),
    ".jfif": ("images", "JPEG Photo"),
    # Audio
    ".mp3": ("audio", "MP3 Audio"),
    ".wav": ("audio", "WAV Audio"),
    ".flac": ("audio", "FLAC Lossless"),
    ".aac": ("audio", "AAC Audio"),
    ".ogg": ("audio", "OGG Audio"),
    ".m4a": ("audio", "M4A Audio"),
    ".wma": ("audio", "WMA Audio"),
    ".opus": ("audio", "Opus Audio"),
    ".aiff": ("audio", "AIFF Audio"),
    ".mid": ("audio", "MIDI"),
    ".midi": ("audio", "MIDI"),
    # Documents
    ".pdf": ("documents", "PDF"),
    ".doc": ("documents", "Word"),
    ".docx": ("documents", "Word"),
    ".xls": ("documents", "Spreadsheets"),
    ".xlsx": ("documents", "Spreadsheets"),
    ".xlsm": ("documents", "Spreadsheets"),
    ".csv": ("documents", "Spreadsheets"),
    ".ppt": ("documents", "Presentations"),
    ".pptx": ("documents", "Presentations"),
    ".txt": ("documents", "Text"),
    ".md": ("documents", "Markdown"),
    ".rtf": ("documents", "Rich Text"),
    ".odt": ("documents", "OpenDocument"),
    ".ods": ("documents", "Spreadsheets"),
    ".odp": ("documents", "Presentations"),
    ".epub": ("documents", "E-Books"),
    ".mobi": ("documents", "E-Books"),
    ".azw3": ("documents", "E-Books"),
    ".tex": ("documents", "LaTeX"),
    ".pages": ("documents", "Documents"),
    ".numbers": ("documents", "Spreadsheets"),
    ".key": ("documents", "Presentations"),
    # Archives
    ".zip": ("archives", "ZIP"),
    ".rar": ("archives", "RAR"),
    ".7z": ("archives", "7-Zip"),
    ".tar": ("archives", "TAR"),
    ".gz": ("archives", "GZIP"),
    ".tgz": ("archives", "TAR.GZ"),
    ".bz2": ("archives", "BZIP2"),
    ".xz": ("archives", "XZ"),
    ".zst": ("archives", "Zstandard"),
    ".cab": ("archives", "CAB Archive"),
    ".jar": ("archives", "Java Archive"),
    ".whl": ("archives", "Python Wheel"),
    # Installers & Disk Images
    ".exe": ("installers", "Executables"),
    ".msi": ("installers", "Windows Installers"),
    ".msix": ("installers", "MSIX Packages"),
    ".appx": ("installers", "AppX Packages"),
    ".msp": ("installers", "Installer Patches"),
    ".iso": ("installers", "Disk Images"),
    ".img": ("installers", "Disk Images"),
    ".dmg": ("installers", "Disk Images"),
    ".vhd": ("installers", "Virtual Disks"),
    ".vhdx": ("installers", "Virtual Disks"),
    ".vmdk": ("installers", "Virtual Disks"),
    ".ova": ("installers", "VM Appliances"),
    ".apk": ("installers", "Android Packages"),
    # Code & Projects
    ".py": ("code", "Python"),
    ".ipynb": ("code", "Notebooks"),
    ".js": ("code", "JavaScript"),
    ".mjs": ("code", "JavaScript"),
    ".cjs": ("code", "JavaScript"),
    ".jsx": ("code", "React"),
    ".tsx": ("code", "TypeScript"),
    ".html": ("code", "Web"),
    ".htm": ("code", "Web"),
    ".css": ("code", "Web"),
    ".scss": ("code", "Web"),
    ".less": ("code", "Web"),
    ".json": ("code", "Config & Data"),
    ".yaml": ("code", "Config & Data"),
    ".yml": ("code", "Config & Data"),
    ".toml": ("code", "Config & Data"),
    ".xml": ("code", "Config & Data"),
    ".ini": ("code", "Config & Data"),
    ".cfg": ("code", "Config & Data"),
    ".rs": ("code", "Rust"),
    ".go": ("code", "Go"),
    ".java": ("code", "Java"),
    ".kt": ("code", "Kotlin"),
    ".c": ("code", "C & C++"),
    ".cpp": ("code", "C & C++"),
    ".cc": ("code", "C & C++"),
    ".h": ("code", "C & C++"),
    ".hpp": ("code", "C & C++"),
    ".cs": ("code", "C#"),
    ".php": ("code", "PHP"),
    ".rb": ("code", "Ruby"),
    ".swift": ("code", "Swift"),
    ".sh": ("code", "Scripts"),
    ".ps1": ("code", "Scripts"),
    ".bat": ("code", "Scripts"),
    ".cmd": ("code", "Scripts"),
    ".r": ("code", "R"),
    ".lua": ("code", "Lua"),
    ".dart": ("code", "Dart"),
    # 3D, Design & Fonts
    ".psd": ("design", "Photoshop"),
    ".ai": ("design", "Illustrator"),
    ".xd": ("design", "Adobe XD"),
    ".fig": ("design", "Figma"),
    ".sketch": ("design", "Sketch"),
    ".indd": ("design", "InDesign"),
    ".prproj": ("design", "Premiere Pro"),
    ".aep": ("design", "After Effects"),
    ".blend": ("design", "Blender 3D"),
    ".fbx": ("design", "3D Models"),
    ".obj": ("design", "3D Models"),
    ".stl": ("design", "3D Models"),
    ".glb": ("design", "3D Models"),
    ".gltf": ("design", "3D Models"),
    ".dwg": ("design", "CAD"),
    ".dxf": ("design", "CAD"),
    ".ttf": ("design", "Fonts"),
    ".otf": ("design", "Fonts"),
    ".woff": ("design", "Fonts"),
    ".woff2": ("design", "Fonts"),
    # Databases & Backups
    ".db": ("databases", "Database"),
    ".sqlite": ("databases", "SQLite"),
    ".sqlite3": ("databases", "SQLite"),
    ".sql": ("databases", "SQL"),
    ".mdb": ("databases", "Access DB"),
    ".accdb": ("databases", "Access DB"),
    ".bak": ("databases", "Backups"),
    ".dump": ("databases", "DB Dumps"),
    ".parquet": ("databases", "Parquet Data"),
    ".hdf5": ("databases", "HDF5 Data"),
    # Temp, Cache & Logs
    ".tmp": ("temp", "Temp Files"),
    ".temp": ("temp", "Temp Files"),
    ".log": ("temp", "Logs"),
    ".cache": ("temp", "Cache"),
    ".dmp": ("temp", "Crash Dumps"),
    ".mdmp": ("temp", "Crash Dumps"),
    ".hdmp": ("temp", "Crash Dumps"),
    ".chk": ("temp", "Recovered Chunks"),
    ".crdownload": ("temp", "Incomplete Downloads"),
    ".part": ("temp", "Incomplete Downloads"),
    ".download": ("temp", "Incomplete Downloads"),
    ".old": ("temp", "Old Backups"),
    ".swp": ("temp", "Swap Files"),
    ".etl": ("temp", "Trace Logs"),
    # System & Apps
    ".dll": ("system", "Libraries"),
    ".sys": ("system", "Drivers"),
    ".drv": ("system", "Drivers"),
    ".ocx": ("system", "ActiveX"),
    ".cpl": ("system", "Control Panel"),
    ".mui": ("system", "System UI"),
    ".cat": ("system", "Security Catalog"),
    ".evtx": ("system", "Event Logs"),
    ".lnk": ("system", "Shortcuts"),
    ".url": ("system", "Web Shortcuts"),
    ".reg": ("system", "Registry"),
    ".inf": ("system", "Driver Info"),
    ".pdb": ("system", "Debug Symbols"),
    ".pak": ("system", "App Packages"),
    ".asar": ("system", "App Packages"),
    ".node": ("system", "Native Modules"),
    ".pyd": ("system", "Python Extensions"),
    ".so": ("system", "Shared Libraries"),
    ".lib": ("system", "Static Libraries"),
    ".o": ("system", "Object Files"),
    ".class": ("system", "Java Bytecode"),
    ".pyc": ("temp", "Python Cache"),
    ".pyo": ("temp", "Python Cache"),
}

# Handle `.ts` ambiguity: TypeScript inside code projects vs MPEG transport stream
VIDEO_TS_MIN_SIZE = 5 * 1024 * 1024  # >= 5 MB .ts is almost certainly video


def categorize_file(
    path: str,
    extension: str,
    size_bytes: int,
    safety_zone: str,
    ignore_temp_path: bool = False,
) -> Tuple[str, str]:
    """Return (category_id, subtype_label) for a given file."""
    ext = extension.lower()

    # Temp/cache paths always classify as temp unless protected system binary
    if not ignore_temp_path and is_temp_or_cache_path(path):
        if ext in {".dll", ".exe", ".sys"} and safety_zone == "protected":
            return ("system", "System Binary")
        return ("temp", "Cache & Temp")

    # Files inside protected system/program folders default to system unless user media
    if safety_zone == "protected":
        if ext in {".tmp", ".log", ".dmp", ".etl"}:
            return ("temp", "System Logs & Dumps")
        return ("system", "System & Installed Apps")

    # Disambiguate .ts (TypeScript vs MPEG-TS video)
    if ext == ".ts":
        if size_bytes >= VIDEO_TS_MIN_SIZE:
            return ("videos", "Video Stream")
        return ("code", "TypeScript")

    # Disambiguate .exe inside installed folders vs downloads/user space
    if ext in EXTENSION_TO_CATEGORY:
        return EXTENSION_TO_CATEGORY[ext]

    if not ext:
        return ("other", "No Extension")

    return ("other", ext.lstrip(".").upper())


def get_categories_metadata() -> List[Dict[str, str]]:
    """Serialize category taxonomy for the frontend."""
    return [
        {
            "id": c.id,
            "label": c.label,
            "folder_name": c.folder_name,
            "color": c.color,
            "description": c.description,
        }
        for c in CATEGORIES
    ]
