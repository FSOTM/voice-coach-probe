param([string]$Address, [switch]$Check, [switch]$NoOpen, [switch]$TailscaleOnly, [switch]$SkipEasyTier)
$ErrorActionPreference = 'Stop'
$python = Join-Path $PSScriptRoot '..\.venv\Scripts\python.exe'
if (-not (Test-Path -LiteralPath $python)) { throw 'Project .venv missing. See README.md.' }
if ($TailscaleOnly -and $Address) { throw 'Choose -Address or -TailscaleOnly.' }
$url = 'http://127.0.0.1:18774/'
function Test-VoiceLinkReady {
    try {
        $reply = Invoke-WebRequest -UseBasicParsing -Uri $url -TimeoutSec 2
        return ($reply.StatusCode -eq 200 -and $reply.Content.Contains('<title>VoiceLink 0.3'))
    } catch { return $false }
}
if (-not $Check -and (Test-VoiceLinkReady)) {
    if (-not $NoOpen) { Start-Process $url }
    Write-Host 'Reusing the active VoiceLink receiver.'
    exit 0
}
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
if (-not $Address -and -not $Check) {
    $options = @()
    if (-not $TailscaleOnly) { $options += "--auto-lan" }
    if ($SkipEasyTier) { $options += "--skip-easytier" }
    if (Test-Path -LiteralPath $ts) { $options += @("--tailscale",$ts) }
}
if (-not $options.Count) { throw 'No trusted adapter available. Connect Tailscale or a private home network.' }
if ($Check) { exit 0 }
$file = Join-Path $PSScriptRoot 'receiver.py'
$quoted = @($file) + $options | ForEach-Object { '"' + $_ + '"' }
$proc = Start-Process -FilePath $python -ArgumentList (@('-B') + $quoted) -WindowStyle Hidden -PassThru
for ($i = 0; $i -lt 20; $i++) {
    Start-Sleep -Milliseconds 400
    if ($proc.HasExited) { throw 'Receiver exited. Check if an older receiver is using ports 18773 and 18774.' }
    if (Test-VoiceLinkReady) {
        if (-not $NoOpen) { Start-Process $url }
        Write-Host 'VoiceLink is running. Open the local control page to revoke or stop.'
        exit 0
    }
}
throw 'Receiver did not become ready. Check Tailscale status and local ports.'
