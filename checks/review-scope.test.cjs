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
  const scope = () =>
    execFileSync(
      process.execPath,
      [path.join(__dirname, "review-scope.cjs"), "base"],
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
  put("worker.js", "// test\n");
  assert.throws(scope, /还有改动/);
  git("add", "worker.js");
  git("commit", "-qm", "feat: example");
  const report = scope();
  assert.match(report, /需要独立审查/);
  assert.match(report, /docs: example/);
  put("test.WAV", "fixture");
  git("add", "test.WAV");
  git("commit", "-qm", "intermediate");
  git("rm", "test.WAV");
  git("commit", "-qm", "remove fixture");
  assert.throws(scope, /禁止推送/);
});
