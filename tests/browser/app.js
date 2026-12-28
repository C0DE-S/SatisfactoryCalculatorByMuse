"use strict";
// 実際のブラウザで index.html を開き、画面を操作するための共通処理。
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { after, before } = require("node:test");
const { chromium } = require("playwright");

const ROOT = path.join(__dirname, "..", "..");
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".png": "image/png",
  ".webmanifest": "application/manifest+json"
};
const PC = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };

let browser, server, origin;

// テストファイルの先頭で一度呼ぶ。
function useBrowser() {
  before(async () => {
    server = http.createServer((req, res) => {
      const name = path.basename(new URL(req.url, "http://localhost").pathname) || "index.html";
      const file = path.join(ROOT, name);
      if (!TYPES[path.extname(name)] || !fs.existsSync(file)) { res.writeHead(404).end(); return; }
      res.writeHead(200, { "content-type": TYPES[path.extname(name)] });
      fs.createReadStream(file).pipe(res);
    });
    await new Promise((done) => server.listen(0, "127.0.0.1", done));
    origin = "http://127.0.0.1:" + server.address().port;
    browser = await chromium.launch();
  });
  after(async () => {
    if (browser) await browser.close();
    if (server) await new Promise((done) => server.close(done));
  });
}

// 新しい端末でアプリを開く。テスト t の終わりに、画面のエラーがなかったことも確かめる。
async function openApp(t, { viewport = PC, phone = false, conditions, hash = "" } = {}) {
  const context = await browser.newContext({
    viewport: phone ? PHONE : viewport, hasTouch: phone, isMobile: phone,
    locale: "ja-JP", timezoneId: "Asia/Tokyo", reducedMotion: "reduce", serviceWorkers: "block"
  });
  context.setDefaultTimeout(10000);
  // Webフォントなど外部への通信は止め、どの環境でも同じ条件にする。
  await context.route((url) => url.origin !== origin, (route) => route.abort());
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  t.after(async () => {
    await context.close();
    if (errors.length) throw new Error("画面でエラーが発生しました：" + errors.join(" / "));
  });
  await page.goto(origin + "/" + hash);
  if (conditions) await setConditions(page, conditions);
  return page;
}

const DEFAULTS = {
  mode: "target", tier: 9, ocCap: 1, depth: "small", useTierAlt: false, useUnacquiredAlt: false,
  useUnresearchedAlt: true, nodeMaximize: false, recipeMix: true, nodeSpec: {}
};
async function setConditions(page, conditions) {
  const ok = await page.evaluate((c) => {
    const done = window.SatCalc.setConditions(c);
    window.SatCalc.history(); // ここまでを「元に戻す」の1回分として区切る
    return done;
  }, { ...DEFAULTS, ...conditions });
  if (!ok) throw new Error("条件を設定できませんでした");
}

// 「生産ツリーを生成」から配置タブの表示まで、利用者と同じ操作で進む。
async function generate(page) {
  await page.locator("#output .gen-btn, #calc-bar-gen").filter({ visible: true }).first().click();
  const goto = page.locator("#done-goto"), plan = page.locator("#bus-plan");
  // 深度「小」はすぐに配置タブへ移る。時間のかかる探索は、完了の画面から進む。
  await goto.or(plan).filter({ visible: true }).first().waitFor();
  if (await goto.isVisible()) await goto.click();
  await page.locator("#bus-plan").waitFor();
}

const tab = (page, name) => page.locator("#tabbtn-" + name).click();
const transform = (page) => page.locator("#layout-canvas").evaluate((el) => {
  const m = new DOMMatrix(getComputedStyle(el).transform);
  return { scale: m.a, x: m.e, y: m.f };
});

module.exports = { ROOT, PC, PHONE, useBrowser, openApp, setConditions, generate, tab, transform };
