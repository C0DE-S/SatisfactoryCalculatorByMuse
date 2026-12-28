"use strict";
// GitHub同期の部分だけを index.html から取り出し、模擬GitHubに対して動かす。
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { ROOT, plain } = require("./load-app.js");

const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const from = html.indexOf("      /* ================= GitHub save =");
const to = html.indexOf("      /* ---- saved trees ", from);
assert.ok(from > 0 && to > from, "GitHub同期の範囲が見つかりません");
const SYNC = new vm.Script(html.slice(from, to), { filename: "github-sync" });
const KEY = "satisfactory-calculator-github-v1";
const at = (minutes) => new Date(Date.now() + minutes * 60000).toISOString();

// Contents API の決まりを再現する: 既存ファイルの更新にはshaが必要で、
// 古いshaと、同じブランチへの並行した書き込みは拒否される。
function fakeGitHub() {
  const files = new Map();
  let serial = 0, writing = false;
  const gh = {
    online: true, writes: [],
    put(name, value) {
      files.set(name, { sha: "sha" + ++serial, body: typeof value === "string" ? value : JSON.stringify(value) });
    },
    body: (name) => files.get(name)?.body,
    json: (name) => JSON.parse(files.get(name).body),
    async fetch(url, opts) {
      if (!gh.online) throw new TypeError("offline");
      const name = decodeURIComponent(url.split("/contents/")[1]);
      const reply = (status, value) => new Response(JSON.stringify(value), { status });
      const file = files.get(name);
      if (!opts.method) {
        return file ? reply(200, { sha: file.sha, content: Buffer.from(file.body).toString("base64") }) : reply(404, {});
      }
      gh.writes.push(name);
      if (writing) return reply(409, {});
      const body = JSON.parse(opts.body);
      if (file && !body.sha) return reply(422, {});
      if (body.sha !== file?.sha) return reply(409, {});
      writing = true;
      await new Promise(setImmediate);
      gh.put(name, Buffer.from(body.content, "base64").toString());
      writing = false;
      return reply(200, { content: { sha: files.get(name).sha } });
    }
  };
  return gh;
}

// 1台の端末。storage を渡すと、同じ端末で開き直した状態になる。
function device(gh, { alt = [], research = [], tier = 1, storage, saved } = {}) {
  storage ||= new Map([[KEY, JSON.stringify({ repo: "me/data", token: "t", ...saved })]]);
  const store = (m) => ({
    getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k)
  });
  const session = new Map();
  const known = ["a", "b", "c", "d"];
  const app = vm.createContext({
    console, setTimeout, clearTimeout, AbortController, btoa, atob,
    fetch: gh.fetch, localStorage: store(storage), sessionStorage: store(session),
    document: { addEventListener() {}, getElementById: () => null },
    window: { addEventListener() {} },
    currentTab: "depot", showToast() {}, ALT_IDS: Object.fromEntries(known.map((id) => [id, true])),
    MAM_IDS: Object.fromEntries(known.map((id) => [id, true])),
    researchDone: Object.fromEntries(research.map((id) => [id, true])),
    altAcquired: Object.fromEntries(alt.map((id) => [id, true])),
    state: { target: "wire", rate: 1, tier }, nodeSpec: {}, settingsSyncGuard: false,
    historyUndoStack: ["old"], historyRedoStack: [], activeTargetIdx: 0, pendingAddTarget: false,
    tierRecs: [], TIERS: [], ITEMS: {},
    normNodeSpec: (v) => v || {}, targetsPayload: () => [{ id: app.state.target }],
    normTargets: (v) => v, isTargetId: () => true, clampRateValue: (v) => v, validRateText: () => null,
    targetList: () => [], esc: String,
    showConfirm: (o) => { app.asked = o; },
    adoptStoredSave() {}, saveState() {}, render() {}, renderAlt() {}, renderMam() {}, renderTargetRows() {}, syncPickerPressed() {}, syncTargetMirror() {},
    depotStatus: (m) => { app.notice = m; }, ghLoadTreeList() {}, ghLoadFloorList() {}
  });
  SYNC.runInContext(app);
  return Object.assign(app, {
    storage,
    async start() { app.ghStartupSync(); await app.settle(); },
    async settle() {
      let q;
      do { q = app.ghQueue; await q; await new Promise(setImmediate); } while (q !== app.ghQueue);
    },
    async setAlt(...ids) {
      app.altAcquired = Object.fromEntries(ids.map((id) => [id, true]));
      app.markAltChanged();
      await app.flush();
    },
    async setResearch(...ids) {
      app.researchDone = Object.fromEntries(ids.map((id) => [id, true]));
      app.markResearchChanged();
      await app.flush();
    },
    research: () => Object.keys(plain(app.researchDone)).sort(),
    async setTier(t) { app.state.tier = t; app.noteSettingsMaybeChanged(); await app.flush(); },
    async flush() { app.ghFlushSync(); await app.settle(); },
    alt: () => Object.keys(plain(app.altAcquired)).sort()
  });
}

test("2台が別々に獲得した代替レシピは、両方残る", async () => {
  const gh = fakeGitHub();
  gh.put("alts.json", { alt: ["a"], updatedAt: at(-60) });
  const one = device(gh), two = device(gh);
  await one.start(); await two.start();
  await one.setAlt("a", "b");
  await two.setAlt("a", "c");
  assert.deepEqual(gh.json("alts.json").alt, ["a", "b", "c"]);
  assert.deepEqual(two.alt(), ["a", "b", "c"]);
  assert.equal(two.historyUndoStack.length, 0, "取り込み前の一覧へ戻す操作を残さない");
});

test("獲得の取り消しは、ほかの端末の変更を消さずに伝わる", async () => {
  const gh = fakeGitHub();
  gh.put("alts.json", { alt: ["a", "b"], updatedAt: at(-60) });
  const one = device(gh), two = device(gh);
  await one.start(); await two.start();
  await one.setAlt("a", "b", "c");
  await two.setAlt("b");
  assert.deepEqual(gh.json("alts.json").alt, ["b", "c"]);
});

test("初回接続では、端末とGitHubの獲得リストを合わせる", async () => {
  const gh = fakeGitHub();
  gh.put("alts.json", { alt: ["a", "new_recipe"], updatedAt: at(5) });
  const one = device(gh, { alt: ["b"] });
  await one.start();
  assert.deepEqual(one.alt(), ["a", "b"]);
  assert.deepEqual(gh.json("alts.json").alt, ["a", "b", "new_recipe"], "この版が知らないレシピも残す");
});

test("オフラインでの変更は、開き直したあとに送られる", async () => {
  const gh = fakeGitHub();
  const one = device(gh);
  await one.start();
  gh.online = false;
  await one.setAlt("a");
  await one.setTier(4);
  assert.match(one.notice, /同期できませんでした/);
  gh.online = true;
  const again = device(gh, { storage: one.storage, alt: ["a"], tier: 4 });
  await again.start();
  assert.deepEqual(gh.json("alts.json").alt, ["a"]);
  assert.equal(gh.json("settings.json").tier, 4);
});

test("条件設定は、時計が進んだ端末でも新しい変更を消さない", async () => {
  const gh = fakeGitHub();
  const one = device(gh, { tier: 2, saved: { settingsSha: "old", settingsUpdatedAt: at(600), settingsDirty: false } });
  gh.put("settings.json", { target: "wire", rate: 1, tier: 7, updatedAt: at(0) });
  await one.start();
  assert.equal(one.state.tier, 7);
  assert.equal(gh.json("settings.json").tier, 7);
});

test("初回接続で条件設定が異なるときは、選ぶまでどちらも変えない", async () => {
  for (const [choice, tier] of [["onYes", 7], ["onNo", 2]]) {
    const gh = fakeGitHub();
    gh.put("settings.json", { target: "wire", rate: 1, tier: 7, updatedAt: at(-60) });
    const one = device(gh, { tier: 2, saved: { settingsUpdatedAt: at(0) } });
    await one.start();
    await one.flush();
    assert.deepEqual([one.state.tier, gh.json("settings.json").tier], [2, 7]);
    one.asked[choice]();
    await one.settle();
    assert.deepEqual([one.state.tier, gh.json("settings.json").tier], [tier, tier]);
  }
});

test("読み取れないファイルは上書きしない", async () => {
  const gh = fakeGitHub();
  gh.put("alts.json", "{broken");
  gh.put("settings.json", "[]");
  const one = device(gh);
  await one.start();
  await one.setAlt("a");
  await one.setTier(5);
  assert.deepEqual([gh.body("alts.json"), gh.body("settings.json")], ["{broken", "[]"]);
  assert.match(one.notice, /読み取れません/);
});

test("書き込みは1件ずつ送る", async () => {
  const gh = fakeGitHub();
  const one = device(gh);
  await one.start();
  gh.writes.length = 0;
  one.markAltChanged();
  one.state.tier = 6;
  one.noteSettingsMaybeChanged();
  await Promise.all([one.flush(), one.ghPut("trees/x.json", {}, null)]);
  assert.deepEqual(gh.writes.sort(), ["alts.json", "settings.json", "trees/x.json"], "競合による再送がない");
});

test("確認後にほかの端末が保存した同名ファイルは上書きしない", async () => {
  const gh = fakeGitHub();
  const one = device(gh);
  gh.put("trees/x.json", { by: "other" });
  await assert.rejects(one.ghPutNamed("trees/x.json", { by: "me" }, null), { code: "changed" });
  assert.equal(gh.json("trees/x.json").by, "other");
});

test("残さない設定のトークンは、localStorageに書かれない", () => {
  const one = device(fakeGitHub(), { saved: { token: "" } });
  one.ghConfig = { repo: "me/data", token: "secret", keepToken: false };
  one.ghPersist();
  assert.doesNotMatch(one.storage.get(KEY), /secret/);
  assert.equal(one.sessionStorage.getItem("satisfactory-calculator-github-token-session"), "secret");
});

test("同じ端末の別タブは、送信待ちの変更の印を消さない", async () => {
  const gh = fakeGitHub();
  gh.put("alts.json", { alt: [], updatedAt: at(-60) });
  const one = device(gh);
  await one.start();
  const two = device(gh, { storage: one.storage });
  await two.start();
  gh.online = false;
  await one.setAlt("a");
  // ブラウザが別タブへ届ける storage イベントと、獲得リストの引き継ぎ
  two.altAcquired = { a: true };
  two.ghAdoptSyncState(JSON.parse(one.storage.get(KEY)));
  await two.setTier(3);
  gh.online = true;
  const again = device(gh, { storage: one.storage, alt: ["a"], tier: 3 });
  await again.start();
  assert.deepEqual(gh.json("alts.json").alt, ["a"]);
  assert.deepEqual(again.alt(), ["a"]);
});

test("MAM研究は、2台の追加と取り消しを合わせ、獲得リストと混ざらない", async () => {
  const gh = fakeGitHub();
  const one = device(gh, { alt: ["d"], research: ["a"] }), two = device(gh, { research: ["b"] });
  await one.start(); await two.start();
  assert.deepEqual(gh.json("research.json").research, ["a", "b"], "初回は両方を残す");
  await one.setResearch("a", "c");
  await two.setResearch("b");
  assert.deepEqual(gh.json("research.json").research, ["b", "c"]);
  assert.deepEqual(two.research(), ["b", "c"]);
  assert.deepEqual(gh.json("alts.json").alt, ["d"]);
});

test("研究の同期がなかった版から上げても、端末の研究と獲得リストを失わない", async () => {
  const gh = fakeGitHub();
  gh.put("alts.json", { alt: ["a", "b"], updatedAt: at(-60) });
  const saved = { altsBase: ["a", "b"], altsSha: "sha1", altsDirty: true, altsUpdatedAt: at(-5) };
  const one = device(gh, { alt: ["a"], research: ["c"], saved });
  await one.start();
  assert.deepEqual(gh.json("alts.json").alt, ["a"], "未送信の取り消しも引き継ぐ");
  assert.deepEqual(gh.json("research.json").research, ["c"]);
  assert.deepEqual(one.research(), ["c"]);
});

test("オフラインで変えた研究は、開き直したあとに送られる", async () => {
  const gh = fakeGitHub();
  const one = device(gh, { research: ["a", "b"] });
  await one.start();
  gh.online = false;
  await one.setResearch("b");
  gh.online = true;
  const again = device(gh, { storage: one.storage, research: ["b"] });
  await again.start();
  assert.deepEqual(gh.json("research.json").research, ["b"]);
});

test("読み取れない研究ファイルは上書きせず、獲得リストの同期は続ける", async () => {
  const gh = fakeGitHub();
  gh.put("research.json", "{broken");
  const one = device(gh, { research: ["a"] });
  await one.start();
  await one.setAlt("b");
  assert.equal(gh.body("research.json"), "{broken");
  assert.deepEqual(gh.json("alts.json").alt, ["b"]);
  assert.deepEqual(one.research(), ["a"]);
});
