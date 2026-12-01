@echo off
setlocal
cd /d "%~dp0"

if not exist ".venv\Scripts\python.exe" (
    echo Setting up AG Clean Python environment...
    python -m venv .venv
    .venv\Scripts\python.exe -m pip install -r requirements.txt
)

if not exist "frontend\dist\index.html" (
    echo Building AG Clean web interface...
    pushd frontend
    call npm install
    call npm run build
    popd
)

.venv\Scripts\python.exe launcher.py
endlocal
