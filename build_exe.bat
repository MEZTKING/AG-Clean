@echo off
setlocal
cd /d "%~dp0"

if not exist ".venv\Scripts\python.exe" (
    echo Creating Python virtual environment...
    python -m venv .venv
    .venv\Scripts\python.exe -m pip install -r requirements.txt
)

.venv\Scripts\python.exe -m pip show pyinstaller >nul 2>&1
if errorlevel 1 (
    echo Installing PyInstaller...
    .venv\Scripts\python.exe -m pip install pyinstaller
)

.venv\Scripts\python.exe scripts\build_exe.py
if errorlevel 1 (
    echo Build failed.
    pause
    exit /b 1
)

echo.
echo Standalone executable ready at: dist\AG-Clean.exe
endlocal
