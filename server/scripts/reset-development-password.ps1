[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$previousPassword = $env:CLINIC_FIXTURE_PASSWORD
Push-Location (Join-Path $PSScriptRoot '..')
try {
    $password = Read-Host -Prompt 'New development fixture password' -AsSecureString
    try {
        if ($password.Length -eq 0) {
            throw 'Enter a new development fixture password.'
        }
        $buffer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($password)
        try {
            $env:CLINIC_FIXTURE_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($buffer)
        } finally {
            [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($buffer)
        }
    } finally {
        $password.Dispose()
    }

    node scripts/seed-development.js --reset-password
    exit $LASTEXITCODE
} finally {
    $env:CLINIC_FIXTURE_PASSWORD = $previousPassword
    Pop-Location
}
