const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

test("完整历史中的敏感路径、净差异以及工作树状态分开检查", (t) => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "vl-scope-"));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  const scope = (...args) =>
    execFileSync(
      process.execPath,
      [path.join(__dirname, "review-scope.cjs"), "base", ...args],
      { cwd, encoding: "utf8", stdio: "pipe" },
    );
  const put = (name, data) => fs.writeFileSync(path.join(cwd, name), data);
  git("init", "-q");
  git("config", "user.name", "Test Fixture");
  git("config", "user.email", "test@example.invalid");
  git("config", "commit.gpgsign", "false");
  put("note.md", "base\n");
  git("add", "note.md");
  git("commit", "-qm", "initial");
  git("tag", "base");
  assert.throws(scope, /没有待审提交/);
  put("note.md", "changes\n");
  git("commit", "-qam", "docs: example");
  assert.match(scope(), /仅 Markdown/);
  const submitted = git("rev-parse", "HEAD");
  put("worker.js", "// test\n");
  assert.throws(scope, /还有改动/);
  git("add", "worker.js");
  git("commit", "-qm", "feat: example");
  const report = scope();
  assert.match(report, /需要独立审查/);
  assert.match(report, /docs: example/);
  const earlier = scope(submitted);
  assert.match(earlier, /仅 Markdown/);
  assert.doesNotMatch(earlier, /feat: example/);
  fs.mkdirSync(path.join(cwd, "src/data"), { recursive: true });
  put("src/data/example.json", "{}\n");
  git("add", "src/data/example.json");
  git("commit", "-qm", "example asset");
  assert.match(scope(), /需要独立审查/);
  put("test.WAV", "fixture");
  git("add", "test.WAV");
  git("commit", "-qm", "intermediate");
  git("rm", "test.WAV");
  git("commit", "-qm", "remove fixture");
  assert.throws(scope, /禁止推送/);
});

test("个人数据库副本和原始音频路径不能混入代码", () => {
  const { isPrivatePath } = require("./review-scope.cjs");
  for (const file of [
    "data/session.json",
    "dev.env",
    "dev.env~",
    "server/dev.env.bak",
    ".env.local",
    "prod.env.example",
    "nested/phone.sha256",
    "signing/password",
    "backup/signing/voicelink.p12",
    "backup/voicelink.P12",
    "backup/password",
    "signing/cert.sha256",
    "paired.json.bak",
    "issuer.pem.2026-12-16",
    "paired.json.2026-12-16",
    "phone.sha256.bak.1",
    "clip.wav.bak1",
    "clip.wav (1)",
    "clip.wav - 副本",
    "clip.wav.save",
    "clip.wav-20261216",
    "clip.wav_bak",
    "paired.json-old",
    "clip.wav2",
    "clip-old.1234.wav",
    "clip.wav.gz",
    "archive/voice.db.gz",
    "issuer.pem.gz",
    "clip.wav.2026-12-16.tar.xz",
    "studio.db-wal.zip.bak.1",
    "server/.env-20261216",
    "dev.env_bak",
    "studio.db-wal.2",
    "voice.p12.rej",
    "copy/paired.json.orig",
    "receiver/issuer.pem.backup",
    "record.wav.backup",
    "key.p12.20261216.bak",
    "signing/password.orig",
    "copy.wav.tmp",
    "paired.json",
    "android/paired.part",
    "phone/paired.JSON",
    "audio/" + "f".repeat(64) + ".part",
    "takes/1735300000000-" + "f".repeat(64) + ".local.part",
    "cache/voice.part",
    "take.PCM",
    "library.db-wal",
    "dir/x.sqlite3-shm",
    "x.db-journal",
    "a.caf",
  ])
    assert.ok(isPrivatePath(file), file);
  assert.equal(isPrivatePath("src/data/definitions.json"), false);
  assert.equal(isPrivatePath("docs/unpaired.json"), false);
  assert.equal(isPrivatePath("sign-apk.sh"), false);
  assert.equal(isPrivatePath("environment.ts"), false);
  assert.equal(isPrivatePath("manual.md.orig"), false);
  assert.equal(isPrivatePath("docs/manual.md.tar.gz"), false);
  assert.equal(isPrivatePath("lib/wave.waveform.js"), false);
  assert.equal(isPrivatePath("docs/keyboard.keys.md"), false);
  assert.equal(isPrivatePath("tests/unpaired.json.2026-12-16"), false);
  for (const file of [
    "app/signing.gradle", "src/password.ts", "Header.part.tsx",
    "schema.db.ts", "config.key.json", "audio.raw.test.js",
  ])
    assert.equal(isPrivatePath(file), false, file);
});
