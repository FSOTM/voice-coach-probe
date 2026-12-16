$ErrorActionPreference='Stop'
$folder = Join-Path $env:VL_HOME 'samples'
Add-Type -AssemblyName System.Speech
$voice = New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
    $names=$voice.GetInstalledVoices() | ForEach-Object { $_.VoiceInfo.Name }
    $rows = $env:VL_SAMPLES | ConvertFrom-Json
    foreach ($row in $rows) {
        $name="Microsoft $($row[1]) Desktop"
        $file = Join-Path $folder ($row[0]+'.wav')
        if (($names -notcontains $name) -or (Test-Path -LiteralPath $file)) { continue }
        $voice.SelectVoice($name)
        $voice.Rate=[int]$row[2]
        $voice.SetOutputToWaveFile("$file.part")
        $voice.Speak($row[3])
        $voice.SetOutputToNull()
        Move-Item -LiteralPath "$file.part" -Destination $file
    }
} finally { $voice.Dispose() }
