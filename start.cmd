@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 22.13 or newer is required. See README.md.
  pause
  exit /b 1
)
node -e "const [major,minor]=process.versions.node.split('.').map(Number);process.exit(major>22||(major===22&&minor>=13)?0:1)"
if errorlevel 1 (
  echo Node.js 22.13 or newer is required. See README.md.
  pause
  exit /b 1
)
set "NEED_INSTALL="
if not exist "node_modules\pdf-parse" set "NEED_INSTALL=1"
if not exist "node_modules\docx" set "NEED_INSTALL=1"
if not exist "node_modules\tesseract.js" set "NEED_INSTALL=1"
if not exist "node_modules\mammoth" set "NEED_INSTALL=1"
if not exist "node_modules\@tesseract.js-data\chi_sim" set "NEED_INSTALL=1"
if not exist "node_modules\@tesseract.js-data\eng" set "NEED_INSTALL=1"
if defined NEED_INSTALL (
  echo Installing local dependencies...
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo Dependency installation failed. See README.md.
    pause
    exit /b 1
  )
)
node server.mjs
pause
