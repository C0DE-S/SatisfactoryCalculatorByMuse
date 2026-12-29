"use strict";
// 配置図の描画：図として成り立っているかと、記録した図から変わっていないか。
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { useBrowser, openApp, generate } = require("./app.js");
const { findProblems } = require("./diagram.js");
const { describe, matchSnapshot } = require("./snapshot.js");
const cases = require("./cases.js");

useBrowser();

for (const [name, conditions] of Object.entries(cases)) {
  for (const phone of [false, true]) {
    const label = name + (phone ? "（スマホ）" : "（PC）");
    test("配置図：" + label, async (t) => {
      const page = await openApp(t, { phone, conditions });
      await generate(page);
      assert.deepEqual(await findProblems(page), []);

      // 計算した台数と工程が、そのまま図に出ている。
      const drawn = await page.evaluate(() => {
        const plates = [...document.querySelectorAll("#bus-plan > .stage")];
        const step = (el) => el.querySelector(".step").textContent.trim();
        const production = plates.filter((el) => step(el) !== "STEP 0");
        return {
          machines: production.reduce((n, el) => n + el.querySelectorAll(".mbox").length, 0),
          steps: [...new Set(plates.map(step))].sort(),
          listed: [...document.querySelectorAll("#layout .toc-row .step")].map((el) => el.textContent.trim()).sort()
        };
      });
      assert.equal(drawn.machines, await page.evaluate(() => window.SatCalc.compute().machines));
      assert.deepEqual(drawn.steps, drawn.listed);

      matchSnapshot("配置図-" + label, await describe(page, [
        "#bus-plan > .stage", ".bus-overlay > *:not(.cross-mask):not(.cross-mask-v):not(.label-gap)", "#layout", "#layout-notes"
      ]));
    });
  }
}

test("配置図：何本ものベルトを束ねた大きな工場でも、実際にない余剰を描かない", async (t) => {
  const ore = (pure, normal, impure) => ({ pure, normal, impure });
  const page = await openApp(t, { conditions: {
    mode: "limit", useTierAlt: true, useUnacquiredAlt: true, recipeMix: false, tier: 1, depth: 1,
    targets: [{ id: "fused_modular_frame", rate: 3 }, { id: "modular_frame", rate: 4.205 }],
    nodeSpec: {
      iron_ore: ore(1, 1, 0),
      copper_ore: ore(1, 1, 1),
      limestone: ore(0, 1, 0),
      coal: ore(0, 1, 0),
      crude_oil: ore(0, 1, 0),
      caterium_ore: ore(1, 1, 0),
      quartz: ore(0, 1, 0),
      sulfur: ore(0, 1, 1),
      bauxite: ore(0, 1, 0),
      uranium: ore(0, 1, 0),
      nitrogen: ore(1, 1, 0),
      sam: ore(0, 1, 0),
      water: { count: 6 }
    }
  } });
  await generate(page);
  const surplus = await page.evaluate(() => computePlan().res.surplus.map((r) => ITEMS[r.id].ja));
  const drawn = await page.locator("#bus-plan .exit-term").allTextContents();
  assert.ok(await page.evaluate(() => computePlan().res.rows.some((r) => r.produced > 12000)), "ベルト10本を超える品目がある");
  drawn.filter((text) => text.includes("余剰")).forEach((text) => {
    assert.ok(surplus.some((name) => text.includes(name)), text);
  });
  assert.deepEqual(await findProblems(page), []);
});
