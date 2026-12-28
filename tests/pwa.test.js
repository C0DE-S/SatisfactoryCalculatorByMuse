"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { ROOT } = require("./load-app.js");

const BASE = "https://example.test/app/";

// sw.js を、通信とキャッシュを差し替えて動かす。
function startWorker() {
  const store = new Map();
  const handlers = {};
  const key = (r) => new URL(typeof r === "string" ? r : r.url, BASE).href;
  const cache = { put: async (r, res) => { store.set(key(r), res); } };
  const sw = {
    server: null,
    async open(url) {
      let response;
      const waits = [];
      handlers.fetch({
        request: { url: new URL(url, BASE).href, method: "GET", mode: "navigate" },
        respondWith: (p) => { response = p; },
        waitUntil: (p) => { waits.push(p); }
      });
      const body = await (await response).text();
      await Promise.all(waits);
      return body;
    }
  };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, "sw.js"), "utf8"), {
    URL, Promise,
    self: { location: { href: BASE + "sw.js" }, addEventListener: (t, f) => { handlers[t] = f; } },
    caches: { open: async () => cache, match: async (r) => { const c = store.get(key(r)); return c && c.clone(); } },
    fetch: async () => sw.server()
  });
  return sw;
}
const serves = (body, status = 200) => () => new Response(body, { status });
const offline = () => { throw new TypeError("offline"); };

test("オフラインでは、最後にオンラインで開いた版を表示する", async () => {
  const sw = startWorker();
  for (const [url, body] of [["./", "v1"], ["./index.html", "v2"], ["./?x=1", "v3"]]) {
    sw.server = serves(body);
    assert.equal(await sw.open(url), body);
    sw.server = offline;
    assert.equal(await sw.open("./"), body);
  }
});

test("エラー応答や別ページで、オフライン用の版を上書きしない", async () => {
  const sw = startWorker();
  sw.server = serves("good");
  await sw.open("./");
  sw.server = serves("server error", 503);
  await sw.open("./");
  sw.server = serves("other page");
  await sw.open("./README.md");
  sw.server = offline;
  assert.equal(await sw.open("./"), "good");
});

test("サーバー障害中は、保存済みの版を表示する", async () => {
  const sw = startWorker();
  sw.server = serves("server error", 503);
  assert.equal(await sw.open("./"), "server error");
  sw.server = serves("good");
  await sw.open("./");
  sw.server = serves("server error", 503);
  assert.equal(await sw.open("./"), "good");
});

test("マニフェストのアイコン寸法が実際のPNGと一致する", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.webmanifest"), "utf8"));
  assert.ok(manifest.icons.length > 0);
  for (const icon of manifest.icons) {
    const png = fs.readFileSync(path.join(ROOT, icon.src));
    assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, icon.sizes, icon.src);
  }
});
