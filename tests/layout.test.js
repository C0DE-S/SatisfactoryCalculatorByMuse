"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { loadApp } = require("./load-app.js");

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
