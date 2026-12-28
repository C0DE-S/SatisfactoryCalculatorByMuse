"use strict";
// バックアップの読み込みで、端末にある保存を失わないことを確かめる（src/js/ui/backup.js）。
const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const { loadApp, plain } = require("./load-app.js");

const BACKUP = (extra) => JSON.stringify({
  kind: "satisfactory-calculator-backup", version: 1, main: {}, trees: {}, floorPlans: {}, ...extra
});

// loadApp は画面側のファイルの代入を実行しないため、ここで使う定数だけを渡す。
function backupApp(entries = {}, { fullAt = Infinity } = {}) {
  const app = loadApp();
  const data = new Map(Object.entries(entries));
  let writes = 0;
  Object.assign(app, {
    BACKUP_KIND: "satisfactory-calculator-backup",
    SAVE_KEY: "main", LOCAL_TREES_KEY: "trees", LOCAL_FLOORPLANS_KEY: "plans",
    localTrees: {}, localFloorPlans: {}
  });
  vm.runInContext("localStorage", app).getItem = (k) => data.get(k) ?? null;
  app.localStorage.setItem = (k, v) => {
    if (++writes === fullAt) throw new Error("QuotaExceededError");
    data.set(k, v);
  };
  app.localStorage.removeItem = (k) => data.delete(k);
  return Object.assign(app, { data });
}

test("バックアップではないファイルは受け付けない", () => {
  const app = backupApp();
  for (const text of ["", "{", "null", "[]", "{}", BACKUP({ kind: "other" }), BACKUP({ version: 2 }),
    BACKUP({ main: null }), BACKUP({ trees: [] }), BACKUP({ floorPlans: "x" })]) {
    assert.throws(() => app.backupParse(text), undefined, text);
  }
  assert.equal(app.backupParse(BACKUP()).version, 1);
});

test("同じ名前で中身が違う保存は番号を付けて両方残し、同じ中身は増やさない", () => {
  const app = backupApp();
  const mine = { A: { name: "A", v: 1 }, "A (2)": { name: "A (2)", v: 2 } };
  const merged = plain(app.mergeSaves(mine, { A: { name: "A", v: 3 }, B: { name: "B", v: 4 }, C: "壊れた保存" }));
  assert.equal(merged.count, 2);
  assert.deepEqual(merged.saves, {
    ...mine, "A (3)": { name: "A (3)", v: 3 }, B: { name: "B", v: 4 }
  });
  const again = plain(app.mergeSaves(merged.saves, { A: { name: "A", v: 3 }, B: { name: "B", v: 4 } }));
  assert.deepEqual(again, { saves: merged.saves, count: 0 });
});

test("読み込みの途中で空きがなくなったら、元のデータに戻す", () => {
  const before = { main: '{"old":1}', trees: '{"T":{"name":"T"}}' };
  const text = BACKUP({ main: { fresh: 1 }, trees: { U: { name: "U" } } });
  for (const fullAt of [1, 2, 3]) {
    const app = backupApp(before, { fullAt });
    assert.throws(() => app.backupRestore(app.backupParse(text)));
    assert.deepEqual(Object.fromEntries(app.data), before);
  }
  const app = backupApp(before);
  app.backupRestore(app.backupParse(text));
  assert.equal(app.data.get("main"), '{"fresh":1}');
  assert.deepEqual(Object.keys(JSON.parse(app.data.get("trees"))), ["T", "U"]);
});
