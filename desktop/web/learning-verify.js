// Only used in --verify's isolated database. The opt-in online exercise uses
// a bundled synthetic recording; no project files or production history.
Learn.verify = async function (online) {
  if (!verifying || Learn.error || Learn.catalog.length)
    throw Error("Expected an empty verification classroom");
  Learn.route("home", null);
  if (!$("learnGoal")) throw Error("Missing learning entry");
  const c = Learn.create({
    teacher: "general",
    goal: "我想听出一句话中间的停顿。",
  });
  if (!$("studentText")) throw Error("Missing conversation");
  const track = byId("ref-night");
  if (online) {
    if (track?.file !== "night" || !track.ref)
      throw Error("Missing synthetic lesson track");
    Learn.pickClip(c, Learn.clip(track));
    const request = async (prompt, action) => {
      const n = c.log.length;
      await Learn.say(c, prompt);
      const e = c.log[n];
      if (!e || e.status !== "done" || e.advice.action !== action)
        throw Error(
          "Expected " +
            action +
            " got " +
            (e?.error || e?.advice?.action || e?.status || "no response"),
        );
      if (n > 0 && (!e.reused || e.uploaded.length))
        throw Error("Context reuse failed");
      return e;
    };
    const a = await request(
      "先只回答一个问题。请原样转写这段声音，调用 voice_measure 核对 B 的时长。用 reply 回答，暂时不布置练习。",
      "reply",
    );
    // The measurement tool can succeed on a text-only model. Both phrases
    // must come from the recording. The prompt does not include the expected words.
    const transcript = a.advice.message
      .normalize("NFKC")
      .replace(/[\s\p{P}]/gu, "");
    if (
      a.uploaded.join() !== "B" ||
      !a.trace?.some((t) => t.tool === "voice_measure" && t.success) ||
      !/おやすみまた(?:明日|あした)ね/.test(transcript)
    )
      throw Error("Missing audio or measurement");
    for (const prompt of [
      "请用 interact 写一张简短的交互课件，用滑块选取 B 的播放起点，按钮播放选区，再用按钮将听感交给我确认。只用内置 VL 接口。",
      "我听不出区别。请用 interact 修订刚才的页面，改成两个按钮分别听开头和结尾。给出完整的简短新课件。",
    ]) {
      const e = await request(prompt, "interact");
      if (!e.advice.html.includes("VL.play")) throw Error("Missing playback");
      Learn.showBoard();
      for (let i = 0; i < 50 && !$("boardHost")?.dataset.ready; i++)
        await new Promise((r) => setTimeout(r, 250));
      if (!$("boardHost")?.dataset.ready) throw Error("Lesson did not render");
    }
    await request(
      "今天练到这里，请用 finish 收课，给我一句明天的建议。",
      "finish",
    );
  }
  Learn.finish(c);
  if (!(await Learn.store(c))) throw Error("Lesson write failed");
  Learn.rooms.delete(c.id);
  await Learn.resume(c.id);
  if (
    !Learn.here ||
    Learn.here.id !== c.id ||
    Learn.here.log.length !== c.log.length ||
    Learn.here.closed ||
    !$("studentText")
  )
    throw Error("Lesson recovery failed");
  return {
    storage: true,
    online: !!online,
    actions: c.log.map((e) => e.advice?.action),
    models: c.log.map((e) => e.model),
    uploads: c.log.map((e) => e.uploaded.length),
    cache: c.log.map((e) => e.usage?.cached),
  };
};
