param([string]$Address, [switch]$Check, [switch]$NoOpen, [switch]$TailscaleOnly, [switch]$SkipEasyTier)
$ErrorActionPreference = 'Stop'
$python = Join-Path $PSScriptRoot '..\.venv\Scripts\python.exe'
if (-not (Test-Path -LiteralPath $python)) { throw 'Project .venv missing. See README.md.' }
if ($TailscaleOnly -and $Address) { throw 'Choose -Address or -TailscaleOnly.' }
$options = @()
if (-not $TailscaleOnly) {
    foreach ($card in (Get-NetAdapter | Where-Object Status -eq 'Up')) {
        $profile = Get-NetConnectionProfile -InterfaceIndex $card.ifIndex -ErrorAction SilentlyContinue
        if ($profile.NetworkCategory -ne 'Private') { continue }
        if ($card.HardwareInterface) { $kind = 'lan' }
        elseif ($card.InterfaceDescription -match '^EasyTier') {
            if ($SkipEasyTier) { continue }
            $kind = 'easytier'
        }
        elseif ($Address) { $kind = 'virtual' }
        else { continue }
        $addresses = Get-NetIPAddress -InterfaceIndex $card.ifIndex -AddressFamily IPv4 -AddressState Preferred -ErrorAction SilentlyContinue
        foreach ($ip in $addresses) {
            if ($Address -and $ip.IPAddress -ne $Address) { continue }
            if ($ip.IPAddress -notmatch '^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)') { continue }
            $options += @('--link', $kind, "$($ip.IPAddress)/$($ip.PrefixLength)")
            Write-Host "Detected $kind on $($card.InterfaceAlias)"
        }
    }
}
$ts = Join-Path $env:ProgramFiles 'Tailscale\tailscale.exe'
if (-not $Address -and (Test-Path -LiteralPath $ts)) {
    $state = & $ts status --json | ConvertFrom-Json
    if ($LASTEXITCODE -eq 0 -and $state.BackendState -eq 'Running') {
        $options += @('--tailscale', $ts)
        Write-Host 'Detected Tailscale'
    }
}
if (-not $options.Count) { throw 'No trusted adapter available. Connect Tailscale or a private home network.' }
if ($Check) { exit 0 }
if (-not $NoOpen) { $options += '--open' }
& $python -B (Join-Path $PSScriptRoot 'receiver.py') @options
exit $LASTEXITCODE
