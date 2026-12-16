param([string]$Address, [switch]$Check)
$ErrorActionPreference = 'Stop'
$python = Join-Path $PSScriptRoot '..\.venv\Scripts\python.exe'
if (-not (Test-Path -LiteralPath $python)) { throw 'Project .venv missing. See README.md.' }
$links = @(Get-NetAdapter -Physical | Where-Object Status -eq 'Up' | ForEach-Object {
    $index = $_.ifIndex
    $profile = Get-NetConnectionProfile -InterfaceIndex $index -ErrorAction SilentlyContinue
    if ($profile.NetworkCategory -eq 'Private') {
        Get-NetIPAddress -InterfaceIndex $index -AddressFamily IPv4 -AddressState Preferred |
          Where-Object { $_.IPAddress -match '^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)' -and
                         (-not $Address -or $_.IPAddress -eq $Address) }
    }
})
if ($links.Count -ne 1) {
    $links | Select-Object InterfaceAlias,IPAddress | Format-Table
    throw 'Select one trusted home adapter with -Address. Public and virtual networks are excluded.'
}
$lan = "$($links[0].IPAddress)/$($links[0].PrefixLength)"
if ($Check) { Write-Host "Selected home network: $lan"; exit 0 }
& $python -B (Join-Path $PSScriptRoot 'receiver.py') --lan $lan --open
exit $LASTEXITCODE
