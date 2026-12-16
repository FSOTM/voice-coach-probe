param([Parameter(Mandatory=$true)][string]$Program)
$ErrorActionPreference = 'Stop'
$exe=(Resolve-Path -LiteralPath $Program).Path
$test=Start-Process -FilePath $exe -ArgumentList '--verify' -PassThru
$folder=Join-Path $env:TEMP "VoiceLink-verify-$($test.Id)"
Write-Host "Verification PID $($test.Id)"
if (-not $test.WaitForExit(45000)) { throw "The isolated check did not exit. Inspect $folder." }
if (Test-Path "$folder\startup-error.txt") { throw (Get-Content -Raw "$folder\startup-error.txt") }
$report=Get-Content -Encoding UTF8 -Raw "$folder\startup.json" | ConvertFrom-Json
$report.ui | ConvertTo-Json -Depth 5
if ($test.ExitCode -ne 0 -or -not $report.verify -or $report.ui.error -or -not $report.ui.roundtrip -or -not $report.ui.playback -or $report.ui.screens.Count -ne 8 -or [Math]::Abs($report.ui.analysis - 200) -gt 1) {
    throw "Native integration verification failed."
}
