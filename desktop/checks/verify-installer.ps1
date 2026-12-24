# Run only on an ephemeral Windows runner. Never install over a developer's
# desktop shortcut, existing setup, recordings or paired receiver.
$ErrorActionPreference = 'Stop'
if (!$IsWindows -or $env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') {
    throw 'This check requires an isolated GitHub-hosted Windows runner.'
}
$config = Get-Content -LiteralPath "$PSScriptRoot/../tauri.conf.json" -Raw | ConvertFrom-Json
$name = $config.productName
$version = $config.version
$directory = Join-Path $env:LOCALAPPDATA $name
$data = Join-Path $env:LOCALAPPDATA 'VoiceLink'
$key = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\$name"
$links = @(
    (Join-Path ([Environment]::GetFolderPath('Desktop')) "$name.lnk")
    (Join-Path ([Environment]::GetFolderPath('Programs')) "$name.lnk")
)
foreach ($path in @($directory, $data, $key) + $links) {
    if (Test-Path -LiteralPath $path) { throw "Not a clean installer test environment: $path" }
}

# Extract exactly one executable to a fixed filename, never an archive path.
$setup = Join-Path $env:RUNNER_TEMP 'voicelink-setup.exe'
$archive = [IO.Compression.ZipFile]::OpenRead((Join-Path $env:RUNNER_TEMP 'setup.zip'))
try {
    if ($archive.Entries.Count -ne 1 -or $archive.Entries[0].FullName -cne "${name}_${version}_x64-setup.exe") {
        throw "Expected the VoiceLink Studio $version installer."
    }
    [IO.Compression.ZipFileExtensions]::ExtractToFile($archive.Entries[0], $setup)
} finally {
    $archive.Dispose()
}
if ((Get-Item $setup).VersionInfo.ProductVersion -ne $version) { throw 'Setup version mismatch.' }
Write-Host "Installer $version SHA256 $((Get-FileHash $setup).Hash)"

function Invoke-SilentSetup([string]$Path, [string]$Arguments = '/S') {
    $process = Start-Process -FilePath $Path -ArgumentList $Arguments -Wait -PassThru
    if ($process.ExitCode -ne 0) { throw "$Path failed with code $($process.ExitCode)." }
}

# Synthetic markers outside the application folder must survive both operations.
$markers = @('Studio', 'receiver') | ForEach-Object {
    $folder = New-Item -ItemType Directory -Path (Join-Path $data $_) -Force
    $file = Join-Path $folder.FullName 'only-a-test.txt'
    Set-Content -LiteralPath $file -Value ([guid]::NewGuid().ToString())
    Get-FileHash $file
}
Invoke-SilentSetup $setup
$registration = Get-ItemProperty -LiteralPath $key
$program = Join-Path $directory 'voicelink-studio.exe'
$uninstaller = Join-Path $directory 'uninstall.exe'
# The installed path contains spaces. Check the command as Windows receives it.
$uninstallCommand = '"' + $uninstaller + '"'
if ($registration.DisplayName -ne $name -or $registration.DisplayVersion -ne $version -or
    $registration.InstallLocation.Trim('"') -ne $directory -or
    ![string]::Equals($registration.UninstallString, $uninstallCommand, [StringComparison]::OrdinalIgnoreCase) -or
    (Get-Item -LiteralPath $program).VersionInfo.ProductVersion -ne $version) {
    throw 'Unexpected installed version, location or uninstall registration.'
}
$shell = New-Object -ComObject WScript.Shell
foreach ($link in $links) {
    if (!(Test-Path -LiteralPath $link) -or $shell.CreateShortcut($link).TargetPath -ne $program) {
        throw "Missing or incorrect installed shortcut: $link"
    }
}
foreach ($component in @('analysis-bin', 'receiver-bin')) {
    if (!(Test-Path -LiteralPath "$directory\$component\$component.exe" -PathType Leaf)) {
        throw "Missing installed component: $component"
    }
}
Write-Host 'Per-user registration, version, shortcuts and packaged helpers verified.'
& "$PSScriptRoot/verify.ps1" -Program $program
Write-Host 'Installed application passed offline verification.'

# Wait for the actual NSIS worker and capture its exit code. The original
# launcher can otherwise return success after spawning a temporary copy.
# NSIS requires the unquoted install path to be the last part of the command.
$worker = Join-Path $env:RUNNER_TEMP 'voicelink-uninstall.exe'
Copy-Item -LiteralPath $uninstaller -Destination $worker
Invoke-SilentSetup $worker "/S _?=$directory"
foreach ($path in @($program, $uninstaller, $key, $directory) + $links) {
    if (Test-Path -LiteralPath $path) { throw "Uninstaller left a component: $path" }
}
foreach ($marker in $markers) {
    if ((Get-FileHash -LiteralPath $marker.Path).Hash -ne $marker.Hash) {
        throw 'Setup or uninstall changed a synthetic user-data marker.'
    }
}
Write-Host 'Uninstall removed the application and shortcuts, preserving both synthetic data markers.'
