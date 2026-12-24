param([Parameter(Mandatory=$true)][string]$Program, [switch]$Coach, [switch]$Lesson)
$ErrorActionPreference = 'Stop'
$exe=(Resolve-Path -LiteralPath $Program).Path
$launchArgs=@('--verify')
if ($Coach) { $launchArgs+='--verify-coach' }
if ($Lesson) { $launchArgs+='--verify-lesson' }
$test=Start-Process -FilePath $exe -ArgumentList $launchArgs -PassThru
$folder=Join-Path $env:TEMP "VoiceLink-verify-$($test.Id)"
Write-Host "Verification PID $($test.Id)"
$timeout=if ($Lesson) { 950000 } else { 320000 }
if (-not $test.WaitForExit($timeout)) { throw "The isolated check did not exit. Inspect $folder." }
if (Test-Path "$folder\startup-error.txt") { throw (Get-Content -Raw "$folder\startup-error.txt") }
$report=Get-Content -Encoding UTF8 -Raw "$folder\startup.json" | ConvertFrom-Json
$report.ui | ConvertTo-Json -Depth 5
if (!$report.ui.lesson.storage -or ($Lesson -and !$report.ui.lesson.online)) { throw "Adaptive lesson verification failed." }
if ($test.ExitCode -ne 0 -or -not $report.verify -or $report.ui.error -or -not $report.ui.courseware -or -not $report.ui.roundtrip -or -not $report.ui.playback -or $report.ui.screens.Count -ne 9 -or !$report.ui.teachers -or ($Coach -and !$report.ui.coachAnswer.observation) -or [Math]::Abs($report.ui.analysis - 200) -gt 1) {
    throw "Native integration verification failed."
}
if ($Coach) {
    $samples = Get-Content -Encoding UTF8 -Raw (Join-Path $PSScriptRoot '../samples.json') | ConvertFrom-Json
    $night = $null
    foreach ($sample in $samples) { if ($sample[0] -eq 'night') { $night = $sample; break } }
    if (!$night) { throw "Missing synthetic reference." }
    $expected = $night[3] -replace '[\p{P}\s]', ''
    foreach ($answer in @($report.ui.coachAnswer.observation, $report.ui.coachAnswer.followUp)) {
        $actual = [string]$answer -replace '[\p{P}\s]', ''
        if (!$expected -or !$actual.Contains($expected)) { throw "Missing expected synthetic line in coach response." }
    }
}
