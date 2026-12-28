"use strict";
// index.html の計算部分だけを、ブラウザなしで読み込む。
// 画面要素の取得が始まる行で実行を止める。それより後ろの関数も
// 宣言の巻き上げで使えるが、後ろで代入される変数は undefined のまま。
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.join(__dirname, "..");
const UI_START = '      var pickerEl = document.getElementById("picker");';
const STOP = "__calc_core_loaded__";

const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const start = html.indexOf("<script>") + "<script>".length;
const source = html.slice(start, html.indexOf("</script>", start));
if (source.split(UI_START).length !== 2) {
  throw new Error("画面処理の開始行が見つかりません。tests/load-app.js の UI_START を更新してください。");
}
const script = new vm.Script(
  source.replace(UI_START, () => "throw " + JSON.stringify(STOP) + ";\n" + UI_START),
  { filename: "index.html", lineOffset: html.slice(0, start).split("\n").length - 1 }
);

function loadApp() {
  const app = vm.createContext({
    console, setTimeout, clearTimeout,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    document: {
      addEventListener() {},
      createElement: () => ({}),
      head: { appendChild() {} }
    }
  });
  try {
    script.runInContext(app);
  } catch (e) {
    if (e !== STOP) throw e;
  }
  // 停止位置より後ろで初期化されるキャッシュ（探索用Workerと同じ初期値）。
  app.tapsFitCache = {};
  app.tapsFitCount = 0;
  // 遅い環境でも同じ結果になるよう、時間による打ち切りを外す。
  app.QUICK_SEARCH_MS = Infinity;
  return app;
}

// 条件を設定して計算し、計画を返す。
function plan(app, cond) {
  const { targets, nodeSpec, ...rest } = cond;
  Object.assign(app.state, rest);
  app.state.targets = app.normTargets(targets);
  app.syncTargetMirror();
  app.nodeSpec = app.normNodeSpec(nodeSpec || {});
  return app.computePlan();
}

// vm 内のオブジェクトを通常の値に直す（deepEqual 用）。
const plain = (v) => JSON.parse(JSON.stringify(v));

module.exports = { ROOT, loadApp, plan, plain };
