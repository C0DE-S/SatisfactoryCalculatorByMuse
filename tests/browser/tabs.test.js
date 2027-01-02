"use strict";
// 計算結果・進捗・道具の各タブの表示と操作。
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { useBrowser, openApp, generate, tab } = require("./app.js");
const { describe, matchSnapshot } = require("./snapshot.js");
const cases = require("./cases.js");

useBrowser();

for (const name of ["合流と分岐のある工場", "液体と余剰のある工場", "ノード限界でレシピを併用する工場"]) {
  test("計算結果の表示：" + name, async (t) => {
    const page = await openApp(t, { conditions: cases[name] });
    matchSnapshot("計算結果-" + name, await describe(page, ["#node-panel-body", "#target-rows", "#depth-panel", "#output"]));
  });
}

test("計算タブ：PCでは条件設定・計算結果・生成ボタンが右側にあり、低い画面でもページをスクロールせずに使える", async (t) => {
  const page = await openApp(t, { viewport: { width: 1366, height: 700 }, conditions: cases["合流と分岐のある工場"] });
  const seen = () => page.evaluate(() => {
    const at = (el) => el.getBoundingClientRect();
    const bar = at(document.getElementById("calc-bar-gen"));
    const left = at(document.getElementById("h-target")).left;
    return {
      right: ["h-rate", "h-out", "calc-bar-gen"].every((id) => at(document.getElementById(id)).left > left + 400),
      button: bar.top >= 0 && bar.bottom <= innerHeight
    };
  });
  assert.deepEqual(await seen(), { right: true, button: true });
  // ページは動かず、左右の列がそれぞれの枠の中でスクロールする
  for (const x of [300, 1200]) {
    const pane = page.locator(x < 600 ? ".calc-inputs" : "#calc-side-scroll");
    await page.mouse.move(x, 400);
    await page.mouse.wheel(0, 300);
    await page.waitForFunction((el) => el.scrollTop > 0, await pane.elementHandle());
  }
  assert.equal(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight && scrollY === 0), true);
  assert.deepEqual(await seen(), { right: true, button: true });
  // 目標を追加するとき、選ぶ品目が左の枠の中に見える（一覧を閉じているときは候補が出る）
  const choice = async (list) => {
    const at = await page.locator(list + ' [data-item="motor"]').boundingBox();
    return at.y > 100 && at.y + at.height < 700;
  };
  await page.locator("#btn-add-target").click();
  await page.locator("#picker-search").fill("モーター");
  assert.ok(await choice("#picker"));
  await page.locator("#picker-fold-head").click();
  await page.locator("#picker-search").fill("モータ");
  assert.ok(await choice("#picker-suggest"));
  await page.locator('#picker-suggest [data-item="motor"]').click();
  assert.match(await page.locator("#target-rows .active").textContent(), /モーター/);
  assert.ok((await page.locator("#target-rows .active").boundingBox()).y > 100);
  // 設定の説明は、押したときだけ出す
  const desc = page.locator("#depth-panel .alt-setting-desc").first();
  assert.equal(await desc.isVisible(), false);
  await page.locator("#desc-toggle").click();
  assert.equal(await desc.isVisible(), true);
});

test("初めて使う人：作りたい数から、必要なノードを出して、スマホで土台に並べて保存するまで", async (t) => {
  const page = await openApp(t, { phone: true });
  const need = page.locator("#target-summary [data-need-nodes]"), rate = page.locator('#target-rows [data-act="rate"]');
  const warn = page.locator("#calc-bar-warn"), mode = () => page.evaluate(() => state.mode);
  await page.locator("#picker-search").fill("モーター");
  await page.locator('#picker [data-item="motor"]').click();
  assert.equal(await warn.textContent(), "⚠ ティア4が必要");
  const box = await rate.boundingBox();
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await rate.fill("10");
  await rate.press("Enter");
  // 今のノードでは足りない数を入れると、逆算のボタンが出る。押しても1回で戻せる
  assert.equal(await need.textContent(), "10 個/分に必要なノードを計算する");
  await need.click();
  assert.equal(await page.locator("#calc-bar-title").textContent(), "モーター 10 個/分");
  assert.equal(await need.count(), 0);
  await page.locator("#toast button").click();
  assert.equal(await mode(), "limit");
  assert.equal(await need.count(), 1);
  // 自分で指定したノードが足りないときは、その指定をはずす
  await page.locator('[data-flow-add^="iron_ore:"]').first().click();
  await need.click();
  assert.equal(await mode(), "target");
  await page.locator("#calc-bar-title").getByText("モーター 10 個/分").waitFor();
  await page.locator("#calc-bar-info").click();
  await page.locator("#output [data-tier-to]").click();
  await page.waitForFunction(() => document.getElementById("calc-bar-warn").textContent === "");
  await generate(page);
  await tab(page, "depot");
  await page.locator("#depot-to-layout").click();
  await page.locator("#save-go").click();
  await page.locator(".gh-tree-row").first().waitFor();
  await tab(page, "layout");
  await page.locator("#btn-floor-bar").click();
  assert.ok(await page.locator("#fp-grid .fp-mach").count() > 50);
});

test("進捗：代替レシピとMAM研究の一覧、獲得の登録、絞り込み", async (t) => {
  const page = await openApp(t, { conditions: { targets: [{ id: "motor", rate: 20 }] } });
  await tab(page, "alt");
  matchSnapshot("進捗-代替レシピ", await describe(page, ["#alt-grid .alt-card"]));
  const count = page.locator("#alt-count");
  await page.locator("#alt-search").fill("ネジ");
  const card = page.locator("#alt-grid .alt-card:not(.locked)").first();
  const id = await card.getAttribute("data-card");
  await card.click();
  assert.equal(await count.textContent(), "1");
  await page.reload();
  await tab(page, "alt");
  assert.equal(await count.textContent(), "1");
  await page.locator('[data-alt-filter="got"]').click();
  assert.equal(await page.locator("#alt-grid .alt-card").getAttribute("data-card"), id);

  await page.locator("#progsw-mam").click();
  matchSnapshot("進捗-MAM研究", await describe(page, ["#mam-groups"]));
  await page.locator("#mam-groups [data-card]").filter({ visible: true }).first().click();
  assert.notEqual(await page.locator("#mam-count").textContent(), "0");

  // 計算に使う研究だけに絞り、押すと先に必要な研究も完了になる
  await page.locator('[data-mam-filter="calc"]').click();
  const shown = await page.locator("#mam-groups [data-card]").count();
  assert.ok(shown > 0 && shown < 60, "計算に使う研究 " + shown + "件");
  const last = page.locator("#mam-groups [data-card]").filter({ hasText: "計算に使う" }).last();
  await last.scrollIntoViewIfNeeded();
  await last.click();
  await page.locator("#toast", { hasText: "先に必要な研究" }).waitFor();
  assert.ok(Number(await page.locator("#mam-count").textContent()) > 2);
});

test("道具：バランサー・配電マップ・発電計算の図", async (t) => {
  const page = await openApp(t);
  await tab(page, "tools");
  await page.locator("#bal-incount").selectOption("2");
  await page.locator('[data-bal-in="0"]').fill("780");
  await page.locator('[data-bal-in="1"]').fill("300");
  await page.locator("#bal-outcount").selectOption("5");
  matchSnapshot("道具-バランサー", await describe(page, ["#bal-stats", "#bal-warnings", "#bal-diagram"]));

  await page.evaluate(() => { balState.powAuto = false; }); // 計算した工場に合わせず、手で入れた2列から
  await page.locator("#toolsw-power").click();
  await page.locator("#pow-rowcount").selectOption("3");
  await page.locator('[data-pow-row="1"]').fill("9");
  matchSnapshot("道具-配電マップ", await describe(page, ["#pow-stats", "#pow-diagram"]));

  await page.locator("#toolsw-gen").click();
  await page.locator("#gen-mw").fill("5000");
  await page.locator("#gen-mw").press("Tab");
  matchSnapshot("道具-発電計算", await describe(page, ["#gen-need"]));
});

test("道具：配置レイアウトに機械を置き、選び、回し、動かし、消し、戻す", async (t) => {
  const page = await openApp(t);
  await tab(page, "tools");
  await page.locator("#toolsw-floor").click();
  const grid = page.locator("#fp-grid"), machines = page.locator("#fp-grid .fp-mach");
  const stats = page.locator("#fp-stats");
  const spot = async (x, y) => {
    const b = await grid.boundingBox();
    return [b.x + b.width * x, b.y + b.height * y];
  };
  const place = async (id, x, y) => {
    await page.locator(`[data-fp-pick="${id}"]`).click();
    await grid.scrollIntoViewIfNeeded();
    await page.mouse.click(...await spot(x, y));
  };
  await place("smelter", 0.75, 0.3);
  await place("constructor", 0.75, 0.7);
  assert.equal(await machines.count(), 2);
  assert.match(await stats.textContent(), /機械 2台.*製錬炉 1台 ・ 製作機 1台/);
  matchSnapshot("道具-配置レイアウト", await describe(page, ["#fp-grid .fp-mach", "#fp-stats"]));

  // 選んだ機械は置いた後も選ばれたままで、同じ機械を続けて置ける
  await page.mouse.click(...await spot(0.25, 0.7));
  assert.equal(await machines.count(), 3);
  await page.locator("#fp-undo").click();
  await page.locator("#fp-done").click();
  await page.mouse.click(...await spot(0.25, 0.7));
  assert.equal(await machines.count(), 2);

  await machines.first().click();
  await page.locator("#fp-rotate-right").click();
  assert.equal(await machines.first().getAttribute("data-r"), "1");
  const start = await machines.first().getAttribute("data-cx");
  await page.mouse.move(...await spot(0.75, 0.3));
  await page.mouse.down();
  await page.mouse.move(...await spot(0.6, 0.3), { steps: 5 });
  await page.mouse.up();
  assert.ok(Number(await machines.first().getAttribute("data-cx")) < Number(start));

  await page.waitForTimeout(100); // ドラッグ直後のクリックは無視される
  await machines.first().click();
  await page.locator("#fp-delete").click();
  assert.equal(await machines.count(), 1);
  await page.locator("#fp-undo").click();
  assert.equal(await machines.count(), 2);
  await page.reload();
  assert.equal(await machines.count(), 2);
});

test("道具：配置タブの台数を配置レイアウトに読み込む", async (t) => {
  const page = await openApp(t, { conditions: { targets: [{ id: "iron_plate", rate: 60 }] } });
  await generate(page);
  await tab(page, "tools");
  await page.locator("#toolsw-floor").click();
  await page.locator("#fp-import").click();
  assert.match(await page.locator("#fp-stats").textContent(), /製作機 0台（残り3）/);
  await page.locator("#fp-auto").click();
  assert.match(await page.locator("#fp-stats").textContent(), /製作機 3台$/);
  assert.equal(await page.locator("#fp-auto").isVisible(), false);
  assert.deepEqual(await page.locator("#fp-grid .fp-cap").allTextContents(), ["鉄のインゴット ×3 100%", "鉄板 ×3 100%"]);
  await page.locator("#fp-undo").click();
  assert.equal(await page.locator("#fp-grid .fp-mach").count(), 0);
  await page.locator("#fp-redo").click();
  await page.reload(); // 何を作る機械かは保存される
  assert.equal(await page.locator("#fp-grid .fp-cap").count(), 2);
  await page.locator("#fp-clear").click();

  // 読み込んだ後に手で置くと、工程の順に作るものが決まる
  await page.locator('[data-fp-pick="constructor"]').click();
  const b = await page.locator("#fp-grid").boundingBox();
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  assert.equal(await page.evaluate(() => fpItems()[0].p), "iron_plate");
  assert.match(await page.locator("#fp-stats").textContent(), /製作機 1台（残り2）/);

  // 置いてある機械と配置不可エリアを避け、土台の大きさは変えずに上の階へ積む
  const big = await page.evaluate(() => {
    const f = balState.floor;
    f.floors = [{ items: [{ t: "blocked", x: 20, y: 60, r: 0, w: 40, h: 24 }, { t: "hub", x: 60, y: 13, r: 0 }] }];
    f.cols = 20; f.rows = 20;
    f.need = { constructor: 500, quantum: 9 };
    f.make = [];
    fpAutoArrange();
    const before = f.floors.map((fl) => fl.items.length);
    fpSanitize(); // 重なりやはみ出しがあれば消える
    return { before, after: f.floors.map((fl) => fl.items.length), placed: fpPlacedCounts(), size: [f.cols, f.rows], kept: f.floors[0].items.slice(0, 2).map((it) => it.t) };
  });
  assert.deepEqual(big.after, big.before);
  assert.deepEqual(big.size, [20, 20]);
  assert.equal(big.placed.constructor, 500);
  assert.equal(big.placed.quantum, 9);
  assert.deepEqual(big.kept, ["blocked", "hub"]);
});

test("道具：配電マップは、書き換えるまで計算した工場の機械を品目ごとの列で出す", async (t) => {
  const page = await openApp(t, { conditions: { targets: [{ id: "iron_plate", rate: 1400 }] } });
  await tab(page, "tools");
  await page.locator("#toolsw-power").click();
  await page.locator("#pow-fold summary").click();
  // 70台は1列30台までに収まるよう3列に分ける
  const rows = () => page.locator("[data-pow-row]").evaluateAll((els) => els.map((el) => Number(el.value)));
  assert.deepEqual(await rows(), [23, 23, 24, 23, 23, 24]);
  assert.match(await page.locator("#pow-stats").textContent(), /機械140台/);
  await page.reload();
  assert.match(await page.locator("#pow-rows .bal-set-label").first().textContent(), /鉄のインゴット/);
  await page.locator("#pow-fold summary").click();
  await page.locator("#pow-rowcount").selectOption("2");
  assert.deepEqual(await page.evaluate(() => balState.powItems), ["iron_ingot", "iron_ingot"]);
  await page.locator('[data-pow-row="0"]').fill("5"); // 書き換えた列は、計画が変わっても残る
  await tab(page, "calc");
  await page.evaluate(() => SatCalc.setConditions({ targets: [{ id: "iron_plate", rate: 20 }] }));
  await tab(page, "tools");
  assert.deepEqual(await rows(), [5, 23]);
  await page.locator("#pow-from-plan").click();
  assert.deepEqual(await rows(), [1, 1]);
});

test("配置タブから、計算した機械を土台の上に並べる", async (t) => {
  const page = await openApp(t, { conditions: { targets: [{ id: "iron_plate", rate: 60 }] } });
  await generate(page);
  await page.locator("#btn-to-floor").click();
  assert.equal(await page.locator("#fp-grid .fp-mach").count(), 6);
  // 置いてあるものは動かさず、足りない分を足すボタンを出す
  await page.evaluate(() => { fpItems().splice(0, 2); });
  await tab(page, "layout");
  await page.locator("#btn-to-floor").click();
  assert.equal(await page.locator("#fp-grid .fp-mach").count(), 4);
  assert.equal(await page.locator("#fp-auto").textContent(), "残り2台を自動で並べる");
});

test("配置レイアウト：計画が変わると、触っていない配置は並べ直し、動かした配置は残す", async (t) => {
  const page = await openApp(t, { conditions: { targets: [{ id: "iron_plate", rate: 60 }] } });
  const plan = async (rate) => {
    await page.evaluate((r) => SatCalc.setConditions({ targets: [{ id: "iron_plate", rate: r }] }), rate);
    await tab(page, "calc");
    await generate(page);
    await page.locator("#btn-to-floor").click();
  };
  const machines = page.locator("#fp-grid .fp-mach");
  const size = () => page.evaluate(() => [balState.floor.cols, balState.floor.rows]);
  await plan(60);
  const base = await size();
  await plan(600); // 並べたままの配置は、足さずに置き換える
  assert.equal(await machines.count(), 60);
  assert.notDeepEqual(await size(), base);
  await page.reload();
  await plan(60);
  assert.equal(await machines.count(), 6);
  assert.deepEqual(await size(), base, "広げた土台も元の大きさに戻る");

  await page.evaluate(() => { fpItems()[5].x += 8; fpItems().push({ t: "storage", x: 60, y: 50, r: 0 }); });
  await plan(20); // 自分で動かした配置は消さない
  assert.equal(await machines.count(), 7);
  assert.match(await page.locator("#fp-stats").textContent(), /計画より 4台多い/);
  await page.locator("#fp-again").click();
  assert.equal(await machines.count(), 3); // 計画にない貯蔵コンテナは残る
  assert.equal(await page.locator("#fp-again").isVisible(), false);
});

test("道具：何も置いていない配置レイアウトは、始め方を2つ出す", async (t) => {
  const page = await openApp(t, { phone: true, conditions: { targets: [{ id: "reinforced_iron_plate", rate: 5 }] } });
  await tab(page, "tools");
  await page.locator("#toolsw-floor").click();
  await page.locator("#fp-start-hand").click(); // 機械の一覧が開く
  assert.equal(await page.locator("#fp-palette").isVisible(), true);
  assert.equal(await page.locator("#fp-start").isVisible(), false);
  await page.evaluate(() => { fpStarted = false; floorWinCtrl.setMinimized(true); renderFloor(); });
  await page.locator("#fp-start-plan").click(); // 計算した機械がそのまま並ぶ
  assert.equal(await page.locator("#fp-grid .fp-mach").count(), 8);
  assert.equal(await page.locator("#fp-start").isVisible(), false);
});

test("道具：配置レイアウトは一覧から図へドラッグでき、隣の機械にぴったり付く", async (t) => {
  const page = await openApp(t);
  await tab(page, "tools");
  await page.locator("#toolsw-floor").click();
  const grid = await page.locator("#fp-grid").boundingBox(), panel = await page.locator("#floor-window").boundingBox();
  assert.ok(grid.x >= panel.x + panel.width, "図は設定の窓に隠れない");
  const wrap = await page.locator("#fp-grid-wrap").boundingBox();
  assert.ok(grid.height <= wrap.height + 1, "土台の全体が見える");
  const drag = async (id, mx, my) => {
    const b = await page.locator(`[data-fp-pick="${id}"]`).boundingBox();
    await page.mouse.move(b.x + 40, b.y + 15);
    await page.mouse.down();
    await page.mouse.move(b.x + 60, b.y + 15);
    await page.mouse.move(grid.x + mx / 80 * grid.width, grid.y + my / 64 * grid.height, { steps: 4 });
    await page.mouse.up();
    await page.waitForTimeout(80);
  };
  await drag("constructor", 28.5, 29);
  await drag("constructor", 37, 30);
  assert.deepEqual(await page.evaluate(() => fpItems().map((it) => [it.x, it.y])), [[28, 29], [36, 29]]);
  assert.equal(await page.locator("#fp-done").isVisible(), false);
});

test("キー操作：矢印でタブを移り、Ctrl+Zで戻し、Escapeでダイアログを閉じる", async (t) => {
  const page = await openApp(t, { conditions: { targets: [{ id: "iron_plate", rate: 20 }] } });
  await page.locator("#tabbtn-calc").focus();
  await page.keyboard.press("ArrowRight");
  assert.ok(await page.locator("#tab-layout").isVisible());
  await page.keyboard.press("End");
  assert.ok(await page.locator("#tab-tools").isVisible());
  await page.keyboard.press("Home");

  await page.locator('.target-row [data-act="plus"]').click();
  const rate = () => page.evaluate(() => window.SatCalc.getConditions().targets[0].rate);
  assert.equal(await rate(), 25);
  await page.keyboard.press("Control+z");
  assert.equal(await rate(), 20);
  await page.keyboard.press("Control+y");
  assert.equal(await rate(), 25);

  await tab(page, "alt");
  await page.locator("#alt-all").click();
  assert.ok(await page.locator("#confirm-modal").isVisible());
  await page.keyboard.press("Escape");
  assert.ok(await page.locator("#confirm-modal").isHidden());
  assert.equal(await page.locator("#alt-count").textContent(), "0");
});

test("スマホの配置レイアウト：図の中は図だけが動き、外はページだけが動く", async (t) => {
  const page = await openApp(t, { phone: true });
  await page.setViewportSize({ width: 390, height: 600 });
  await tab(page, "tools");
  await page.locator("#toolsw-floor").click();
  assert.equal(await page.locator("#floor-window").isVisible(), false);
  const wrap = await page.locator("#fp-grid-wrap").boundingBox();
  assert.ok(wrap.height > 300, "図の高さ " + wrap.height);

  const open = page.locator("#fp-open"), panel = page.locator("#floor-window");
  await open.click();
  const button = await open.boundingBox(), box = await panel.boundingBox();
  assert.ok(Math.abs(box.y - (button.y + button.height)) < 12, "設定はボタンのすぐ下に開く");
  await open.click();
  assert.equal(await panel.isVisible(), false);

  const touch = await page.context().newCDPSession(page);
  const send = (type, touchPoints) => touch.send("Input.dispatchTouchEvent", { type, touchPoints });
  const swipeUp = async (x, y) => {
    await send("touchStart", [{ x, y }]);
    for (let i = 1; i <= 8; i++) await send("touchMove", [{ x, y: y - i * 14 }]);
    await send("touchEnd", []);
    await page.waitForTimeout(300);
  };
  const read = () => page.evaluate(() => [scrollY, document.getElementById("fp-grid").style.transform]);
  const start = await read();
  await swipeUp(200, wrap.y + 200);
  const inside = await read();
  assert.equal(inside[0], start[0]);
  assert.notEqual(inside[1], start[1]);
  await swipeUp(200, wrap.y - 108);
  const outside = await read();
  assert.ok(outside[0] > inside[0]);
  assert.equal(outside[1], inside[1]);
});

test("スマホの配置レイアウト：長押しのメニューで複製し、上の階へ写す", async (t) => {
  const page = await openApp(t, { phone: true });
  await tab(page, "tools");
  await page.locator("#toolsw-floor").click();
  await page.evaluate(() => { balState.floor.floors[0].items = [{ t: "constructor", x: 28, y: 29, r: 0 }]; renderFloor(); });
  const machines = page.locator("#fp-grid .fp-mach");
  const b = await machines.first().boundingBox();
  const touch = await page.context().newCDPSession(page);
  const send = (type, touchPoints) => touch.send("Input.dispatchTouchEvent", { type, touchPoints });
  await send("touchStart", [{ x: b.x + b.width / 2, y: b.y + b.height / 2 }]);
  await page.locator("#fp-ctx").waitFor(); // 設定を閉じていても出る
  await send("touchEnd", []);
  await page.waitForTimeout(450); // 長押し直後のタップは無視される
  await page.locator('[data-fp-ctx="dup"]').click();
  const items = () => page.evaluate(() => fpItems().map((it) => [it.t, it.x, it.y]));
  assert.deepEqual(await items(), [["constructor", 28, 29], ["constructor", 36, 29]]);

  await page.locator(".fp-add-floor").click();
  assert.equal(await machines.count(), 0);
  assert.equal(await page.locator("#fp-grid .fp-under").count(), 2);
  await page.locator("#fp-same").click();
  assert.equal(await machines.count(), 2);
  assert.equal(await page.locator("#fp-same").isVisible(), false);
});

test("道具：配置レイアウトの品目名をつかむと列ごと動き、メニューで上の階へ移せる", async (t) => {
  const page = await openApp(t, { conditions: { targets: [{ id: "reinforced_iron_plate", rate: 5 }] } });
  await tab(page, "tools");
  await page.locator("#toolsw-floor").click();
  await page.locator("#fp-start-plan").click();
  const cap = page.locator("#fp-grid .fp-cap", { hasText: "ネジ" });
  const where = () => page.evaluate(() => fpItems().map((it) => [it.p, it.x, it.y]));
  const before = await where();
  const b = await cap.boundingBox();
  await page.mouse.move(b.x + 20, b.y + 5);
  await page.mouse.down();
  await page.mouse.move(b.x + 125, b.y + 5, { steps: 6 });
  await page.mouse.up();
  const moved = (await where()).filter((it, i) => it[1] !== before[i][1]);
  assert.equal(moved.length, 2);
  assert.ok(moved.every((it) => it[0] === "screw"));
  assert.match(await page.locator("#fp-sel-lab").innerText(), /（ネジ）2台を選択中/);

  await page.waitForTimeout(100); // ドラッグの直後のクリックは無視される
  await cap.click({ button: "right" });
  await page.locator('[data-fp-ctx="up"]').click();
  assert.deepEqual(await page.evaluate(() => balState.floor.floors.map((fl) => fl.items.length)), [6, 2]);
  assert.equal(await page.evaluate(() => balState.floor.cur), 1);
  await page.locator("#fp-undo").click();
  assert.deepEqual(await page.evaluate(() => balState.floor.floors.map((fl) => fl.items.length)), [8]);
});

test("道具：発電計算は今のティアで使える燃料から並べる", async (t) => {
  const page = await openApp(t, { conditions: { tier: 3 } });
  await tab(page, "tools");
  await page.locator("#toolsw-gen").click();
  const cards = await page.locator("#gen-need .gen-card").evaluateAll((els) => els.map((el) => el.innerText));
  const locked = cards.map((c) => /で解放/.test(c));
  assert.equal(locked.indexOf(true), 4); // 石炭・圧縮石炭・バイオマス・固形バイオ燃料が先
  assert.ok(locked.slice(4).every(Boolean));
});

test("道具：配置レイアウトの保存名は作るものから付き、同じ名前は番号で分ける", async (t) => {
  const page = await openApp(t, { conditions: { targets: [{ id: "reinforced_iron_plate", rate: 5 }] } });
  await tab(page, "tools");
  await page.locator("#toolsw-floor").click();
  await page.locator("#fp-start-plan").click();
  const name = page.locator("#fp-save-name");
  assert.equal(await name.getAttribute("placeholder"), "強化鉄板の工場");
  await page.locator("#fp-saves .fold-head").click();
  await page.locator("#fp-save-go").click();
  assert.equal(await name.inputValue(), "強化鉄板の工場");
  assert.equal(await page.locator("#fp-save-list .gh-tree-name").innerText(), "強化鉄板の工場");
  await name.fill("");
  await page.locator("#fp-save-go").click();
  assert.equal(await page.locator("#fp-save-list .gh-tree-name").count(), 2);
  assert.equal(await name.inputValue(), "強化鉄板の工場（2）");
});

test("道具：配置レイアウトはキーボードだけで置いて動かせる", async (t) => {
  const page = await openApp(t);
  await tab(page, "tools");
  await page.locator("#toolsw-floor").click();
  await page.locator("#fp-start-hand").focus();
  await page.keyboard.press("Enter"); // 一覧の先頭（製錬炉）へ移る
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  assert.deepEqual(await page.evaluate(() => fpItems().map((it) => [it.t, it.x, it.y])),
    [["smelter", 40.5, 32], ["smelter", 35.5, 32]]);
  assert.match(await page.locator("#fp-sel-lab").innerText(), /製錬炉を置きました。矢印キーで動かし/);
});

test("配置レイアウト：列を選ぶと、入出力の量とつながる列が分かる", async (t) => {
  const page = await openApp(t, { conditions: { targets: [{ id: "reinforced_iron_plate", rate: 5 }] } });
  await generate(page);
  await page.locator("#btn-to-floor").click();
  const row = (name) => page.locator("#fp-grid .fp-cap", { hasText: new RegExp("^" + name) }).first();
  await row("鉄板").click();
  const flow = page.locator("#fp-flow");
  assert.match(await flow.locator(".in").textContent(), /鉄のインゴット 45 個\/分/);
  assert.match(await flow.locator(".out").textContent(), /鉄板 30 個\/分.*強化鉄板へ/);
  assert.equal(await page.locator("#fp-grid .flow-to").count(), 1);
  assert.ok(await page.locator("#fp-grid .flow-from").count() > 0);
  // 1台だけ選ぶとその台数分。再読み込みのあとも出る
  await page.reload();
  await page.locator('#fp-grid .fp-mach[aria-label="製作機（鉄板）"]').first().click();
  assert.match(await flow.textContent(), /製作機 1台/);
  await page.keyboard.press("Escape");
  assert.equal(await flow.isVisible(), false);
});

test("配置レイアウト：自動で並べた配置は、土台や階を減らすと消えずに並べ直す", async (t) => {
  const page = await openApp(t, { conditions: { targets: [{ id: "iron_plate", rate: 600 }] } });
  await generate(page);
  await page.locator("#btn-to-floor").click();
  const now = () => page.evaluate(() => { const f = balState.floor;
    return { cols: f.cols, rows: f.rows, floors: f.floors.length, n: f.floors.reduce((n, fl) => n + fl.items.length, 0) }; });
  const first = await now();
  assert.deepEqual([first.floors, first.n], [1, 60]);
  await page.locator("#fp-rows").selectOption("6"); // 選んだ大きさのまま、上の階へ積む
  const tall = await now();
  assert.deepEqual([tall.cols, tall.rows, tall.n], [first.cols, 6, 60]);
  assert.ok(tall.floors > 1);
  await page.locator("#fp-floorcount").selectOption("1"); // 1階に収まる広さまで広げる
  const flat = await now();
  assert.deepEqual([flat.floors, flat.n], [1, 60]);
  await page.locator("#fp-undo").click();
  assert.deepEqual(await now(), tall);
});

test("道具：発電計算の必要な電力は、書き換えるまで計算中の工場に合わせる", async (t) => {
  const page = await openApp(t, { conditions: { targets: [{ id: "motor", rate: 10 }] } });
  const mw = page.locator("#gen-mw"), note = page.locator("#gen-auto-note");
  const value = async () => Number((await mw.inputValue()).replace(/,/g, ""));
  await tab(page, "tools");
  await page.locator("#toolsw-gen").click();
  const first = await value();
  assert.ok(first > 0 && first !== 1000);
  assert.match(await note.textContent(), /モーター 10 個\/分/);
  await tab(page, "calc");
  await page.evaluate(() => SatCalc.setConditions({ targets: [{ id: "motor", rate: 20 }] }));
  await tab(page, "tools");
  assert.ok(await value() > first);

  await mw.fill("5000"); // 書き換えた値は残る
  await page.reload();
  assert.equal(await value(), 5000);
  assert.equal(await note.isVisible(), false);
  await page.locator("#gen-from-plan").click();
  assert.ok(await value() < 5000);

  // 計算中の工場の燃料は、その工場の目標に足す。燃料づくりの電力まで賄う
  const kept = await value();
  await page.locator('#gen-need [data-gen-fuel="solid_biofuel"]').click();
  assert.deepEqual(await page.evaluate(() => state.targets.map((x) => x.id)), ["motor", "solid_biofuel"]);
  await tab(page, "tools");
  assert.ok(await value() >= kept);
  assert.ok(await page.evaluate(() => state.targets[1].rate * powerFuel("solid_biofuel").mj / 60 >= genMwNow() - 0.1));
  assert.equal(await page.locator("#gen-need .gen-in").count(), 1);

  // 自分で決めた電力なら、燃料だけの工場に置き換え、必要な電力はその前のまま
  await mw.fill("5000");
  const before = await value();
  await page.locator("#gen-need [data-gen-fuel]").first().click();
  await tab(page, "tools");
  assert.equal(await value(), before);
});

test("配置レイアウト：機械を選んで図の上をドラッグすると、一列に並ぶ", async (t) => {
  const page = await openApp(t);
  await tab(page, "tools");
  await page.locator("#toolsw-floor").click();
  await page.locator('[data-fp-pick="constructor"]').click();
  const grid = await page.locator("#fp-grid").boundingBox();
  const at = (mx, my) => [grid.x + mx / 80 * grid.width, grid.y + my / 64 * grid.height];
  const drag = async (from, to) => {
    await page.mouse.move(...at(...from));
    await page.mouse.down();
    await page.mouse.move(...at(...to), { steps: 5 });
  };
  const items = () => page.evaluate(() => fpItems().map((it) => [it.x, it.y]));
  await drag([4, 5], [37, 6]);
  assert.equal(await page.locator("#fp-grid .fp-ghost").count(), 5);
  await page.mouse.up();
  assert.deepEqual(await items(), [4, 12, 20, 28, 36].map((x) => [x, 5]));
  // 途中の1台を複製しても、列の端に足す
  await page.waitForTimeout(80);
  await page.locator("#fp-grid .fp-mach").nth(1).click();
  await page.locator("#fp-dup").click();
  assert.deepEqual((await items()).pop(), [44, 5]);
  await page.locator("#fp-delete").click();
  await page.locator('[data-fp-pick="constructor"]').click();
  await page.waitForTimeout(80);
  await drag([68, 45], [68, 6]); // 上へも並ぶ
  await page.mouse.up();
  assert.equal((await items()).length, 10);
  await page.waitForTimeout(80);
  await drag([4, 30], [40, 30]);
  await page.keyboard.press("Escape"); // 途中でやめると置かない
  await page.mouse.up();
  assert.equal((await items()).length, 10);
  await page.locator("#fp-undo").click();
  assert.equal((await items()).length, 5);
});

test("計算：アイテムは、ひらがな・読み・英語・中黒なしでも見つかり、Enterで選べる", async (t) => {
  const page = await openApp(t);
  const search = page.locator("#picker-search");
  const found = async (word) => {
    await search.fill(word);
    return page.locator("#picker .item-btn:visible .txt").evaluateAll((els) => els.map((el) => el.firstChild.textContent));
  };
  assert.deepEqual(await found("ろーた"), ["ローター"]);
  assert.deepEqual(await found("てっぱん"), ["鉄板", "強化鉄板"]);
  assert.deepEqual(await found("ヘビーモジュラー"), ["ヘビー・モジュラー・フレーム"]);
  assert.deepEqual(await found("supercomputer"), ["スーパーコンピューター"]);
  assert.deepEqual(await found("ないもの"), []);
  assert.match(await page.locator("#picker-empty").textContent(), /「ないもの」に一致するアイテムがありません/);
  await found("てっぱん");
  await search.press("Enter");
  assert.equal(await page.evaluate(() => state.target), "iron_plate");
});

test("計算：初めて開いたときから、最初のティアで作れる計画が出ている", async (t) => {
  const page = await openApp(t);
  assert.match(await page.locator("#calc-bar-title").textContent(), /鉄板 40 個\/分/);
  await page.locator("#calc-bar-gen").click();
  await page.locator("#bus-plan").waitFor();
});

test("計算：最初の見本のノードは、目標生産数の上限にならない", async (t) => {
  const page = await openApp(t);
  await page.locator('[data-mode="target"]').click();
  assert.deepEqual(await page.evaluate(() => nodeSpec), {});
  /* 自分で指定したノードが足りないときは、ボタンで上限を外せる */
  await page.evaluate(() => SatCalc.setConditions({ tier: 4, targets: [{ id: "motor", rate: 10 }],
    nodeSpec: { iron_ore: { pure: 0, normal: 1, impure: 0, flow: 60 } } }));
  await page.locator("[data-node-free]").click();
  await page.locator("#calc-bar-title", { hasText: "モーター 10 個/分" }).waitFor();
});

test("道具：自動で並べた配置レイアウトはベルトが短く、選ぶとつなぐ相手まで線が出る", async (t) => {
  const page = await openApp(t, { conditions: { mode: "target", tier: 4, targets: [{ id: "motor", rate: 10 }] } });
  await tab(page, "tools");
  await page.locator("#toolsw-floor").click();
  const len = await page.evaluate(() => {
    fpImport();
    const make = balState.floor.make, links = [], name = (m) => m.t + "/" + m.p;
    make.forEach((a) => make.forEach((b) => {
      if (a !== b && a.o && b.i && Object.keys(a.o).some((id) => b.i[id] > 0)) links.push([name(a), name(b)]);
    }));
    const a = fpArrangeFit(fpLeft()), b = fpArrangePlan(fpLeft()), n = (g) => g.floors.reduce((s, f) => s + f.length, 0);
    return { before: fpArrangeBelts(a, links), after: fpArrangeBelts(b, links), same: n(a) === n(b) && a.cols === b.cols && b.rows >= a.rows && b.rows <= a.rows + FP_MORE_ROWS };
  });
  assert.ok(len.after < len.before * 0.95, JSON.stringify(len));
  assert.ok(len.same);
  await page.evaluate(() => fpAutoArrange());
  await page.locator('#fp-grid .fp-mach[title="組立機（固定子）"]').first().click();
  assert.equal(await page.locator(".fp-lines .from").count() > 0, true);
  assert.equal(await page.locator(".fp-lines .to").count() > 0, true);
  await page.keyboard.press("Escape");
  await page.locator(".fp-lines").waitFor({ state: "detached" });
});

test("道具：配置レイアウトを、全部の階が入った1枚の画像で保存できる", async (t) => {
  const page = await openApp(t, { conditions: { targets: [{ id: "reinforced_iron_plate", rate: 5 }] } });
  await tab(page, "tools");
  await page.locator("#toolsw-floor").click();
  await page.locator("#fp-saves .fold-head").click();
  await page.locator("#fp-image").click();
  assert.match(await page.locator("#fp-save-status").innerText(), /機械を置くと/);
  await page.locator("#fp-start-plan").click();
  const size = () => page.evaluate(async () => {
    const pic = await createImageBitmap(await fpImage("試し"));
    return [pic.width, pic.height];
  });
  const one = await size();
  await page.evaluate(() => { balState.floor.floors.push({ items: [{ t: "packager", x: 10, y: 20, r: 1 }] }); });
  const two = await size();
  assert.equal(two[0], one[0]);
  assert.ok(two[1] > one[1] * 1.8, one + " → " + two);
  const [file] = await Promise.all([page.waitForEvent("download"), page.evaluate(() => document.getElementById("fp-image").click())]);
  assert.ok(await file.path());
  assert.match(await page.locator("#fp-save-status").textContent(), /強化鉄板の工場\.png/);
});

test("配置レイアウト：列をほかの列の上で離すと、場所を入れ替える", async (t) => {
  const page = await openApp(t, { conditions: { mode: "target", tier: 4, targets: [{ id: "motor", rate: 10 }] } });
  await tab(page, "tools");
  await page.locator("#toolsw-floor").click();
  await page.locator("#fp-start-plan").click();
  const tops = () => page.evaluate(() => fpRuns(fpItems()).reduce((o, r) => { o[r.it.p] = [r.l, r.t]; return o; }, {}));
  const drag = async (from, to) => {
    const a = await page.locator("#fp-grid .fp-cap", { hasText: from }).first().boundingBox();
    const b = await page.locator(`#fp-grid .fp-mach[title*="（${to}）"]`).first().boundingBox();
    await page.mouse.move(a.x + 12, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 5 });
  };
  const before = await tops();
  await drag("鉄のロッド", "ネジ");
  assert.equal(await page.locator("#fp-sel-lab").textContent(), "離すと場所を入れ替えます");
  await page.mouse.up();
  let now = await tops();
  assert.deepEqual([now.iron_rod, now.screw], [before.screw, before.iron_rod]);
  // 横に並ぶ長さの違う列は、同じ幅の中で順番が入れ替わる
  const all = await page.evaluate(() => fpItems().length);
  await drag("ローター", "モーター");
  await page.mouse.up();
  now = await tops();
  assert.ok((now.rotor[0] < now.motor[0]) !== (before.rotor[0] < before.motor[0]));
  assert.equal(await page.evaluate(() => { fpSanitize(); return fpItems().length; }), all);
  await page.locator("#fp-undo").click();
  await page.locator("#fp-undo").click();
  assert.deepEqual(await tops(), before);
});

test("道具：バランサーは、計算中の工場のベルトを選ぶだけで設計図になる", async (t) => {
  const page = await openApp(t, { conditions: { mode: "target", tier: 4, targets: [{ id: "motor", rate: 10 }] } });
  await tab(page, "tools");
  const pick = page.locator("#bal-plan");
  assert.equal(await pick.inputValue(), "");
  const label = (await pick.locator("option").allTextContents()).find((x) => /鋼鉄のインゴット.*鋼管の製作機 3台/.test(x));
  await pick.selectOption({ label });
  assert.equal(await page.locator("#bal-outcount").inputValue(), "3");
  const rate = Number(label.match(/ ([\d.,]+)個/)[1].replace(",", ""));
  assert.equal(Number(await page.locator('[data-bal-in="0"]').inputValue()) * await page.locator("[data-bal-in]").count(), rate);
  // 自分で変えると、選んだ印は外れる
  await page.locator("#bal-outcount").selectOption("5");
  assert.equal(await pick.inputValue(), "");
});

test("配置：まだ図がないときは、計算中の工場の配置図をその場で作れる", async (t) => {
  const page = await openApp(t);
  await tab(page, "depot");
  await page.locator("#depot-to-layout").click();
  const here = page.locator("#btn-gen-here");
  assert.equal(await here.textContent(), "鉄板 40 個/分 の配置図を作る");
  await here.click();
  await page.locator("#layout-canvas").waitFor();
  assert.equal(await page.evaluate(() => currentTab), "layout");
});

test("配置レイアウト：つなぐ相手がほかの階にあるときは、階のボタンでその列へ移る", async (t) => {
  const page = await openApp(t, { conditions: { mode: "target", tier: 6, targets: [{ id: "motor", rate: 60 }] } });
  await page.evaluate(() => openFloorWithPlan());
  await page.locator('#fp-floors [data-fp-floor="1"]').click();
  await page.locator("#fp-grid .fp-cap", { hasText: /^鉄のロッド/ }).first().click();
  const flow = page.locator("#fp-flow");
  assert.match(await flow.locator(".out").textContent(), /鉄のロッド 450 個\/分ベルト Mk\.4 ・ .*ローター 1Fへ/);
  await flow.locator("button", { hasText: "1F" }).last().click();
  assert.equal(await page.evaluate(() => balState.floor.cur), 0);
  assert.match(await page.locator("#fp-sel-lab").textContent(), /ローター.*30台を選択中/);
});

// Sokiの工場：鉄・銅・石灰岩・石炭のノードから、軌道エレベーターの部品などを同時に作る
const mixed = {
  mode: "limit", tier: 6, useUnresearchedAlt: false,
  nodeSpec: { iron_ore: { impure: 6, pure: 1, normal: 0, flow: 600 }, copper_ore: { impure: 1, normal: 1, pure: 0, flow: 180 },
    limestone: { normal: 1, pure: 2, impure: 0, flow: 600 }, coal: { normal: 2, pure: 0, impure: 0, flow: 240 } },
  targets: [{ id: "concrete", rate: 50, priority: true }, { id: "steel_pipe", rate: 1 }, { id: "steel_beam", rate: 1 }, { id: "versatile_framework", rate: 1 },
    { id: "encased_industrial_beam", rate: 5, priority: true }, { id: "stator", rate: 1 }, { id: "motor", rate: 1 }, { id: "automated_wiring", rate: 1 }],
  alt: ["iron_wire", "bolted_iron_plate", "steeled_frame", "solid_steel_ingot", "molded_beam", "molded_steel_pipe", "basic_iron_ingot", "bolted_frame", "copper_rotor"]
};
test("配置レイアウト：同じ品目でもレシピが違えば列を分け、前の版の配置も読み込み直すと分かれる", async (t) => {
  const page = await openApp(t, { conditions: mixed });
  const lift = () => page.evaluate(() => {
    Object.assign(balState.floor, { cols: 24, rows: 25, floors: [{ items: [{ t: "space_elevator", x: 43, y: 41.5, r: 7 }] }] });
    openFloorWithPlan(true);
    return [balState.floor.floors.length, balState.floor.cols, balState.floor.rows, fpLeft().length, fpSurplus()];
  });
  assert.deepEqual(await lift(), [1, 24, 25, 0, 0]);
  const counts = () => page.evaluate(() => {
    const n = {};
    fpItems().forEach((it) => { if (it.p === "wire") n[fpMadeName(it)] = (n[fpMadeName(it)] || 0) + 1; });
    return n;
  });
  assert.deepEqual(await counts(), { "鉄のワイヤー": 23, "ワイヤー": 7 });
  await page.locator("#fp-grid .fp-cap", { hasText: /^ワイヤー/ }).first().click();
  const flow = page.locator("#fp-flow");
  assert.match(await flow.locator(".in").textContent(), /銅のインゴット/);
  assert.doesNotMatch(await flow.locator(".in").textContent(), /鉄のインゴット/);
  await page.locator("#fp-grid .fp-cap", { hasText: /^固定子/ }).first().click();
  // ほかで使う品目も、手元に残る数が分かる
  assert.match(await flow.locator(".out").textContent(), /モーター、自動ワイヤーへ ・ 完成品は全部で 15\.6786 個\/分/);

  // レシピを持たない前の版の保存
  await page.evaluate(() => {
    const f = balState.floor, rows = {};
    f.floors.forEach((fl) => fl.items.forEach((it) => delete it.a));
    f.make.forEach((m) => {
      const k = m.t + "/" + m.p;
      if (rows[k]) rows[k].n += m.n; else { rows[k] = m; delete m.a; }
    });
    f.make = Object.values(rows);
    balState = balNormalize(JSON.parse(JSON.stringify(balState)));
    renderFloor();
  });
  assert.deepEqual(await counts(), { "ワイヤー": 30 });
  await page.locator("#fp-import").click();
  assert.deepEqual(await counts(), { "鉄のワイヤー": 23, "ワイヤー": 7 });
  assert.deepEqual(await page.evaluate(() => [fpLeft().length, fpSurplus()]), [0, 0]);
});

test("配置レイアウト：軌道エレベーターがあると、納める部品をその近くに並べる", async (t) => {
  const page = await openApp(t, { conditions: mixed });
  const far = (goals) => page.evaluate((on) => {
    Object.assign(balState.floor, { cols: 24, rows: 25, cur: 0, need: {}, make: [], auto: undefined, floors: [{ items: [{ t: "space_elevator", x: 43, y: 41.5, r: 7 }] }] });
    fpTakePlan(true);
    const keep = PROJECT_PARTS;
    if (!on) PROJECT_PARTS = [];
    fpAutoArrange(true);
    PROJECT_PARTS = keep;
    const parts = fpItems().filter((it) => PROJECT_PARTS.includes(it.p));
    return parts.reduce((n, it) => n + Math.hypot(it.x - 43, it.y - 41.5), 0) / parts.length;
  }, goals);
  const near = await far(true), plain = await far(false);
  assert.ok(near < plain, near + " / " + plain);
});

test("配置レイアウト：手で置いた機械は、作るものを選ぶと足りない機械をその場で足せる", async (t) => {
  const page = await openApp(t);
  await tab(page, "tools");
  await page.locator("#toolsw-floor").click();
  await page.evaluate(() => {
    fpStarted = true;
    [20, 29].forEach((x) => balState.floor.floors[0].items.push({ t: "assembler", p: "", x, y: 50, r: 0 }));
    renderFloor();
  });
  const runs = () => page.evaluate(() => Object.fromEntries(fpRuns(fpItems()).map((r) => [fpRunName(r), r.n])));
  await page.locator("#fp-grid .fp-cap", { hasText: /^組立機/ }).first().click();
  await page.locator("#fp-make").selectOption("reinforced_iron_plate/");
  assert.deepEqual(await runs(), { 強化鉄板: 2 });
  const more = page.locator("#fp-flow [data-fp-more]");
  assert.deepEqual(await more.allTextContents(), ["製作機を3台足す", "製作機を3台足す"]);
  await more.first().click();
  assert.deepEqual(await runs(), { 強化鉄板: 2, 鉄板: 3 });
  // 選んでいた機械はそのままなので、続けて足せる
  await more.click();
  assert.equal(await more.count(), 0);
  assert.deepEqual(await runs(), { 強化鉄板: 2, 鉄板: 3, ネジ: 3 });
  const count = await page.evaluate(() => { fpSanitize(); return fpItems().length; });
  assert.equal(count, 8);
  // 残りは原料までまとめて足せる
  await page.locator("#fp-grid .fp-cap", { hasText: /^ネジ/ }).first().click();
  await page.locator("#fp-flow [data-fp-all]").click();
  assert.deepEqual(await runs(), { 強化鉄板: 2, 鉄板: 3, ネジ: 3, 鉄のロッド: 2, 鉄のインゴット: 4 });
  assert.equal(await page.locator("#fp-flow [data-fp-all]").count(), 0);
  await page.locator("#fp-undo").click();
  assert.deepEqual(await runs(), { 強化鉄板: 2, 鉄板: 3, ネジ: 3 });
  await page.locator("#fp-undo").click();
  assert.equal((await runs()).ネジ, undefined);
});

test("配置レイアウト：置き終わると、置いた機械の作るものをそのまま選べ、足した機械は上に並ぶ", async (t) => {
  const page = await openApp(t);
  await tab(page, "tools");
  await page.locator("#toolsw-floor").click();
  // 戻せる操作があるときだけ押せる
  assert.equal(await page.locator("#fp-undo").isDisabled(), true);
  await page.locator('#fp-palette [data-fp-pick="constructor"]').click();
  const g = await page.locator("#fp-grid").boundingBox();
  const at = (x, y) => page.mouse.click(g.x + (x / 80) * g.width, g.y + (y / 64) * g.height);
  await at(20, 8);
  await at(28, 8);
  assert.equal(await page.locator("#fp-undo").isDisabled(), false);
  await page.locator("#fp-done").click();
  assert.match(await page.locator("#fp-sel-lab").textContent(), /製作機2台を選択中/);
  await page.locator("#fp-make").selectOption("iron_plate/");
  await page.locator("#fp-flow [data-fp-more]").click();
  // 建てる素材は、置いてある機械の分
  await page.locator("#fp-cost .fold-head").click();
  await page.locator("#fp-cost-all").click();
  assert.deepEqual(await page.locator("#fp-cost .raw-cell").allTextContents(),
    ["ケーブル16 個", "ワイヤー16 個", "鉄のロッド10 個", "強化鉄板4 個"]);
  // 上に余裕がないので、全体を下げて真上に置く
  const got = await page.evaluate(() => { fpSanitize(); return { rows: balState.floor.rows, items: fpItems() }; });
  assert.equal(got.items.length, 4);
  assert.ok(got.rows > 8);
  const up = got.items.filter((i) => i.t === "smelter"), use = got.items.filter((i) => i.t === "constructor");
  assert.ok(up.length === 2 && up.every((i) => i.y >= 5 && i.y + 13 <= use[0].y - 5 + 0.01));
  for (let i = 0; i < 9 && !(await page.locator("#fp-undo").isDisabled()); i++) await page.locator("#fp-undo").click();
  assert.equal(await page.locator("#fp-cost").isVisible(), false);
  assert.equal(await page.evaluate(() => fpItems().length), 0);
  assert.equal(await page.locator("#fp-redo").isDisabled(), false);
});

test("配置レイアウト：計算を変えると、今の計算で並べ直すボタンが出る", async (t) => {
  const page = await openApp(t, { conditions: { mode: "target", tier: 6, targets: [{ id: "motor", rate: 10 }] } });
  const calc = (rate) => page.evaluate((r) => { switchTab("calc"); SatCalc.setConditions({ mode: "target", tier: 6, targets: [{ id: "motor", rate: r }] }); switchTab("tools"); }, rate);
  const count = () => page.evaluate(() => balState.floor.floors.reduce((n, f) => n + f.items.length, 0));
  await page.evaluate(() => openFloorWithPlan());
  const box = page.locator("#fp-stale"), first = await count();
  assert.equal(await box.isVisible(), false);
  await calc(25);
  assert.equal(await page.locator("#fp-stale-text").textContent(), "今の計算：モーター 25 個/分");
  await page.locator("#fp-stale-go").click();
  assert.equal(await box.isVisible(), false);
  assert.ok(await count() > first);
  // 1回で前の配置に戻る
  await page.locator("#fp-undo").click();
  assert.equal(await count(), first);
  assert.equal(await box.isVisible(), true);
  await page.locator("#fp-stale-x").click();
  assert.equal(await box.isVisible(), false);
  await calc(40);
  assert.equal(await box.isVisible(), true);
});

test("配置レイアウト：獲得した代替レシピも作るものに選べ、材料の機械もそのレシピで足りる", async (t) => {
  const page = await openApp(t);
  await page.evaluate(() => {
    altAcquired.steel_screw = true;
    switchTab("tools");
  });
  await page.locator("#toolsw-floor").click();
  await page.evaluate(() => {
    fpStarted = true;
    fpItems().push({ t: "constructor", x: 30, y: 30, r: 0 });
    fpSelList = [0];
    renderFloor();
  });
  assert.deepEqual(await page.locator("#fp-make optgroup option").allTextContents(), ["鋼鉄のネジ"]);
  await page.locator("#fp-make").selectOption("screw/steel_screw");
  assert.match(await page.locator("#fp-flow .in").textContent(), /鋼梁 5 個/);
  assert.match(await page.locator("#fp-flow .out").textContent(), /ネジ 260 個/);
  await page.locator("[data-fp-all]").click();
  const made = () => page.evaluate(() => fpItems().map((i) => [i.t, i.p, i.a || ""].join("/")).sort());
  const want = ["constructor/screw/steel_screw", "constructor/steel_beam/", "foundry/steel_ingot/", "foundry/steel_ingot/"];
  assert.deepEqual(await made(), want);
  await page.reload();
  assert.deepEqual(await made(), want);
});

test("配置レイアウト：スマホで土台が広がっても、説明の窓は並んだ機械を隠さない隅に出る", async (t) => {
  const page = await openApp(t, { viewport: { width: 390, height: 844 } });
  await tab(page, "tools");
  await page.locator("#toolsw-floor").click();
  await page.evaluate(() => {
    fpStarted = true;
    fpItems().push({ t: "constructor", p: "steel_beam", x: 30, y: 30, r: 0 });
    fpSelList = [0];
    renderFloor();
  });
  await page.locator("[data-fp-more]").click();
  assert.ok(await page.evaluate(() => {
    const b = document.getElementById("fp-flow").getBoundingClientRect();
    return [...document.querySelectorAll("#fp-grid .fp-mach")].every((el) => {
      const m = el.getBoundingClientRect();
      return m.right <= b.left || m.left >= b.right || m.bottom <= b.top || m.top >= b.bottom;
    });
  }));
});

test("配置レイアウト：自動で並べるとき、土台の大きさは変えず、軌道エレベーターの横の空きも使う", async (t) => {
  const page = await openApp(t, { conditions: { mode: "target", tier: 6, targets: [{ id: "heavy_modular_frame", rate: 2 }, { id: "motor", rate: 10 }] } });
  await tab(page, "tools");
  await page.locator("#toolsw-floor").click();
  const place = async (rows) => {
    await page.evaluate((rows) => {
      const f = balState.floor;
      Object.assign(f, { cols: 24, rows, cur: 0, need: {}, make: [], auto: undefined, floors: [{ items: [{ t: "space_elevator", x: 43, y: 42, r: 1 }] }] });
      floorWinCtrl.setMinimized(false);
      renderFloor();
    }, rows);
    await page.locator("#fp-auto").click();
    return page.evaluate(() => {
      const f = balState.floor, d = fpDims("space_elevator", 1), on = f.floors[0].items;
      return { size: [f.cols, f.rows], floors: f.floors.length, left: fpLeft().length, elevator: on[0],
        beside: on.filter((m) => m.x > 43 + 4 * d.w && m.y < 42 + 4 * d.d).length,
        fit: f.floors.every((fl, k) => { f.cur = k; return fl.items.every((m, i) => fpFits(m.t, m.x, m.y, m.r, i, m)); }) };
    });
  };
  const one = await place(25);
  assert.deepEqual([one.size, one.floors, one.left, one.fit], [[24, 25], 1, 0, true]);
  assert.deepEqual([one.elevator.x, one.elevator.y], [43, 42]);
  assert.ok(one.beside >= 20, "横に並んだ数 " + one.beside);
  const two = await place(18); // 入りきらない分は上の階へ
  assert.deepEqual([two.size, two.floors, two.left, two.fit], [[24, 18], 2, 0, true]);
});

test("配置レイアウト：小さいスマホでは、選んだ列の説明が図に重ならず、縦向きは下、横向きは横に出る", async (t) => {
  const page = await openApp(t, { phone: true, conditions: { mode: "target", tier: 5, targets: [{ id: "motor", rate: 5 }] } });
  await tab(page, "tools");
  await page.locator("#toolsw-floor").click();
  await page.evaluate(() => openFloorWithPlan());
  const caps = page.locator("#fp-grid .fp-cap");
  const look = () => page.evaluate(() => {
    const box = (q) => document.querySelector(q).getBoundingClientRect();
    const v = box("#fp-grid-wrap"), flow = box("#fp-flow"), floors = box("#fp-floors");
    const hit = (a, b) => a.right > b.left + 1 && a.left < b.right - 1 && a.bottom > b.top + 1 && a.top < b.bottom - 1;
    return {
      hidden: [...document.querySelectorAll("#fp-grid .sel, #fp-grid .flow-from, #fp-grid .flow-to")].filter((el) => {
        const m = el.getBoundingClientRect();
        return hit(m, floors) || m.top < v.top - 1 || m.bottom > v.bottom + 1 || m.right > v.right + 1;
      }).length,
      over: hit(v, flow), below: flow.top >= v.bottom - 1, beside: flow.left >= v.right - 1 && flow.top < v.bottom,
      seen: flow.bottom <= innerHeight, floorsOnFlow: hit(floors, flow)
    };
  });
  for (const [width, height] of [[320, 568], [375, 667], [568, 320]]) {
    const upright = height > width;
    await page.setViewportSize({ width, height });
    for (const name of [/^鉄のロッド/, /^モーター/, /^ローター/]) {
      await caps.filter({ hasText: name }).first().tap();
      const at = await look();
      assert.deepEqual([at.hidden, at.over, at.below, at.beside, at.seen], [0, false, upright, !upright, true], width + " " + name);
      if (upright) assert.equal(at.floorsOnFlow, false);
      await page.keyboard.press("Escape");
      assert.equal(await page.locator("#fp-flow").isVisible(), false);
    }
  }
  // 選んだまま向きを変えても、説明は図に重ならない
  await caps.filter({ hasText: /^モーター/ }).first().tap();
  await page.setViewportSize({ width: 320, height: 568 });
  await page.waitForFunction(() => document.getElementById("fp-flow").getBoundingClientRect().top
    >= document.getElementById("fp-grid-wrap").getBoundingClientRect().bottom - 1);
  // 説明の中の「建てた」も押せる
  await page.locator("#fp-built").tap();
  assert.equal(await page.locator("#fp-grid .sel.built").count(), 1);
  // パソコンの大きさに戻すと、図の隅に戻る
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForFunction(() => document.getElementById("fp-flow").parentNode.id === "fp-grid-wrap");
});

test("配置レイアウト：建てた列に印を付けると、必要な素材が残りの分だけになる", async (t) => {
  const page = await openApp(t, { conditions: { mode: "target", tier: 6, targets: [{ id: "motor", rate: 5 }] } });
  await page.evaluate(() => openFloorWithPlan());
  const left = page.locator("#fp-cost-left"), built = () => page.evaluate(() => fpItems().filter((i) => i.b).length);
  const parts = () => page.evaluate(() => [...document.querySelectorAll("#fp-cost .raw-cell")].map((c) => c.textContent));
  const all = await parts();
  assert.equal(await left.textContent(), "");
  await page.locator("#fp-grid .fp-cap", { hasText: /^ローター/ }).first().click();
  // 選んでいる間は、その列を建てる分
  assert.equal(await left.textContent(), "（選んだ3台）");
  assert.deepEqual(await parts(), await page.evaluate(() => {
    const box = document.createElement("div");
    box.innerHTML = costCells(buildParts({ assembler: 3 }));
    return [...box.querySelectorAll(".raw-cell")].map((c) => c.textContent);
  }));
  // 説明の窓は、PCで開いている設定の窓の下に入らない
  await page.locator("#fp-built").check();
  assert.equal(await built(), 3);
  assert.equal(await left.textContent(), "（残り30台）");
  assert.notDeepEqual(await parts(), all);
  // 複製したものは、まだ建てていない
  await page.evaluate(() => SatCalc.history());
  await page.keyboard.press("Control+d");
  assert.equal(await built(), 3);
  await page.locator("#fp-undo").click();
  await page.reload();
  assert.equal(await built(), 3);
  await page.locator("#fp-grid .fp-cap", { hasText: /^ローター/ }).first().click();
  await page.locator("#fp-built").uncheck();
  await page.keyboard.press("Escape");
  assert.deepEqual(await parts(), all);
});

test("配置レイアウト：自分で並べた機械の電力から、発電機の台数を調べられる", async (t) => {
  const page = await openApp(t);
  await page.locator("#tabbtn-tools").click();
  await page.locator("#toolsw-floor").click();
  await page.evaluate(() => {
    balState.floor.floors[0].items = [{ t: "constructor", x: 20, y: 29, r: 0, p: "iron_plate" }, { t: "assembler", x: 40, y: 29, r: 0 }, { t: "awesome_sink", x: 60, y: 29, r: 0 }];
    renderFloor();
  });
  await page.locator("#fp-cost .fold-head").click();
  assert.match(await page.locator(".fp-power").textContent(), /49 MW/);
  await page.locator("#fp-to-gen").click();
  assert.equal(await page.locator("#gen-mw").inputValue(), "49");
  assert.equal(await page.locator("#gen-auto-note").isVisible(), false);
  // 計算した工場の配置では、計算の電力がそのまま使われるので出さない
  await page.evaluate(() => openFloorWithPlan());
  assert.equal(await page.locator(".fp-power").count(), 0);
});

test("配置レイアウト：スマホでは、選んだ列が説明の窓に隠れない", async (t) => {
  const page = await openApp(t, { phone: true, conditions: { mode: "target", tier: 8, targets: [{ id: "computer", rate: 5 }] } });
  await page.evaluate(() => openFloorWithPlan());
  const caps = page.locator("#fp-grid .fp-cap");
  for (let i = 0; i < await caps.count(); i++) {
    await caps.nth(i).evaluate((el) => el.click());
    const [panel, machines] = await page.evaluate(() => [document.getElementById("fp-flow"), ...document.querySelectorAll("#fp-grid .fp-mach.sel")]
      .map((el) => el.getBoundingClientRect().toJSON())).then(([p, ...m]) => [p, m]);
    assert.ok(machines.length);
    for (const m of machines) {
      assert.ok(m.right <= panel.left + 1 || m.left >= panel.right - 1 || m.bottom <= panel.top + 1 || m.top >= panel.bottom - 1, `${i}番目の列が隠れている`);
    }
  }
});

test("配置レイアウト：作るものを選ぶと、それを作る機械を置ける", async (t) => {
  const page = await openApp(t);
  await page.locator("#tabbtn-tools").click();
  await page.locator("#toolsw-floor").click();
  await page.locator("#fp-start-hand").click();
  const place = async (x) => {
    const g = await page.locator("#fp-grid").boundingBox();
    await page.mouse.click(g.x + g.width * x, g.y + g.height / 2);
  };
  const made = () => page.evaluate(() => fpItems().map((i) => i.t + "/" + (i.p || "")));
  await page.locator("#fp-pick-item").selectOption({ label: "強化鉄板（組立機）" });
  await place(0.5);
  await page.locator("#fp-pick-item").selectOption({ label: "ネジ（製作機）" });
  await place(0.7);
  // 機械のほうを選び直すと、作るものは決めないまま置く
  await page.locator('[data-fp-pick="constructor"]').click();
  await page.locator('[data-fp-pick="constructor"]').click();
  assert.equal(await page.locator("#fp-pick-item").inputValue(), "");
  await place(0.85);
  assert.deepEqual(await made(), ["assembler/reinforced_iron_plate", "constructor/screw", "constructor/"]);
  await page.evaluate(() => openFloorWithPlan());
  assert.equal(await page.locator("#fp-pick-item").isVisible(), false);
});

test("配電マップ：列が多くても、開いたときに全体が見える", async (t) => {
  for (const phone of [false, true]) {
    const page = await openApp(t, { phone, conditions: { mode: "target", tier: 8, targets: [{ id: "motor", rate: 20 }] } });
    await page.locator("#tabbtn-tools").click();
    await page.locator("#toolsw-power").click();
    const sizes = () => page.evaluate(() => ["pow-view", "pow-canvas"].map((id) => Math.round(document.getElementById(id).getBoundingClientRect().width)));
    const [view, map] = await sizes();
    // スマホでは文字が読める大きさから始め、横になぞって見る（縦はページのスクロール）
    if (phone) {
      assert.ok(await page.evaluate(() => document.querySelector(".pw-col-lab").getBoundingClientRect().height) >= 9);
      assert.equal(await page.locator("#pow-view").evaluate((el) => el.style.touchAction), "pan-y");
    } else assert.ok(map > 0 && map <= view + 1, `図 ${map}px、枠 ${view}px`);
    await page.locator("#pow-zin").click();
    assert.ok((await sizes())[1] > map);
    await page.locator("#pow-zfit").click();
    assert.ok((await sizes())[1] <= view + 1);
  }
});

test("配置レイアウト：階の数を増やすと、計算した工場を分けて並べ直す", async (t) => {
  const page = await openApp(t, { conditions: { mode: "target", tier: 8, targets: [{ id: "motor", rate: 20 }] } });
  await page.evaluate(() => openFloorWithPlan());
  const plan = () => page.evaluate(() => {
    const f = balState.floor;
    return { area: f.cols * f.rows, floors: f.floors.map((fl) => fl.items.length) };
  });
  const one = await plan(), total = one.floors[0];
  await page.locator("#fp-floorcount").selectOption("2");
  const two = await plan();
  assert.equal(two.floors.length, 2);
  assert.equal(two.floors[0] + two.floors[1], total);
  assert.ok(two.floors[1] > 0 && two.area < one.area);
  await page.locator("#fp-floorcount").selectOption("1");
  assert.deepEqual(await plan(), one);
  // 「＋階」は空の階を足すだけ
  await page.locator(".fp-add-floor").click();
  assert.deepEqual((await plan()).floors, [total, 0]);
  // 手で直した配置は、並べ直さない
  await page.locator('[data-fp-floor="0"]').click();
  await page.locator("#fp-grid .fp-cap").first().click();
  await page.keyboard.press("Delete");
  const edited = (await plan()).floors[0];
  assert.ok(edited < total);
  await page.locator("#fp-floorcount").selectOption("3");
  assert.deepEqual((await plan()).floors, [edited, 0, 0]);
});

test("計算：初めて開いた画面では、品目を選ぶだけで必要なノードが入る", async (t) => {
  const page = await openApp(t);
  const pick = async (name) => {
    await page.locator("#picker-search").fill(name);
    await page.locator(".item-btn:visible", { hasText: name }).first().click();
  };
  const now = () => page.evaluate(() => ({ nodes: Object.keys(nodeSpec).sort(), rate: computePlan().rate, any: state.useUnresearchedAlt }));
  await pick("モーター");
  let got = await now();
  assert.deepEqual(got.nodes, ["coal", "copper_ore", "iron_ore"]);
  assert.ok(got.rate > 0);
  // 使わなくなったノードは外れる
  await pick("ケーブル");
  assert.deepEqual((await now()).nodes, ["copper_ore"]);
  // 研究が済んでいない品目は、ボタン1つで計算できる
  await pick("カテリウムのインゴット");
  assert.equal((await now()).rate, 0);
  await page.locator("[data-research-any]").click();
  got = await now();
  assert.deepEqual(got.nodes, ["caterium_ore"]);
  assert.ok(got.rate > 0 && got.any);
  assert.equal(await page.locator("#alt-use-unresearched").getAttribute("aria-checked"), "true");
  await page.locator(".toast button, #toast button").first().click();
  assert.equal((await now()).any, false);
  assert.equal(await page.locator("#alt-use-unresearched").getAttribute("aria-checked"), "false");
  await page.locator("[data-research-go]").click();
  assert.equal(await page.locator("#progsw-mam").getAttribute("aria-pressed"), "true");
  // 自分でノードを決めたあとは、勝手に足さない
  const own = await openApp(t, { conditions: { mode: "limit", tier: 4, nodeSpec: { iron_ore: { normal: 2 } }, targets: [{ id: "iron_plate" }] } });
  await own.locator("#picker-search").fill("モーター");
  await own.locator(".item-btn:visible", { hasText: "モーター" }).first().click();
  assert.deepEqual(await own.evaluate(() => Object.keys(nodeSpec)), ["iron_ore"]);
});

test("計算タブ：個数を何桁か多く打ち間違えても、固まらずに計算する", async (t) => {
  const page = await openApp(t, {});
  const results = await page.evaluate(() => {
    state.useUnresearchedAlt = true;
    return ["motor", "turbo_motor", "supercomputer", "plutonium_fuel_rod"].map((id) => {
      window.SatCalc.setConditions({ mode: "target", tier: 9, depth: 0, targets: [{ id, rate: 99999 }] });
      const start = performance.now();
      const plan = window.SatCalc.compute();
      return { id, rate: plan.rate, machines: plan.machines > 10000, slow: performance.now() - start > 5000 };
    });
  });
  // 直す前は、どの品目も30秒から1分ほど画面が止まっていた。
  results.forEach((r) => assert.deepEqual(r, { id: r.id, rate: 99999, machines: true, slow: false }));
});

test("計算タブ：入れた数のとおりに作れる目標には、同じ数を繰り返さない", async (t) => {
  const page = await openApp(t, { conditions: { mode: "target", tier: 3, depth: 0, targets: [{ id: "motor", rate: 5 }] } });
  assert.equal(await page.locator("#target-rows .target-result").isVisible(), false);
  assert.equal(await page.locator("#target-rows .target-priority").isVisible(), false);
  // 資源が足りず減るときは、実際に作れる数を出す。
  await page.evaluate(() => window.SatCalc.setConditions({ mode: "target", targets: [{ id: "iron_plate", rate: 500 }],
    nodeSpec: { iron_ore: { pure: 0, normal: 1, impure: 0 } } }));
  await page.locator("#target-rows .target-result").waitFor();
  assert.match(await page.locator("#target-rows .target-result").textContent(), /^→ \d+ 個\/分$/);
});

test("配置レイアウト：「戻す」は、ほかのタブで変えた条件を戻さない", async (t) => {
  const page = await openApp(t, { conditions: { mode: "target", tier: 3, depth: 0, targets: [{ id: "motor", rate: 5 }] } });
  const commit = () => page.evaluate(() => window.SatCalc.history());
  const now = () => page.evaluate(() => { historyCommitPending(); return { rate: state.targets[0].rate, items: balState.floor.floors.reduce((n, f) => n + f.items.length, 0) }; });
  await page.evaluate(() => window.SatCalc.setConditions({ targets: [{ id: "motor", rate: 6 }] }));
  await commit();
  await page.locator("#tabbtn-tools").click();
  await page.locator("#toolsw-floor").click();
  // まだ配置を変えていないので、戻すものはない。
  assert.equal(await page.locator("#fp-undo").isDisabled(), true);
  await page.locator('#tool-floor button:has-text("計算した工場を並べる")').first().click();
  await commit();
  const laid = (await now()).items;
  assert.ok(laid > 0);
  await page.evaluate(() => window.SatCalc.setConditions({ targets: [{ id: "motor", rate: 7 }] }));
  await commit();
  await page.locator("#fp-undo").click();
  assert.deepEqual(await now(), { rate: 7, items: 0 });
  assert.equal(await page.locator("#fp-undo").isDisabled(), true);
  await page.locator("#fp-redo").click();
  assert.deepEqual(await now(), { rate: 7, items: laid });
  // 計算タブへ戻れば、条件の変更は順に戻せる。
  await page.locator("#tabbtn-calc").click();
  const rates = [];
  for (let i = 0; i < 6; i++) { await page.keyboard.press("Control+z"); rates.push((await now()).rate); }
  assert.ok(rates.includes(6) && rates.includes(5), rates.join());
});

test("配置レイアウト：工場をまるごと複製すると、足りない土台を広げて通路を空ける", async (t) => {
  const page = await openApp(t, { conditions: { mode: "target", tier: 3, depth: 0, targets: [{ id: "motor", rate: 5 }] } });
  await page.locator("#tabbtn-tools").click();
  await page.locator("#toolsw-floor").click();
  await page.locator("#fp-start-plan").click();
  const now = () => page.evaluate(() => {
    const f = balState.floor;
    return { cols: f.cols, rows: f.rows, n: fpItems().length };
  });
  const before = await now();
  await page.evaluate(() => { fpSetSel(fpItems().map((it, i) => i)); renderFloor(); });
  await page.locator("#fp-dup").click();
  const after = await now();
  assert.equal(after.n, before.n * 2);
  assert.ok(after.cols * after.rows > before.cols * before.rows);
  assert.match(await page.locator("#fp-sel-lab").textContent(), /土台を\d+×\d+マスに広げて複製しました/);
  // 複製した側は、横に並ぶなら4m以上、手前に並ぶなら通路の8m以上離れている。
  const gap = await page.evaluate((n) => {
    const box = (list) => ({
      l: Math.min(...list.map((it) => it.x - 4 * fpDims(it.t, it.r, it).w)), r: Math.max(...list.map((it) => it.x + 4 * fpDims(it.t, it.r, it).w)),
      t: Math.min(...list.map((it) => it.y - 4 * fpDims(it.t, it.r, it).d)), b: Math.max(...list.map((it) => it.y + 4 * fpDims(it.t, it.r, it).d)),
    });
    const a = box(fpItems().slice(0, n)), b = box(fpItems().slice(n));
    return { x: b.l - a.r, y: b.t - a.b };
  }, before.n);
  assert.ok(gap.x >= 4 || gap.y >= 8, JSON.stringify(gap));
  await page.locator("#fp-undo").click();
  assert.deepEqual(await now(), before);
});

test("配置レイアウト：原料からの機械を全部足すと、材料を作る列は使う列より必ず奥に並ぶ", async (t) => {
  const page = await openApp(t, {});
  await page.locator("#tabbtn-tools").click();
  await page.locator("#toolsw-floor").click();
  const wrong = await page.evaluate(() => ["reinforced_iron_plate", "motor", "modular_frame", "circuit_board"].flatMap((id) => {
    const t = FP_MACHINES.find((m) => fpMaker(m.id) === ITEMS[id].recipe.m).id;
    balState.floor = balNormalize({}).floor;
    fpItems().push({ t, p: id, x: 40, y: 40, r: 0 });
    fpSetSel([0]);
    fpAddChain();
    const items = fpItems();
    return items.flatMap((user) => items
      .filter((maker) => fpRecipeOf(user).in[maker.p] && maker.y >= user.y)
      .map((maker) => id + "：" + maker.p + " → " + user.p));
  }));
  assert.deepEqual([...new Set(wrong)], []);
});

test("配置レイアウト：スマホで「自分で1台ずつ置く」を押すと、開いた一覧に合った案内を出す", async (t) => {
  const page = await openApp(t, { phone: true });
  await page.locator("#tabbtn-tools").tap();
  await page.locator("#toolsw-floor").tap();
  await page.locator("#fp-start-hand").tap();
  assert.equal(await page.locator("#fp-sel-lab").textContent(), "機械を選び、図をタップして置きます");
});

test("計算：「自動」の欄を押すと、そのまま数を入れられる", async (t) => {
  for (const phone of [true, false]) {
    const page = await openApp(t, { phone });
    await page.evaluate(() => SatCalc.setConditions({ mode: "limit", supplies: { iron_ore: 60 }, targets: [{ id: "iron_plate", rate: 20 }] }));
    await page.locator("#tabbtn-calc").click();
    const cell = page.locator(".target-rate.locked");
    assert.equal(await cell.count(), 1);
    if (phone) {
      const pick = await page.locator(".target-pick").evaluate((el) => {
        const res = el.querySelector(".target-result");
        return el.getBoundingClientRect().right - res.getBoundingClientRect().right;
      });
      assert.ok(pick >= 0, "作れる数が欄からはみ出しています");
    }
    await cell.click();
    await page.keyboard.type("12");
    assert.deepEqual(await page.evaluate(() => [targetList()[0].rate, !!targetList()[0].priority]), [12, true]);
  }
});

test("配置レイアウト：手で並べた工場は作るものの名前で保存され、同じ名前は両方残すこともできる", async (t) => {
  const page = await openApp(t, { phone: true });
  await page.locator("#tabbtn-tools").tap();
  await page.locator("#toolsw-floor").tap();
  await page.evaluate(() => {
    fpItems().push({ t: "assembler", p: "reinforced_iron_plate", x: 40, y: 40, r: 0 });
    fpSetSel([0]);
    fpAddChain();
  });
  // 足した機械を隠さないよう、選んだ機械の欄は閉じる
  assert.equal(await page.locator("#fp-flow").isVisible(), false);
  assert.equal(await page.locator("#fp-sel-lab").textContent(), "足りない機械を9台足しました");
  await page.locator("#fp-saves .legend-head").tap();
  await page.locator("#fp-save-go").tap();
  const names = () => page.locator("#fp-save-list .gh-tree-name").allTextContents();
  assert.deepEqual(await names(), ["強化鉄板の工場"]);
  await page.locator("#fp-save-go").tap();
  assert.equal(await page.locator("#confirm-title").textContent(), "「強化鉄板の工場」は保存済みです");
  await page.locator("#confirm-no").tap();
  assert.deepEqual((await names()).sort(), ["強化鉄板の工場", "強化鉄板の工場（2）"]);
  await page.locator("#fp-save-go").tap();
  await page.locator("#confirm-yes").tap();
  assert.equal((await names()).length, 2);
});

test("配置レイアウト：奥に場所がなくなった大きな工場も、下の余白や別の階に離さず近くに足す", async (t) => {
  const page = await openApp(t, {});
  await page.locator("#tabbtn-tools").click();
  await page.locator("#toolsw-floor").click();
  const got = await page.evaluate(() => {
    fpItems().push({ t: "manufacturer", p: "radio_control_unit", x: 40, y: 40, r: 0 });
    fpSetSel([0]);
    fpAddChain();
    const low = Math.max(...fpItems().map((it) => it.y));
    return { floors: balState.floor.floors.length, last: fpItems().find((it) => it.y === low).p, cols: balState.floor.cols };
  });
  assert.equal(got.floors, 1);
  assert.equal(got.last, "radio_control_unit");
  assert.ok(got.cols < 30, "横" + got.cols + "マス");
});

test("配置レイアウト：計算した工場を並べると、材料を作る機械は使う機械の奥に来る", async (t) => {
  const page = await openApp(t, { conditions: { mode: "target", tier: 3, targets: [{ id: "reinforced_iron_plate", rate: 5 }] } });
  await page.locator("#tabbtn-tools").click();
  await page.locator("#toolsw-floor").click();
  await page.locator("#fp-start-plan").click();
  const y = await page.evaluate(() => Object.fromEntries(fpItems().map((it) => [it.p, it.y])));
  assert.ok(y.iron_ingot < y.iron_rod && y.iron_rod < y.screw && y.screw < y.reinforced_iron_plate, JSON.stringify(y));
  assert.ok(y.iron_ingot < y.iron_plate && y.iron_plate < y.reinforced_iron_plate, JSON.stringify(y));
});

test("配置レイアウト：1台をコピーして貼り付けると、作るものとレシピも同じになる", async (t) => {
  const page = await openApp(t, {});
  await page.locator("#tabbtn-tools").click();
  await page.locator("#toolsw-floor").click();
  await page.evaluate(() => {
    fpItems().push({ t: "constructor", p: "screw", a: "cast_screw", x: 20, y: 20, r: 0 });
    fpSetSel([0]);
    renderFloor();
  });
  await page.keyboard.press("Control+c");
  assert.match(await page.locator("#fp-sel-lab").textContent(), /1台をコピーしました/);
  await page.keyboard.press("Control+v");
  const g = await page.locator("#fp-grid").boundingBox();
  await page.mouse.click(g.x + g.width * 0.5, g.y + g.height * 0.8);
  assert.deepEqual(await page.evaluate(() => fpItems().map((it) => [it.p, it.a])), [["screw", "cast_screw"], ["screw", "cast_screw"]]);
});

test("配置レイアウト：一覧から図へドラッグした機械に、前に選んだ「作るもの」が残らない", async (t) => {
  const page = await openApp(t, {});
  await page.locator("#tabbtn-tools").click();
  await page.locator("#toolsw-floor").click();
  await page.locator("#fp-start-hand").click();
  await page.locator("#fp-pick-item").selectOption("iron_rod/constructor");
  const from = await page.locator('[data-fp-pick="assembler"]').boundingBox();
  const g = await page.locator("#fp-grid").boundingBox();
  await page.mouse.move(from.x + 10, from.y + 10);
  await page.mouse.down();
  await page.mouse.move(g.x + g.width * 0.7, g.y + g.height * 0.6, { steps: 6 });
  await page.mouse.up();
  assert.deepEqual(await page.evaluate(() => fpItems().map((it) => [it.t, it.p || ""])), [["assembler", ""]]);
});

test("計算：アイテムは略称・別名・短くした名前でも見つかる", async (t) => {
  const page = await openApp(t, {});
  const box = page.locator('input[placeholder="アイテム名で検索"]').first();
  const found = async (q) => {
    await box.fill(q);
    return page.evaluate(() => [...document.querySelectorAll(".item-btn")].filter((el) => el.offsetParent).map((el) => el.dataset.item));
  };
  assert.deepEqual(await found("hmf"), ["heavy_modular_frame"]);
  assert.deepEqual(await found("ヘビモジュ"), ["heavy_modular_frame"]);
  assert.deepEqual(await found("銅シート"), ["copper_sheet"]);
  assert.deepEqual(await found("てついた"), ["iron_plate", "reinforced_iron_plate"]);
  assert.deepEqual(await found("回路基盤"), ["circuit_board"]);
  // 容器に詰めた燃料は、品目により「包装済み」と「容器入り」の両方がある
  assert.ok((await found("包装済み")).includes("packaged_turbofuel"));
  assert.ok((await found("ようきいり")).includes("packaged_fuel"));
  assert.deepEqual(await found("ネジ"), ["screw"]); // ぴったり合うものがあれば、似た名前は出さない
  assert.deepEqual(await found("んんん"), []);
});

test("配置レイアウト：横を向いた機械にも、材料の列を入口の側に足し、名前は列に1つだけ出す", async (t) => {
  const page = await openApp(t, {});
  await page.locator("#tabbtn-tools").click();
  await page.locator("#toolsw-floor").click();
  for (const [r, behind] of [[2, (it, at) => it.x > at.x], [4, (it, at) => it.y > at.y], [6, (it, at) => it.x < at.x]]) {
    const items = await page.evaluate((r) => {
      balState.floor = balNormalize({}).floor;
      fpItems().push({ t: "assembler", p: "reinforced_iron_plate", x: 40, y: 32, r });
      fpSetSel([0]);
      fpAddChain();
      return fpItems();
    }, r);
    assert.equal(items.length, 10);
    assert.ok(items.slice(1).every((it) => it.r === r && behind(it, items[0])), `向き${r}：${JSON.stringify(items)}`);
    assert.deepEqual((await page.locator("#fp-grid .fp-cap").allTextContents()).sort(),
      ["ネジ ×2", "強化鉄板", "鉄のインゴット ×3", "鉄のロッド ×2", "鉄板 ×2"].sort());
  }
});

test("配置レイアウト：横を向いた機械を複製すると、前後ではなく隣に並ぶ", async (t) => {
  const page = await openApp(t, {});
  await page.locator("#tabbtn-tools").click();
  await page.locator("#toolsw-floor").click();
  await page.evaluate(() => {
    fpItems().push({ t: "constructor", p: "screw", x: 20, y: 20, r: 2 });
    fpSetSel([0]);
    renderFloor();
  });
  await page.locator("#fp-dup").click();
  await page.locator("#fp-dup").click();
  assert.deepEqual(await page.evaluate(() => fpItems().map((it) => [it.x, it.y, it.r])), [[20, 20, 2], [20, 28, 2], [20, 36, 2]]);
});

test("画面の下端で開いた折りたたみは、開いた中身が見える位置まで動く", async (t) => {
  const page = await openApp(t, { phone: true });
  await page.locator("#tabbtn-tools").click();
  await page.locator("#toolsw-floor").click();
  const head = page.locator("#fp-saves .legend-head");
  await head.evaluate((el) => el.scrollIntoView({ block: "end" }));
  await head.click();
  await page.waitForFunction(() => document.getElementById("fp-save-go").getBoundingClientRect().bottom < innerHeight);
});

test("配置レイアウト：回す場所が足りない列は、近くの空きへ移して回す", async (t) => {
  const page = await openApp(t, {});
  await page.locator("#tabbtn-tools").click();
  await page.locator("#toolsw-floor").click();
  await page.evaluate(() => {
    for (let k = 0; k < 6; k++) fpItems().push({ t: "constructor", p: "screw", x: 4 + 8 * k, y: 20, r: 0 });
    for (let k = 0; k < 6; k++) fpItems().push({ t: "constructor", p: "iron_rod", x: 4 + 8 * k, y: 34, r: 0 });
    fpSetSel([6, 7, 8, 9, 10, 11]);
    renderFloor();
  });
  await page.locator("#fp-rotate-right").click();
  const after = await page.evaluate(() => ({
    turned: fpItems().slice(6).every((it) => it.r === 2),
    stayed: fpItems().slice(0, 6).every((it, k) => it.x === 4 + 8 * k && it.y === 20 && it.r === 0),
    fits: fpItems().every((it, k) => fpFits(it.t, it.x, it.y, it.r, k)),
    said: document.getElementById("fp-sel-lab").textContent
  }));
  assert.deepEqual(after, { turned: true, stayed: true, fits: true, said: "ここでは回せないので、近くの空きへ移して回しました" });
  await page.locator("#fp-undo").click();
  assert.ok(await page.evaluate(() => fpItems().slice(6).every((it, k) => it.x === 4 + 8 * k && it.y === 34 && it.r === 0)));
});

test("配置レイアウト：計算より多く置きたい機械は、続けて何台でも置ける", async (t) => {
  const page = await openApp(t, { conditions: { mode: "target", tier: 3, depth: 0, targets: [{ id: "motor", rate: 5 }] } });
  await page.locator("#tabbtn-tools").click();
  await page.locator("#toolsw-floor").click();
  await page.locator("#fp-start-plan").click();
  await page.evaluate(() => { balState.floor.cols = 24; renderFloor(); });
  const count = () => page.evaluate(() => fpItems().length);
  const before = await count();
  await page.locator('[data-fp-pick="smelter"]').click();
  const box = await page.locator("#fp-grid").boundingBox();
  for (const y of [0.3, 0.6]) await page.mouse.click(box.x + box.width * 0.95, box.y + box.height * y);
  assert.equal(await count(), before + 2);
  assert.equal(await page.evaluate(() => fpPick), "smelter");
});

test("配置レイアウト：左端が画面の外に出た列の名前は、見えている端に残る", async (t) => {
  const page = await openApp(t, { conditions: { mode: "target", tier: 9, depth: 0, targets: [{ id: "modular_frame", rate: 20 }] } });
  await page.locator("#tabbtn-tools").click();
  await page.locator("#toolsw-floor").click();
  await page.locator("#fp-start-plan").click();
  await page.locator("#btn-floor-min").click();
  for (let k = 0; k < 5; k++) await page.locator("#fp-zin").click();
  // 列の一部だけが見えているとき、名前の左端は画面の内側にある
  const rows = await page.evaluate(() => {
    const view = document.getElementById("fp-grid-wrap").getBoundingClientRect();
    return [...document.querySelectorAll("#fp-grid .fp-cap")].map((cap) => {
      const on = cap.dataset.fpRun.split(",").map((i) => document.querySelector(`[data-fp-i="${i}"]`).getBoundingClientRect());
      return { cut: on[0].left < view.left - 1, seen: on.at(-1).right - view.left, at: cap.getBoundingClientRect().left - view.left };
    }).filter((r) => r.cut && r.seen > 40);
  });
  assert.ok(rows.length, "左端が隠れた列がない");
  assert.ok(rows.every((r) => Math.abs(r.at) < 1.5), JSON.stringify(rows));
});

test("バランサー：スマホでも、設計図の数字が縮まずに読める", async (t) => {
  const page = await openApp(t, { phone: true });
  await page.locator("#tabbtn-tools").click();
  await page.locator("#toolsw-balancer").click();
  const view = await page.evaluate(() => {
    const canvas = document.getElementById("bal-canvas"), box = document.getElementById("bal-view");
    return { scale: canvas.getBoundingClientRect().width / canvas.offsetWidth, out: canvas.getBoundingClientRect().width - box.clientWidth };
  });
  assert.ok(view.scale > 0.95, `倍率 ${view.scale}`);
  assert.ok(view.out <= 1);
});

test("配置図：全体が小さく表示されているとき、工程を押すと読める大きさになる", async (t) => {
  for (const phone of [true, false]) {
    const page = await openApp(t, { phone, conditions: { mode: "target", tier: 9, targets: [{ id: "computer", rate: 20 }] } });
    await page.evaluate(() => SatCalc.generate());
    await page.locator("#tabbtn-layout").click();
    await page.waitForFunction(() => layoutViewCtrl && layoutViewCtrl.scale() < 0.7);
    const card = page.locator('#layout-canvas .stage[id^="stage-step-"]').last();
    const box = await card.boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    assert.ok(await page.evaluate(() => layoutViewCtrl.scale()) >= 0.7);
    const now = await card.boundingBox(), view = await page.locator("#layout-view").boundingBox();
    assert.ok(now.x >= view.x - 1 && now.y >= view.y - 1 && now.y < view.y + view.height, "押した工程が見えていない");
  }
});

test("配置レイアウト：配置不可エリアは、図の上をなぞって囲む", async (t) => {
  const page = await openApp(t, {});
  await page.locator("#tabbtn-tools").click();
  await page.locator("#toolsw-floor").click();
  await page.evaluate(() => { fpItems().push({ t: "constructor", p: "screw", x: 68, y: 53, r: 0 }); renderFloor(); });
  await page.locator("#fp-block-pick").click();
  const g = await page.locator("#fp-grid").boundingBox(), size = await page.evaluate(() => [balState.floor.cols * 8, balState.floor.rows * 8]);
  const drag = async (x0, y0, x1, y1) => {
    const at = (x, y) => [g.x + x / size[0] * g.width, g.y + y / size[1] * g.height];
    await page.mouse.move(...at(x0, y0));
    await page.mouse.down();
    await page.mouse.move(...at(x1, y1), { steps: 4 });
    await page.mouse.up();
  };
  const areas = () => page.evaluate(() => fpItems().filter((it) => it.t === "blocked").map((it) => [it.x, it.y, it.w, it.h]));
  // 土台の境目の近くは境目に合わせる
  await drag(7, 9, 33, 20);
  assert.deepEqual(await areas(), [[20, 14, 24, 12]]);
  // 機械のある所は囲めない
  await drag(56, 40, 79, 60);
  assert.equal((await areas()).length, 1);
  assert.match(await page.locator("#fp-sel-lab").textContent(), /機械のある所/);
  // 囲んだあと、計算した工場をよけて並べられる
  await page.evaluate(() => { fpItems().length = 0; fpItems().push({ t: "blocked", x: 20, y: 14, r: 0, w: 24, h: 12 }); fpPick = null; renderFloor(); });
  await page.locator("#fp-auto").click();
  assert.ok(await page.evaluate(() => fpItems().length > 1 && fpItems().every((it, k) => fpFits(it.t, it.x, it.y, it.r, k, it))));
  await page.locator("#fp-undo").click();
  assert.equal(await page.evaluate(() => fpItems().length), 1);
});

test("配置レイアウト：拡大した図を、ホイール・スペース・中ボタンで動かせる", async (t) => {
  const page = await openApp(t, { conditions: { mode: "target", tier: 9, depth: 0, targets: [{ id: "modular_frame", rate: 20 }] } });
  await page.locator("#tabbtn-tools").click();
  await page.locator("#toolsw-floor").click();
  await page.locator("#fp-start-plan").click();
  const made = await page.evaluate(() => JSON.stringify(fpItems()));
  await page.locator("#fp-undo").focus();
  const at = () => page.evaluate(() => document.getElementById("fp-grid").style.transform.match(/-?[\d.]+/g).slice(0, 2).map(Number));
  const v = await page.locator("#fp-grid-wrap").boundingBox();
  const x = v.x + v.width * 0.75, y = v.y + v.height / 2;
  // 全体が見えている間、ホイールはページのもの
  await page.mouse.move(x, y);
  const home = await at();
  await page.mouse.wheel(0, 40);
  await page.waitForTimeout(100);
  assert.deepEqual(await at(), home);
  await page.evaluate(() => scrollTo(0, 0));
  for (let k = 0; k < 4; k++) await page.locator("#fp-zin").click();
  await page.mouse.move(x, y);
  let was = await at();
  await page.mouse.wheel(0, 100);
  await page.waitForFunction((ty) => Number(document.getElementById("fp-grid").style.transform.match(/-?[\d.]+/g)[1]) < ty, was[1]);
  // ＋を押した直後（ボタンに焦点がある）でも、スペース＋ドラッグは図を動かす
  await page.locator("#fp-zin").focus();
  was = await at();
  await page.keyboard.down("Space");
  await page.mouse.down();
  await page.mouse.move(x - 60, y - 30, { steps: 3 });
  await page.mouse.up();
  await page.keyboard.up("Space");
  assert.deepEqual((await at()).map((n, k) => Math.round(n - was[k])), [-60, -30]);
  was = await at();
  await page.mouse.move(x, y);
  await page.mouse.down({ button: "middle" });
  await page.mouse.move(x + 40, y + 20, { steps: 3 });
  await page.mouse.up({ button: "middle" });
  assert.deepEqual((await at()).map((n, k) => Math.round(n - was[k])), [40, 20]);
  assert.equal(await page.evaluate(() => JSON.stringify(fpItems())), made);
  assert.match(await page.locator("#fp-sel-lab").textContent(), /^図の移動/);
});

test("配置レイアウト：拡大は見えている所の中央へ、窓の大きさが変わっても中央は同じ場所", async (t) => {
  const page = await openApp(t, { conditions: { mode: "target", tier: 9, depth: 0, targets: [{ id: "modular_frame", rate: 20 }] } });
  await page.locator("#tabbtn-tools").click();
  await page.locator("#toolsw-floor").click();
  await page.locator("#fp-start-plan").click();
  // 見えている所（左の窓より右）の中央が、土台のどこか
  const mid = (open) => page.evaluate((open) => {
    const v = document.getElementById("fp-grid-wrap").getBoundingClientRect();
    const g = document.getElementById("fp-grid").getBoundingClientRect();
    const l = open ? document.getElementById("floor-window").getBoundingClientRect().right : v.left;
    return [((l + v.right) / 2 - g.left) / g.width, (v.top + v.height / 2 - g.top) / g.height];
  }, open);
  const near = (a, b, by) => a.forEach((n, k) => assert.ok(Math.abs(n - b[k]) < by, a + " / " + b));
  const home = await mid(true);
  for (let k = 0; k < 3; k++) await page.locator("#fp-zin").click();
  near(await mid(true), home, 0.04);
  await page.locator("#btn-floor-min").click();
  const was = await mid(false);
  const size = page.viewportSize();
  await page.setViewportSize({ width: size.width - 250, height: size.height - 120 });
  await page.waitForTimeout(300);
  near(await mid(false), was, 0.01);
});

test("配置レイアウト：拡大中に選んだ機械が画面の外へ移ると、図がそこまで動く", async (t) => {
  const page = await openApp(t, { conditions: { mode: "target", tier: 9, depth: 0, targets: [{ id: "modular_frame", rate: 20 }] } });
  await page.locator("#tabbtn-tools").click();
  await page.locator("#toolsw-floor").click();
  await page.locator("#fp-start-plan").click();
  await page.locator("#btn-floor-min").click();
  for (let k = 0; k < 4; k++) await page.locator("#fp-zin").click();
  // 選んだ機械のうち、図の見えている所に入る割合
  const seen = () => page.evaluate(() => {
    const v = document.getElementById("fp-grid-wrap").getBoundingClientRect();
    const g = document.getElementById("fp-grid").getBoundingClientRect(), f = balState.floor;
    return fpSelList.filter((i) => {
      const it = fpItems()[i], x = g.left + it.x / 8 / f.cols * g.width, y = g.top + it.y / 8 / f.rows * g.height;
      return x > v.left && x < v.right && y > v.top && y < v.bottom;
    }).length / fpSelList.length;
  });
  const at = () => page.evaluate(() => document.getElementById("fp-grid").style.transform);
  await page.evaluate(() => { fpSetSel(fpItems().map((it, i) => it.p === "screw" ? i : -1).filter((i) => i >= 0)); renderFloor(); });
  await page.keyboard.press("e");
  assert.match(await page.locator("#fp-sel-lab").textContent(), /近くの空きへ移して/);
  assert.equal(await seen(), 1);
  // 見えている機械をその場で回しても、図は動かない
  const was = await at();
  await page.keyboard.press("e");
  await page.keyboard.press("e");
  assert.equal(await at(), was);
});

test("配電マップ：とても長い品目名も全部出し、列がとても多いときは読める大きさで始める", async (t) => {
  const page = await openApp(t, { conditions: { mode: "target", tier: 9, depth: 0, targets: [{ id: "thermal_propulsion_rocket", rate: 1 }] } });
  await page.locator("#tabbtn-tools").click();
  await page.locator("#toolsw-power").click();
  const names = await page.evaluate(() => Object.values(ITEMS).filter((i) => powLabel(i.ja).join("") !== i.ja || powLabel(i.ja).some((l) => l.length > 10)).map((i) => i.ja));
  assert.deepEqual(names, []);
  // 書体で高さが変わるので、図の倍率で確かめる（14pxの文字が10px以上）
  assert.ok(await page.evaluate(() => new DOMMatrix(document.getElementById("pow-canvas").style.transform).a) >= 0.72);
  await page.locator("#pow-zfit").click(); // 全体は1回で見える
  const [map, view] = [await page.locator("#pow-canvas").boundingBox(), await page.locator("#pow-view").boundingBox()];
  assert.ok(map.width <= view.width + 1);
});

test("配置図：PCでは、ふつうのホイールで下まで見られる", async (t) => {
  const page = await openApp(t, { conditions: { mode: "target", tier: 9, depth: 0, targets: [{ id: "heavy_modular_frame", rate: 10 }] } });
  await page.evaluate(() => window.SatCalc.generate());
  await page.locator("#tabbtn-layout").click();
  const at = () => page.evaluate(() => {
    const c = document.getElementById("layout-canvas").getBoundingClientRect(), v = document.getElementById("layout-view").getBoundingClientRect();
    return { top: c.top - v.top, below: c.bottom - v.bottom };
  });
  const v = await page.locator("#layout-view").boundingBox();
  await page.mouse.move(v.x + v.width * 0.7, v.y + v.height / 2);
  const was = await at();
  assert.ok(was.below > 1);
  await page.mouse.wheel(0, 60);
  await page.waitForFunction((top) => document.getElementById("layout-canvas").getBoundingClientRect().top - document.getElementById("layout-view").getBoundingClientRect().top < top, was.top);
  for (let k = 0; k < 40; k++) await page.mouse.wheel(0, 400);
  await page.waitForTimeout(200);
  assert.ok(Math.abs((await at()).below) < 2); // 端で止まる
});

test("バランサー：流量の数字が、ベルトやほかの数字に重ならない", async (t) => {
  for (const phone of [false, true]) {
    const page = await openApp(t, { phone });
    await page.locator("#tabbtn-tools").click();
    await page.locator("#toolsw-balancer").click();
    const bad = await page.evaluate(() => {
      const out = [];
      for (const [m, n, rate] of [[1, 24, 356.25], [1, 16, 468.75], [1, 13, 356.25], [3, 2, 356.25], [3, 5, 1200], [3, 14, 600], [2, 21, 97.3333]]) {
        balState.inCount = m; balState.out = n; balState.inputs = Array(m).fill(rate);
        renderBalOutput();
        const boxes = [...document.querySelectorAll("#bal-diagram .srate, #bal-diagram .sbundle")].map((el) => {
          const r = document.createRange(); r.selectNodeContents(el); return r.getBoundingClientRect();
        });
        const belts = [...document.querySelectorAll("#bal-diagram .bal-vrun, #bal-diagram .bal-riser")].map((el) => el.getBoundingClientRect());
        const hit = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2;
        if (boxes.some((a, i) => belts.some((b) => hit(a, b)) || boxes.slice(i + 1).some((b) => hit(a, b)))) out.push([m, n, rate].join("/"));
      }
      return out;
    });
    assert.deepEqual(bad, []);
  }
});

test("配置レイアウト：並べた直後から、機械の名前は入る機械にだけ出る", async (t) => {
  const page = await openApp(t, { conditions: { mode: "target", tier: 9, depth: 0, targets: [{ id: "modular_frame", rate: 10 }] } });
  await page.locator("#tabbtn-tools").click();
  await page.locator("#toolsw-floor").click();
  await page.locator("#fp-start-plan").click();
  await page.waitForTimeout(200);
  const over = await page.evaluate(() => [...document.querySelectorAll("#fp-grid .fp-mach")].filter((el) => {
    const n = el.querySelector(".fp-name");
    return n.offsetWidth > el.clientWidth || n.offsetHeight > el.clientHeight - 20;
  }).length);
  assert.equal(over, 0);
});

test("配置レイアウト：別の品目を計算したら、今の工場に足して1つの土台に置ける", async (t) => {
  const conditions = (id, rate) => ({ mode: "target", tier: 9, depth: 0, targets: [{ id, rate }] });
  const page = await openApp(t, { conditions: conditions("modular_frame", 10) });
  const calc = (id, rate) => page.evaluate((c) => { switchTab("calc"); SatCalc.setConditions(c); switchTab("tools"); }, conditions(id, rate));
  await page.evaluate(() => openFloorWithPlan());
  const before = await page.evaluate(() => fpItems().map((i) => [i.t, i.p, i.x, i.y].join()));
  // 同じ品目の数だけ変えたときは、並べ直しだけ
  await calc("modular_frame", 20);
  assert.equal(await page.locator("#fp-stale-go").isVisible(), true);
  assert.equal(await page.locator("#fp-stale-add").isVisible(), false);
  await calc("motor", 10);
  // 別の工場の機械は、数に入れない
  const alone = await page.evaluate(() => {
    const f = balState.floor, was = [f.need, f.make, f.goal];
    fpTakePlan(true);
    const stator = fpLeft().find((m) => m.p === "stator");
    [f.need, f.make, f.goal] = was;
    return stator && stator.n;
  });
  assert.equal(alone, 4);
  await page.locator("#fp-stale-add").click();
  const got = await page.evaluate(() => {
    const items = balState.floor.floors.flatMap((f) => f.items), flow = {};
    balState.floor.make.forEach((m) => {
      Object.keys(m.o).forEach((id) => { flow[id] = (flow[id] || 0) + m.o[id]; });
      Object.keys(m.i).forEach((id) => { flow[id] = (flow[id] || 0) - m.i[id]; });
    });
    return { items: items.map((i) => [i.t, i.p, i.x, i.y].join()), left: fpLeft().length, over: fpSurplus(), flow,
      clocks: balState.floor.make.every((m) => m.c > 0 && m.c <= 1) };
  });
  assert.ok(before.every((k) => got.items.includes(k))); // 置いてあった機械は動かない
  assert.deepEqual([got.left, got.over, got.clocks], [0, 0, true]);
  // 両方の完成品ができ、途中の材料は足りている
  assert.ok(Math.abs(got.flow.modular_frame - 10) < 0.01 && Math.abs(got.flow.motor - 10) < 0.01);
  Object.keys(got.flow).forEach((id) => assert.ok(got.flow[id] > -0.01 || /_ore$|^coal$/.test(id), id + " " + got.flow[id]));
  assert.equal(await page.locator("#fp-stale").isVisible(), false);
  assert.equal(await page.locator("#fp-save-name").getAttribute("placeholder"), "モジュラー・フレームとモーターの工場");
  await page.locator("#fp-undo").click(); // 1回で戻る
  assert.deepEqual(await page.evaluate(() => fpItems().map((i) => [i.t, i.p, i.x, i.y].join())), before);
  // 手で動かした工場があるとき、配置タブから来ても、足すか並べ直すかを選べる
  await page.evaluate(() => { fpItems()[0].y += 1; saveState(); SatCalc.generate(); openFloorWithPlan(); });
  assert.equal(await page.evaluate(() => fpItems().length), before.length);
  assert.equal(await page.locator("#fp-stale-add").isVisible(), true);
});

test("配置レイアウト：発電機も実寸で置け、建てる素材が出る", async (t) => {
  const page = await openApp(t);
  await page.locator("#tabbtn-tools").click();
  await page.locator("#toolsw-floor").click();
  await page.locator('[data-fp-pick="coal_generator"]').click();
  const g = await page.locator("#fp-grid").boundingBox();
  await page.mouse.click(g.x + g.width / 2, g.y + g.height / 2);
  await page.keyboard.press("Escape");
  const box = await page.locator("#fp-grid .fp-mach").boundingBox();
  assert.ok(Math.abs(box.width / g.width - 10 / 80) < 0.01 && Math.abs(box.height / g.height - 26 / 64) < 0.01);
  await page.locator("#fp-cost .fold-head").click();
  assert.match(await page.locator("#fp-cost").innerText(), /強化鉄板\s*20/);
  // どの発電機も、発電所の表にある名前と同じ
  assert.deepEqual(await page.evaluate(() => Object.keys(GENERATORS).filter((k) => FP_BY_ID[GEN_FLOOR[k]].ja !== GENERATORS[k].ja)), []);
});

test("発電計算：数えた発電機を、置いてある工場を動かさずに配置レイアウトに並べる", async (t) => {
  const page = await openApp(t);
  await page.evaluate(() => { SatCalc.setConditions({ tier: 9 }); openFloorWithPlan(true); });
  const before = await page.evaluate(() => JSON.stringify(balState.floor.floors[0].items));
  await page.locator("#toolsw-gen").click();
  await page.locator("#gen-mw").fill("500");
  await page.locator('[data-gen-place="coal_generator"]').first().click();
  const got = await page.evaluate(() => {
    const items = fpItems(), f = balState.floor, on = f.floors.flatMap((fl) => fl.items).filter((m) => m.t === "coal_generator");
    return { kept: JSON.stringify(items.filter((m) => m.t !== "coal_generator")), size: [f.cols, f.rows], n: on.length, sel: fpSelList.every((i) => items[i].t === "coal_generator"), left: fpLeft().length, over: fpSurplus(),
      fit: items.every((m, i) => fpFits(m.t, m.x, m.y, m.r, i, m)) };
  });
  assert.equal(got.kept, before);
  assert.deepEqual([got.n, got.sel, got.size], [8, true, [10, 8]]); // 土台は変えず、余りは上の階へ
  assert.deepEqual([got.left, got.over, got.fit], [0, 0, true]);
  // 1回の「戻す」で、並べる前に戻る
  await page.locator("#fp-undo").click();
  assert.deepEqual(await page.evaluate(() => balState.floor.floors[0].items), JSON.parse(before));
});

test("発電計算：異星の増幅装置の分だけ燃料の発電機が減り、マトリックスを目標に足せる", async (t) => {
  const page = await openApp(t, { conditions: { targets: [{ id: "motor", rate: 5 }] } });
  await page.locator("#tabbtn-tools").click();
  await page.locator("#toolsw-gen").click();
  await page.locator("#gen-mw").fill("7200");
  await page.locator("#gen-augmenter-plain").selectOption("2");
  // 7200 ÷ 1.2 − 1000 = 5000 MW → 燃料式発電機20台
  assert.match(await page.locator("#gen-need .gen-card", { hasText: "燃料式発電機" }).first().innerText(), /20台/);
  // 合わせて10台まで
  await page.locator("#gen-augmenter-fed").selectOption("9");
  assert.equal(await page.locator("#gen-augmenter-plain").inputValue(), "1");
  await page.locator("[data-gen-matrix]").click();
  assert.deepEqual(await page.evaluate(() => state.targets.map((x) => [x.id, x.rate])), [["motor", 5], ["alien_power_matrix", 45]]);
  await page.locator("#tabbtn-tools").click();
  assert.equal(await page.locator("#gen-need .gen-in").count(), 1);
  await page.locator('[data-gen-place="alien_power_augmenter"]').click();
  assert.equal(await page.evaluate(() => fpPlacedCounts().alien_power_augmenter), 10);
  // 選ぶと、ほかの発電機と同じように発電の効果が出る
  assert.match(await page.locator("#fp-flow").innerText(), /10台 ・ 5,?000 MWと、発電量の合計を100%追加/);
});

test("配置レイアウト：発電機だけの図は、発電量が出て、その名前で保存される", async (t) => {
  const page = await openApp(t);
  await page.evaluate(() => { SatCalc.setConditions({ tier: 9 }); fpAddRows("coal_generator", 4); });
  assert.match(await page.locator("#fp-flow").innerText(), /石炭発電機\s*4台 ・ 300 MW/);
  // 要る水と、燃料ごとの量（どれか1つ）
  assert.match(await page.locator("#fp-flow").innerText(), /入\s*水 180 m³\/分\s*入\s*石炭 60 個\/分\s*又は\s*圧縮石炭/);
  assert.equal(await page.locator("#fp-save-name").getAttribute("placeholder"), "石炭発電機4台");
  // 地熱は、変動をならす蓄電装置も一緒に並ぶ
  await page.locator("#toolsw-gen").click();
  await page.locator("#gen-geyser-pure").selectOption("2");
  await page.locator('[data-gen-place="geothermal_generator"]').click();
  assert.deepEqual(await page.evaluate(() => { const c = fpPlacedCounts(); return [c.geothermal_generator, c.power_storage]; }), [2, 4]);
});

test("配置レイアウト：幅の狭いスマホでも、機械の一覧は2列で、名前もボタンの文字も切れない", async (t) => {
  const page = await openApp(t, { viewport: { width: 320, height: 568 } });
  await page.locator("#tabbtn-tools").click();
  await page.locator("#toolsw-floor").click();
  await page.locator("#fp-start-hand").click();
  assert.deepEqual(await page.evaluate(() => {
    const chips = [...document.querySelectorAll("#fp-palette .alt-filter")];
    return { cols: new Set(chips.map((b) => Math.round(b.getBoundingClientRect().left))).size,
      cut: chips.concat(document.getElementById("fp-open")).filter((b) => b.scrollWidth > b.clientWidth).map((b) => b.textContent) };
  }), { cols: 2, cut: [] });
  // 横向きでは空いた幅の分だけ列が増える
  await page.setViewportSize({ width: 844, height: 390 });
  assert.equal(await page.evaluate(() => new Set([...document.querySelectorAll("#fp-palette .alt-filter")].map((b) => Math.round(b.getBoundingClientRect().left))).size), 4);
});

test("計算：余った廃重油は、1回押すと石油コークスに回って余らなくなる", async (t) => {
  const page = await openApp(t, { conditions: { mode: "target", tier: 9, targets: [{ id: "plastic", rate: 37 }, { id: "rubber", rate: 70 }], nodeSpec: {} } });
  const crude = () => page.evaluate(() => computePlan().res.raws.map((r) => [r.id, r.rate]));
  const before = await crude();
  await page.locator("#use-residue").click();
  assert.deepEqual(await page.evaluate(() => state.targets.map((x) => [x.id, x.rate])), [["plastic", 37], ["rubber", 70], ["petroleum_coke", 265.5]]);
  assert.equal(await page.evaluate(() => computePlan().res.surplus.length), 0);
  assert.deepEqual(await crude(), before); // 原油は増えない
  assert.equal(await page.locator("#use-residue").count(), 0);
  // 工程を開いて確かめたあとでも、1回で戻せる（開いたことは操作に数えない）
  await page.locator("#process-fold-head").click();
  await page.getByRole("button", { name: "元に戻す" }).click();
  assert.equal(await page.evaluate(() => state.targets.length), 2);
  assert.equal(await page.locator("#process-fold-head").getAttribute("aria-expanded"), "true");
  await page.locator("#process-fold-head").click();
  // 廃重油が出る精製機は、ゲームで選ぶレシピの名前で示す
  await page.evaluate(() => SatCalc.setConditions({ targets: [{ id: "plastic", rate: 60 }, { id: "petroleum_coke", rate: 90 }] }));
  await page.locator("#process-fold-head").click();
  assert.match(await page.locator("#process-fold-body").innerText(), /廃重油\s*プラスチック/);
  assert.ok(await page.evaluate(() => planMachineList(true).some((m) => m.p === "plastic") && !planMachineList(true).some((m) => m.p === "heavy_oil_residue")));
  // ノード限界では目標に足すと配分が変わるので、建てる台数を伝える
  await page.evaluate(() => SatCalc.setConditions({ mode: "limit", targets: [{ id: "plastic", rate: 60 }, { id: "rubber", rate: 60 }], nodeSpec: { crude_oil: { normal: 2 } } }));
  assert.match(await page.locator(".residue").innerText(), /精製機をあと3台建てて石油コークス 360 個/);
  await page.evaluate(() => SatCalc.setConditions({ mode: "target", nodeSpec: {} }));
  // クロックの端数で残るごくわずかな量には、ボタンを出さない
  await page.evaluate(() => SatCalc.setConditions({ targets: [{ id: "circuit_board", rate: 7 }] }));
  await page.locator("#use-residue").click();
  assert.equal(await page.locator("#use-residue").count(), 0);
});

test("配置レイアウト：下に発電機を足した工場を並べ直すと、空いた上から並び、発電機は動かない", async (t) => {
  const page = await openApp(t, { conditions: { targets: [{ id: "motor", rate: 5 }] } });
  const got = await page.evaluate(() => {
    openFloorWithPlan(true);
    fpAddRows("coal_generator", 4);
    const gens = () => JSON.stringify(fpItems().filter((m) => m.t === "coal_generator").map((m) => [m.x, m.y]));
    const before = gens();
    SatCalc.setConditions({ targets: [{ id: "motor", rate: 10 }] });
    fpTakePlan(true);
    fpRearrange();
    const items = fpItems(), top = (m) => m.y - FP_BY_ID[m.t].md / 2;
    return { same: gens() === before, left: fpLeft().length, top: Math.min(...items.map(top)),
      fit: items.every((m, i) => fpFits(m.t, m.x, m.y, m.r, i, m)) };
  });
  assert.deepEqual(got, { same: true, left: 0, top: 8, fit: true });
});

// 保存して開き直したときと同じ整え方をする。重なった機械はここで外れる
const reopened = (page) => page.evaluate(() => {
  const before = fpItems().length;
  balState = balNormalize(JSON.parse(JSON.stringify(balState)));
  renderFloor();
  return [before, fpItems().length];
});
test("配置レイアウト：斜めに並べた機械や、回して貼り付けた機械が、開き直しても消えない", async (t) => {
  const page = await openApp(t);
  const empty = (items) => page.evaluate((list) => {
    Object.assign(balState.floor, { cols: 30, rows: 30, floors: [{ items: list }] });
    balState.tool = "floor"; switchTab("tools"); renderTools();
    fpSetSel(list.map((_, i) => i)); renderFloor();
  }, items);
  await empty([]);
  await page.evaluate(() => { fpRot = 1; fpArm("fuel_generator"); renderFloor(); });
  // 上の操作欄の行数で図の位置が変わるため、そのつど測る
  const at = async (x, y) => {
    const g = await page.locator("#fp-grid").boundingBox();
    return [g.x + g.width * x, g.y + g.height * y];
  };
  await page.mouse.move(...await at(0.15, 0.2));
  await page.mouse.down();
  await page.mouse.move(...await at(0.9, 0.2), { steps: 5 });
  await page.mouse.up();
  assert.deepEqual(await reopened(page), [7, 7]);

  await empty([0, 1, 2].map((i) => ({ t: "fuel_generator", x: 20 + i * 20, y: 20, r: 0 })));
  await page.keyboard.press("Control+c");
  await page.keyboard.press("Control+v");
  await page.mouse.move(...await at(0.5, 0.6));
  await page.keyboard.press("e");
  await page.mouse.click(...await at(0.5, 0.6));
  assert.deepEqual(await reopened(page), [6, 6]);
});

test("配置レイアウト：前の版で並べた工場に別の工場を足しても、置いてある機械のレシピは変わらない", async (t) => {
  const page = await openApp(t, { conditions: { mode: "limit", targets: [{ id: "wire", rate: 1 }], alt: ["iron_wire"], nodeSpec: { copper_ore: { impure: 1, normal: 0, pure: 0, flow: 60 } } } });
  const wires = await page.evaluate(() => {
    openFloorWithPlan(true);
    balState.floor.make.forEach((m) => delete m.a);
    SatCalc.setConditions({ nodeSpec: { iron_ore: { impure: 1, normal: 0, pure: 0, flow: 50 } } });
    fpTakePlanToo();
    return [fpItems().filter((it) => it.p === "wire").map((it) => it.a || ""), fpLeft().map((m) => [m.p, m.a, m.n])];
  });
  assert.deepEqual(wires, [["", "", "", ""], [["iron_ingot", "", 2], ["wire", "iron_wire", 4]]]);
});

test("配置レイアウト：レシピだけが入れ替わった計画では、前のレシピの機械が余りと分かる", async (t) => {
  const page = await openApp(t);
  assert.deepEqual(await page.evaluate(() => {
    const row = (a, n) => ({ t: "constructor", p: "wire", a, n, c: 1, i: {}, o: {} });
    const it = (x, a) => Object.assign({ t: "constructor", p: "wire", x, y: 20, r: 0 }, a ? { a } : {});
    Object.assign(balState.floor, { cols: 20, rows: 10, need: { constructor: 3 }, make: [row("", 2), row("iron_wire", 1)],
      floors: [{ items: [it(10), it(20), it(30, "iron_wire")] }] });
    const same = fpSurplus();
    balState.floor.make = [row("", 1), row("iron_wire", 2)];
    return [same, fpSurplus()];
  }), [0, 1]);
});

test("配置レイアウト：燃料の開封に足す材料は、詰め直しではなく容器入り希釈燃料から原料まで並ぶ", async (t) => {
  const page = await openApp(t);
  const chain = (own) => page.evaluate((alt) => {
    SatCalc.setConditions({ alt });
    Object.assign(balState.floor, { cols: 20, rows: 20, need: {}, make: [], floors: [{ items: [{ t: "packager", p: "fuel", a: "unpackage_fuel", x: 60, y: 120, r: 0 }] }] });
    balState.tool = "floor"; switchTab("tools"); renderTools();
    fpSetSel([0]); renderFloor();
    const all = document.querySelector("#fp-flow [data-fp-all]");
    if (all) all.click();
    return fpRuns(fpItems()).map((r) => fpRunName(r) + r.n).sort();
  }, own);
  assert.deepEqual(await chain(["diluted_packaged_fuel"]), ["包装済み水1", "容器入り希釈燃料1", "廃重油3", "未包装燃料1"].sort());
  assert.deepEqual(await chain([]), ["未包装燃料1"]);
});

test("発電計算：マトリックスを目標に足しても、付けてあった優先の印が残る", async (t) => {
  const page = await openApp(t, { conditions: { targets: [{ id: "motor", rate: 5 }, { id: "alien_power_matrix", rate: 1, priority: true }] } });
  assert.deepEqual(await page.evaluate(() => { addMatrixTarget(45); return state.targets.map((x) => [x.id, x.rate, !!x.priority]); }),
    [["motor", 5, false], ["alien_power_matrix", 45, true]]);
});

test("配置レイアウト：幅320pxのスマホで、どの列を選んでも、つながる列が階のボタンに隠れない", async (t) => {
  const page = await openApp(t, { viewport: { width: 320, height: 568 }, conditions: mixed });
  await page.evaluate(() => {
    Object.assign(balState.floor, { cols: 24, rows: 25, floors: [{ items: [{ t: "space_elevator", x: 43, y: 41.5, r: 7 }] }] });
    openFloorWithPlan(true);
  });
  const caps = page.locator("#fp-grid .fp-cap");
  for (let i = 0; i < await caps.count(); i++) {
    await caps.nth(i).click();
    assert.equal(await page.evaluate(() => {
      const b = document.querySelector(".fp-float").getBoundingClientRect(), v = document.getElementById("fp-grid-wrap").getBoundingClientRect();
      return [...document.querySelectorAll("#fp-grid .sel, #fp-grid .flow-from, #fp-grid .flow-to")].filter((el) => {
        const m = el.getBoundingClientRect();
        return m.right > b.left && m.left < b.right && m.bottom > b.top + 1 && m.top < Math.min(b.bottom, v.bottom);
      }).length;
    }), 0, await caps.nth(i).textContent());
    await page.keyboard.press("Escape");
  }
});

test("配置レイアウト：小さいスマホの横向きでも、操作のボタンが図の下に隠れない", async (t) => {
  const page = await openApp(t, { viewport: { width: 568, height: 320 }, conditions: mixed });
  await page.evaluate(() => { openFloorWithPlan(true); fpSetSel([0]); renderFloor(); });
  // 文字の幅が狭い端末でも、図はボタンの行に入り込まない
  const narrow = await page.addStyleTag({ content: ".stage-head .bal-zbtn { font-size: 5px !important; }" });
  assert.ok(await page.evaluate(() => document.getElementById("fp-grid-wrap").getBoundingClientRect().top >= document.querySelector(".fp-actions.fp-bar").getBoundingClientRect().bottom));
  await narrow.evaluate((el) => el.remove());
  for (const placing of [false, true]) {
    // 置いている間は「完了」も並ぶ
    if (placing) await page.evaluate(() => { balState.floor.need = {}; fpArm("constructor"); fpPutFree("constructor"); document.getElementById("fp-done").hidden = false; });
    assert.deepEqual(await page.evaluate(() => {
      const top = document.getElementById("fp-grid-wrap").getBoundingClientRect().top;
      return [...document.querySelectorAll(".fp-actions.fp-bar button")].filter((b) => b.offsetParent && b.getBoundingClientRect().bottom > top).map((b) => b.textContent);
    }), []);
  }
});

test("配置レイアウト：画面の半分で使う縦向きでも、操作のボタンが隠れない", async (t) => {
  const page = await openApp(t, { viewport: { width: 360, height: 400 }, conditions: mixed });
  await page.evaluate(() => { openFloorWithPlan(true); fpSetSel([0]); renderFloor(); });
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll(".fp-actions.fp-bar button")].filter((b) => {
    if (!b.offsetParent) return false;
    const r = b.getBoundingClientRect(), at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !at || !b.contains(at);
  }).map((b) => b.textContent)), []);
});

test("配置レイアウト：すき間を空けた列を回しても、すき間がそろったまま、1周で元に戻る", async (t) => {
  const page = await openApp(t);
  await page.evaluate(() => {
    Object.assign(balState.floor, { cols: 30, rows: 30, need: {}, make: [], floors: [{ items: [0, 1, 2, 3, 4, 5].map((k) => ({ t: "constructor", p: "", a: "", x: 100 + 9 * k, y: 100, r: 0 })) }] });
    balState.tool = "floor"; switchTab("tools"); renderTools();
    fpSetSel([0, 1, 2, 3, 4, 5]); renderFloor();
  });
  const at = () => page.evaluate(() => fpItems().map((i) => [i.x, i.y, i.r]));
  const gaps = (list, axis) => list.slice(1).map((m, k) => Math.abs(m[axis] - list[k][axis]));
  const before = await at();
  await page.keyboard.press("e"); await page.keyboard.press("e");
  assert.deepEqual(gaps(await at(), 1), [9, 9, 9, 9, 9]);
  for (let k = 0; k < 6; k++) await page.keyboard.press("e");
  assert.deepEqual(await at(), before);
  // つかんだまま回しても同じ
  const first = page.locator("#fp-grid .fp-mach").first();
  const box = await first.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 30, box.y + box.height / 2 + 30, { steps: 4 });
  await page.keyboard.press("e"); await page.keyboard.press("e");
  await page.mouse.up();
  const after = await at();
  assert.deepEqual(after.map((m) => m[2]), [2, 2, 2, 2, 2, 2]);
  assert.deepEqual(gaps(after, 1), [9, 9, 9, 9, 9]);
});

test("配置レイアウト：手で置いた地熱発電機も、置いてある発電機に出る", async (t) => {
  const page = await openApp(t);
  const power = (list) => page.evaluate((types) => {
    Object.assign(balState.floor, { cols: 30, rows: 10, need: {}, make: [], floors: [{ items: types.map((m, k) => ({ t: m, p: m === "constructor" ? "iron_plate" : "", x: 20 + 40 * k, y: 30, r: 0 })) }] });
    balState.tool = "floor"; switchTab("tools"); renderTools(); renderFloor();
    return document.querySelector(".fp-power").textContent;
  }, list);
  assert.match(await power(["constructor", "geothermal_generator"]), /置いてある発電機 地熱1台/);
  assert.match(await power(["constructor", "geothermal_generator", "fuel_generator", "alien_power_augmenter"]), /置いてある発電機 825 MW ＋ 地熱1台/);
});
