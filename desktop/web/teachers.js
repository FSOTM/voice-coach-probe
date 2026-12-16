// Only a selected unit is included in a request. No paths or executable preset fields.
const teacherPacks = {
  switch: {
    name: "声线自由控制",
    focus: "切换、保持与复现",
    method:
      "先请学员说出两种声音最容易区分的一点。分开检验找到声音、切换后恢复、换句后保持。按相同设备、台词和表达意图比较，只在连续两次可复现时才建议换句。",
    source: "声线切换研究与同句对照练习 · 项目研究 04、13",
    metrics: ["pitch", "iqr", "rms", "brightness", "phrase"],
    units: [
      {
        title: "找到两个版本",
        line: "明天你也来吗？",
        action:
          "先像平常一样问一遍。再想象突然见到朋友，带一点笑意说「咦，明天你也来吗？」。最后去掉「咦」，把两种问法各录一遍。",
        check: "只听「明天」和「也来吗」。能在这两处说出同一个差别吗？",
        repair: "若只是第二次更响，回到原音量，只练「明天」。",
        detail:
          "音高、速度或音量也可能带来差别。先分清哪一项变了，避免把整体差别直接称作音色变化。",
      },
      {
        title: "切换后找回来",
        line: "我把蓝伞放到门边了。",
        action:
          "选两个舒服的版本，叫作 A 和 B。保持同样的语气，按 A、B、B、A 说四遍，每次留一拍。",
        check: "开头和结尾的 A 还像吗？两个 B 彼此接近吗？",
        repair: "如果只有切换后找不回，多停一拍，先用「蓝伞」来回试。",
        detail:
          "区分连续重复和换声后的重复。两条录音只能观察局部差别，不能直接证明保持能力。",
      },
      {
        title: "换句仍能保持",
        line: "别忘了带上钥匙。",
        action:
          "先听一遍喜欢的版本，换新句说一次。然后不听参考，直接回答「出门还要带什么？」",
        check: "比较原句、新句和即兴回答，标出特征从哪个词开始消失。",
        repair: "只在照读时能保持，就给即兴回答定一个开头，再逐渐撤掉提示。",
        detail:
          "只比较同一个人的复现情况。提示前后分开记录，隔天第一次先不放示范。",
      },
    ],
  },
  feminine: {
    name: "女性化声音",
    focus: "轻柔、明亮与日常表达",
    method:
      "先确认本人想保留的听感，重视轻松、清晰与长期可用性。把音高、音量、元音、气声和听感轻重分开说明。不得用单项指标判断性别、声带状态或达标与否。",
    source: "个人目标与声线自练手册 · 项目研究 01、12、13",
    metrics: ["pitch", "rms", "brightness", "hnr", "f1", "f2"],
    units: [
      {
        title: "轻一点也要清楚",
        line: "咪，明天见。",
        action:
          "用日常音量说「咪」。从稍高一点的位置发短短的 m 音，轻轻滑回刚才的「咪」，接上「明天见」。再去掉开头，直接说一遍。",
        check:
          "只听「明天见」。字还清楚吗？是有声的部分变轻柔，还是整句变小声了？",
        repair: "如果风声盖过字，先取消刻意送气，用原音量清楚地说一个「明」。",
        detail:
          "谐噪比会受底噪影响，不能单独判定气声或声带闭合。以舒服、清楚、能复现为先。",
      },
      {
        title: "保留亮度和字音",
        line: "今天下午，门口见。",
        action:
          "自然说一次，再用像看到熟人那样的轻微笑意说「今天」。保留清楚的元音，接回全句，尽量保持起音高度。",
        check: "回听相同的两个字。变亮时是否也明显升高或变响了？",
        repair: "若字音变扁，把嘴角的动作减半，单独说「今天」，再接回去。",
        detail:
          "只在相同元音和设备下辅助参考共振峰。频带比、音高都可能与听感一起变化。",
      },
      {
        title: "降一点仍像自己",
        line: "おはよう。今日は何するの？",
        action:
          "先录自己喜欢而且轻松的版本。想象朋友就在身边，再用略低一点的开头说一遍，保留原来最喜欢的一个特点。",
        check:
          "分别听「おはよう」和后半句。是整体稍低，还是只有最后一个字低？喜欢的特点在哪个词丢失？",
        repair:
          "若一降就丢掉原来的感觉，先在两个版本中间选一个更小的变化，只练问候。",
        detail:
          "音高下降与音色保持分开检验。可以用同义方言或中文短句，保留自然字调。不指定目标 Hz。",
      },
    ],
  },
  actor: {
    name: "日本声优表演",
    focus: "人物、情境与台词回应",
    method:
      "像配音课导演一样，先确定听者、距离、前一句话和角色目的。找一处可以听见的台词证据，给出一次具体重演要求。允许日语、中文和方言，不用日语熟练度代替表演判断。",
    source: "日本工学院读本、对读与配音回听练习 · 项目研究 02、09",
    metrics: ["phrase", "pauseCount", "pauseTime", "iqr", "rms"],
    units: [
      {
        title: "对谁说这句话",
        line: "おはよう。今日は何するの？",
        action:
          "第一遍对刚睡醒的室友说，第二遍对刚进门、很久没见的朋友说。保持台词一样，只改变你在跟谁说话。",
        check:
          "不看场景描述，只听问候和提问之间的空隙，能分出哪一遍更期待对方回答吗？",
        repair: "如果只是第二遍更大声，把两个人想象在同样距离，再做一次。",
        detail:
          "早上好，今天做什么？重点听说话对象是否明确。允许有不同的合理表达，避免根据角色设定硬猜。",
      },
      {
        title: "先听，再回应",
        line: "えっ、本当に？",
        action:
          "想象对方先说「明天放假」，再换成「末班车已经开走了」。每次让消息落下来，再用同一台词回应。",
        check: "「えっ」后面的时间和「本当に」的重音有没有回应刚才的消息？",
        repair: "若两次都像在背稿，先用最熟悉的方言回答一遍，再换回日语。",
        detail:
          "中文意思是「啊，真的？」。先听反应再判断情绪，台词内容只能提供线索。",
      },
      {
        title: "带着角色换台词",
        line: "じゃあ、また明日ね。",
        action:
          "保留刚才的人物关系，想象已经走到门边，回头对那个人说「那明天见」。再把距离改成就在身旁。",
        check: "同一个人还认得出来吗？能从结尾听出话说给谁吗？",
        repair: "如果角色感消失，先接在上一句后面连说一次，再单独录告别。",
        detail:
          "角色一致与情绪相同分开判断。不能用一个停顿长度或整句音高给表演打分。",
      },
    ],
  },
};
const teacherStyles = {
  gentle: ["温柔耐心", "先接住具体困难，用鼓励但不夸大的语气。"],
  direct: ["直接严格", "结论先行，明确指出最值得改的一点，简短直接。"],
  lively: ["活泼陪练", "用轻快的对话口吻带做，允许简短的情景提示。"],
  precise: ["客观简洁", "分开说明观测、推测与待复测之处。"],
};
const adviceLabels = {
  observation: "本轮反馈",
  evidence: "判断依据",
  exercise: "再试一次",
  check: "怎么自检",
  repair: "没做到怎么办",
};
function cleanPack(p) {
  const field = (obj, k, max = 600) => {
    const s = obj?.[k];
    if (typeof s !== "string" || !s.trim() || s.length > max)
      throw Error("请检查预设字段 " + k + "（1–" + max + " 字）");
    return s.trim();
  };
  if (!Array.isArray(p?.units) || p.units.length < 1 || p.units.length > 12)
    throw Error("预设需要 1–12 节课");
  if (
    !Array.isArray(p.metrics) ||
    !p.metrics.length ||
    p.metrics.length > 14 ||
    p.metrics.some(
      (k) => typeof k !== "string" || !Object.hasOwn(indicators, k),
    )
  )
    throw Error("请检查关注指标");
  return {
    name: field(p, "name", 24),
    focus: field(p, "focus", 55),
    source: field(p, "source", 180),
    method: field(p, "method", 1200),
    metrics: [...new Set(p.metrics)],
    units: p.units.map((u) => ({
      title: field(u, "title", 42),
      line: field(u, "line", 140),
      action: field(u, "action"),
      check: field(u, "check"),
      repair: field(u, "repair"),
      detail: field(u, "detail", 1000),
    })),
  };
}
