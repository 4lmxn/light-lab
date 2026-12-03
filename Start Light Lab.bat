@echo off
rem Windows launcher: double-click to start Light Lab (or open it if already running).
cd /d "%~dp0"
curl -fsS http://localhost:8765/ >nul 2>&1
if %errorlevel%==0 (
  start "" http://localhost:8765/
  exit /b
)
where py >nul 2>&1
if %errorlevel%==0 (
  py -3 server.py --open
) else (
  python server.py --open
)
pause
