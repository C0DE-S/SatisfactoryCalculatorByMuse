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
