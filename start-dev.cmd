@echo off
setlocal
cd /d "%~dp0" || exit /b 1
set "WIKI_DEBUG=1"
for %%D in ("..\DollDocument-Data\dev") do set "WIKI_STATE_DIR=%%~fD"
if not exist ".venv\Scripts\python.exe" goto missing
if not exist "client\node_modules\.bin\vite.cmd" goto missing
if not exist "%WIKI_STATE_DIR%\wiki.sqlite3" goto missing
where npm.cmd >nul 2>&1 || goto missing

start "DollDocument - Django" cmd /k .venv\Scripts\python.exe backend\manage.py runserver 127.0.0.1:8000
start "DollDocument - Vite" /d "client" cmd /k npm.cmd run dev -- --host 127.0.0.1 --port 5173 --strictPort --open
exit /b 0

:missing
echo Missing Python environment, npm, client dependencies or dev database.
echo See README.md for first-time setup. Database: "%WIKI_STATE_DIR%\wiki.sqlite3"
pause
exit /b 1
