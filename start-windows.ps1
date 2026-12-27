$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'Node.js was not found in PATH. Open a new Command Prompt after installing Node.js 22+.' }
if (-not (Test-Path '.env')) { throw 'The .env file is missing. Restore your private .env configuration in this folder; do not share it.' }
if (-not (Test-Path 'node_modules\\express\\package.json')) { throw 'Dependencies are missing. Run setup-windows.cmd, or run npm ci in this folder.' }
Write-Host 'Albert AI Pro: http://localhost:3000'
& node server.js
exit $LASTEXITCODE
