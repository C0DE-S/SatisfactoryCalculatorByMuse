"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { loadApp, plain } = require("./load-app.js");

const base = {
  targets: [{ id: "iron_plate", rate: 20 }], mode: "target", ocCap: 1, tier: 9,
  useTierAlt: false, useUnacquiredAlt: false, useUnresearchedAlt: false,
  nodeMaximize: false, recipeMix: true,
  nodeSpec: { iron_ore: { pure: 1, normal: 0, impure: 0 }, coal: { pure: 0, normal: 1, impure: 0 } }
};

test("配置の条件：同じ条件は順番や保存形式が違っても同じと判定する", () => {
  const app = loadApp();
  const { coal, iron_ore } = base.nodeSpec;
  const snap = { ...base, nodeSpec: { iron_ore }, nodeSpecEdited: { coal, iron_ore } };
  assert.equal(app.conditionsKey(app.snapshotConditions(snap)), app.conditionsKey(base));
});

test("配置の条件：目標・ティア・ノード・レシピの併用の変更を見分ける", () => {
  const app = loadApp();
  const key = app.conditionsKey(base);
  for (const change of [
    { targets: [{ id: "iron_plate", rate: 21 }] }, { tier: 8 }, { recipeMix: false },
    { nodeSpec: { iron_ore: base.nodeSpec.iron_ore } }
  ]) assert.notEqual(app.conditionsKey({ ...base, ...change }), key);
});

test("配置の条件：ノード限界では、優先なし目標の数だけの違いは無視する", () => {
  const app = loadApp();
  const limit = (rate, priority) => app.conditionsKey({ ...base, mode: "limit", targets: [{ id: "iron_plate", rate, priority }] });
  assert.equal(limit(20), limit(77));
  assert.notEqual(limit(20, true), limit(77, true));
});

test("配置の条件：記録のない古い保存データは、今の設定と同じとみなす", () => {
  const app = loadApp();
  Object.assign(app.state, { tier: 5, recipeMix: false });
  const old = app.snapshotConditions({ target: "iron_plate", rate: 20, mode: "target", tier: null });
  assert.equal(old.tier, 5);
  assert.equal(old.recipeMix, false);
  assert.equal(old.targets[0].id, "iron_plate");
});

// 配置の候補どうしの比較では、ベルトの割り当てを省いてレーンの両端だけを求める。
test("レーンの両端の速い計算は、ベルトを割り当てた結果と一致する", () => {
  const app = loadApp();
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const tail = (a) => a.tailTop ? 0 : Math.max(0, ...a.verticals.map((v) =>
    v.surplus > 1e-9 ? (v.exit > 1e-9 ? 80 : 56) : v.exit > 1e-9 ? 56 : 0));
  for (let i = 0; i < 400; i++) {
    const cap = 60, events = [];
    const add = (kind, rate) => events.push({ kind, rate, anchor: "a" + events.length });
    const exit = random() < 0.4 ? 10 * Math.ceil(random() * 9) : 0;
    const surplus = random() < 0.4 ? 10 * Math.ceil(random() * 9) : 0;
    let supply = exit + surplus;
    for (let k = Math.ceil(random() * 4); k > 0; k--) {
      const rate = 10 * Math.ceil(random() * 6);
      add("tap", rate);
      supply += rate;
    }
    const nLines = Math.ceil(supply / cap);
    while (supply > 0) {
      const rate = Math.min(supply, 10 * Math.ceil(random() * 6));
      add("merge", rate);
      supply -= rate;
    }
    const lane = { cap, nLines, exit, surplus, fluid: false, events };
    const pts = events.map(() => ({ y: 30 * Math.ceil(random() * 12), side: random() < 0.5 ? 1 : -1 }));
    const pick = (a) => plain({ topY: a.topY, botY: a.botY, mergeY: a.mergeY, tailTop: a.tailTop, tail: tail(a) });
    assert.deepEqual(pick(app.laneEnds(lane, pts)), pick(app.assignLane(lane, pts, true)), JSON.stringify({ lane, pts }));
  }
});
