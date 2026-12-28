"use strict";
// 端末の保存データを読む部分だけを index.html から取り出して動かす。
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { ROOT } = require("./load-app.js");

const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const from = html.indexOf('      var BROKEN_SUFFIX = ');
const to = html.indexOf("      var layoutSnapshot = null;", from);
assert.ok(from > 0 && to > from, "保存データの読み取り部分が見つかりません");

function store(entries, { full = false } = {}) {
  const data = new Map(Object.entries(entries));
  const app = vm.createContext({
    localStorage: {
      getItem: (k) => data.get(k) ?? null,
      setItem: (k, v) => { if (full) throw new Error("QuotaExceededError"); data.set(k, v); },
      removeItem: (k) => data.delete(k)
    }
  });
  vm.runInContext(html.slice(from, to), app);
  return Object.assign(app, { data });
}

test("読み取れない保存データは、上書きされる前に別の場所へ移す", () => {
  for (const raw of ['{"a":', "[1]", '"text"', "5"]) {
    const app = store({ k: raw });
    assert.equal(app.readStored("k"), null);
    assert.deepEqual([...app.data], [["k-broken", raw]]);
  }
});

test("移す空きがないときは、元のデータを消さない", () => {
  const app = store({ k: "{broken" }, { full: true });
  assert.equal(app.readStored("k"), null);
  assert.deepEqual([...app.data], [["k", "{broken"]]);
});

test("読み取れる保存データと、保存がない状態では何も動かさない", () => {
  const app = store({ k: '{"a":1}', n: "null" });
  assert.equal(app.readStored("k").a, 1);
  assert.equal(app.readStored("n"), null);
  assert.equal(app.readStored("none"), null);
  assert.deepEqual([...app.data.keys()], ["k", "n"]);
});

test("特別な意味を持つ名前でも、保存と読み直しができる", () => {
  const app = store({});
  const trees = app.namedStore(null);
  for (const name of ["__proto__", "constructor"]) {
    assert.equal(trees[name], undefined, "未保存の名前が保存済みに見えない");
    trees[name] = { name };
  }
  app.data.set("k", JSON.stringify(trees));
  assert.deepEqual(Object.keys(app.rereadNamed("k", {})), ["__proto__", "constructor"]);
});
