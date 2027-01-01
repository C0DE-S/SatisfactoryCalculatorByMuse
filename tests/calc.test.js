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

// 目標ごとの「その目標だけを作る場合の最大数」に対する割合。
function shares(cond, depth) {
  const run = (targets) => {
    const app = loadApp();
    app.searchDepth = depth;
    return plan(app, { ...cond, targets });
  };
  const p = run(cond.targets);
  return cond.targets.map((t) => p.demands[t.id] / run([t]).demands[t.id]);
}

test("ノード限界：優先なしの目標は、難度の2乗に比例した割合で資源を分け合う", () => {
  const app = loadApp();
  const targets = [{ id: "iron_plate", rate: 1 }, { id: "modular_frame", rate: 1 }];
  const [plate, frame] = shares({ ...LIMIT, targets }, "off");
  // どちらも鉄鉱石だけを使うので、割合の合計は1、比は難度の2乗の比になる。
  assertClose(plate + frame, 1, "割合の合計");
  assertClose(frame / plate,
    (app.targetDifficulty("modular_frame") / app.targetDifficulty("iron_plate")) ** 2, "割合の比");
});

test("ノード限界：代替レシピの探索でも、優先なしの目標を0にしない", () => {
  const cond = { ...LIMIT, tier: 9, useTierAlt: true, useUnacquiredAlt: true, useUnresearchedAlt: true,
    nodeSpec: { iron_ore: { normal: 4 }, copper_ore: { normal: 2 }, limestone: { normal: 2 },
      crude_oil: { normal: 2 }, caterium_ore: { normal: 1 }, water: { count: 10 } } };
  const [wire, cable] = shares({ ...cond, targets: [{ id: "wire", rate: 1 }, { id: "cable", rate: 1 }] }, "small");
  assert.ok(wire > 0.3 && cable > wire, `ワイヤー ${wire}、ケーブル ${cable}`);
});

test("ノード限界：保存した配置は、保存したときの配分で復元する", () => {
  const cond = { ...LIMIT, targets: [{ id: "iron_plate", rate: 1 }, { id: "modular_frame", rate: 1 }] };
  const app = loadApp();
  app.searchDepth = "off";
  // v1.9.52までの配置：難度をそのまま毎分の個数の比に使う。
  app.pinAllocation({ allocation: "difficulty" });
  const old = plan(app, cond).demands;
  assertClose(old.modular_frame / old.iron_plate,
    app.targetDifficulty("modular_frame") / app.targetDifficulty("iron_plate"), "以前の配分");
  // 今の配置：重みも保存し、後でレシピの条件が変わっても同じ配分にする。
  app.clearAllocationPin();
  const now = plain(plan(app, cond).demands);
  const snap = plain({ allocation: app.allocationMark(), allocWeights: app.allocationWeights() });
  app.searchDepth = "small";
  Object.assign(app.state, { tier: 9, useTierAlt: true, useUnacquiredAlt: true });
  app.pinAllocation(snap);
  assert.deepEqual(plain(app.allocationWeights()), snap.allocWeights);
  const back = app.runPlan({}).demands;
  assertClose(back.modular_frame / back.iron_plate, now.modular_frame / now.iron_plate, "復元後の比");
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
  app.searchDepth = "off";
  const off = plan(app, cond).rate;
  app.searchDepth = "small";
  const p = plan(app, cond);
  assert.ok(p.res.rows.some((r) => r.altId), "代替レシピが使われていない");
  assert.ok(p.rate >= off * (1 - PPM), `${p.rate} < ${off}`);
  assertWithinSupply(app, p);
  assertBalanced(p, 1);
});

// レシピの併用（1品目を複数レシピで並行して作る）で使う資源。
const MIX = { mode: "limit", tier: 9, ocCap: 1, useTierAlt: true,
  useUnacquiredAlt: true, useUnresearchedAlt: true,
  nodeSpec: {
    iron_ore: { pure: 2, normal: 2 }, copper_ore: { pure: 1, normal: 2 },
    limestone: { normal: 3 }, coal: { pure: 2, normal: 1 },
    caterium_ore: { normal: 2 }, raw_quartz: { normal: 2 },
    crude_oil: { normal: 3 }, water: { count: 20 }, bauxite: { normal: 2 },
    sulfur: { normal: 1 }, nitrogen_gas: { normal: 4 }
  } };
const MIX_PPM = 100; // 併用プランのクロック誤差の上限（0.01%）
const isMixed = (p) => p.res.rows.some((r) => r.id !== r.itemId);

for (const nodeMaximize of [false, true]) {
  test(`レシピの併用：1品目1レシピより多く作り、収支と供給を守る（ノード最大化 ${nodeMaximize ? "ON" : "OFF"}）`, () => {
    for (const id of ["rotor", "motor", "circuit_board"]) {
      const run = (recipeMix) => {
        const app = loadApp();
        app.searchDepth = "small";
        return { app, p: plan(app, { ...MIX, nodeMaximize, recipeMix, targets: [{ id, rate: 1 }] }) };
      };
      const one = run(false).p, { app, p } = run(true);
      assert.ok(!isMixed(one), `${id}：併用OFFなのに併用している`);
      assert.ok(isMixed(p), `${id}：併用していない`);
      assert.ok(p.rate > one.rate * 1.1, `${id}：${p.rate} <= ${one.rate}`);
      assert.ok(p.clockGridOk && p.clockErrorPpm <= MIX_PPM, `${id}：クロック誤差 ${p.clockErrorPpm}ppm`);
      assertWithinSupply(app, p);
      assertBalanced(p, 1);
    }
  });
}

test("レシピの併用：資源から計算した上限を超えず、互いの副産物を使う工程も釣り合う", () => {
  const app = loadApp();
  app.searchDepth = "small";
  const p = plan(app, { ...MIX, ocCap: 2.5, nodeMaximize: true, recipeMix: true,
    targets: [{ id: "motor", rate: 1 }] });
  const best = app.recipeProgram().solve({}, false).values;
  const supply = app.specifiedNodeSupply();
  const used = p.res.raws.reduce((sum, r) => sum + r.rate / supply[r.id], 0);
  assert.ok(used <= best[0] * (1 + PPM), `${used} > ${best[0]}`);
  assert.ok(used >= best[0] * 0.95, `${used} は上限 ${best[0]} から遠い`);
});

test("レシピの併用：保存した組み合わせから同じ計画に戻る", () => {
  const app = loadApp();
  app.searchDepth = "small";
  const p = plan(app, { ...MIX, recipeMix: true, targets: [{ id: "rotor", rate: 1 }] });
  const back = app.runPlan(app.ovrFromAltMap(plain(app.autoAltMap(app.optimizedOverrides()))));
  assertClose(back.rate, p.rate, "限界率");
  assert.deepEqual(plain(back.res.rows.map((r) => r.id)), plain(p.res.rows.map((r) => r.id)));
});

// 再生プラスチックと再生ゴムの循環。原油だけを制限にする。
const LOOP = { ...ALL_OPEN, mode: "limit", ocCap: 2.5, useUnacquiredAlt: true,
  nodeSpec: { crude_oil: { normal: 1 }, water: { count: 20 } } };
const alts = (app, map) => app.ovrFromAltMap(map);

for (const recipeMix of [false, true]) {
  test(`循環レシピ：原油からの理論上限までプラスチックを作る（併用 ${recipeMix ? "ON" : "OFF"}）`, () => {
    const app = loadApp();
    app.searchDepth = "small";
    const p = plan(app, { ...LOOP, recipeMix, targets: [{ id: "plastic", rate: 1 }] });
    // 原油30→廃重油40→希釈燃料80→（循環で燃料と同量の）プラスチック80。残りは合成樹脂20から。
    const crude = app.specifiedNodeSupply().crude_oil;
    assert.ok(p.rate >= crude * 80 / 30 * (1 - PPM), `${p.rate}`);
    assert.ok(p.rate <= app.recipeProgram().solve({}, false).values[0] * (1 + PPM), `${p.rate}`);
    assertWithinSupply(app, p);
    assertBalanced(p, 2.5);
  });
}

test("循環レシピ：循環の材料が循環自身の副産物を増やす場合も、収支が合う", () => {
  const app = loadApp();
  plan(app, { ...LOOP, targets: [{ id: "plastic", rate: 60 }] });
  // 標準の廃重油は、原油30から廃重油10とプラスチック20。純生産60に対し、
  // 循環の総生産pは p + 0.75p = 60 + 0.25p から40になる。
  const ovr = alts(app, { plastic: "recycled_plastic", rubber: "recycled_rubber", fuel: "diluted_fuel" });
  const res = app.solveMulti({ plastic: 60 }, { ovr });
  const made = Object.fromEntries(res.rows.map((r) => [r.id, r.produced]));
  assert.ok(res.settled);
  assertClose(made.plastic, 40, "プラスチック");
  assertClose(made.rubber, 20, "ゴム");
  assertClose(made.fuel, 30, "燃料");
  assertClose(made.heavy_oil_residue, 15, "廃重油");
});

test("循環レシピ：作る量が戻す量を上回らない循環は使わない", () => {
  const app = loadApp();
  const map = { plastic: "recycled_plastic", rubber: "recycled_rubber" };
  assert.equal(app.assignmentHasCycle(alts(app, map)), false);
  app.ALT_BY_ID.recycled_plastic.outRate = app.ALT_BY_ID.recycled_rubber.outRate = 30;
  assert.equal(app.assignmentHasCycle(alts(app, map)), true);
});

test("循環レシピ：外からの供給がない循環だけ、最初の投入を案内する", () => {
  const app = loadApp();
  plan(app, { ...LOOP, targets: [{ id: "plastic", rate: 60 }] });
  const notes = (map) => plain(app.loopNotes(app.solveMulti({ plastic: 60 }, { ovr: alts(app, map) })));
  const loop = { plastic: "recycled_plastic", rubber: "recycled_rubber", fuel: "diluted_fuel" };
  assert.deepEqual(notes({}), []);
  assert.match(notes({ ...loop, heavy_oil_residue: "alt_heavy_oil_residue" })[0], /手で投入/);
  assert.doesNotMatch(notes(loop)[0], /手で投入/);
});

test("標準レシピの残留プラスチック・ゴム・燃料は、獲得の登録なしでティア5から使える", () => {
  const app = loadApp();
  for (const id of ["residual_plastic", "residual_rubber", "residual_fuel"]) {
    app.state.tier = 4;
    assert.equal(app.altUsable(id), false, id);
    app.state.tier = 5;
    assert.equal(app.altUsable(id), true, id);
  }
  assert.equal(app.altUsable("recycled_plastic"), false);
});

test("探索の深度の初期値は「小」", () => {
  assert.equal(loadApp().searchDepth, "small");
});

test("並列探索のWorkerに、必要な関数と変数がそろっている", () => {
  const app = loadApp();
  const source = app.exactWorkerSource();
  // 探索の準備と結果の確定は画面側だけで行う。unit は同名のローカル変数。
  const mainOnly = ["runPlan", "seedAssignments", "chooseAltOverrides", "structureFloor", "soloRates", "unit"];
  const defined = (name) => new RegExp(`(function |[\\s,(]var |,)${name}\\b`).test(source);
  const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/"(?:[^"\\\n]|\\.)*"/g, '""');
  const missing = Object.keys(app).filter((name) => typeof app[name] !== "undefined"
    && !(name in globalThis) && !["document", "localStorage", ...mainOnly].includes(name)
    && new RegExp(`(^|[^.\\w])${name}\\b(?!\\s*:)`).test(code) && !defined(name));
  assert.deepEqual(missing, []);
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

// 期待値は標準レシピからの手計算。
test("終盤品目：副産物のダークマターの残留物を差し引いた必要資源になる", () => {
  const app = loadApp();
  const p = plan(app, { ...ALL_OPEN, mode: "target", targets: [{ id: "superposition_oscillator", rate: 5 }] });
  // 結晶30に残留物150、発振器の副産物が125。不足の25に活性SAM 12.5＝SAM 50。
  assertClose(rates(p.res.raws).sam_ore, 50, "SAM");
  // ダイヤモンド30に石炭600、アルクラッドシート45のスクラップに石炭22.5。
  assertClose(rates(p.res.raws).coal, 622.5, "石炭");
  assert.ok(!p.res.surplus.some((r) => r.id === "dark_matter_residue"));
  assertBalanced(p, 1);
});

test("核燃料：廃棄物は原子力発電所の工程で作り、その発電量を数える", () => {
  const app = loadApp();
  plan(app, { ...ALL_OPEN, mode: "target", targets: [{ id: "plutonium_fuel_rod", rate: 0.25 }] });
  const res = app.solveMulti({ plutonium_fuel_rod: 0.25 }, { ovr: {} });
  const row = (id) => res.rows.find((r) => r.itemId === id);
  // セル7.5にペレット15。ペレット15に非核分裂性ウラン50と廃棄物12.5、非核分裂性ウラン50に廃棄物37.5。
  assertClose(row("uranium_waste").produced, 50, "ウラン廃棄物");
  assertClose(row("uranium_fuel_rod").produced, 1, "ウラン燃料棒");
  assertClose(app.generatedMw(res), 12500, "発電量");
  assert.equal(row("uranium_waste").mw, 0);
});

test("発電機：1台分の燃料・水・廃棄物と、クロック上限での台数", () => {
  const app = loadApp();
  // ゲーム内の表示（クロック100%の1台、毎分）。
  for (const [id, rate, water, waste] of [
    ["coal", 15, 45, 0], ["compacted_coal", 50 / 7, 45, 0], ["petroleum_coke", 25, 45, 0],
    ["fuel", 20, 0, 0], ["turbofuel", 7.5, 0, 0], ["rocket_fuel", 25 / 6, 0, 0], ["ionized_fuel", 3, 0, 0],
    ["biomass", 10, 0, 0], ["solid_biofuel", 4, 0, 0], ["liquid_biofuel", 20, 0, 0],
    ["uranium_fuel_rod", 0.2, 240, 10], ["plutonium_fuel_rod", 0.1, 240, 1], ["ficsonium_fuel_rod", 1, 240, 0]
  ]) {
    const f = app.powerFuel(id), g = app.generatorPlan(f, app.GENERATORS[f.gen].mw, 1);
    assert.equal(g.count, 1, id);
    assertClose(g.clock, 1, id);
    assertClose(g.rate, rate, id + " の燃料");
    assertClose(g.water, water, id + " の水");
    assertClose(g.waste, waste, id + " の廃棄物");
    assertClose(app.fuelMw(f, g.rate), app.GENERATORS[f.gen].mw, id + " の出力");
  }
  const g = app.generatorPlan(app.powerFuel("fuel"), 1100, 2.5);
  assert.equal(g.count, 2);
  assertClose(g.clock, 2.2, "クロック");
  assert.equal(app.generatorPlan(app.powerFuel("fuel"), 0, 1).count, 0);
});

test("ノードからの発電量：水が足りなければ減らし、計算タブの条件を変えない", () => {
  const app = loadApp();
  plan(app, { mode: "target", tier: 5, targets: [{ id: "iron_plate", rate: 20 }],
    nodeSpec: { coal: { normal: 1 }, crude_oil: { normal: 1 }, water: { count: 1 } } });
  const before = plain([app.state, app.nodeSpec]);
  // 石炭120/分は水360で600 MW。水120なので3分の1の200 MW。
  const coal = app.powerFromNodes(app.powerFuel("coal"));
  assertClose(coal.gross, 200, "石炭");
  assert.ok(coal.waterShort);
  // 原油120→燃料80→1000 MW（精製機2台と抽出機の電力を引く）。
  const fuel = app.powerFromNodes(app.powerFuel("fuel"));
  assertClose(fuel.gross, 1000, "燃料");
  assertClose(fuel.net, 1000 - 60 - 40, "差引");
  assert.equal(app.powerFromNodes(app.powerFuel("uranium_fuel_rod")).reason, "ティア8で解放");
  assert.match(app.powerFromNodes(app.powerFuel("turbofuel")).reason, /未完了/);
  assert.match(app.powerFromNodes(app.powerFuel("liquid_biofuel")).reason, /手で集める/);
  assert.deepEqual(plain([app.state, app.nodeSpec]), before);
});

// クロックを0.0001%刻みにそろえるための減産（v1.9.53では核パスタ7.2%、プルトニウム燃料棒1.1%）。
const LATE = { ...ALL_OPEN, mode: "limit", ocCap: 1, nodeSpec: {
  iron_ore: { pure: 4 }, copper_ore: { pure: 4 }, limestone: { pure: 4 }, coal: { pure: 4 },
  crude_oil: { pure: 4 }, water: { count: 4 }, raw_quartz: { pure: 4 }, caterium_ore: { pure: 4 },
  bauxite: { pure: 4 }, nitrogen_gas: { pure: 4 }, sulfur: { pure: 4 }, sam_ore: { pure: 4 }, uranium: { pure: 4 }
} };
const LATE_IDS = ["nuclear_pasta", "plutonium_fuel_rod", "ficsonium", "ionized_fuel", "ai_expansion_server"];

test("クロックの端数：終盤品目も限界率から下げず、誤差は0.01%以下", () => {
  for (const id of LATE_IDS) {
    const app = loadApp();
    app.searchDepth = "off";
    const p = plan(app, { ...LATE, targets: [{ id, rate: 1 }] });
    assertClose(p.rate, p.limit.rate, `${id}：生産率`);
    assert.ok(p.clockGridOk && p.clockErrorPpm <= 100, `${id}：クロック誤差 ${p.clockErrorPpm}ppm`);
    assertWithinSupply(app, p);
    assertBalanced(p, 1);
    // 入力するクロックが、どの工程でも必要量の99.99%以上を賄う。
    for (const r of p.res.rows) {
      assert.ok(r.cp.units * 1e-6 >= r.machines * (1 - 1e-4), `${id}：${r.id} のクロック不足`);
    }
  }
});

test("クロックの端数：以前の配置は、保存したときの生産率で復元する", () => {
  const app = loadApp();
  app.searchDepth = "off";
  const now = plan(app, { ...LATE, targets: [{ id: "nuclear_pasta", rate: 1 }] });
  const marker = app.clockMarkerForMode(now.groupMode);
  assert.equal(app.validClockMarker(marker), marker);
  app.layoutCapPin = now.clockCap;
  app.layoutClockPin = app.clockPinForMarker(marker);
  assert.equal(app.clockMarkerForMode(now.groupMode), marker);
  assertClose(app.runPlan({}).rate, now.rate, "今の配置");
  app.layoutClockPin = app.clockPinForMarker(10);
  assert.ok(app.runPlan({}).cleanScale < 0.95, "v1.9.53の配置の減産を再現していない");
});

// 鉱石変換：鉄鉱石480、SAM 240（活性SAM 60＝変換機6台分）。
const CONVERT = { ...ALL_OPEN, mode: "limit", ocCap: 1, recipeMix: true,
  nodeSpec: { iron_ore: { normal: 2 }, sam_ore: { normal: 1 } } };
const converted = (app, p) => p.res.rows.filter((r) => app.ITEMS[r.itemId].raw);

test("鉱石変換：指定のない鉱石は、SAMと別の鉱石から作る", () => {
  const app = loadApp();
  // 鉄鉱石→硫黄→石灰岩→石炭などを経て、鉄鉱石とSAMだけで鋼鉄を作る。
  const p = plan(app, { ...CONVERT, targets: [{ id: "steel_ingot", rate: 1 }] });
  assert.ok(!p.limitDiag && p.rate > 0);
  assert.deepEqual(Object.keys(rates(p.res.raws)).sort(), ["iron_ore", "sam_ore"]);
  assert.ok(converted(app, p).length > 0);
  assertWithinSupply(app, p);
  assertBalanced(p, 1);
  // 理論上限（線形計画の値）から0.1%以内。
  const top = app.programWithoutLoops(app.recipeProgram(true), {}, false).sol.values[0];
  assert.ok(p.rate <= top * (1 + PPM) && p.rate >= top * 0.999, `${p.rate} / ${top}`);
});

test("鉱石変換：採掘と変換を併用し、保存した組み合わせから同じ計画に戻る", () => {
  const app = loadApp();
  const cond = { ...CONVERT, nodeSpec: { ...CONVERT.nodeSpec, limestone: { normal: 2 } },
    targets: [{ id: "iron_ingot", rate: 1 }] };
  const p = plan(app, cond);
  // 採掘の480に、石灰岩からの変換が加わる。
  assertClose(rates(p.res.raws).iron_ore, app.specifiedNodeSupply().iron_ore, "採掘");
  assert.ok(converted(app, p).some((r) => r.itemId === "iron_ore"));
  assertBalanced(p, 1);
  const map = JSON.parse(JSON.stringify(app.autoAltMap(app.optimizedOverrides())));
  const back = app.solveMulti(p.demands, { ovr: app.ovrFromAltMap(map) });
  assert.deepEqual(back.rows.map((r) => r.id).sort(), p.res.rows.map((r) => r.id).sort());
  for (const r of p.res.raws) assertClose(rates(back.raws)[r.id], r.rate, r.id);
});

test("鉱石変換：SAMの指定、ティア9、レシピの併用がそろわなければ使わない", () => {
  for (const change of [{ nodeSpec: { iron_ore: { normal: 2 }, limestone: { normal: 2 } } },
    { tier: 8, useTierAlt: false }, { recipeMix: false }]) {
    const app = loadApp();
    const p = plan(app, { ...CONVERT, nodeSpec: { ...CONVERT.nodeSpec, limestone: { normal: 2 } },
      ...change, targets: [{ id: "iron_ingot", rate: 1 }] });
    assertClose(p.rate, app.specifiedNodeSupply().iron_ore, JSON.stringify(change));
    assert.equal(converted(app, p).length, 0);
  }
});

test("鉱石変換：複数目標・ノード最大化・目標生産数でも収支が合う", () => {
  const targets = [{ id: "motor", rate: 1 }, { id: "computer", rate: 1 }];
  const nodeSpec = { iron_ore: { pure: 2 }, copper_ore: { normal: 2 }, crude_oil: { normal: 2 },
    limestone: { normal: 2 }, sam_ore: { normal: 2 }, water: { count: 10 } };
  for (const change of [{ targets }, { nodeMaximize: true, targets: targets.slice(0, 1) },
    { targets: [{ ...targets[0], priority: true }, targets[1]] },
    { mode: "target", targets: [{ id: "motor", rate: 200 }] }]) {
    const app = loadApp();
    const p = plan(app, { ...CONVERT, useUnacquiredAlt: true, nodeSpec, ...change });
    assert.ok(p.rate > 0 && Object.values(p.demands).every((v) => v > 0), JSON.stringify(change));
    if (p.modeEff === "limit") assertWithinSupply(app, p);
    assertBalanced(p, 1);
  }
});

test("バイオ燃料：葉からの必要量と、地熱発電の平均・変動幅", () => {
  const app = loadApp();
  const p = plan(app, { ...ALL_OPEN, mode: "target", targets: [{ id: "liquid_biofuel", rate: 60 }] });
  // 液体60←固体90＋水45、固体90←バイオマス180←葉360。
  assertClose(rates(p.res.raws).leaves, 360, "葉");
  assertClose(rates(p.res.raws).water, 45, "水");
  for (const id of ["biomass", "solid_biofuel", "liquid_biofuel"]) {
    const leaves = app.solveMulti({ [id]: 1 }, {}).raws.find((r) => r.id === "leaves").rate;
    assertClose(app.powerFuel(id).biomass * app.BIOMASS_SOURCES[0].per, leaves, id + " の葉");
  }
  const geo = app.geothermalPlan({ impure: 1, normal: 2, pure: 1 });
  assert.deepEqual(plain(geo), { count: 4, mw: 900, min: 450, max: 1350, storage: 5 });
  assert.deepEqual(plain(app.balNormalize({ geysers: { impure: 99, pure: -1 } }).geysers),
    { impure: 9, normal: 0, pure: 0 });
});

test("道具タブ：流量は上限で、配置は1つの階の上限で止める", () => {
  const app = loadApp();
  const items = Array.from({ length: 500 }, () => ({ t: "smelter", x: 5, y: 5, r: 0 }));
  const t = plain(app.balNormalize({ inCount: 2, inputs: [1e308, -5], floor: { cols: 30, rows: 30, floors: [{ items }] } }));
  assert.deepEqual(t.inputs, [100000, 0]);
  assert.equal(t.floor.floors[0].items.length, app.FP_MAX_ITEMS);
});

test("元に戻す：何を戻したかを、変わった場所の名前で伝える", () => {
  const app = loadApp();
  const a = { mode: "target", alt: [], tools: { floor: { cur: 0 }, genMw: 1000 } };
  const diff = (b) => app.historyDiffText(a, { ...a, ...b });
  assert.equal(diff({ alt: ["x"] }), "進捗");
  assert.equal(diff({ mode: "limit", tools: { ...a.tools, floor: { cur: 1 } } }), "配置レイアウト、計算の条件");
  assert.equal(diff({ folds: {} }), "表示の設定");
});

test("目標と供給の数は、桁区切りと全角を受け付け、数でない文字は受け付けない", () => {
  const app = loadApp();
  const v = (s) => { const p = app.parseRateText(s); return p && p.value; };
  assert.equal(v("1,200"), 1200);
  assert.equal(v("１，２００．５"), 1200.5);
  assert.equal(v("10/4"), 2.5);
  for (const s of ["", "abc", "1,2", "12,00", "1,2000", "-3", "1/0", "5個"]) assert.equal(v(s), null, s);
});

test("1資源あたりの供給は上限までに抑える", () => {
  const app = loadApp();
  const spec = app.normNodeSpec({ iron_ore: { pure: 5, flow: 99999999 } });
  assert.equal(spec.iron_ore.flow, app.NODE_FLOW_CAP);
});

test("速い探索は時間切れでも、それまでの最良で計算を終える", () => {
  const app = loadApp();
  app.QUICK_SEARCH_MS = -1;
  const p = plan(app, {
    mode: "limit", tier: 9, useTierAlt: true, useUnacquiredAlt: true, useUnresearchedAlt: true,
    targets: [{ id: "motor", rate: 1 }],
    nodeSpec: { iron_ore: { pure: 5, flow: 600 }, copper_ore: { pure: 5, flow: 600 } }
  });
  assert.ok(p.rate > 0);
  assert.equal(app.quickSearchCut, true);
});

test("採鉱機のMk.が変わると、ノードで組んだ供給だけが変わる", () => {
  const app = loadApp();
  const spec = app.normNodeSpec({
    iron_ore: { pure: 1, impure: 1, flow: 150 },
    copper_ore: { pure: 1, flow: 120, typed: true },
    coal: { pure: 1, flow: 100 },
    water: { count: 1, flow: 120 },
    crude_oil: { pure: 1, flow: 240 }
  });
  const flows = (s) => Object.fromEntries(Object.keys(s).map((id) => [id, s[id].flow]));
  const up = app.rescaledNodeSpec(spec, { tier: 1 }, { tier: 8 });
  assert.deepEqual(flows(up), { iron_ore: 600, copper_ore: 120, coal: 100, water: 120, crude_oil: 240 });
  assert.deepEqual(flows(app.rescaledNodeSpec(up, { tier: 8 }, { tier: 3 })), flows(spec));
  // ティア1のベルトは60/分までなので、高純度のノードも60になる。
  assert.deepEqual(flows(app.rescaledNodeSpec(up, { tier: 8 }, { tier: 1 })), { ...flows(spec), iron_ore: 90 });
  assert.equal(app.normNodeSpec(up).copper_ore.typed, true);
});

// ゲームで設定できるクロックは1〜250%、小数第4位まで。
test("少量の目標でも生産数を減らさず、1%を下回るクロックを出さない", () => {
  const app = loadApp();
  for (const [id, rate] of [["rocket_fuel", 0.1], ["iron_plate", 0.05], ["computer", 0.01], ["motor", 0.5]]) {
    for (const ocCap of [1, 2.5]) {
      const p = plan(app, { ...ALL_OPEN, mode: "target", ocCap, targets: [{ id, rate }] });
      assert.ok(Math.abs(p.rate / rate - 1) < 2e-4, `${id} ${rate}/分 が ${p.rate} になった`);
      const groups = app.planTotals(p, app.state).groups;
      for (const r of p.res.rows) {
        assert.ok(r.clock >= 0.01 - 1e-12 && r.clock <= ocCap + 1e-9, `${id}: ${r.id} が ${r.clock}`);
      }
      assert.match(app.clockFloorNote(p, groups, app.state), /下限の1%/);
    }
  }
  const p = plan(app, { ...ALL_OPEN, mode: "target", ocCap: 1, targets: [{ id: "iron_plate", rate: 20 }] });
  assert.equal(app.clockFloorNote(p, app.planTotals(p, app.state).groups, app.state), "");
});

test("1%の下限がない版で保存した配置は生産数を変えず、クロックだけ1%以上で表示する", () => {
  const app = loadApp();
  const now = plan(app, { ...ALL_OPEN, mode: "target", ocCap: 1, targets: [{ id: "rocket_fuel", rate: 1 }] });
  assertClose(now.rate, 1, "今の計算");
  app.layoutCapPin = now.clockCap;
  app.layoutClockPin = app.clockPinForMarker(11);
  const old = app.runPlan({});
  assert.ok(old.rate < 0.97, "以前の版の減産を再現していない：" + old.rate);
  assert.ok(old.res.rows.every((r) => r.clock >= 0.01));
});

// 期待値は1台あたりの建設素材からの手計算。
test("建設に必要な素材は、採鉱機を含む機械の台数分になる", () => {
  const app = loadApp();
  const cost = (cond) => {
    const p = plan(app, { ...ALL_OPEN, mode: "target", ocCap: 1, ...cond });
    const c = plain(app.buildCost(p, app.planTotals(p, app.state).groups, app.state));
    return { buildings: Object.fromEntries(c.buildings.map((b) => [b.ja, b.count])),
      items: Object.fromEntries(c.items.map((x) => [x.id, x.amount])) };
  };
  assert.deepEqual(cost({ tier: 1, useTierAlt: false, targets: [{ id: "iron_plate", rate: 40 }] }), {
    buildings: { "製錬炉": 2, "製作機": 2, "採鉱機 Mk.1": 1 },
    items: { iron_rod: 10, wire: 16, reinforced_iron_plate: 4, cable: 16, portable_miner: 1, iron_plate: 10, concrete: 10 }
  });
});

test("すべての生産機械に建設素材があり、品目が存在する", () => {
  const app = loadApp();
  const used = new Set([...Object.values(app.ITEMS).map((it) => it.recipe && it.recipe.m), ...app.ALT_RECIPES.map((r) => r.m)]);
  used.delete(undefined);
  used.delete(null);
  for (const m of used) assert.ok(Object.hasOwn(app.BUILD_COSTS, m), m + " の建設素材がない");
  for (const parts of Object.values(app.BUILD_COSTS)) {
    for (const [id, n] of Object.entries(parts)) {
      assert.ok(app.ITEMS[id] || id === app.PORTABLE_MINER || id === app.SOMERSLOOP, id + " という品目がない");
      assert.ok(Number.isInteger(n) && n > 0);
    }
  }
});

// 1台の機械・1つのノードに、品目ごとにつなげるベルト／パイプは1本だけ。
test("1台・1ノードの流量は、解放済みのベルトとパイプ1本の上限に収まる", () => {
  const app = loadApp();
  const belts = { 1: 60, 2: 120, 4: 270, 9: 1200 }, pipes = { 1: 300, 2: 300, 4: 300, 9: 600 };
  for (const tier of [1, 2, 4, 9]) {
    for (const ocCap of [1, 2.5]) {
      for (const id of ["rotor", "motor", "petroleum_coke", "diamond"]) {
        const p = plan(app, { tier, ocCap, useTierAlt: false, useUnresearchedAlt: true, mode: "target", targets: [{ id, rate: 20 }] });
        assertBalanced(p, ocCap);
        for (const r of p.res.rows) {
          for (const [k, v] of Object.entries({ ...r.inputs, ...r.by, [r.itemId]: r.outRate })) {
            const cap = (app.ITEMS[k].fluid ? pipes : belts)[tier];
            assert.ok(v * r.clock <= cap + 1e-6, `ティア${tier} ${id}: ${r.id} の ${k} が ${v * r.clock}/分`);
          }
        }
      }
    }
  }
  assert.deepEqual(plain(app.nodeRates("iron_ore", { tier: 1 })), { pure: 60, normal: 60, impure: 30 });
  assert.deepEqual(plain(app.nodeRates("iron_ore", { tier: 2 })), { pure: 120, normal: 60, impure: 30 });
});

test("以前の配置は、1台の流量の上限を加える前の台数で復元する", () => {
  const app = loadApp();
  const cond = { tier: 1, useTierAlt: false, ocCap: 1, mode: "target", targets: [{ id: "rotor", rate: 4 }] };
  const count = () => plan(app, cond).res.rows.find((r) => r.id === "rotor").count;
  assert.equal(count(), 2);
  app.layoutClockPin = app.clockPinForMarker(12);
  app.layoutCapPin = 1;
  assert.equal(count(), 1);
});

test("ほかの工程から出る副産物があるときは、同じものを新しく作らない", () => {
  const app = loadApp(ALL_OPEN);
  const make = (demands) => app.solveMulti(demands, { ovr: {} });
  // ゴム60個からは廃重油が60出るので、廃重油60も石油コークス120も原油90だけで足りる
  for (const other of [{ heavy_oil_residue: 60 }, { petroleum_coke: 120 }]) {
    const res = make({ rubber: 60, ...other });
    assert.deepEqual(plain(rates(res.raws)), { crude_oil: 90 });
    assert.ok(!res.rows.some((r) => r.itemId === "heavy_oil_residue"));
  }
  // 足りない分だけを作る
  const part = make({ rubber: 60, heavy_oil_residue: 80 });
  assert.equal(Math.round(part.rows.find((r) => r.itemId === "heavy_oil_residue").produced), 20);
  // 以前の版で作った配置は、作ったときの計画のまま開く
  app.layoutLegacyWastePin = true;
  assert.deepEqual(plain(rates(make({ rubber: 60, heavy_oil_residue: 60 }).raws)), { crude_oil: 270 });
});

test("副産物が余るほど出る品目を目標に足しても、ほかの目標の数は下がらない", () => {
  const app = loadApp();
  const p = plan(app, { ...ALL_OPEN, mode: "target", depth: "off", ocCap: 1, targets: [
    { id: "neural_quantum_processor", rate: 14.75 },
    { id: "heavy_oil_residue", rate: 21.18 },
    { id: "diamond", rate: 121.06 }] });
  assert.equal(p.demands.neural_quantum_processor, 14.75);
  assert.equal(p.demands.diamond, 121.06);
  assert.ok(p.res.surplus.find((s) => s.id === "heavy_oil_residue").rate > 1000);
});

test("ノード限界では、副産物からできる分も余剰に回さず目標に数える", () => {
  const app = loadApp();
  const p = () => plan(app, { ...ALL_OPEN, mode: "limit", depth: "off", ocCap: 1,
    targets: [{ id: "plastic", rate: 10 }, { id: "petroleum_coke", rate: 10 }],
    nodeSpec: { crude_oil: { normal: 2 } } });
  const spare = (r) => r.res.surplus.some((s) => s.id === "plastic" && s.rate > 1e-3);
  const now = p();
  assert.deepEqual([now.demands.plastic, now.demands.petroleum_coke].map(Math.round), [160, 240]);
  assert.equal(spare(now), false);
  // 以前の版で作った配置は、作ったときの数のまま開く
  app.pinAllocation({ allocation: "share" });
  const old = p();
  assert.equal(Math.round(old.demands.plastic * 1000), 117551);
  assert.equal(spare(old), true);
  app.pinAllocation({ allocation: "share", spare: true });
  assert.equal(Math.round(p().demands.plastic), 160);
});

test("容器入り希釈燃料：ティア5から、容器を使い回して燃料を増やす", () => {
  const app = loadApp();
  app.searchDepth = "small";
  const cond = { ...LOOP, tier: 5, useTierAlt: false, recipeMix: false, targets: [{ id: "fuel", rate: 1 }] };
  const p = plan(app, cond);
  const crude = app.specifiedNodeSupply().crude_oil;
  // 原油30→廃重油40→包装済み燃料80→燃料80。空の容器は新しく作らない。
  assertClose(p.rate, crude * 80 / 30, "燃料");
  assertWithinSupply(app, p);
  assertBalanced(p, 2.5);
  assert.deepEqual(plain(p.res.rows.map((r) => r.id)).sort(), ["fuel", "heavy_oil_residue", "packaged_fuel", "packaged_water"]);
  assert.match(app.loopNotes(p.res).join(), /空の容器を手で投入/);
  // 詰めて開けるだけの往復はしない
  const std = plan(loadApp(), { ...cond, useUnacquiredAlt: false });
  assert.ok(!std.res.rows.some((r) => r.machine === "packager"));
});

test("異星の増幅装置：自分の分も含めた発電量の合計を、台数分の割合で増やす", () => {
  const app = loadApp();
  // 公式Wikiの例：発電機5000 MWと2台で、6000 MWが20%増えて7200 MW
  const two = app.augmenterPlan({ plain: 2 });
  assertClose((5000 + two.mw) * two.boost, 7200, "合計");
  assert.equal(two.matrices, 0);
  const mixed = app.augmenterPlan({ plain: 1, fed: 2 });
  assertClose(mixed.boost, 1.7, "倍率");
  assert.deepEqual([mixed.count, mixed.mw, mixed.matrices], [3, 1500, 10]);
  // 保存データの台数は、合わせて上限まで
  assert.deepEqual(plain(app.balNormalize({ augmenters: { plain: 8, fed: 7 } }).augmenters), { plain: 8, fed: 2 });
});
