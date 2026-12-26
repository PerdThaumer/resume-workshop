@echo off
setlocal
cd /d "%~dp0" || exit /b 1
node -e "const [major,minor]=process.versions.node.split('.').map(Number);process.exit(major>22||major===22&&minor>=13?0:1)" >nul 2>nul
if errorlevel 1 (
  echo Node.js 22.13 or newer is required. See README.md.
  pause
  exit /b 1
)
if not exist node_modules\docx (
  call npm ci --ignore-scripts
  if errorlevel 1 goto failed
)
node server.mjs --open %*
if errorlevel 1 goto failed
exit /b 0
:failed
pause
exit /b 1
