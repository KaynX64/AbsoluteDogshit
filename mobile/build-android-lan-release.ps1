[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [ValidateNotNullOrEmpty()]
    [string]$DevIp
)

$ErrorActionPreference = 'Stop'

function Get-DevApiPort([string]$EnvPath) {
    if (-not (Test-Path -LiteralPath $EnvPath)) {
        return 5000
    }

    # Match complete assignments so a line inside a multiline value is ignored.
    $assignmentPattern = @'
(?mx)
^[\t ]* (?:export[\t ]+)? (?<name>[\w.-]+) (?:[\t ]*=[\t ]*|:[\t ]+)
(?:
    "(?<value>(?:\\.|[^"\\])*)"
  | '(?<value>(?:\\.|[^'\\])*)'
  | `(?<value>(?:\\.|[^`\\])*)`
  | (?<value>[^\#\r\n]*)
)
[\t ]* (?:\#[^\r\n]*)? \r? $
'@
    $envText = [string](Get-Content -LiteralPath $EnvPath -Raw -Encoding UTF8)
    $portSetting = [regex]::Matches($envText, $assignmentPattern) |
        Where-Object { $_.Groups['name'].Value -ceq 'PORT' } |
        Select-Object -Last 1
    if ($null -eq $portSetting) {
        return 5000
    }

    $portText = $portSetting.Groups['value'].Value.Trim()
    if ($portText.Length -eq 0) {
        return 5000
    }
    $port = 0
    if ($portText -notmatch '^[0-9]+$' -or -not [int]::TryParse($portText, [ref]$port) -or $port -lt 1 -or $port -gt 65535) {
        throw 'PORT in server/.env must be a TCP port from 1 to 65535.'
    }
    return $port
}

function Get-SigningSetting([string]$Name, [string]$DefaultValue) {
    $value = [Environment]::GetEnvironmentVariable($Name, 'Process')
    if ([string]::IsNullOrWhiteSpace($value)) {
        $value = [Environment]::GetEnvironmentVariable($Name, 'User')
    }
    if ([string]::IsNullOrWhiteSpace($value)) {
        return $DefaultValue
    }
    return $value
}

$DevIp = $DevIp.Trim()
$address = $null
if ($DevIp -notmatch '^[0-9a-fA-F:.]+$' -or -not [Net.IPAddress]::TryParse($DevIp, [ref]$address)) {
    throw 'Pass a plain IPv4 or IPv6 address to -DevIp. The script reads PORT from server/.env.'
}
$port = Get-DevApiPort (Join-Path $PSScriptRoot '..\server\.env')
$apiUri = [UriBuilder]::new('https', $address.ToString(), $port)
$apiOrigin = $apiUri.Uri.GetLeftPart([UriPartial]::Authority)

$caPath = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..\server\certs\android-dev-ca.pem')).ProviderPath
$caBase64 = [Convert]::ToBase64String([IO.File]::ReadAllBytes($caPath))

$defaultKeystore = Join-Path $env:USERPROFILE 'valetudo-release.jks'
$keystore = Get-Item -LiteralPath (Get-SigningSetting 'ANDROID_KEYSTORE_PATH' $defaultKeystore)
if ($keystore -isnot [IO.FileInfo]) {
    throw 'ANDROID_KEYSTORE_PATH must point to a keystore file.'
}

$signingDir = Join-Path $env:LOCALAPPDATA 'ValetudoHealthLink'
$signingVariables = @{
    ANDROID_KEYSTORE_PATH = $keystore.FullName
    ANDROID_KEY_ALIAS = Get-SigningSetting 'ANDROID_KEY_ALIAS' 'valetudo'
}
$passwordSettings = @(
    @{ Variable = 'ANDROID_KEYSTORE_PASSWORD'; FileName = 'keystore-password.txt'; Label = 'Keystore password' }
    @{ Variable = 'ANDROID_KEY_PASSWORD'; FileName = 'key-password.txt'; Label = 'Key password' }
)
$passwordsToSave = @{}
foreach ($setting in $passwordSettings) {
    $passwordPath = Join-Path $signingDir $setting.FileName
    if (Test-Path -LiteralPath $passwordPath -PathType Leaf) {
        $password = Get-Content -LiteralPath $passwordPath | ConvertTo-SecureString
    } else {
        $password = Read-Host -Prompt "$($setting.Label) (saved after a successful build)" -AsSecureString
        if ($password.Length -eq 0) {
            throw "$($setting.Label) is required to sign the APK."
        }
        $passwordsToSave[$passwordPath] = $password
    }
    $signingVariables[$setting.Variable] = [System.Net.NetworkCredential]::new('', $password).Password
}

$previousSigningVariables = @{}
foreach ($name in $signingVariables.Keys) {
    $previousSigningVariables[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
}

$buildArguments = @(
    'build', 'apk', '--release'
    "--dart-define=API_BASE_URL=$apiOrigin"
    '--dart-define=TRUST_LOCAL_CA_IN_RELEASE=true'
    "--dart-define=LOCAL_DEV_CA_BASE64=$caBase64"
)

Push-Location -LiteralPath $PSScriptRoot
try {
    foreach ($name in $signingVariables.Keys) {
        [Environment]::SetEnvironmentVariable($name, $signingVariables[$name], 'Process')
    }

    Write-Host "Building Android release for $apiOrigin"
    & flutter @buildArguments
    if ($LASTEXITCODE -ne 0) {
        throw "Flutter build failed with exit code $LASTEXITCODE."
    }
} finally {
    foreach ($name in $previousSigningVariables.Keys) {
        $previousValue = $previousSigningVariables[$name]
        if ($null -eq $previousValue) {
            Remove-Item -LiteralPath "Env:$name" -ErrorAction SilentlyContinue
        } else {
            [Environment]::SetEnvironmentVariable($name, $previousValue, 'Process')
        }
    }
    Pop-Location
}

if ($passwordsToSave.Count -gt 0) {
    New-Item -ItemType Directory -Path $signingDir -Force | Out-Null
    foreach ($entry in $passwordsToSave.GetEnumerator()) {
        if (-not (Test-Path -LiteralPath $entry.Key -PathType Leaf)) {
            $encryptedPassword = ConvertFrom-SecureString -SecureString $entry.Value
            New-Item -ItemType File -Path $entry.Key -Value $encryptedPassword | Out-Null
        }
    }
    Write-Host "Saved encrypted signing passwords in $signingDir"
}
