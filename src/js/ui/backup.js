/* ---- backup file: everything this browser keeps, in one file ----
   The calc conditions, progress, tools and generated layout, the
   saved trees and the saved floor plans. The GitHub connection is
   left out: the token must not travel in a file. Reading one back
   replaces the first group and adds the saves, so no save on this
   device is lost to it. */
var BACKUP_KIND = "satisfactory-calculator-backup";
function backupData() {
  saveState();
  return { kind: BACKUP_KIND, version: 1, savedAt: new Date().toISOString(),
    main: parseStored(localStorage.getItem(SAVE_KEY)),
    trees: Object.assign({}, rereadNamed(LOCAL_TREES_KEY, localTrees)),
    floorPlans: Object.assign({}, rereadNamed(LOCAL_FLOORPLANS_KEY, localFloorPlans)) };
}
function isPlainRecord(v) { return !!v && typeof v === "object" && !Array.isArray(v); }
/* throws unless the text is a whole backup */
function backupParse(text) {
  var b = JSON.parse(text);
  if (!isPlainRecord(b) || b.kind !== BACKUP_KIND || b.version !== 1
      || !isPlainRecord(b.main) || !isPlainRecord(b.trees) || !isPlainRecord(b.floorPlans)) {
    throw new Error("形式不明");
  }
  return b;
}
/* the saves of a backup added to the stored ones: an identical one
   is already there, and one that differs under a taken name gets a
   number after it */
function mergeSaves(stored, added) {
  var out = namedStore(stored), count = 0;
  var body = function (p) { return JSON.stringify(Object.assign({}, p, { name: "" })); };
  Object.keys(added).forEach(function (key) {
    var save = added[key];
    if (!isPlainRecord(save)) return;
    var name = savedText(save.name, key), at = key, n = 2;
    while (out[at] && body(out[at]) !== body(save)) at = key + " (" + n++ + ")";
    if (out[at]) return;
    out[at] = Object.assign({}, save, { name: at === key ? name : name + at.slice(key.length) });
    count++;
  });
  return { saves: out, count: count };
}
/* writes all three records, or puts the old ones back */
function backupRestore(b) {
  var next = {};
  next[LOCAL_TREES_KEY] = JSON.stringify(mergeSaves(rereadNamed(LOCAL_TREES_KEY, localTrees), b.trees).saves);
  next[LOCAL_FLOORPLANS_KEY] = JSON.stringify(mergeSaves(rereadNamed(LOCAL_FLOORPLANS_KEY, localFloorPlans), b.floorPlans).saves);
  next[SAVE_KEY] = JSON.stringify(b.main);
  var old = {};
  Object.keys(next).forEach(function (k) { old[k] = localStorage.getItem(k); });
  try {
    Object.keys(next).forEach(function (k) { localStorage.setItem(k, next[k]); });
  } catch (e) {
    Object.keys(old).forEach(function (k) { localStorage.removeItem(k); });
    Object.keys(old).forEach(function (k) { if (old[k] !== null) localStorage.setItem(k, old[k]); });
    throw e;
  }
}
(function initBackup() {
  var status = document.getElementById("backup-status");
  var fileInput = document.getElementById("backup-file");
  function say(msg) { status.textContent = msg; }
  document.getElementById("backup-save").addEventListener("click", async function () {
    var data;
    try { data = backupData(); } catch (e) { say("この端末の保存データを読み取れませんでした。"); return; }
    if (!data.main) { say("この端末に保存できていないため、バックアップを作れません。"); return; }
    var name = "satisfactory-backup_" + saveStamp() + ".json";
    var blob = new Blob([JSON.stringify(data)], { type: "application/json" });
    /* on a phone the share sheet is the way to a file */
    var file = window.File && window.matchMedia("(pointer: coarse)").matches
      ? new File([blob], name, { type: "application/json" }) : null;
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file] }); say("バックアップを書き出しました。"); return; }
      catch (e) { if (e && e.name === "AbortError") { say("書き出しを中止しました。"); return; } }
    }
    downloadBlob(blob, name);
    say("バックアップを書き出しました（" + name + "）。");
  });
  document.getElementById("backup-load").addEventListener("click", function () { fileInput.click(); });
  fileInput.addEventListener("change", async function () {
    var file = fileInput.files[0];
    if (!file) return;
    var b = null;
    try { b = backupParse(await file.text()); } catch (e) { b = null; }
    fileInput.value = "";
    if (!b) { say("このファイルは読み込めません。「バックアップを書き出す」で作ったファイルを選んでください。"); return; }
    var made = new Date(b.savedAt);
    var saved = [["ツリー", b.trees], ["配置レイアウト", b.floorPlans]].map(function (kind) {
      var n = Object.keys(kind[1]).length;
      return n ? kind[0] + n + "件" : "";
    }).filter(Boolean);
    showConfirm({
      title: "バックアップの読み込み",
      bodyHtml: (isNaN(made.getTime()) ? "" : esc(made.toLocaleString("ja-JP")) + " に書き出したバックアップです。<br>")
        + "計算条件、今の配置図、獲得リスト、MAM研究、道具タブの内容は、バックアップの内容に置き換わります。<br>"
        + (saved.length ? "保存した" + saved.join("と") + "は、この端末の保存に追加します。" : ""),
      yesLabel: "読み込む",
      onYes: function () {
        /* the page starts again from the stored data, and must not
           write its own state over it on the way out */
        adoptingSave = true;
        try { backupRestore(b); }
        catch (e) { adoptingSave = false; say("保存領域が足りないため、読み込めませんでした。元のデータは変えていません。"); return; }
        location.reload();
      }
    });
  });
})();
