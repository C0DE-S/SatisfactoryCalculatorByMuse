"use strict";
// 計算タブと配置タブを、利用者と同じようにクリックや入力で操作して確かめる。
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { useBrowser, openApp, setConditions, generate, tab, transform } = require("./app.js");
const { describe } = require("./snapshot.js");

useBrowser();

const conditions = (page) => page.evaluate(() => window.SatCalc.getConditions());
const diagram = (page) => describe(page, ["#bus-plan > .stage", ".bus-overlay .bus-hbar, .bus-overlay .bus-vrun, .bus-head"]);
const motor = { targets: [{ id: "motor", rate: 20 }] };
const plate = { targets: [{ id: "iron_plate", rate: 20 }] };

async function search(page, word, id) {
  await page.locator("#picker-search").fill(word);
  await page.locator(`[data-item="${id}"]`).filter({ visible: true }).first().click();
}

test("計算：目標を検索で選び、数を変え、もう1つ足して、外して、元に戻す", async (t) => {
  const page = await openApp(t, { conditions: plate });
  await search(page, "モーター", "motor");
  const rate = page.locator('.target-row [data-act="rate"]');
  await rate.fill("12.5");
  await page.locator('.target-row [data-act="plus"]').click();
  assert.deepEqual((await conditions(page)).targets, [{ id: "motor", rate: 17.5 }]);

  await page.locator("#btn-add-target").click();
  await search(page, "ローター", "rotor");
  assert.deepEqual((await conditions(page)).targets.map((x) => x.id), ["motor", "rotor"]);
  await page.locator('.target-row[data-idx="1"] [data-act="up"]').click();
  assert.deepEqual((await conditions(page)).targets.map((x) => x.id), ["rotor", "motor"]);

  await page.locator('.target-row[data-idx="0"] [data-act="del"]').click();
  assert.deepEqual((await conditions(page)).targets.map((x) => x.id), ["motor"]);
  await page.locator("#toast button", { hasText: "元に戻す" }).click();
  assert.deepEqual((await conditions(page)).targets.map((x) => x.id), ["rotor", "motor"]);
});

test("計算：ノード限界にして鉱床を足すと、作れる数が増える", async (t) => {
  const page = await openApp(t, { conditions: plate });
  await page.locator("#mode-chips button", { hasText: "ノード限界" }).click();
  const rate = () => page.evaluate(() => window.SatCalc.compute().rate);
  const add = page.locator('[data-flow-add="iron_ore:pure"]');
  await add.click();
  const one = await rate();
  assert.ok(one > 0);
  await add.click();
  assert.equal((await conditions(page)).nodeSpec.iron_ore.pure, 2);
  assert.equal(await rate(), one * 2);
  await page.locator('[data-flow-sub="iron_ore:pure"]').click();
  assert.equal(await rate(), one);
});

test("計算：足りない鉱床とティアを、案内のボタン1つでそろえる", async (t) => {
  const page = await openApp(t);
  await page.evaluate(() => SatCalc.setConditions({ mode: "limit", targets: [{ id: "computer", rate: 1 }], tier: 1 }));
  assert.match(await page.locator("#calc-bar-sub").innerText(), /原油・銅鉱石のノードが未指定/);
  await page.locator(".node-fix").click();
  await page.locator("#calc-bar-title", { hasText: "コンピューター 2.5 個/分" }).waitFor();
  assert.equal(await page.locator(".node-fix").count(), 0);
  await page.locator("[data-tier-to]").click();
  assert.equal(await page.evaluate(() => state.tier), 6);
  await page.locator("[data-tier-to]").waitFor({ state: "detached" });
});

test("計算：計算できない入力では生成できず、直すと生成できる", async (t) => {
  const page = await openApp(t, { conditions: plate });
  const rate = page.locator('.target-row [data-act="rate"]');
  await rate.fill("abc");
  assert.notEqual(await page.locator("#rate-cap-note").textContent(), "");
  assert.equal(await page.locator("#output .gen-btn:enabled").count(), 0);
  await rate.fill("40");
  await generate(page);
  assert.match(await page.locator("#layout .layout-target").textContent(), /鉄板.*40/);
});

test("配置：拡大・縮小・移動・初期位置・全体表示", async (t) => {
  const page = await openApp(t, { conditions: motor });
  await generate(page);
  const home = await transform(page);
  await page.locator("#layout-zin").click();
  assert.ok((await transform(page)).scale > home.scale);
  await page.locator("#layout-zout").click();
  assert.ok(Math.abs((await transform(page)).scale - home.scale) < 0.001);

  const view = await page.locator("#layout-view").boundingBox();
  const x = view.x + view.width - 200, y = view.y + view.height / 2;
  const before = await transform(page);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 60, y - 40, { steps: 4 });
  await page.mouse.up();
  const moved = await transform(page);
  assert.ok(Math.abs(moved.x - before.x + 60) < 2 && Math.abs(moved.y - before.y + 40) < 2);

  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -100);
  await page.keyboard.up("Control");
  await page.waitForFunction((s) => new DOMMatrix(document.getElementById("layout-canvas").style.transform).a > s, moved.scale);

  await page.locator("#layout-zhome").click();
  assert.deepEqual(await transform(page), home);
  await page.locator("#layout-zfit").click();
  const fits = await page.evaluate(() => {
    const plan = document.getElementById("bus-plan").getBoundingClientRect();
    const box = document.getElementById("layout-view").getBoundingClientRect();
    return plan.left >= box.left - 1 && plan.right <= box.right + 1 && plan.top >= box.top - 1 && plan.bottom <= box.bottom + 1;
  });
  assert.ok(fits, "全体表示で図が枠に収まらない");
});

test("配置：工程の目次を押すと、その工程が見える位置へ動く", async (t) => {
  const page = await openApp(t, { conditions: motor });
  await generate(page);
  for (const step of ["10", "0"]) {
    await page.locator(`#layout [data-goto-step="${step}"]`).click();
    await page.waitForFunction((label) => {
      const el = [...document.querySelectorAll("#bus-plan > .stage")].find((x) => x.querySelector(".step").textContent.trim() === label);
      const a = el.getBoundingClientRect(), b = document.getElementById("layout-view").getBoundingClientRect();
      const cx = (a.left + a.right) / 2, top = a.top + 10;
      return cx > b.left && cx < b.right && top > b.top - 1 && top < b.bottom;
    }, "STEP " + step);
  }
});

test("配置：窓を閉じる・開く、左右を入れ替える、凡例を開く", async (t) => {
  const page = await openApp(t, { conditions: motor });
  await generate(page);
  const box = () => page.locator("#layout-plan-window").boundingBox();
  const open = await box();
  await page.locator("#btn-plan-min").click();
  assert.ok((await box()).height < open.height / 2);
  await page.locator("#btn-plan-min").click();
  assert.deepEqual(await box(), open);
  await page.locator("#btn-swap-columns").click();
  assert.ok((await box()).x > open.x + 300);
  await page.locator("#legend-toggle").click();
  assert.ok(await page.locator("#legend-body").isVisible());
});

test("配置：条件を変えると知らせが出て、作り直した後に1つ前の配置へ戻せる", async (t) => {
  const page = await openApp(t, { conditions: plate });
  await generate(page);
  const first = await diagram(page);
  assert.ok(await page.locator("#layout-stale").isHidden());
  await setConditions(page, motor);
  await tab(page, "layout");
  assert.match(await page.locator("#layout-stale").innerText(), /条件で作った配置です（.*目標/);
  await page.locator("#layout-rebuild").click();
  await page.locator("#layout-stale").waitFor({ state: "hidden" });
  assert.notEqual(await diagram(page), first);
  assert.ok(await page.locator("#layout-stale").isHidden());
  await page.locator("#layout-back").click();
  assert.equal(await diagram(page), first);
});

test("配置：再読み込みしても同じ図に戻る", async (t) => {
  const page = await openApp(t, { conditions: motor });
  await generate(page);
  const before = await diagram(page);
  await page.reload();
  await page.locator("#bus-plan").waitFor();
  assert.equal(await diagram(page), before);
});

test("配置：画面の幅を変えると並べ直し、戻すと元の図になる", async (t) => {
  const page = await openApp(t, { conditions: motor });
  await generate(page);
  const wide = await diagram(page);
  const width = () => page.locator("#bus-plan").evaluate((el) => el.style.width);
  const before = await width();
  await page.setViewportSize({ width: 600, height: 900 });
  await page.waitForFunction((w) => document.getElementById("bus-plan").style.width !== w, before);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForFunction((w) => document.getElementById("bus-plan").style.width === w, before);
  assert.equal(await diagram(page), wide);
});

test("倉庫：保存・名前の変更・読み込み・削除", async (t) => {
  const page = await openApp(t, { conditions: motor });
  await generate(page);
  const saved = await diagram(page);
  await page.locator("#btn-save-tree").click();
  await page.locator("#save-name").fill("テスト工場");
  await page.locator("#save-name").press("Enter");
  await page.locator("#toast", { hasText: "保存しました" }).waitFor();
  assert.equal(await page.locator("#save-modal").isVisible(), false); // 同じEnterで開き直さない
  if (await page.locator("#confirm-modal").isVisible()) await page.locator("#confirm-yes").click();

  await setConditions(page, plate);
  await tab(page, "calc");
  await generate(page);
  await tab(page, "depot");
  const row = page.locator("#depot-list .gh-tree-row");
  await row.getByText("名前変更").click();
  await page.locator("#rename-name").fill("新しい名前");
  await page.locator("#rename-go").click();
  await row.getByText("新しい名前").waitFor();
  await row.getByText("読み込み").click();
  await page.locator("#confirm-yes").click(); // 保存していない配置が消える前に確かめる
  await page.locator("#bus-plan").waitFor();
  assert.equal(await diagram(page), saved);

  await tab(page, "depot");
  await row.getByText("読み込み").click(); // 保存してあるものの入れ替えは聞かない
  await page.locator("#bus-plan").waitFor();
  assert.equal(await page.locator("#confirm-modal").isVisible(), false);

  await tab(page, "depot");
  await row.getByText("削除").click();
  await page.locator("#confirm-yes").click();
  await row.waitFor({ state: "detached" });
});

// 共有のボタンを押し、クリップボードに入ったリンクの # 以降を返す。
const sharedHash = async (page, button) => {
  await page.evaluate(() => { navigator.clipboard.writeText = async (text) => { window.copied = text; }; });
  await page.locator(button).click();
  await page.waitForFunction(() => window.copied);
  return page.evaluate(() => new URL(window.copied).hash);
};

test("倉庫：共有リンクを別の端末で開くと、同じ条件と図になる", async (t) => {
  const page = await openApp(t, { conditions: motor });
  await generate(page);
  await tab(page, "depot");
  const hash = await sharedHash(page, "#share-code-copy");
  await tab(page, "layout");

  const other = await openApp(t);
  await tab(other, "depot");
  await other.locator("#share-code-input").fill("友人から：\nhttps://example.com/" + hash);
  await other.locator("#share-code-load").click();
  await other.locator("#bus-plan").waitFor();
  assert.equal(await other.locator("#share-code-input").inputValue(), "");
  assert.equal(await diagram(other), await diagram(page));
  assert.deepEqual(await conditions(other), await conditions(page));

  // 貼り付けると、ボタンを押さなくても開く
  const pasted = await openApp(t);
  await tab(pasted, "depot");
  await pasted.locator("#share-code-input").focus();
  await pasted.evaluate((text) => {
    document.addEventListener("paste", () => document.execCommand("insertText", false, text), { once: true, capture: true });
    document.activeElement.dispatchEvent(new ClipboardEvent("paste", { bubbles: true }));
  }, "https://example.com/" + hash);
  await pasted.locator("#bus-plan").waitFor();

  const linked = await openApp(t, { hash });
  await linked.locator("#bus-plan").waitFor();
  assert.equal(await diagram(linked), await diagram(page));
});

test("配置レイアウト：共有リンクを別の端末で開くと、同じ配置になる", async (t) => {
  const page = await openApp(t, { conditions: motor });
  await tab(page, "tools");
  await page.locator("#toolsw-floor").click();
  await page.locator("#fp-start-plan").click();
  await page.locator("#fp-saves .fold-head").click();
  await page.locator("#fp-memo").fill("自分用のメモ");
  const placed = (p) => p.evaluate(() => [balState.floor.cols, balState.floor.rows, balState.floor.floors]);
  const hash = await sharedHash(page, "#fp-share");

  const other = await openApp(t, { hash });
  await other.locator("#fp-grid .fp-mach").first().waitFor();
  assert.deepEqual(await placed(other), await placed(page));
  assert.equal(await other.evaluate(() => balState.floor.memo), "");

  // 自分の配置があるときは、置き換える前に確かめる
  await tab(other, "depot");
  await other.locator("#share-code-input").fill(hash);
  await other.locator("#share-code-load").click();
  await other.locator("#confirm-modal", { hasText: "配置レイアウトが、共有された内容に置き換わります" }).waitFor();
});

test("倉庫：バックアップを別の端末で読み込むと、条件・配置・保存が戻る", async (t) => {
  const page = await openApp(t, { conditions: motor });
  await page.evaluate(() => localStorage.setItem("satisfactory-calculator-github-v1", '{"token":"secret-token"}'));
  await generate(page);
  const drawn = await diagram(page);
  await page.locator("#btn-save-tree").click();
  await page.locator("#save-name").fill("モーター工場");
  await page.locator("#save-go").click();
  await page.locator("#save-modal").waitFor({ state: "hidden" });
  if (await page.locator("#confirm-modal").isVisible()) await page.locator("#confirm-yes").click();
  await tab(page, "depot");
  const wait = page.waitForEvent("download");
  await page.locator("#backup-save").click();
  const file = await (await wait).path();
  const text = fs.readFileSync(file, "utf8");
  assert.ok(!text.includes("secret-token"), "GitHubのトークンがバックアップに入っている");

  const other = await openApp(t, { conditions: plate });
  await tab(other, "depot");
  const load = (body) => other.locator("#backup-file").setInputFiles({
    name: "backup.json", mimeType: "application/json", buffer: Buffer.from(body)
  });
  await load("{}");
  await other.locator("#backup-status", { hasText: "読み込めません" }).waitFor();
  assert.deepEqual((await conditions(other)).targets, plate.targets);

  await load(text);
  await Promise.all([other.waitForEvent("load"), other.locator("#confirm-yes").click()]);
  assert.deepEqual((await conditions(other)).targets, motor.targets);
  await tab(other, "layout");
  await other.locator("#bus-plan").waitFor();
  assert.equal(await diagram(other), drawn);
  await tab(other, "depot");
  await other.getByText("モーター工場").filter({ visible: true }).first().waitFor();
});

test("配置：1回の生成で、配置の計算を1回だけ行う", async (t) => {
  const page = await openApp(t, { conditions: motor });
  await page.evaluate(() => {
    const plan = window.layoutPlan;
    window.planRuns = 0;
    window.layoutPlan = function () { window.planRuns++; return plan.apply(this, arguments); };
  });
  await generate(page);
  await page.waitForTimeout(500);
  assert.equal(await page.evaluate(() => window.planRuns), 1);
});

test("探索の深度「中」も、生成の操作で最後まで進む", async (t) => {
  const page = await openApp(t, { conditions: { ...motor, depth: "mid", useUnacquiredAlt: true } });
  await page.locator("#output .gen-btn, #calc-bar-gen").filter({ visible: true }).first().click();
  const warn = page.locator("#warn-yes"), done = page.locator("#done-goto");
  await warn.or(done).filter({ visible: true }).first().waitFor();
  if (await warn.isVisible()) await warn.click();
  await done.click({ timeout: 60000 });
  await page.locator("#bus-plan").waitFor();
});

test("スマホ：横にはみ出さず、生成した図を指で動かせる", async (t) => {
  const page = await openApp(t, { phone: true, conditions: motor });
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  await generate(page);
  await page.locator("#layout-zin").click();
  const before = await transform(page);
  const view = await page.locator("#layout-view").boundingBox();
  const touch = await page.context().newCDPSession(page);
  const send = (type, points) => touch.send("Input.dispatchTouchEvent", { type, touchPoints: points });
  const x = view.x + view.width / 2, y = Math.min(view.y + view.height / 2, 700);
  await send("touchStart", [{ x, y }]);
  for (let i = 1; i <= 5; i++) await send("touchMove", [{ x: x - i * 10, y }]);
  await send("touchEnd", []);
  assert.ok((await transform(page)).x < before.x - 20);
  for (const name of ["calc", "layout", "alt", "depot", "tools"]) {
    await tab(page, name);
    assert.ok(await overflow() <= 0, name + "タブが横にはみ出している");
  }
});

test("生成：台数が多いと確かめ、多すぎると断り、途中で落ちた配置は次から復元しない", async (t) => {
  const page = await openApp(t, { conditions: { targets: [{ id: "motor", rate: 5000 }] } });
  const go = page.locator("#calc-bar-gen");
  await go.click();
  await page.getByText("台数が多すぎます").waitFor();
  await page.locator("#confirm-yes").click();
  await setConditions(page, { targets: [{ id: "iron_plate", rate: 32000 }] });
  await go.click();
  await page.getByText("大きな工場です").waitFor();
  await page.locator("#confirm-yes").click();
  await page.locator("#bus-plan").waitFor();
  // 表示の途中でページが落ちたときと同じ、印が残った状態で開き直す。
  await page.evaluate(() => { window.addEventListener("pagehide", () => localStorage.setItem("satisfactory-big-layout", "1")); });
  await page.reload();
  await page.getByText("復元しませんでした").waitFor();
  await page.reload();
  assert.equal(await page.locator("#bus-plan").count(), 0);
});
