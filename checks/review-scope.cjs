// Describe the exact branch under review. Never post comments, push or waive review.
const { execFileSync } = require("node:child_process");

function git(...args) {
  return execFileSync("git", args, {
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  }).trimEnd();
}
function revision(ref) {
  return git("rev-parse", "--verify", "--end-of-options", ref + "^{commit}");
}
function inspect(ref = "origin/main") {
  const target = revision(ref);
  const head = revision("HEAD");
  const base = git("merge-base", target, head);
  if (base === head) throw Error("没有待审提交，请核对目标分支");
  const status = git("status", "--porcelain", "--untracked-files=normal");
  if (status) throw Error("工作树或暂存区还有改动，不能据此确认最终 HEAD");
  const history = git(
    "rev-list",
    "--reverse",
    "--topo-order",
    target + ".." + head,
  ).split("\n");
  const forbidden =
    /(^|\/)(data|captures|\.venv|portable_tools|\.env(?:\.[^/]*)?|phone\.sha256|auth\.json|studio\.sqlite3[^/]*)(\/|$)|\.(wav|mp3|webm|m4a|flac|ogg|aac|opus|3gp|amr|aiff?|wma|mp4|sqlite3?|db|pem|jks|keystore|pfx|key|apk|exe)$/i;
  const touched = new Set();
  console.log({ target, base, head });
  for (const commit of history) {
    const paths = git(
      "diff-tree",
      "--root",
      "-m",
      "-r",
      "--no-commit-id",
      "--no-renames",
      "--name-only",
      "-z",
      commit,
    )
      .split("\0")
      .filter(Boolean);
    if (paths.some((p) => forbidden.test(p)))
      throw Error(
        "提交 " +
          commit +
          " 涉及录音、个人目录、密钥或安装包。请在本机核实，禁止推送。",
      );
    console.log(
      git("show", "-s", "--format=%h %p %s", commit),
      paths.length,
      "paths",
    );
    for (const path of paths) touched.add(path);
  }
  git("diff", "--check", base, head);
  console.log(git("diff", "--stat", base, head));
  const review = [...touched].some((path) => !path.endsWith(".md"));
  console.log(
    review
      ? "含非文档改动，需要独立审查。"
      : "仅 Markdown，请人工确认是否改变执行行为。",
  );
  console.log("仅核验范围和文件路径。仍需逐笔检查内容、独立审查与对应验证。");
  return { base, head, history, review };
}
if (require.main === module) {
  try {
    inspect(process.argv[2]);
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
module.exports = { inspect };
