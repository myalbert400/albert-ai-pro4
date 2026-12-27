$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot

$nodeCommand = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCommand) { throw 'Node.js 22+ was not found in PATH. Install Node.js 22+ and reopen Command Prompt.' }
$nodeExe = $nodeCommand.Source
$v = (& $nodeExe --version).Trim()
if ($v -notmatch '^v?(\d+)\.' -or [int]$Matches[1] -lt 22) { throw "Node.js 22+ required; found $v" }

# Some Windows installations expose node.exe but omit npm.cmd from PATH.
$npmCommand = Get-Command npm.cmd -ErrorAction SilentlyContinue
$npmCli = Join-Path (Split-Path -Parent $nodeExe) 'node_modules\npm\bin\npm-cli.js'
function Invoke-Npm {
  param([Parameter(ValueFromRemainingArguments = $true)][string[]]$NpmArgs)
  if ($npmCommand) {
    & $npmCommand.Source @NpmArgs
  } elseif (Test-Path -LiteralPath $npmCli) {
    & $nodeExe $npmCli @NpmArgs
  } else {
    throw 'npm was not found. Repair/reinstall Node.js 22+ and ensure the npm package is included, then reopen Command Prompt.'
  }
  if ($LASTEXITCODE -ne 0) { throw "npm $($NpmArgs -join ' ') failed with exit code $LASTEXITCODE." }
}

if (-not (Test-Path '.env')) {
  Copy-Item '.env.saas.example' '.env'
  Write-Host 'Created .env from the example. Edit DATABASE_URL, GEMINI_API_KEY, SESSION_SECRET, OWNER_EMAIL and OWNER_PASSWORD before starting.' -ForegroundColor Yellow
}

Invoke-Npm ci
Invoke-Npm run verify:local
Write-Host 'Setup complete. Keep your private .env file safe. Run start-windows.cmd.' -ForegroundColor Green
