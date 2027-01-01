/* ================= floor plan named saves =================
   The depot trees' treatment, applied to the floor plan:
   one payload for both destinations ({version, kind:
   "floorplan", name, savedAt, floor} where floor is the
   balState.floor object as saved in the tools settings),
   local saves in their own localStorage object keyed by
   the safe file base name, GitHub saves as
   floorplans/<name>.json in the same data repository with
   the same connection info. Same-name checks are per
   destination. The working floor plan keeps auto-saving
   in the tools settings exactly as before; loading a
   named save replaces it (through balNormalize +
   fpSanitize, so old shapes read the same way). */
var LOCAL_FLOORPLANS_KEY = "satisfactory-calculator-floorplans-v1";
var localFloorPlans = namedStore(readStored(LOCAL_FLOORPLANS_KEY));
function persistLocalFloorPlans() {
  try {
    localStorage.setItem(LOCAL_FLOORPLANS_KEY, JSON.stringify(localFloorPlans));
    return true;
  } catch (e) { return false; }
}
var ghFloorIndex = null; /* null until first fetch */
var ghFloorSha = {};
var ghFloorLoading = false;
var ghFloorLoadQueued = false;
var fpSaveDest = "local";
function fpSaveStatus(msg) {
  var el = document.getElementById("fp-save-status");
  if (el) el.textContent = msg;
}
function fpPlanMeta(floor) {
  if (!floor || typeof floor !== "object") return "";
  var floors = Array.isArray(floor.floors) ? floor.floors.length : 1;
  var count = 0;
  if (Array.isArray(floor.floors)) floor.floors.forEach(function (fl) {
    if (fl && Array.isArray(fl.items)) count += fl.items.filter(function (it) { return it && it.t !== "blocked"; }).length;
  });
  else if (Array.isArray(floor.items)) count = floor.items.length;
  return (floor.cols || "?") + "×" + (floor.rows || "?") + "マス ・ "
    + floors + "階 ・ 機械" + count + "台";
}
function fpPlanPayload(name) {
  return {
    version: 1, kind: "floorplan", name: name,
    savedAt: new Date().toISOString(),
    floor: JSON.parse(JSON.stringify(balState.floor))
  };
}
/* what a hand-drawn plan is for: the item no other machine in
   it uses, the latest one in the game where there are more */
function fpHandGoal() {
  var made = fpMakeByHand().filter(function (m) { return m.p; });
  return made.filter(function (m) {
    return !made.some(function (o) { return o.p !== m.p && o.i[m.p]; });
  }).sort(function (a, b) { return (RECIPE_TIER[b.p] || 1) - (RECIPE_TIER[a.p] || 1) || b.n - a.n; })
    .map(function (m) { return m.p; })[0] || null;
}
/* the name used when none is typed: what the plan makes, or
   numbered past the ones already saved */
function fpDefaultName() {
  var last = null, make = balState.floor.make;
  make.forEach(function (m) { if (m.p) last = m.p; });
  if (!last) last = fpHandGoal();
  /* two products on one foundation: both */
  var ends = make.filter(function (m) {
    return m.p && !make.some(function (o) { return o !== m && o.i && o.i[m.p]; });
  });
  /* a power plant goes by its generators */
  var placed = fpPlacedCounts(), gens = Object.keys(placed).filter(function (t) { return t !== "blocked"; });
  if (!last && gens.length && gens.every(function (t) { return fpGenMw(t) || t === "geothermal_generator" || t === "power_storage" || t === "alien_power_augmenter"; })) {
    return freeSaveName(gens.length > 2 ? "発電所" : gens.map(function (t) { return FP_BY_ID[t].ja + placed[t] + "台"; }).join("と"), localFloorPlans, ghFloorIndex);
  }
  return freeSaveName(last ? (ends.length === 2 ? ends.map(function (m) { return ITEMS[m.p].ja; }).join("と") : ITEMS[last].ja) + "の工場" : "配置レイアウト", localFloorPlans, ghFloorIndex);
}
function fpSyncSaveName() {
  var nameEl = document.getElementById("fp-save-name");
  if (nameEl) nameEl.placeholder = fpDefaultName();
}
function renderFpSaveList() {
  var listEl = document.getElementById("fp-save-list");
  if (!listEl) return;
  var configured = ghConfigured();
  var ghBtn = document.getElementById("fp-dest-gh");
  if (!configured && fpSaveDest === "github") fpSaveDest = "local";
  var l = document.getElementById("fp-dest-local");
  /* a choice only once there are two places */
  l.hidden = ghBtn.hidden = !configured;
  if (l) l.setAttribute("aria-pressed", fpSaveDest === "local" ? "true" : "false");
  if (ghBtn) ghBtn.setAttribute("aria-pressed", fpSaveDest === "github" ? "true" : "false");
  var memoEl = document.getElementById("fp-memo");
  if (memoEl && document.activeElement !== memoEl
      && memoEl.value !== (balState.floor.memo || "")) {
    memoEl.value = balState.floor.memo || "";
  }
  fpSyncSaveName();
  document.getElementById("fp-save-refresh").hidden = !configured;
  var entries = [];
  Object.keys(localFloorPlans).forEach(function (key) {
    var p = localFloorPlans[key];
    if (!p || typeof p !== "object") return;
    entries.push({ src: "local", key: key, name: savedText(p.name, key),
      savedAt: savedText(p.savedAt, ""), meta: fpPlanMeta(p.floor) });
  });
  if (ghFloorIndex) ghFloorIndex.forEach(function (f) {
    entries.push({ src: "github", key: f.file, name: f.name,
      savedAt: f.savedAt || "", meta: f.meta || "" });
  });
  entries.sort(function (a, b) { return (b.savedAt || "").localeCompare(a.savedAt || ""); });
  listEl.innerHTML = "";
  if (!entries.length) {
    listEl.innerHTML = '<p class="gh-status">保存済みの配置レイアウトはまだありません。「この配置を保存」から保存できます。</p>';
    return;
  }
  entries.forEach(function (en) {
    var row = document.createElement("div");
    row.className = "gh-tree-row";
    var info = document.createElement("div");
    info.className = "gh-tree-info";
    var dateTxt = "";
    if (en.savedAt) { var d = new Date(en.savedAt); if (!isNaN(d.getTime())) dateTxt = d.toLocaleString("ja-JP", { dateStyle: "medium", timeStyle: "short" }); }
    info.innerHTML = '<span class="gh-tree-name">' + esc(en.name) + "</span> "
      + (configured ? '<span class="src-badge' + (en.src === "github" ? " gh" : "") + '">'
        + (en.src === "github" ? "GitHub" : "端末") + "</span>" : "")
      + (dateTxt ? ' <span class="gh-tree-date">' + esc(dateTxt) + "</span>" : "")
      + (en.meta ? '<span class="gh-tree-meta">' + esc(en.meta) + "</span>" : "");
    var acts = document.createElement("span");
    acts.className = "gh-tree-actions";
    var loadBtn = document.createElement("button");
    loadBtn.type = "button"; loadBtn.className = "alt-action"; loadBtn.textContent = "読み込み";
    loadBtn.addEventListener("click", function () { confirmLoadFpPlan(en); });
    var delBtn = document.createElement("button");
    delBtn.type = "button"; delBtn.className = "alt-action"; delBtn.textContent = "削除";
    delBtn.addEventListener("click", function () { confirmDeleteFpPlan(en); });
    acts.appendChild(loadBtn);
    acts.appendChild(delBtn);
    row.appendChild(info);
    row.appendChild(acts);
    listEl.appendChild(row);
  });
}
function ghLoadFloorList() {
  if (!ghConfigured()) { ghFloorIndex = []; renderFpSaveList(); return; }
  if (ghFloorLoading) { ghFloorLoadQueued = true; return; }
  ghFloorLoading = true;
  ghGet("floorplans").then(function (items) {
    if (!items || !Array.isArray(items)) { ghFloorIndex = []; return; }
    var files = items.filter(function (it) { return it.type === "file" && /\.json$/i.test(it.name); });
    files.forEach(function (f) { ghFloorSha[f.name] = f.sha; });
    return Promise.all(files.map(function (f) {
      return ghGet("floorplans/" + f.name).then(function (cur) {
        var entry = { file: f.name, name: f.name.replace(/\.json$/i, ""), savedAt: "", meta: "" };
        if (cur && cur.content) {
          try {
            var j = JSON.parse(ghB64Decode(cur.content));
            entry.name = savedText(j.name, entry.name);
            entry.savedAt = savedText(j.savedAt, "");
            entry.meta = fpPlanMeta(j.floor);
          } catch (e) { /* fall back to the file name */ }
        }
        return entry;
      }).catch(function () {
        return { file: f.name, name: f.name.replace(/\.json$/i, ""), savedAt: "", meta: "" };
      });
    })).then(function (plans) { ghFloorIndex = plans || []; });
  }).catch(function (err) {
    if (ghFloorIndex === null) ghFloorIndex = [];
    fpSaveStatus("GitHubの配置レイアウト一覧を読み込めませんでした。" + ghErrorText(err) + "。");
  }).then(function () {
    ghFloorLoading = false;
    renderFpSaveList();
    if (ghFloorLoadQueued) { ghFloorLoadQueued = false; ghLoadFloorList(); }
  });
}
function applyFpPlan(data, name) {
  if (!data || typeof data !== "object" || !data.floor
      || typeof data.floor !== "object") {
    fpSaveStatus("配置レイアウトの形式が正しくありません。");
    return;
  }
  historyCommitPending();
  balState.floor = balNormalize({ floor: data.floor }).floor;
  balState.floor.goal = ""; /* a saved factory is its own, whatever is being calculated */
  fpPick = null;
  fpClearSel();
  fpPasteGroup = null;
  saveState();
  renderFloor();
  renderFpSaveList();
  /* saving again goes to the same name */
  var nameEl = document.getElementById("fp-save-name");
  if (nameEl) nameEl.value = name;
  fpSaveStatus("配置レイアウト「" + name + "」を読み込みました。");
}
function confirmLoadFpPlan(en) {
  /* nothing placed, nothing to lose */
  if (!balState.floor.floors.some(function (fl) { return fl.items.length; })) { loadFpPlan(en); return; }
  showConfirm({
    title: "配置レイアウトの読み込み",
    bodyHtml: "配置レイアウト「" + esc(en.name) + "」を読み込みます。<br>今の配置は、この内容に置き換わります。",
    yesLabel: "読み込む",
    onYes: function () { loadFpPlan(en); }
  });
}
function loadFpPlan(en) {
  if (en.src === "local") {
    applyFpPlan(localFloorPlans[en.key], en.name);
    return;
  }
  if (!ghConfigured()) return;
  fpSaveStatus("配置レイアウトを読み込んでいます…");
  ghGet("floorplans/" + en.key).then(function (cur) {
    if (!cur || !cur.content) { fpSaveStatus("配置レイアウトが見つかりませんでした。"); return; }
    var data = JSON.parse(ghB64Decode(cur.content));
    applyFpPlan(data, data.name || en.name);
  }).catch(function () { fpSaveStatus("配置レイアウトの読み込みに失敗しました。"); });
}
function confirmDeleteFpPlan(en) {
  showConfirm({
    title: "配置レイアウトの削除",
    bodyHtml: "配置レイアウト「" + esc(en.name) + "」を削除しますか。<br>保存先："
      + (en.src === "github" ? "GitHub" : "この端末"),
    yesLabel: "削除する",
    onYes: function () { deleteFpPlan(en); }
  });
}
function deleteFpPlan(en) {
  if (en.src === "local") {
    localFloorPlans = rereadNamed(LOCAL_FLOORPLANS_KEY, localFloorPlans);
    var backup = localFloorPlans[en.key];
    delete localFloorPlans[en.key];
    if (!persistLocalFloorPlans()) {
      if (backup !== undefined) localFloorPlans[en.key] = backup;
      fpSaveStatus("配置レイアウトの削除に失敗しました。端末の保存容量を確認してください。");
      renderFpSaveList();
      return;
    }
    fpSaveStatus("配置レイアウト「" + en.name + "」を削除しました。");
    renderFpSaveList();
    return;
  }
  if (!ghConfigured()) return;
  var file = en.key;
  var shaP = ghFloorSha[file]
    ? Promise.resolve(ghFloorSha[file])
    : ghGet("floorplans/" + file).then(function (cur) { return cur ? cur.sha : null; })
        .catch(function () { return null; });
  shaP.then(function (sha) {
    if (!sha) { fpSaveStatus("配置レイアウトが見つかりませんでした。"); return null; }
    return ghDelete("floorplans/" + file, sha);
  }).then(function (r) {
    if (r) {
      delete ghFloorSha[file];
      if (ghFloorIndex) ghFloorIndex = ghFloorIndex.filter(function (f) { return f.file !== file; });
      fpSaveStatus("配置レイアウト「" + en.name + "」を削除しました。");
      renderFpSaveList();
      ghLoadFloorList();
    }
  }).catch(function (err) {
    fpSaveStatus(ghConflict(err)
      ? "配置レイアウト「" + en.name + "」はほかの端末で更新されたため、削除しませんでした。一覧を更新しました。"
      : "配置レイアウトの削除に失敗しました。" + ghErrorText(err) + "。");
    if (ghConflict(err)) ghLoadFloorList();
  });
}
function requestSaveFpPlan() {
  var nameEl = document.getElementById("fp-save-name");
  var name = nameEl ? nameEl.value.trim() : "";
  if (!name) name = fpDefaultName();
  var safe = ghSafeName(name);
  if (fpSaveDest === "local") {
    localFloorPlans = rereadNamed(LOCAL_FLOORPLANS_KEY, localFloorPlans);
    showFpSaveConfirm("local", name, safe, !!localFloorPlans[safe], null);
    return;
  }
  if (!ghConfigured()) return;
  var go = document.getElementById("fp-save-go");
  if (go) go.disabled = true;
  fpSaveStatus("同名の配置レイアウトがあるか確認しています…");
  ghGet("floorplans/" + safe + ".json").then(function (cur) {
    if (go) go.disabled = false;
    fpSaveStatus("");
    if (cur && cur.sha) ghFloorSha[safe + ".json"] = cur.sha;
    showFpSaveConfirm("github", name, safe, !!cur, cur ? cur.sha : null);
  }).catch(function () {
    if (go) go.disabled = false;
    fpSaveStatus("確認できませんでした。通信環境を確認してください。");
  });
}
function showFpSaveConfirm(dest, name, safe, exists, sha, changed) {
  if (!exists && !changed) { doSaveFpPlan(dest, name, safe, sha); return; }
  askOverwrite(name, changed, localFloorPlans, ghFloorIndex, function (as) {
    if (as === name) doSaveFpPlan(dest, name, safe, sha);
    else doSaveFpPlan(dest, as, ghSafeName(as), null);
  });
}
function doSaveFpPlan(dest, name, safe, sha) {
  /* saving again goes to the same name */
  document.getElementById("fp-save-name").value = name;
  var payload = fpPlanPayload(name);
  if (dest === "local") {
    localFloorPlans = rereadNamed(LOCAL_FLOORPLANS_KEY, localFloorPlans);
    var prev = localFloorPlans[safe];
    localFloorPlans[safe] = payload;
    if (!persistLocalFloorPlans()) {
      if (prev === undefined) delete localFloorPlans[safe];
      else localFloorPlans[safe] = prev;
      renderFpSaveList();
      fpSaveStatus("この端末への保存に失敗しました。保存容量を確認してください。");
      return;
    }
    renderFpSaveList();
    fpSaveStatus("配置レイアウト「" + name + "」をこの端末に保存しました。");
    return;
  }
  var file = safe + ".json";
  var path = "floorplans/" + file;
  var done = function (res) {
    if (res && res.content && res.content.sha) ghFloorSha[file] = res.content.sha;
    var entry = { file: file, name: name, savedAt: payload.savedAt,
      meta: fpPlanMeta(payload.floor) };
    if (ghFloorIndex) {
      var replaced = false;
      ghFloorIndex = ghFloorIndex.map(function (f) {
        if (f.file === file) { replaced = true; return entry; }
        return f;
      });
      if (!replaced) ghFloorIndex.push(entry);
    }
    renderFpSaveList();
    ghLoadFloorList();
    fpSaveStatus("配置レイアウト「" + name + "」をGitHubに保存しました。");
  };
  ghPutNamed(path, payload, sha).then(done).catch(function (err) {
    if (err && err.code === "changed") { showFpSaveConfirm("github", name, safe, true, err.sha, true); return; }
    fpSaveStatus("配置レイアウトの保存に失敗しました。" + ghErrorText(err) + "。");
  });
}
(function initFpSave() {
  var dl = document.getElementById("fp-dest-local");
  if (dl) dl.addEventListener("click", function () { fpSaveDest = "local"; renderFpSaveList(); });
  var dg = document.getElementById("fp-dest-gh");
  if (dg) dg.addEventListener("click", function () {
    if (ghConfigured()) {
      fpSaveDest = "github";
      renderFpSaveList();
      if (ghFloorIndex === null) ghLoadFloorList();
    }
  });
  var go = document.getElementById("fp-save-go");
  if (go) go.addEventListener("click", requestSaveFpPlan);
  var nameEl = document.getElementById("fp-save-name");
  if (nameEl) nameEl.addEventListener("keydown", function (e) {
    if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); requestSaveFpPlan(); }
  });
  var memoEl = document.getElementById("fp-memo");
  if (memoEl) memoEl.addEventListener("input", function () {
    balState.floor.memo = memoEl.value.slice(0, 4000);
    saveState();
  });
  document.getElementById("fp-share").addEventListener("click", function () {
    if (!balState.floor.floors.some(function (fl) { return fl.items.length; })) {
      fpSaveStatus("機械を置くと共有できます。");
      return;
    }
    var name = document.getElementById("fp-save-name");
    var floor = JSON.parse(JSON.stringify(balState.floor));
    delete floor.memo;
    floor.floors.forEach(function (fl) { fl.items.forEach(function (it) { delete it.b; }); });
    shareOut({ v: 1, name: name.value.trim() || fpDefaultName(), floor: floor }, function (msg) {
      fpSaveStatus(msg && msg + (/コピーしました/.test(msg) ? "メモは含みません。" : ""));
    }, function (url) { name.value = url; name.focus(); name.select(); });
  });
  var refresh = document.getElementById("fp-save-refresh");
  if (refresh) refresh.addEventListener("click", function () {
    renderFpSaveList();
    if (ghConfigured()) ghLoadFloorList();
  });
  renderFpSaveList();
})();
