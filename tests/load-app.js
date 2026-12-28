"use strict";
// src/js/ の計算と配置の部分を、ブラウザなしで読み込む。
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { ROOT, SRC, build } = require("../scripts/build.js");

// このファイルから後ろは、読み込んだ時点で画面の要素を使う。関数だけを
// 使えるようにし、中身は実行しない（そこで代入される変数は undefined のまま）。
const UI_START = "js/ui/targets.js";
const STOP = "__functions_only__";

const srcScript = (name, before = "") => new vm.Script(
  '"use strict"; ' + before + fs.readFileSync(path.join(SRC, name), "utf8"),
  { filename: path.join(SRC, name) }
);

const names = build().used.filter((name) => name.endsWith(".js"));
const split = names.indexOf(UI_START);
if (split < 0) throw new Error("tests/load-app.js の UI_START が見つかりません：" + UI_START);
const core = names.slice(0, split).map((name) => srcScript(name));
const functionsOnly = names.slice(split).map((name) => srcScript(name, "throw " + JSON.stringify(STOP) + "; "));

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
  for (const script of functionsOnly) {
    try {
      script.runInContext(app);
    } catch (e) {
      if (e !== STOP) throw e;
    }
  }
  for (const script of core) script.runInContext(app);
  // 実行しない部分で初期化されるキャッシュ（探索用Workerと同じ初期値）。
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

module.exports = { ROOT, srcScript, loadApp, plan, plain };
