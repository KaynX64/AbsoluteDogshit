[CmdletBinding()]
param([switch]$SetupOnly)

$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '..')
try {
    if (-not (Test-Path -LiteralPath '.env' -PathType Leaf)) {
        throw 'Configure server/.env from server/.env.example first.'
    }
    if (-not (Test-Path -LiteralPath 'node_modules/mysql2/package.json' -PathType Leaf)) {
        throw 'Run npm install from server/ first.'
    }
    node scripts/setup-local-api.js
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    if (-not $SetupOnly) {
        npm.cmd start
        exit $LASTEXITCODE
    }
} finally {
    Pop-Location
}
