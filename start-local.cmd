@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found in PATH. Install Node.js 22+ or fix PATH, then reopen CMD.
  pause
  exit /b 1
)
if not exist ".env" (
  echo Missing .env. Restore your private .env file in this folder. Do not share it.
  pause
  exit /b 1
)
if not exist "node_modules\express\package.json" (
  echo Dependencies are missing. Run npm ci after fixing npm PATH.
  pause
  exit /b 1
)
echo Starting Albert AI Pro at http://localhost:3000
node server.js
if errorlevel 1 pause
