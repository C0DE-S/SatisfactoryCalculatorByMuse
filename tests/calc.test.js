"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadApp, plan, plain } = require("./load-app.js");

const ALL_OPEN = { tier: 9, useTierAlt: true, useUnresearchedAlt: true };
const PPM = 1e-6;

const rates = (list) => Object.fromEntries(list.map((x) => [x.id, x.rate]));

function assertClose(actual, expected, label) {
  const tol = 2 * PPM * Math.max(1, Math.abs(expected));
  assert.ok(Math.abs(actual - expected) <= tol, `${label}: ${actual} != ${expected}`);
}

// 全品目で「生産＋副産物＋採掘 ＝ 消費＋目標＋余剰」になり、台数とクロックで生産量を賄えること。
function assertBalanced(p, ocCap) {
  const net = {};
  const add = (id, v) => { net[id] = (net[id] || 0) + v; };
  for (const r of p.res.rows) {
    add(r.itemId, r.produced);
    for (const [id, v] of Object.entries(r.by || {})) add(id, r.machines * v);
    for (const [id, v] of Object.entries(r.inputs)) add(id, -r.machines * v);
    assertClose(r.machines * r.outRate, r.produced, r.id + " の生産量");
    assert.ok(r.clock <= ocCap + 1e-9, `${r.id} のクロック ${r.clock} が上限超過`);
    assert.ok(r.count * ocCap >= r.machines * (1 - 2 * PPM), `${r.id} の台数不足`);
  }
  for (const r of p.res.raws) add(r.id, r.rate);
  for (const r of p.res.surplus) add(r.id, -r.rate);
  for (const [id, v] of Object.entries(p.demands)) add(id, -v);
  const flow = Math.max(1, ...p.res.rows.map((r) => r.produced), ...p.res.raws.map((r) => r.rate));
  for (const [id, v] of Object.entries(net)) {
    assert.ok(Math.abs(v) <= 2 * PPM * flow, `${id} の収支が ${v} ずれている`);
  }
}

test("レシピデータの参照と数値が正しい形をしている", () => {
  const app = loadApp();
  const check = (name, r, out) => {
    assert.ok(app.MACHINES[r.m], `${name}: 機械 ${r.m} がない`);
    assert.ok(out > 0, `${name}: 生産量が不正`);
    for (const [id, v] of Object.entries({ ...r.in, ...r.by })) {
      assert.ok(app.ITEMS[id], `${name}: 品目 ${id} がない`);
      assert.ok(v > 0, `${name}: ${id} の量が不正`);
    }
  };
  for (const [id, it] of Object.entries(app.ITEMS)) if (it.recipe) check(id, it.recipe, it.recipe.out);
  const seen = new Set();
  for (const r of app.ALT_RECIPES) {
    check(r.id, r, r.outRate);
    assert.ok(app.ITEMS[r.out], `${r.id}: 生産品目がない`);
    assert.ok(!seen.has(r.id), `${r.id}: id が重複`);
    seen.add(r.id);
  }
});

// 期待値は標準レシピからの手計算。
for (const [id, rate, raws] of [
  ["reinforced_iron_plate", 5, { iron_ore: 60 }],
  ["modular_frame", 2, { iron_ore: 48 }],
  ["computer", 2.5, { crude_oil: 120, copper_ore: 60 }]
]) {
  test(`目標生産数：${id} ${rate}/分の必要資源`, () => {
    const p = plan(loadApp(), { ...ALL_OPEN, mode: "target", targets: [{ id, rate }] });
    const got = rates(p.res.raws);
    assert.deepEqual(Object.keys(got).sort(), Object.keys(raws).sort());
    for (const k of Object.keys(raws)) assertClose(got[k], raws[k], k);
    assertClose(p.rate, rate, "生産率");
  });
}

test("目標生産数：全品目で物質収支が合い、指定レートを超えない", () => {
  const app = loadApp();
  const ids = Object.keys(app.TARGET_IDS);
  assert.ok(ids.length > 0);
  for (const ocCap of [1, 2.5]) {
    for (const id of ids) {
      const rate = app.ITEMS[id].recipe.out * 3;
      const p = plan(app, { ...ALL_OPEN, mode: "target", ocCap, targets: [{ id, rate }] });
      assert.ok(p.rate > 0 && p.rate <= rate * (1 + PPM), `${id}: 生産率 ${p.rate} / ${rate}`);
      assertBalanced(p, ocCap);
    }
  }
});

test("副産物の水は消費側と相殺される", () => {
  const p = plan(loadApp(), { ...ALL_OPEN, mode: "target", targets: [{ id: "aluminum_ingot", rate: 60 }] });
  const { rows } = p.res;
  const water = rows.reduce((s, r) => s + r.machines * ((r.inputs.water || 0) - ((r.by || {}).water || 0)), 0);
  assert.ok(rows.some((r) => r.by && r.by.water), "水を副産する工程がない");
  assertClose(rates(p.res.raws).water, water, "水");
});

const NODES = {
  iron_ore: { pure: 2 }, copper_ore: { normal: 2 }, limestone: { normal: 1 }, coal: { pure: 1 }
};
const LIMIT = { mode: "limit", tier: 5, nodeSpec: NODES };

function assertWithinSupply(app, p) {
  const supply = app.specifiedNodeSupply();
  for (const r of p.res.raws) {
    assert.ok(r.rate <= supply[r.id] * (1 + PPM), `${r.id}: ${r.rate} が供給 ${supply[r.id]} を超過`);
  }
}

test("ノード限界：供給を使い切る生産率になる", () => {
  const app = loadApp();
  // ティア5の採鉱機Mk.2で高純度2つ＝480/分。モジュラー・フレーム1個に鉄鉱石24個。
  const p = plan(app, { ...LIMIT, targets: [{ id: "modular_frame", rate: 1 }] });
  assertClose(p.rate, 20, "限界率");
  assert.equal(p.limit.bottleneck, "iron_ore");
  assertWithinSupply(app, p);
  assertBalanced(p, 1);
});

test("ノード限界：優先目標を確保し、残りを他の目標に使う", () => {
  const app = loadApp();
  const p = plan(app, { ...LIMIT, targets: [
    { id: "modular_frame", rate: 2, priority: true }, { id: "motor", rate: 5 }, { id: "steel_beam", rate: 5 }
  ] });
  assertClose(p.demands.modular_frame, 2, "優先目標");
  assert.ok(p.demands.motor > 0 && p.demands.steel_beam > 0);
  assertWithinSupply(app, p);
  assertBalanced(p, 1);
});

test("ノード限界：優先目標が供給を超えると、上から順に確保する", () => {
  const app = loadApp();
  const p = plan(app, { ...LIMIT, targets: [
    { id: "modular_frame", rate: 30, priority: true }, { id: "iron_rod", rate: 15, priority: true }
  ] });
  assertClose(p.demands.modular_frame, 20, "1番目");
  assert.equal(p.demands.iron_rod, 0);
});

test("ノード限界：資源の指定がなければ生産しない", () => {
  const p = plan(loadApp(), { mode: "limit", tier: 5, targets: [{ id: "iron_plate", rate: 20 }] });
  assert.equal(p.rate, 0);
  assert.equal(p.limitDiag, "no-spec");
});

test("代替レシピは、ティア・獲得・研究の条件を満たすときだけ使う", () => {
  const app = loadApp();
  Object.assign(app.state, { tier: 1, useTierAlt: false, useUnacquiredAlt: false, useUnresearchedAlt: false });
  assert.equal(app.altUsable("cast_screw"), false);
  app.altAcquired.cast_screw = true;
  assert.equal(app.altUsable("cast_screw"), true);
  app.altAcquired.steel_screw = true;
  assert.equal(app.altUsable("steel_screw"), false);
  app.state.tier = 3;
  assert.equal(app.altUsable("steel_screw"), true);
  Object.assign(app.altAcquired, { fused_wire: true });
  app.state.tier = 9;
  assert.equal(app.altUsable("fused_wire"), false);
  app.state.useUnresearchedAlt = true;
  assert.equal(app.altUsable("fused_wire"), true);
});

test("探索「小」は限界率を下げず、収支も保つ", () => {
  const app = loadApp();
  const cond = { ...LIMIT, useUnacquiredAlt: true, useUnresearchedAlt: true,
    targets: [{ id: "modular_frame", rate: 1 }] };
  const off = plan(app, cond).rate;
  app.searchDepth = "small";
  const p = plan(app, cond);
  assert.ok(p.res.rows.some((r) => r.altId), "代替レシピが使われていない");
  assert.ok(p.rate >= off * (1 - PPM), `${p.rate} < ${off}`);
  assertWithinSupply(app, p);
  assertBalanced(p, 1);
});

test("レート入力：小数・分数・全角を読み、不正な値を拒む", () => {
  const { parseRateText } = loadApp();
  assert.deepEqual(plain(parseRateText("7.5")), { value: 7.5, fraction: false });
  assert.deepEqual(plain(parseRateText("４５／２")), { value: 22.5, fraction: true });
  for (const bad of ["", "abc", "1/0", "-1", "1/2/3"]) assert.equal(parseRateText(bad), null, bad);
});

test("目標の読み込み：重複を合算し、不明な品目を捨て、合計を上限に収める", () => {
  const { normTargets, RATE_CAP_TOTAL } = loadApp();
  const list = plain(normTargets([
    { id: "wire", rate: 10 }, { id: "wire", rate: 5 }, { id: "unknown", rate: 1 },
    { id: "cable", rate: RATE_CAP_TOTAL * 2 }
  ]));
  assert.deepEqual(list.map((t) => [t.id, t.rate]), [["wire", 15], ["cable", RATE_CAP_TOTAL - 15]]);
});
