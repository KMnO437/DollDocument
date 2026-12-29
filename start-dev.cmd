@echo off
setlocal
cd /d "%~dp0" || exit /b 1
if not exist ".venv\Scripts\python.exe" (
    echo Missing .venv. See README.md for first-time setup.
    pause
    exit /b 1
)
".venv\Scripts\python.exe" start-dev.py %*
if errorlevel 1 (
    pause
    exit /b 1
)
