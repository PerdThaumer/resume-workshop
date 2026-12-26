@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 22.13 or newer is required. See README.md.
  pause
  exit /b 1
)
if not exist node_modules\docx (
  call npm ci --ignore-scripts
  if errorlevel 1 exit /b 1
)
node server.mjs %*
pause
