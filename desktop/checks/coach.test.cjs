const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { spawnSync } = require("node:child_process");

// WSL/Linux fixture: replace Codex with an offline protocol peer, never an installed CLI.
test(
  "teacher bridge keeps B/A in memory and handles malformed replies",
  { skip: process.platform === "win32" },
  (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vl-peer-"));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const tool = path.join(dir, "codex");
    fs.writeFileSync(
      tool,
      `#!/usr/bin/env node
const fs=require('node:fs');
const send=x=>console.log(JSON.stringify(x));
require("node:readline").createInterface({input:process.stdin}).on("line",line=>{
 const msg=JSON.parse(line);
 if(msg.id===1)send({id:1,result:{}});
 if(msg.id===2)send({id:2,result:{thread:{id:"isolated"},model:"fixture"}});
 if(msg.id!==3)return;
 const input=msg.params.input;
 fs.writeFileSync(process.env.REPORT,JSON.stringify({files:fs.readdirSync("."),input,cwd:process.cwd()}));
 if(process.env.FAIL)return send({method:"turn/completed",params:{}});
 const advice={observation:"o",evidence:"e",exercise:"x",check:"c",repair:"r"};
 send({method:"item/completed",params:{item:{type:"agentMessage",text:JSON.stringify(advice)}}});
 send({method:"turn/completed",params:{turn:{status:"completed"}}});
});`,
      { mode: 0o700 },
    );
    for (const fail of ["", "yes"]) {
      const report = path.join(dir, fail ? "error.json" : "success.json");
      const proc = spawnSync(
        process.execPath,
        [path.join(__dirname, "../coach.cjs")],
        {
          input: JSON.stringify({
            lesson: { question: "test" },
            audio: ["Qg==", "QQ=="],
          }),
          env: {
            PATH: dir + ":" + path.dirname(process.execPath),
            REPORT: report,
            FAIL: fail,
          },
          encoding: "utf8",
          timeout: 8000,
        },
      );
      assert.equal(proc.status, 0, proc.stderr);
      const seen = JSON.parse(fs.readFileSync(report));
      assert.deepEqual(seen.files, []);
      assert(!fs.existsSync(seen.cwd));
      assert.deepEqual(
        seen.input.filter((x) => x.type === "audio").map((x) => x.url),
        ["data:audio/wav;base64,Qg==", "data:audio/wav;base64,QQ=="],
      );
      const reply = JSON.parse(proc.stdout.trim().split("\n").at(-1));
      if (fail) assert.ok(reply.error);
      else assert.equal(reply.advice.exercise, "x");
    }
  },
);
