$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)

try {
    $env:RTE_CLIENT_ID = Read-Host 'Client ID RTE'
    $secret = Read-Host 'Client Secret RTE (la saisie reste masquee)' -AsSecureString
    $env:RTE_CLIENT_SECRET = [System.Net.NetworkCredential]::new('', $secret).Password
    $ErrorActionPreference = 'Continue'
    & node scripts\update.mjs
    $ErrorActionPreference = 'Stop'
    if ($LASTEXITCODE -eq 0) {
        Write-Host 'Mise a jour terminee. Tu peux prevenir Copilot.'
    } else {
        Write-Host 'La mise a jour a echoue. Tu peux prevenir Copilot.'
    }
} finally {
    Remove-Item Env:\RTE_CLIENT_ID, Env:\RTE_CLIENT_SECRET -ErrorAction SilentlyContinue
    Remove-Variable secret -ErrorAction SilentlyContinue
}
