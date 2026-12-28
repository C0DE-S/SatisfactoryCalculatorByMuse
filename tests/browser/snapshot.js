"use strict";
// 画面の内容を文章に直し、保存してある記録（snapshots/）と比べる。
// 見た目を意図して変えたときは UPDATE_SNAPSHOTS=1 で記録を更新する。
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const DIR = path.join(__dirname, "snapshots");

// 要素のHTMLを、1つのまとまりにつき「見出し・位置・文字・HTML全体の指紋」にする。
// ブラウザ側で寸法を測って足した切れ目は、文字の幅で変わるため除く。
async function describe(page, selectors) {
  const parts = await page.evaluate((list) => list.flatMap((selector) => {
    const found = [...document.querySelectorAll(selector)];
    if (!found.length) throw new Error("要素がありません：" + selector);
    return found.map((el) => {
      const copy = el.cloneNode(true);
      copy.querySelectorAll(".cross-gap, .label-gap, .cross-mask, .cross-mask-v").forEach((x) => x.remove());
      copy.classList.remove("glyph"); // 機械の名前が枠に収まるかどうかも、文字の幅で決まる
      copy.querySelectorAll("img").forEach((x) => { x.removeAttribute("src"); });
      // 読み方の段数も文字の高さで決まる。
      copy.querySelectorAll(".guide").forEach((x) => { x.style.columnCount = ""; });
      const spaced = copy.cloneNode(true);
      spaced.querySelectorAll("*").forEach((x) => { if (!x.children.length) x.append(" "); });
      return {
        selector, className: copy.getAttribute("class") || "", style: el.getAttribute("style") || "",
        text: spaced.textContent.replace(/\s+/g, " ").trim(), html: copy.outerHTML
      };
    });
  }), selectors);
  return parts.map((p) => [
    p.className || p.selector, p.style, p.text,
    crypto.createHash("sha256").update(p.html).digest("hex").slice(0, 12)
  ].filter(Boolean).join(" | ")).join("\n") + "\n";
}

function matchSnapshot(name, actual) {
  const file = path.join(DIR, name + ".txt");
  if (process.env.UPDATE_SNAPSHOTS) {
    fs.mkdirSync(DIR, { recursive: true });
    fs.writeFileSync(file, actual);
    return;
  }
  assert.ok(fs.existsSync(file), "記録がありません：" + name + "（UPDATE_SNAPSHOTS=1 で作成します）");
  const want = fs.readFileSync(file, "utf8").split("\n"), got = actual.split("\n");
  const changed = [];
  for (let i = 0; i < Math.max(want.length, got.length); i++) {
    if (want[i] !== got[i]) changed.push(`${i + 1}行目\n  記録: ${want[i]}\n  今回: ${got[i]}`);
  }
  assert.equal(changed.length, 0, `「${name}」の表示が記録と${changed.length}か所違います。\n` + changed.slice(0, 5).join("\n"));
}

module.exports = { describe, matchSnapshot };
