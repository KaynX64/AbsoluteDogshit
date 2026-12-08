[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$previousPassword = $env:CLINIC_FIXTURE_PASSWORD
Push-Location (Join-Path $PSScriptRoot '..\server')
try {
    $password = Read-Host -Prompt 'New shared password for the massive development fixture' -AsSecureString
    try {
        if ($password.Length -eq 0) { throw 'Enter a development fixture password.' }
        $buffer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($password)
        try {
            $env:CLINIC_FIXTURE_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($buffer)
        } finally {
            [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($buffer)
        }
    } finally {
        $password.Dispose()
    }
    node (Join-Path $PSScriptRoot 'seed.mjs')
    exit $LASTEXITCODE
} finally {
    $env:CLINIC_FIXTURE_PASSWORD = $previousPassword
    Pop-Location
}
