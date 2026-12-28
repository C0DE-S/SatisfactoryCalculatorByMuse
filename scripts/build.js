"use strict";
// src/ のファイルから、公開する index.html を組み立てる。
//   npm run build … index.html を書き直す
// src/index.html の次の行を、それぞれの中身に置き換える（字下げは行の位置に合わせる）。
//   /* @include styles/base.css */ … そのファイルの中身
//   /* @icons icons */             … そのフォルダーの画像（"ファイル名": "data:..." の並び）
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const SRC = path.join(ROOT, "src");
const OUT = path.join(ROOT, "index.html");
const NOTICE = "<!-- src/ から自動で作られたファイルです。直接編集せず、src/ を直して npm run build を実行します。 -->";
const DIRECTIVE = /^( *)\/\* @(include|icons) (\S+) \*\/$/;

// 改行コードの設定が違う環境でも、同じ index.html になるようにする。
const readText = (file) => fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");

function iconLines(dir) {
  const names = fs.readdirSync(dir).filter((name) => name.endsWith(".webp")).sort();
  return names.map((name, i) =>
    JSON.stringify(path.basename(name, ".webp")) + ': "data:image/webp;base64,'
    + fs.readFileSync(path.join(dir, name)).toString("base64") + '"' + (i < names.length - 1 ? "," : ""));
}

function expand(name, used) {
  if (used.has(name)) throw new Error("二重に読み込んでいます：" + name);
  used.add(name);
  const lines = readText(path.join(SRC, name)).replace(/\n$/, "").split("\n");
  return lines.flatMap((line) => {
    const found = DIRECTIVE.exec(line);
    if (!found) {
      if (/@(include|icons)\b/.test(line)) throw new Error(name + " の読み込み行が正しくありません：" + line.trim());
      return [line];
    }
    const [, indent, kind, target] = found;
    const inner = kind === "icons" ? iconLines(path.join(SRC, target)) : expand(target, used);
    return inner.map((text) => (text ? indent + text : text));
  });
}

// 組み立てた index.html の内容と、使ったファイルの一覧を返す。
function build() {
  const used = new Set();
  const [doctype, ...rest] = expand("index.html", used);
  return { html: [doctype, NOTICE, ...rest].join("\n") + "\n", used: [...used] };
}

module.exports = { ROOT, SRC, OUT, build, readText };

if (require.main === module) {
  fs.writeFileSync(OUT, build().html);
  console.log("index.html を作りました。");
}
