const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { createInterface } = require("node:readline");

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vl-peer-"));
  const report = path.join(dir, "report");
  fs.writeFileSync(
    path.join(dir, "codex"),
    `#!/usr/bin/env node
const fs=require("fs");
const send=x=>console.log(JSON.stringify(x));
let n=0,closed=[];
require("readline").createInterface({input:process.stdin}).on("line",line=>{
 const {id,method,params:p}=JSON.parse(line);
 const reply=result=>send({id,result});
 if(method==="initialize")return reply({});
 if(method==="thread/start")return reply({thread:{id:"thread"+(++n)},model:"fixture"});
 if(method==="thread/unsubscribe"){closed.push(p.threadId);return reply({status:"unsubscribed"})}
 if(method!=="turn/start")return;
 const {threadId,input}=p,turnId="turn"+id;
 const question=JSON.parse(input[0].text).问题;
 fs.appendFileSync(process.env.REPORT,JSON.stringify({pid:process.pid,closed,files:fs.readdirSync("."),threadId,input,cwd:process.cwd()})+"\\n");
 if(question==="denied")return send({id,error:{code:-1}});
 reply({turn:{id:turnId}});
 const emit=(method,params)=>send({method,params:{threadId,turnId,...params}});
 if(question==="bad")return send({error:{code:-1},id});
 const advice={observation:"o",evidence:"e",exercise:"x",check:"c",repair:"r"};
 if(question==="blank")advice.check="";
 const item={type:"agentMessage",text:JSON.stringify(advice)};
 emit("item/completed",{item});
 if(question==="late")emit("item/completed",{turnId:"previous",item:{...item,text:"old"}});
 if(question==="failed")return emit("turn/completed",{turn:{id:turnId,status:"failed"}});
 emit("item/completed",{threadId:"other",item:{...item,text:"not valid"}});
 if(question!=="missing")emit("thread/tokenUsage/updated",{tokenUsage:{modelContextWindow:100,last:{inputTokens:60,totalTokens:question==="partial"?undefined:question==="full"?80:64,cachedInputTokens:45,outputTokens:4}}});
 if(question==="full")emit("thread/tokenUsage/updated",{turnId:"older",tokenUsage:{modelContextWindow:100,last:{totalTokens:2}}});
 if(question==="malformed")return emit("turn/completed",{});
 emit("turn/completed",{turn:{id:question==="wrong"?"other":turnId,status:"completed"}});
});`,
    { mode: 0o700 },
  );
  // Advance wall time deterministically, leaving the actual idle policy unchanged.
  fs.writeFileSync(
    path.join(dir, "clock.cjs"),
    `const fs=require("fs"); Date.now=()=>Number(fs.readFileSync(process.env.CLOCK,"utf8"))`,
  );
  const clock = path.join(dir, "clock");
  const setTime = (n) => fs.writeFileSync(clock, String(n));
  setTime(0);
  const proc = spawn(
    process.execPath,
    ["-r", path.join(dir, "clock.cjs"), path.join(__dirname, "../coach.cjs")],
    {
      env: {
        PATH: dir + ":" + path.dirname(process.execPath),
        CLOCK: clock,
        REPORT: report,
      },
      stdio: ["pipe", "pipe", "inherit"],
    },
  );
  const exit = once(proc, "exit");
  t.after(() => {
    proc.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const lines = createInterface({ input: proc.stdout })[Symbol.asyncIterator]();
  async function ask(teacher, question, key = "k", audio = [], extra = {}) {
    proc.stdin.write(
      JSON.stringify(
        question === "forget"
          ? { forget: teacher }
          : {
              session: { teacher, key },
              lesson: { 专业: teacher, 问题: question, 近期对话: ["recent"] },
              audio,
              ...extra,
            },
      ) + "\n",
    );
    for (;;) {
      const { value, done } = await lines.next();
      assert(!done, "bridge closed without a response");
      if (value.startsWith("VL1 ")) return JSON.parse(value.slice(4));
    }
  }
  return {
    ask,
    setTime,
    async close() {
      proc.stdin.end();
      assert.equal((await exit)[0], 0);
      const rows = fs
        .readFileSync(report, "utf8")
        .trim()
        .split("\n")
        .map((x) => JSON.parse(x));
      assert(rows.every((x) => x.files.length === 0 && !fs.existsSync(x.cwd)));
      return rows;
    },
  };
}
const opts = { skip: process.platform === "win32", timeout: 12000 };
test(
  "only explicitly missing material is appended to a live session",
  opts,
  async (t) => {
    const { ask, close, setTime } = fixture(t);
    setTime(5000);
    await ask("actor", "first", "k");
    setTime(4999);
    const lesson = {
      专业: "actor",
      问题: "follow",
      要求原会话: true,
      带练补充: { 反馈: [], 原音轮次: [2] },
    };
    assert(
      (
        await ask("actor", "follow", "k", ["Qg==", "Mg=="], {
          lesson,
          historyCount: 1,
        })
      ).reused,
    );
    assert((await ask("actor", "again", "k")).reused);
    const rows = await close();
    assert.equal(rows.length, 3);
    assert.equal(rows[0].threadId, rows[1].threadId);
    assert.match(rows[1].input[3].text, /历史第 2/);
    assert.deepEqual(
      JSON.parse(rows[1].input[0].text).带练补充,
      lesson.带练补充,
    );
    assert.deepEqual(JSON.parse(rows[2].input[0].text), { 问题: "again" });
  },
);
test(
  "B/A in memory, hot turns, teacher isolation, expiry, capacity, consent and usage",
  opts,
  async (t) => {
    const { ask, setTime, close } = fixture(t);
    const first = await ask("actor", "one", "k", ["Qg==", "QQ=="]);
    assert.equal(first.advice.exercise, "x");
    assert.equal(first.reused, false);
    assert.equal(first.usage.cached, 45);
    assert.equal((await ask("second", "two")).reused, false);
    setTime(3599999);
    assert.equal((await ask("actor", "three")).reused, true);
    setTime(7199999);
    assert.equal((await ask("actor", "four")).reused, false);
    assert.equal((await ask("actor", "full")).active, false);
    assert.equal((await ask("actor", "five")).reused, false);
    assert.equal((await ask("actor", "six", "new")).reused, false);
    assert.equal((await ask("actor", "forget")).ok, true);
    assert.equal((await ask("actor", "seven", "new")).reused, false);
    assert.equal((await ask("actor", "off", "")).active, false);
    assert.equal((await ask("actor", "missing")).usage, null);
    const rows = await close();
    assert.equal(new Set(rows.map((x) => x.pid)).size, 1);
    assert.equal(rows[0].threadId, rows[2].threadId);
    assert.notEqual(rows[0].threadId, rows[1].threadId);
    assert.deepEqual(
      rows[0].input.filter((x) => x.type === "audio").map((x) => x.url),
      ["data:audio/wav;base64,Qg==", "data:audio/wav;base64,QQ=="],
    );
    assert.equal(rows[2].input.length, 1);
    assert.deepEqual(JSON.parse(rows[2].input[0].text), { 问题: "three" });
    assert.deepEqual(JSON.parse(rows[3].input[0].text).近期对话, ["recent"]);
  },
);
for (const question of ["wrong", "bad", "malformed"])
  test("reject " + question + " without retry", opts, async (t) => {
    const { ask, close } = fixture(t);
    assert.ok((await ask("actor", question)).error);
    assert.equal((await close()).length, 1);
  });
test("invalid feedback closes only that classroom", opts, async (t) => {
  const { ask, close } = fixture(t);
  await ask("actor", "one");
  assert.ok((await ask("second", "blank")).ended);
  assert.equal((await ask("actor", "two")).reused, true);
  assert.equal((await ask("second", "retry")).reused, false);
  await close();
});
test(
  "single-use releases only temporary audio, preserving the original classroom",
  opts,
  async (t) => {
    const { ask, close } = fixture(t);
    await ask("actor", "one", "k", ["Qg=="]);
    const isolated = await ask("actor", "two", "", ["QQ=="]);
    assert(!isolated.reused && !isolated.active);
    assert.equal((await ask("actor", "three", "k")).reused, true);
    const [old, once, next] = await close();
    assert.notEqual(old.threadId, once.threadId);
    assert.equal(next.threadId, old.threadId);
    assert.deepEqual(once.closed, []);
    assert.deepEqual(next.closed, [once.threadId]);
    assert.equal(next.input.length, 1);
  },
);
for (const telemetry of ["missing", "partial"])
  test(
    "24 local records with " +
      telemetry +
      " telemetry do not limit a classroom",
    opts,
    async (t) => {
      const { ask, close } = fixture(t);
      for (let i = 1; i <= 24; i++)
        assert.equal((await ask("actor", telemetry)).active, true);
      assert.equal((await ask("actor", "missing")).round, 25);
      await close();
    },
  );
test(
  "same teacher, different courses, guided and assisted modes, note deltas and reset",
  opts,
  async (t) => {
    const { ask, setTime, close } = fixture(t);
    const send = (key, fields = {}) =>
      ask("actor", "custom", key, [], {
        lesson: { 专业: "actor", 问题: "continue", ...fields },
      });
    await send("a", { 学员笔记: "private", 教学记忆: "memory" });
    await send("b");
    setTime(3500000);
    assert.equal((await send("a", { 要求原会话: true })).round, 2);
    setTime(3700000);
    assert.equal(
      (await send("a", { 要求原会话: true, 学员笔记: "private" })).round,
      3,
    );
    assert.equal(
      (await send("a", { 要求原会话: true, 学员笔记: "changed" })).round,
      4,
    );
    await send("b");
    await ask("actor", "targeted", "", [], { forget: "actor", key: "b" });
    assert.equal((await send("a", { 要求原会话: true })).round, 5);
    assert((await send("b", { 要求原会话: true })).error);
    await ask("actor", "forget");
    assert((await send("a", { 要求原会话: true })).error);
    const rows = await close();
    assert.equal(rows.length, 7);
    for (const i of [2, 3, 4, 6])
      assert.equal(rows[i].threadId, rows[0].threadId);
    assert.notEqual(rows[1].threadId, rows[5].threadId);
    assert(!JSON.stringify(rows.slice(1)).includes("private"));
    assert.deepEqual(JSON.parse(rows[4].input[0].text), {
      问题: "continue",
      学员笔记: "changed",
    });
  },
);
test(
  "failed turns leave other teachers live; late answers stay isolated",
  opts,
  async (t) => {
    const { ask, close } = fixture(t);
    await ask("actor", "one");
    for (const fail of ["denied", "failed"]) {
      assert.ok((await ask("second", fail)).ended);
      const next = await ask("actor", "late");
      assert(next.reused);
      assert.equal(next.advice.exercise, "x");
    }
    await close();
  },
);
test(
  "resume labels historical takes only once and refuses silent cold restart",
  opts,
  async (t) => {
    const { ask, setTime, close } = fixture(t);
    const next = {
      lesson: { 专业: "actor", 问题: "continue", 要求原会话: true },
    };
    const result = await ask(
      "actor",
      "resume",
      "course",
      ["Qg==", "MQ==", "Mg=="],
      { historyCount: 2 },
    );
    assert(!result.reused);
    assert((await ask("actor", "continue", "course", ["Qw=="], next)).reused);
    setTime(3600000);
    assert.match(
      (await ask("actor", "continue", "course", ["Qw=="], next)).error,
      /原会话已失效/,
    );
    const rows = await close();
    assert.equal(rows.length, 2);
    assert.match(rows[0].input[3].text, /历史第 1/);
    assert.match(rows[0].input[5].text, /历史第 2/);
    assert.equal(rows[1].input.length, 3);
  },
);
