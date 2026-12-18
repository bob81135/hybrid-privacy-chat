@echo off
cd /d "%~dp0"
curl.exe -fsS --max-time 2 http://127.0.0.1:8765/ 2>nul | findstr /C:"app.js" >nul
if not errorlevel 1 (
  start "" "http://127.0.0.1:8765/?v=4#hybrid"
  exit /b
)
echo Hybrid Local - Close this window to stop.
py -3.13 app.py --open
if errorlevel 1 pause
