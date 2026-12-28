"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { SRC, OUT, build, readText } = require("../scripts/build.js");

const built = build();

test("index.html が src/ の内容と一致する", () => {
  const same = built.html === readText(OUT);
  assert.ok(same, "index.html が src/ と違います。src/ を直してから npm run build を実行し、一緒にコミットしてください。");
});

test("src/ のファイルは、すべて index.html に入る", () => {
  const files = fs.readdirSync(SRC, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => path.relative(SRC, path.join(f.parentPath, f.name)).split(path.sep).join("/"));
  const icons = files.filter((f) => f.startsWith("icons/"));
  assert.deepEqual(files.filter((f) => !icons.includes(f)).sort(), [...built.used].sort());
  for (const icon of icons) {
    const id = path.posix.basename(icon, ".webp");
    assert.ok(built.html.includes('"' + id + '": "data:image/webp;base64,'), icon);
  }
});
