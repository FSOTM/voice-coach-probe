import fs from "node:fs";
const app = "src-tauri/gen/android/app";
const source = app + "/src/main";
function edit(file, pattern, replacement) {
  const text = fs.readFileSync(file, "utf8");
  if (!pattern.test(text)) throw Error("Tauri template mismatch in " + file);
  fs.writeFileSync(file, text.replace(pattern, replacement));
}
edit(
  source + "/AndroidManifest.xml",
  /<application\b/,
  `
    <uses-permission android:name="android.permission.RECORD_AUDIO" />
    <uses-permission android:name="android.permission.CAMERA" />
    <uses-permission android:name="android.permission.ACCESS_LOCAL_NETWORK" />
    <uses-feature android:name="android.hardware.camera" android:required="false"/>
    <application`,
);
edit(
  app + "/build.gradle.kts",
  /dependencies\s*\{/,
  'dependencies {\n    implementation("com.journeyapps:zxing-android-embedded:4.3.0")',
);
const manifest = source + "/AndroidManifest.xml";
fs.writeFileSync(
  manifest,
  fs
    .readFileSync(manifest, "utf8")
    .replace(/android:allowBackup="true"/g, 'android:allowBackup="false"'),
);
fs.mkdirSync(source + "/java", { recursive: true });
fs.copyFileSync("android/StudioPlugin.kt", source + "/java/StudioPlugin.kt");
edit(
  manifest,
  /<\/application>/,
  `    <activity
        xmlns:tools="http://schemas.android.com/tools"
        android:name="com.journeyapps.barcodescanner.CaptureActivity"
        android:screenOrientation="portrait"
        tools:replace="android:screenOrientation" />
    </application>`,
);
edit(
  source + "/res/values/strings.xml",
  /(<string name="app_name">)[^<]+/,
  "$1VoiceLink 录音",
);
