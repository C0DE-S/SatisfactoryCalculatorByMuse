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
});

test("道具：バランサー・配電マップ・発電計算の図", async (t) => {
  const page = await openApp(t);
  await tab(page, "tools");
  await page.locator("#bal-incount").selectOption("2");
  await page.locator('[data-bal-in="0"]').fill("780");
  await page.locator('[data-bal-in="1"]').fill("300");
  await page.locator("#bal-outcount").selectOption("5");
  matchSnapshot("道具-バランサー", await describe(page, ["#bal-stats", "#bal-warnings", "#bal-diagram"]));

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
  await page.locator("#fp-cols").selectOption("20"); // 縦も画面に収まる形にする
  const grid = page.locator("#fp-grid"), machines = page.locator("#fp-grid .fp-mach");
  const stats = page.locator("#fp-stats");
  const spot = async (x, y) => {
    const b = await grid.boundingBox();
    return [b.x + b.width * x, b.y + b.height * y];
  };
  const place = async (id, x, y) => {
    await page.locator(`[data-fp-pick="${id}"]`).evaluate((el) => el.click());
    await grid.scrollIntoViewIfNeeded();
    await page.mouse.click(...await spot(x, y));
  };
  await place("smelter", 0.75, 0.3);
  await place("constructor", 0.75, 0.7);
  assert.equal(await machines.count(), 2);
  assert.match(await stats.textContent(), /機械 2台.*製錬炉 1台 ・ 製作機 1台/);
  matchSnapshot("道具-配置レイアウト", await describe(page, ["#fp-grid .fp-mach", "#fp-stats"]));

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
