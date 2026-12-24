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
let n=0,closed=[],tool,interrupted,delayed;
require("readline").createInterface({input:process.stdin}).on("line",line=>{
 const {id,method,params:p,result}=JSON.parse(line);
 if(result&&tool){const resume=tool;tool=null;return resume(result)}
 const reply=result=>send({id,result});
 if(method==="initialize")return reply({});
 if(method==="thread/start"){
   if(p.dynamicTools&&p.dynamicTools.map(x=>x.name).join(",")!=="voice_index,voice_measure,voice_material")throw Error("bad tool set");
   return reply({thread:{id:"thread"+(++n)},model:"fixture"})
 }
 if(method==="turn/interrupt"){
   if(delayed){const sendAck=delayed;delayed=null;sendAck({});}
   if(interrupted?.slow)delayed=reply;
   else reply({});
   interrupted?.();return
 }
 if(method==="thread/unsubscribe"){closed.push(p.threadId);return reply({status:"unsubscribed"})}
 if(method!=="turn/start")return;
 const {threadId,input}=p,turnId="turn"+id;
 const data=JSON.parse(input[0].text);
 const question=data.问题||data.student;
 fs.appendFileSync(process.env.REPORT,JSON.stringify({pid:process.pid,closed,files:fs.readdirSync("."),threadId,input,cwd:process.cwd()})+"\\n");
 if(question==="denied")return send({id,error:{code:-1}});
 reply({turn:{id:turnId}});
 const emit=(method,params)=>send({method,params:{threadId,turnId,...params}});
 if(data.student){
    function complete(evidence){
      const advice={action:"reply",message:"ready",evidence,task:"",plan:"",memory:"",html:"",mentor:"",choices:[]};
      if(question==="invalid")advice.action="notAnAction";
      emit("item/completed",{item:{type:"agentMessage",text:JSON.stringify(advice)}});
      emit("turn/completed",{turn:{id:turnId,status:"completed"}})
    }
    if(question==="cancel"||question==="cancel-late"){
      const timer=setTimeout(()=>complete("not cancelled"),1000);
      interrupted=()=>{
        clearTimeout(timer);
        emit("turn/completed",{turn:{id:turnId,status:"interrupted"}})
      };
      interrupted.slow=question==="cancel-late";
      return
    }
    if(!question.startsWith("tool"))return complete("");
    const name=question==="tool-unknown"?"shell":"voice_measure";
    tool=res=>{
      emit("item/completed",{item:{type:"dynamicToolCall"}});
      complete(res.success?res.contentItems[0].text:"unavailable")
    };
    send({id:"query",method:"item/tool/call",params:{tool:name,threadId,turnId,callId:"query1",arguments:{slot:question==="toolA"?"A":"B"}}});
    return
 }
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
  async function ask(
    teacher,
    question,
    key = "k",
    audio = [],
    extra = {},
    cancelId,
  ) {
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
      ) +
        "\n" +
        (cancelId ? JSON.stringify({ cancel: cancelId }) + "\n" : ""),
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
    async interrupt(id, count = 1) {
      for (let i = 0; i < 150; i++) {
        if (
          fs.existsSync(report) &&
          fs
            .readFileSync(report, "utf8")
            .split("\n")
            .filter((row) => row.includes("cancel")).length >= count
        ) {
          proc.stdin.write(JSON.stringify({ cancel: id }) + "\n");
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      assert.fail("turn did not start");
    },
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
const adaptive = (student, requestId, fields = {}) => ({
  lesson: {
    protocol: "studio.v2",
    profile: { name: "solo" },
    requestId,
    turn: { student, attached: [] },
    continuation: { hint: "new session only" },
    resources: {
      tracks: [{ slot: "B", duration: 2, measurement: { duration: 2 } }],
      pages: [],
    },
    ...fields,
  },
});
test(
  "adaptive scopes, idle reuse, duplicate id and separate requests",
  opts,
  async (t) => {
    const { ask, setTime, close } = fixture(t);
    const run = (q, id, key = "room", fields) =>
      ask("adaptive", q, key, [], adaptive(q, id, fields));
    const first = await run("toolB", "1");
    assert.deepEqual(first.trace, [
      { tool: "voice_measure", label: "B", success: true },
    ]);
    assert.equal(JSON.parse(first.advice.evidence).duration, 2);
    setTime(7200000);
    const second = await run("toolA", "2", "room", { 要求原会话: true });
    assert(second.reused);
    assert.equal(second.advice.evidence, "unavailable");
    assert.equal(second.trace[0].success, false);
    const replay = await run("toolB", "2");
    assert(replay.error && !replay.ended);
    assert(!(await run("private", "3", "")).active);
    assert((await run("new goal", "4")).reused);
    assert((await run("invalid", "5")).ended);
    assert((await run("lost", "6", "room", { 要求原会话: true })).error);
    const rows = await close();
    assert.equal(rows.length, 5);
    assert.equal(rows[0].threadId, rows[3].threadId);
    assert.notEqual(rows[0].threadId, rows[2].threadId);
    assert.match(JSON.parse(rows[2].input[0].text).oneOff, /独立提问/);
    assert.equal(JSON.parse(rows[3].input[0].text).oneOff, undefined);
    assert.equal(JSON.parse(rows[1].input[0].text).profile, undefined);
    assert.equal(JSON.parse(rows[1].input[0].text).continuation, undefined);
    assert(!JSON.stringify(rows).includes("measurement"));
  },
);
test(
  "interrupt does not resend or discard the teacher's previous turns",
  opts,
  async (t) => {
    const { ask, interrupt, close } = fixture(t);
    const run = (q, id) => ask("adaptive", q, "room", [], adaptive(q, id));
    await run("first", "1");
    const turn = run("cancel", "2");
    await interrupt("2");
    assert((await turn).cancelled);
    assert((await run("keep", "3")).reused);
    assert.equal((await close()).length, 3);
  },
);
test(
  "cancelling a queued request in the same read prevents submission",
  opts,
  async (t) => {
    const { ask, close } = fixture(t);
    await ask("adaptive", "first", "room", [], adaptive("first", "q1"));
    const result = await ask(
      "adaptive",
      "queued",
      "room",
      [],
      adaptive("queued", "q2"),
      "q2",
    );
    assert.equal(result.cancelled, true);
    assert.equal(result.submitted, false);
    assert.equal(result.active, true);
    assert(
      (await ask("adaptive", "follow", "room", [], adaptive("follow", "q3")))
        .reused,
    );
    const rows = await close();
    assert.equal(rows.length, 2);
    assert(!JSON.stringify(rows).includes("queued"));
  },
);
test(
  "a slow interrupt acknowledgement does not block the next cancellation",
  opts,
  async (t) => {
    const { ask, interrupt, close } = fixture(t);
    const run = (q, id) => ask("adaptive", q, "room", [], adaptive(q, id));
    await run("first", "1");
    const slow = run("cancel-late", "2");
    await interrupt("2");
    assert((await slow).cancelled);
    const second = run("cancel", "3");
    await interrupt("3", 2);
    assert((await second).cancelled);
    assert((await run("follow", "4")).reused);
    assert.equal((await close()).length, 4);
  },
);
test("unexpected tool request fails closed", opts, async (t) => {
  const { ask, close } = fixture(t);
  assert(
    (await ask("adaptive", "bad", "room", [], adaptive("tool-unknown", "bad")))
      .error,
  );
  assert.equal((await close()).length, 1);
});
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
