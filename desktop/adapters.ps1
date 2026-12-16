foreach ($card in (Get-NetAdapter | Where-Object Status -eq 'Up')) {
    $profile = Get-NetConnectionProfile -InterfaceIndex $card.ifIndex -ErrorAction SilentlyContinue
    if ($profile.NetworkCategory -ne 'Private') { continue }
    if ($card.HardwareInterface) { $kind = 'lan' }
    elseif ($card.InterfaceDescription -match '^EasyTier') { $kind = 'easytier' }
    else { continue }
    foreach ($ip in (Get-NetIPAddress -InterfaceIndex $card.ifIndex -AddressFamily IPv4 -AddressState Preferred -ErrorAction SilentlyContinue)) {
        if ($ip.IPAddress -match '^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)') {
            Write-Output "$kind $($ip.IPAddress)/$($ip.PrefixLength)"
        }
    }
}
