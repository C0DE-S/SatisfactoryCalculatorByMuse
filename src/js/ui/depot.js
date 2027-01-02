/* ---- saved trees （倉庫 DEPOT） ----
   One payload format for both destinations: only the minimal
   inputs a layout is regenerated from — target, rate, the
   generation conditions (the unacquired-alt setting and the
   like) and the pinned alt map — plus name and savedAt meta.
   Nothing
   derived (no computed rows, no layout geometry) is stored, so
   one tree is a few hundred bytes and many fit on the device.
   Loading re-runs the deterministic generation from the pinned
   alt map; the search itself is never repeated. Locally the
   trees live in one localStorage object keyed by the safe file
   base name; on GitHub each tree is trees/<name>.json holding
   the same payload. Same-name checks are per destination: a
   local tree and a GitHub tree with the same name are
   different trees. */
function ghSafeName(name) {
  var s = String(name || "").trim()
    .replace(/[\\\/:*?"<>|]/g, "-")
    .replace(/\s+/g, " ")
    .replace(/^\.+/, "").replace(/\.+$/, "")
    .slice(0, 80)
    .replace(/[\uD800-\uDBFF]$/, ""); /* never half an emoji */
  return s || "tree";
}
function ghCurrentSnapshot() {
  if (layoutSnapshot) return JSON.parse(JSON.stringify(layoutSnapshot));
  return {
    target: state.target, rate: state.rate, rateText: state.rateText || undefined, targets: targetsPayload(), mode: state.mode, targetCap: true, byproducts: true, allocation: allocationMark(), allocWeights: allocationWeights() || undefined, spare: true, ocCap: state.ocCap, flowUnit: state.flowUnit,
    useUnresearchedAlt: state.useUnresearchedAlt,
    nodeMaximize: state.nodeMaximize,
    nodeSpecEdited: JSON.parse(JSON.stringify(nodeSpec)),
    useUnacquiredAlt: state.useUnacquiredAlt,
    tier: state.tier, useTierAlt: state.useTierAlt,
    nodeSpec: JSON.parse(JSON.stringify(nodeSpec)),
    clockGrid: clockMarkerForMode(computePlan().groupMode),
    clockCap: computePlan().clockCap,
    altMap: autoAltMap(optimizedOverrides())
  };
}
function treePayload(name) {
  var snap = ghCurrentSnapshot();
  return {
    version: 2, kind: "tree", name: name, savedAt: new Date().toISOString(),
    target: snap.target, rate: snap.rate, rateText: snap.rateText || undefined,
    targets: normTargets(snap.targets) || undefined,
    /* mode / clock cap; old snapshots have neither and the
       fields stay out, so old trees read as target / 100% */
    mode: snap.mode === "limit" ? "limit" : undefined,
    /* absent in trees saved before the target-rate cap;
       those restore at their generated rate */
    targetCap: snap.targetCap === true ? true : undefined,
    byproducts: snap.byproducts === true ? true : undefined,
    /* absent in trees saved before the priority check came
       to decide number-setting; those restore under the
       allocation they were generated with */
    allocation: validAllocation(snap.allocation),
    allocWeights: validAllocWeights(snap.allocWeights),
    spare: snap.spare === true ? true : undefined,
    ocCap: [1.5, 2, 2.5].indexOf(snap.ocCap) !== -1 ? snap.ocCap : undefined,
    flowUnit: snap.flowUnit === FLOW_UNIT ? FLOW_UNIT : undefined,
    useUnresearchedAlt: snap.useUnresearchedAlt === true ? true : undefined,
    nodeMaximize: snap.nodeMaximize === true ? true : undefined,
    nodeSpecEdited: snap.nodeSpecEdited || undefined,
    useUnacquiredAlt: snap.useUnacquiredAlt,
    /* the belt / pipe cap condition; a snapshot from before it
       was recorded has no tier and the field stays out of the
       file, so old trees keep reading as uncapped */
    tier: (typeof snap.tier === "number" && isFinite(snap.tier)) ? snap.tier : undefined,
    useTierAlt: snap.useTierAlt === true,
    /* the node counts; a snapshot from before they were
       recorded has none and the field stays out, so old trees
       keep reading as automatic */
    nodeSpec: snap.nodeSpec || undefined,
    /* the clock rule the layout was generated under;
       absent in old trees, which restore as legacy */
    clockGrid: validClockMarker(snap.clockGrid),
    clockCap: [1, 1.5, 2, 2.5].indexOf(snap.clockCap) !== -1
      ? snap.clockCap : undefined,
    altMap: snap.altMap
  };
}
/* tree files written by the previous format nest the same
   fields under "snapshot"; both shapes normalise to one */
function treeToSnapshot(data) {
  if (!data || typeof data !== "object") return null;
  if (data.snapshot && typeof data.snapshot === "object") return data.snapshot;
  return data;
}
function validSnapshot(snap) {
  if (!snap) return false;
  var list = normTargets(snap.targets);
  if (list) return list.some(function (t) { return t.rate > 0; })
    || snap.mode === "limit";
  return isTargetId(snap.target)
    && typeof snap.rate === "number" && isFinite(snap.rate)
    && (snap.rate > 0 || snap.mode === "limit");
}
function depotStatus(msg) {
  var el = document.getElementById("depot-status");
  if (el) el.textContent = msg;
}
function applyTreeSnapshot(snap) {
  state.target = snap.target;
  state.rate = clampRateValue(snap.rate, true);
  state.rateText = state.rate === snap.rate
    ? validRateText(snap.rateText, snap.rate) : null;
  state.targets = normTargets(snap.targets, true)
    || [{ id: state.target, rate: state.rate, rateText: state.rateText }];
  syncTargetMirror();
  activeTargetIdx = 0;
  pendingAddTarget = false;
  state.mode = snap.mode === "limit" ? "limit" : "target";
  state.ocCap = [1, 1.5, 2, 2.5].indexOf(snap.ocCap) !== -1 ? snap.ocCap : 1;
  state.flowUnit = FLOW_UNIT;
  state.useUnresearchedAlt = snap.useUnresearchedAlt === true;
  state.nodeMaximize = snap.nodeMaximize === true;
  if (typeof snap.recipeMix === "boolean") state.recipeMix = snap.recipeMix;
  state.useUnacquiredAlt = !!snap.useUnacquiredAlt;
  /* power-generation fields in old tree files (gen / fuel /
     fuelRecipe / coalSupply / biomassSrcs / powerOn) are
     ignored */
  renderTargetRows();
  syncPickerPressed();
  var pin = null;
  if (snap.altMap && typeof snap.altMap === "object") {
    pin = ovrFromAltMap(snap.altMap);
  }
  layoutOvrPin = pin;
  /* regenerate under the tree's own belt / pipe cap condition,
     not the current settings (old trees: uncapped) */
  layoutTransportPin = transportCondFrom(snap);
  /* the tree's node counts become the current specification
     (old trees: none, so every resource reads as automatic),
     pinned for the regeneration like the cap condition */
  layoutNodePin = normNodeSpec(snap.nodeSpec);
  /* the edited counts (the limit's input) become the current
     specification; old trees recorded only effective counts,
     which stay the specification as before */
  sampleNode = false;
  nodeSpec = snap.nodeSpecEdited ? normNodeSpec(snap.nodeSpecEdited)
    : normNodeSpec(snap.nodeSpec);
  layoutNodeEditedPin = snap.nodeSpecEdited ? normNodeSpec(snap.nodeSpecEdited) : {};
  layoutClockPin = clockPinForMarker(snap.clockGrid);
  layoutCapPin = [1, 1.5, 2, 2.5].indexOf(snap.clockCap) !== -1
    ? snap.clockCap : null;
  render();
  layoutLegacyTargetPin = snap.targetCap !== true;
  layoutLegacyWastePin = snap.byproducts !== true;
  pinAllocation(snap);
  generateLayout();
  layoutLegacyTargetPin = false;
  layoutLegacyWastePin = false;
  clearAllocationPin();
  layoutOvrPin = null;
  layoutTransportPin = null;
  layoutNodePin = null;
  layoutNodeEditedPin = null;
  layoutClockPin = null;
  layoutCapPin = null;
  render();
  layoutKept = layoutSnapshot;
  switchTab("layout");
}

/* ---- local trees ---- */
var LOCAL_TREES_KEY = "satisfactory-calculator-trees-v1";
var localTrees = namedStore(readStored(LOCAL_TREES_KEY));
function persistLocalTrees() {
  try {
    localStorage.setItem(LOCAL_TREES_KEY, JSON.stringify(localTrees));
    return true;
  } catch (e) { return false; }
}
function fmtBytes(n) {
  if (!n) return "0 KB";
  if (n >= 1024 * 1024) return (Math.round(n / 104857.6) / 10) + " MB";
  return (Math.max(1, Math.round(n / 102.4)) / 10) + " KB";
}
function renderDepotUsage() {
  var el = document.getElementById("depot-usage");
  if (!el) return;
  var count = Object.keys(localTrees).length;
  var raw = "";
  try { raw = localStorage.getItem(LOCAL_TREES_KEY) || ""; } catch (e) { raw = ""; }
  var bytes = 0;
  if (raw) bytes = window.TextEncoder ? new TextEncoder().encode(raw).length : unescape(encodeURIComponent(raw)).length;
  el.hidden = !count;
  var txt = "この端末の保存：" + count + "件 ・ 約" + fmtBytes(bytes);
  el.textContent = txt;
  if (navigator.storage && navigator.storage.estimate) {
    navigator.storage.estimate().then(function (est) {
      if (est && est.quota) {
        var pct = Math.round((est.usage || 0) / est.quota * 1000) / 10;
        /* only worth a word when it is filling up */
        if (pct >= 50) el.textContent = txt + "（保存領域の使用率は約" + pct + "%）";
      }
    }).catch(function () { /* the estimate is a nicety only */ });
  }
}

/* ---- the unified depot list ---- */
/* a listed file may have been written by hand: only text is
   taken as a name or a date */
function savedText(v, fallback) { return typeof v === "string" && v ? v : fallback; }
var ghTreeIndex = null; /* null until the first fetch; then [{file, name, savedAt, target, rate}] */
var ghTreeLoading = false;
var ghTreeFailed = false;
var ghTreeLoadQueued = false;
/* Mutations the server has confirmed but a listing fetch may not
   reflect yet (API cache / propagation delay). Applied to the
   in-memory index at once so the list shows the new state
   immediately, and re-applied to fetched listings for two
   minutes so a stale listing cannot resurrect the old name. */
var ghTreeOps = [];
function ghApplyTreeOps(trees) {
  var now = Date.now();
  ghTreeOps = ghTreeOps.filter(function (op) { return op.until > now; });
  var out = (trees || []).slice();
  ghTreeOps.forEach(function (op) {
    if (op.kind === "delete") {
      out = out.filter(function (t) { return t.file !== op.file; });
    } else if (op.kind === "rename") {
      var hasNew = out.some(function (t) { return t.file === op.newFile; });
      out = out.map(function (t) {
        if (t.file !== op.newFile && !(t.file === op.oldFile && !hasNew)) return t;
        /* a stale listing's entry may lack date/meta (its file
           GET 404s after the rename); keep the known metadata */
        var prev = (ghTreeIndex || []).filter(function (x) {
          return x.file === op.oldFile || x.file === op.newFile;
        })[0] || {};
        var merged = Object.assign({}, prev);
        Object.keys(t).forEach(function (k) {
          if (t[k] !== null && t[k] !== undefined && t[k] !== "") merged[k] = t[k];
        });
        merged.file = op.newFile;
        merged.name = op.name;
        return merged;
      });
    } else if (op.kind === "save") {
      var replaced = false;
      out = out.map(function (t) {
        if (t.file === op.entry.file) { replaced = true; return op.entry; }
        return t;
      });
      if (!replaced) out.push(op.entry);
    }
  });
  return out;
}
function ghNoteTreeOp(op) {
  op.until = Date.now() + 120000;
  ghTreeOps.push(op);
  if (ghTreeIndex) ghTreeIndex = ghApplyTreeOps(ghTreeIndex);
}
function ghLoadTreeList() {
  if (!ghConfigured()) { ghTreeIndex = []; renderDepotList(); return; }
  if (ghTreeLoading) { ghTreeLoadQueued = true; return; }
  ghTreeLoading = true;
  ghTreeFailed = false;
  ghGet("trees").then(function (items) {
    if (!items || !Array.isArray(items)) { ghTreeIndex = []; return; }
    var files = items.filter(function (it) { return it.type === "file" && /\.json$/i.test(it.name); });
    files.forEach(function (f) { ghTreeSha[f.name] = f.sha; });
    return Promise.all(files.map(function (f) {
      return ghGet("trees/" + f.name).then(function (cur) {
        var entry = { file: f.name, name: f.name.replace(/\.json$/i, ""), savedAt: "", target: null, rate: null };
        if (cur && cur.content) {
          try {
            var j = JSON.parse(ghB64Decode(cur.content));
            var s = treeToSnapshot(j);
            entry.name = savedText(j.name, entry.name);
            entry.savedAt = savedText(j.savedAt, "");
            if (s) { entry.target = s.target; entry.rate = s.rate; entry.mode = s.mode; entry.ocCap = s.ocCap; entry.targets = s.targets; }
          } catch (e) { /* fall back to the file name */ }
        }
        return entry;
      }).catch(function () {
        return { file: f.name, name: f.name.replace(/\.json$/i, ""), savedAt: "", target: null, rate: null };
      });
    })).then(function (trees) { ghTreeIndex = ghApplyTreeOps(trees || []); });
  }).catch(function (err) {
    ghTreeFailed = true;
    depotStatus("GitHubのツリー一覧を読み込めませんでした。" + ghErrorText(err) + "。");
  }).then(function () {
    ghTreeLoading = false;
    renderDepotList();
    if (ghTreeLoadQueued) { ghTreeLoadQueued = false; ghLoadTreeList(); }
  });
}
function renderDepotList() {
  var listEl = document.getElementById("depot-list");
  if (!listEl) return;
  renderDepotUsage();
  var refresh = document.getElementById("depot-refresh");
  if (refresh) refresh.hidden = !ghConfigured();
  /* saved floor plans have their own list, beside their tool */
  var plans = Object.keys(localFloorPlans || {}).length, plansEl = document.getElementById("depot-plans");
  plansEl.hidden = !plans;
  plansEl.querySelector("span").textContent = "保存した配置レイアウト（" + plans + "件）は、道具タブの配置レイアウトにあります。";
  var entries = [];
  Object.keys(localTrees).forEach(function (key) {
    var p = localTrees[key];
    if (!p || typeof p !== "object") return;
    entries.push({ src: "local", key: key, name: savedText(p.name, key), savedAt: savedText(p.savedAt, ""), target: p.target, rate: p.rate, targets: p.targets, mode: p.mode, ocCap: p.ocCap });
  });
  if (ghTreeIndex) ghTreeIndex.forEach(function (t) {
    entries.push({ src: "github", key: t.file, name: t.name, savedAt: t.savedAt, target: t.target, rate: t.rate, targets: t.targets, mode: t.mode, ocCap: t.ocCap });
  });
  entries.sort(function (a, b) { return (b.savedAt || "").localeCompare(a.savedAt || ""); });
  listEl.innerHTML = "";
  /* never "none saved" while the GitHub side is not known */
  if (ghConfigured() && ghTreeIndex === null) {
    listEl.innerHTML = '<p class="gh-status">' + (ghTreeFailed
      ? "GitHubのツリーは表示できていません。「一覧を更新」でもう一度読み込みます。"
      : "GitHubの一覧を読み込んでいます…") + "</p>";
  } else if (!entries.length) {
    listEl.innerHTML = '<p class="gh-status">保存済みのツリーはまだありません。配置図と計算条件を残せます。</p>'
      + '<button class="default-rate-btn" id="depot-to-layout" type="button">' + (layoutSnapshot ? "今のツリーを保存する" : "配置タブで最初のツリーを作る") + "</button>";
    document.getElementById("depot-to-layout").addEventListener("click", function () {
      if (layoutSnapshot) openSaveModal(); else switchTab("layout");
    });
    return;
  }
  entries.forEach(function (t) {
    var row = document.createElement("div");
    row.className = "gh-tree-row";
    var info = document.createElement("div");
    info.className = "gh-tree-info";
    if (t.target && ITEMS[t.target]) row.insertAdjacentHTML("beforeend", iconImg(t.target, ""));
    var dateTxt = "";
    if (t.savedAt) { var d = new Date(t.savedAt); if (!isNaN(d.getTime())) dateTxt = d.toLocaleString("ja-JP", { dateStyle: "medium", timeStyle: "short" }); }
    var html = '<span class="gh-tree-name">' + esc(t.name) + "</span> "
      + (ghConfigured() ? '<span class="src-badge' + (t.src === "github" ? " gh" : "") + '">' + (t.src === "github" ? "GitHub" : "端末") + "</span>" : "")
      + (dateTxt ? ' <span class="gh-tree-date">' + esc(dateTxt) + "</span>" : "");
    if (t.target && ITEMS[t.target] && typeof t.rate === "number") {
      /* a node-limit tree's rate field is only the fallback
         target rate, so the list names the mode instead */
      var tList = normTargets(t.targets);
      html += '<span class="gh-tree-meta">' + esc(ITEMS[t.target].ja)
        + (tList && tList.length > 1 ? " ほか" + (tList.length - 1) + "件" : "")
        + " ・ "
        + (t.mode === "limit" ? "ノード限界" : fmt(t.rate) + " " + unit(t.target))
        + (t.ocCap > 1 ? " ・ クロック上限" + Math.round(t.ocCap * 100) + "%" : "")
        + "</span>";
    }
    info.innerHTML = html;
    var acts = document.createElement("span");
    acts.className = "gh-tree-actions";
    var loadBtn = document.createElement("button");
    loadBtn.type = "button"; loadBtn.className = "alt-action main"; loadBtn.textContent = "読み込み";
    loadBtn.addEventListener("click", function () { confirmLoadTree(t); });
    var renameBtn = document.createElement("button");
    renameBtn.type = "button"; renameBtn.className = "alt-action"; renameBtn.textContent = "名前変更";
    renameBtn.addEventListener("click", function () { openRenameModal(t); });
    var delBtn = document.createElement("button");
    delBtn.type = "button"; delBtn.className = "alt-action danger"; delBtn.textContent = "削除";
    delBtn.addEventListener("click", function () { confirmDeleteTree(t); });
    acts.appendChild(loadBtn);
    acts.appendChild(renameBtn);
    acts.appendChild(delBtn);
    row.appendChild(info);
    row.appendChild(acts);
    listEl.appendChild(row);
  });
}

/* ---- shared confirmation dialog ---- */
var confirmCb = null;
function showConfirm(opts) {
  var titleEl = document.getElementById("confirm-title");
  var bodyEl = document.getElementById("confirm-body");
  var yesBtn = document.getElementById("confirm-yes");
  var noBtn = document.getElementById("confirm-no");
  var cancelBtn = document.getElementById("confirm-cancel");
  if (!titleEl || !yesBtn || !noBtn || !cancelBtn) return;
  titleEl.textContent = opts.title || "";
  bodyEl.innerHTML = opts.bodyHtml || "";
  yesBtn.textContent = opts.yesLabel || "はい";
  if (opts.noLabel) { noBtn.hidden = false; noBtn.textContent = opts.noLabel; }
  else { noBtn.hidden = true; }
  if (opts.cancelLabel === null) { cancelBtn.hidden = true; }
  else { cancelBtn.hidden = false; cancelBtn.textContent = opts.cancelLabel || "キャンセル"; }
  confirmCb = { yes: opts.onYes || null, no: opts.onNo || null, cancel: opts.onCancel || null };
  showModal("confirm-modal");
}
function closeConfirm(which) {
  hideModal("confirm-modal");
  var cb = confirmCb;
  confirmCb = null;
  if (cb && cb[which]) cb[which]();
}

/* ---- load / delete from the depot list ---- */
/* the layout on screen as saved or loaded last: while it is
   still that one, another can take its place without asking */
var layoutKept = null;
function confirmLoadTree(t) {
  if (!layoutSnapshot || layoutSnapshot === layoutKept) { loadTree(t); return; }
  showConfirm({
    title: "ツリーの読み込み",
    bodyHtml: "ツリー「" + esc(t.name) + "」を読み込みます。<br>保存していない今の配置は、このツリーの内容に置き換わります。",
    yesLabel: "読み込む",
    onYes: function () { loadTree(t); }
  });
}
function loadTree(t) {
  if (t.src === "local") {
    var snap = treeToSnapshot(localTrees[t.key]);
    if (!validSnapshot(snap)) { depotStatus(snap && snap.target && !isTargetId(snap.target) ? "このツリーの目標アイテムは現在の版では扱っていないため、読み込めません。" : "ツリーの形式が正しくありません。"); return; }
    applyTreeSnapshot(snap);
    depotStatus("ツリー「" + t.name + "」を読み込みました。");
    return;
  }
  if (!ghConfigured()) return;
  depotStatus("ツリーを読み込んでいます…");
  ghGet("trees/" + t.key).then(function (cur) {
    if (!cur || !cur.content) { depotStatus("ツリー「" + t.name + "」はGitHubにありません。ほかの端末で削除されたか、名前が変わっています。一覧を更新しました。"); ghLoadTreeList(); return; }
    var data = JSON.parse(ghB64Decode(cur.content));
    var snap = treeToSnapshot(data);
    if (!validSnapshot(snap)) { depotStatus(snap && snap.target && !isTargetId(snap.target) ? "このツリーの目標アイテムは現在の版では扱っていないため、読み込めません。" : "ツリーの形式が正しくありません。"); return; }
    applyTreeSnapshot(snap);
    depotStatus("ツリー「" + (data.name || t.name) + "」を読み込みました。");
  }).catch(function (err) { depotStatus("ツリーの読み込みに失敗しました。" + (err instanceof SyntaxError || err instanceof URIError ? "ファイルの内容を読み取れません。" : ghErrorText(err) + "。")); });
}
function confirmDeleteTree(t) {
  showConfirm({
    title: "ツリーの削除",
    bodyHtml: "ツリー「" + esc(t.name) + "」を削除しますか。<br>保存先：" + (t.src === "github" ? "GitHub" : "この端末"),
    yesLabel: "削除する",
    onYes: function () { deleteTree(t); }
  });
}
function deleteTree(t) {
  if (t.src === "local") {
    localTrees = rereadNamed(LOCAL_TREES_KEY, localTrees);
    var backup = localTrees[t.key];
    delete localTrees[t.key];
    if (!persistLocalTrees()) {
      if (backup !== undefined) localTrees[t.key] = backup;
      depotStatus("ツリーの削除に失敗しました。端末の保存容量を確認してください。");
      renderDepotList();
      return;
    }
    depotStatus("ツリー「" + t.name + "」を削除しました。");
    renderDepotList();
    return;
  }
  ghDeleteTree(t.key, t.name);
}
function ghDeleteTree(file, name) {
  if (!ghConfigured()) return;
  var shaP = ghTreeSha[file]
    ? Promise.resolve(ghTreeSha[file])
    : ghGet("trees/" + file).then(function (cur) { return cur ? cur.sha : null; }).catch(function () { return null; });
  shaP.then(function (sha) {
    if (!sha) { depotStatus("ツリーが見つかりませんでした。"); return null; }
    return ghDelete("trees/" + file, sha);
  }).then(function (r) {
    if (r) {
      delete ghTreeSha[file];
      ghNoteTreeOp({ kind: "delete", file: file });
      depotStatus("ツリー「" + name + "」を削除しました。");
      renderDepotList();
      ghLoadTreeList();
    }
  }).catch(function (err) {
    depotStatus(ghConflict(err)
      ? "ツリー「" + name + "」はほかの端末で更新されたため、削除しませんでした。一覧を更新しました。"
      : "ツリーの削除に失敗しました。" + ghErrorText(err) + "。");
    if (ghConflict(err)) ghLoadTreeList();
  });
}

/* ---- rename a saved tree ----
   The name rules are the save flow's: the display name is
   kept as typed and the storage key / file base name is
   ghSafeName(name). A rename never overwrites another tree:
   a name already used at the same destination is refused
   (the same name at the other destination stays a different
   tree, as in the unified list). savedAt is kept, so the
   list order does not move. On GitHub the new file is
   created first and the old one deleted only after that
   succeeds, so a failure midway never loses the tree; if
   only the delete fails, both files remain and the status
   says so. */
var renameTarget = null;
function openRenameModal(t) {
  renameTarget = t;
  var nameEl = document.getElementById("rename-name");
  if (nameEl) nameEl.value = t.name;
  var st = document.getElementById("rename-status");
  if (st) st.textContent = "";
  var go = document.getElementById("rename-go");
  if (go) go.disabled = false;
  showModal("rename-modal");
  if (nameEl) { nameEl.focus(); nameEl.select(); }
}
function renameStatus(msg) {
  var st = document.getElementById("rename-status");
  if (st) st.textContent = msg;
}
function requestRenameTree() {
  var t = renameTarget;
  if (!t) return;
  var nameEl = document.getElementById("rename-name");
  var name = nameEl ? nameEl.value.trim() : "";
  if (!name) { renameStatus("名前を入力してください。"); return; }
  var safe = ghSafeName(name);
  if (t.src === "local") {
    localTrees = rereadNamed(LOCAL_TREES_KEY, localTrees);
    if (safe !== t.key && localTrees[safe]) {
      renameStatus("同じ名前のツリーがすでに保存されています。別の名前を入力してください。");
      return;
    }
    var payload = localTrees[t.key];
    if (!payload || typeof payload !== "object") {
      hideModal("rename-modal");
      depotStatus("ツリーが見つかりませんでした。");
      renderDepotList();
      return;
    }
    if (name === t.name && safe === t.key) { hideModal("rename-modal"); return; }
    var copy = JSON.parse(JSON.stringify(payload));
    copy.name = name;
    if (safe !== t.key) delete localTrees[t.key];
    localTrees[safe] = copy;
    if (!persistLocalTrees()) {
      if (safe !== t.key) delete localTrees[safe];
      localTrees[t.key] = payload;
      renameStatus("名前の変更に失敗しました。端末の保存容量を確認してください。");
      return;
    }
    hideModal("rename-modal");
    depotStatus("ツリー「" + t.name + "」の名前を「" + name + "」に変更しました。");
    renderDepotList();
    return;
  }
  if (!ghConfigured()) {
    renameStatus("GitHubは未接続です。接続情報を入力してください。");
    return;
  }
  var oldFile = t.key;
  var newFile = safe + ".json";
  if (name === t.name && newFile === oldFile) { hideModal("rename-modal"); return; }
  var go = document.getElementById("rename-go");
  if (go) go.disabled = true;
  renameStatus("名前を変更しています…");
  var putRes = null;
  ghGet("trees/" + oldFile).then(function (cur) {
    if (!cur || !cur.content) { var e = new Error("gh"); e.code = "notfound"; throw e; }
    var data = JSON.parse(ghB64Decode(cur.content));
    if (!data || typeof data !== "object") { var e2 = new Error("gh"); e2.code = "badformat"; throw e2; }
    data.name = name;
    if (newFile === oldFile) {
      return ghPut("trees/" + oldFile, data, cur.sha);
    }
    return ghGet("trees/" + newFile).then(function (exists) {
      if (exists) { var e3 = new Error("gh"); e3.code = "duplicate"; throw e3; }
      return ghPut("trees/" + newFile, data, null);
    }).then(function (res) {
      putRes = res;
      return ghDelete("trees/" + oldFile, cur.sha).then(function () { return res; }, function () {
        var e4 = new Error("gh"); e4.code = "deletefailed"; throw e4;
      });
    });
  }).then(function (res) {
    if (res && res.content && res.content.sha) ghTreeSha[newFile] = res.content.sha;
    if (newFile !== oldFile) delete ghTreeSha[oldFile];
    ghNoteTreeOp({ kind: "rename", oldFile: oldFile, newFile: newFile, name: name });
    hideModal("rename-modal");
    depotStatus("ツリー「" + t.name + "」の名前を「" + name + "」に変更しました。");
    renderDepotList();
    ghLoadTreeList();
  }).catch(function (err) {
    if (go) go.disabled = false;
    if (err && err.code === "duplicate") {
      renameStatus("同じ名前のツリーがすでに保存されています。別の名前を入力してください。");
    } else if (err && err.code === "notfound") {
      renameStatus("ツリーが見つかりませんでした。一覧を更新してください。");
    } else if (err && err.code === "deletefailed") {
      if (putRes && putRes.content && putRes.content.sha) ghTreeSha[newFile] = putRes.content.sha;
      ghNoteTreeOp({ kind: "save", entry: { file: newFile, name: name,
        savedAt: t.savedAt || "", target: t.target, rate: t.rate,
        targets: t.targets, mode: t.mode, ocCap: t.ocCap } });
      hideModal("rename-modal");
      depotStatus("新しい名前「" + name + "」で保存しましたが、旧ファイルの削除に失敗しました。旧ツリーも残っています。");
      renderDepotList();
      ghLoadTreeList();
    } else {
      renameStatus("名前の変更に失敗しました。" + ghErrorText(err) + "。");
    }
  });
}

/* ---- the save flow (entry point: the layout tab's button) ---- */
var saveDest = "local";
var saveDefaultName = "";
var saveAttempt = 0;
function saveStamp() {
  var d = new Date();
  function p2(n) { return (n < 10 ? "0" : "") + n; }
  return String(d.getFullYear()).slice(2) + p2(d.getMonth() + 1) + p2(d.getDate())
    + "_" + p2(d.getHours()) + p2(d.getMinutes()) + p2(d.getSeconds());
}
function defaultTreeName() {
  if (!layoutSnapshot) return "";
  var it = ITEMS[layoutSnapshot.target];
  var list = normTargets(layoutSnapshot.targets);
  var name = (it ? it.ja : layoutSnapshot.target)
    + (list && list.length > 1 ? " ほか" + (list.length - 1) + "件" : "")
    /* a node-limit plan has no rate of its own */
    + (layoutSnapshot.mode === "limit" ? " ノード限界" : " 毎分" + fmt(layoutSnapshot.rate) + (it && it.fluid ? "m³" : "個"));
  return freeSaveName(name, localTrees, ghTreeIndex);
}
/* the name itself, or numbered past the ones already saved here
   or on GitHub */
function freeSaveName(base, local, index) {
  var taken = {};
  Object.keys(local || {}).forEach(function (key) { taken[key] = true; });
  (index || []).forEach(function (f) { taken[f.file.replace(/\.json$/i, "")] = true; });
  for (var n = 2, name = base; taken[ghSafeName(name)]; n++) name = base + "（" + n + "）";
  return name;
}
function setSaveDest(dest) {
  saveDest = dest;
  var l = document.getElementById("dest-local");
  var g = document.getElementById("dest-gh");
  if (l) l.setAttribute("aria-pressed", dest === "local" ? "true" : "false");
  if (g) g.setAttribute("aria-pressed", dest === "github" ? "true" : "false");
}
function openSaveModal() {
  if (!layoutSnapshot) return;
  saveDefaultName = defaultTreeName();
  saveAttempt++;
  var nameEl = document.getElementById("save-name");
  if (nameEl) {
    nameEl.placeholder = saveDefaultName;
    nameEl.value = "";
  }
  var configured = ghConfigured();
  if (!configured) saveDest = "local";
  setSaveDest(saveDest);
  /* one place to save to is no choice to make */
  document.getElementById("save-dest").hidden = !configured;
  var st = document.getElementById("save-status");
  if (st) st.textContent = "";
  var go = document.getElementById("save-go");
  if (go) go.disabled = false;
  showModal("save-modal");
}
function requestSaveTree() {
  var nameEl = document.getElementById("save-name");
  var name = nameEl ? nameEl.value.trim() : "";
  if (!name) name = saveDefaultName;
  var safe = ghSafeName(name);
  var file = safe + ".json";
  var path = "trees/" + file;
  if (saveDest === "local") {
    localTrees = rereadNamed(LOCAL_TREES_KEY, localTrees);
    showSaveConfirm("local", name, path, !!localTrees[safe], null);
    return;
  }
  if (!ghConfigured()) return;
  var go = document.getElementById("save-go");
  var st = document.getElementById("save-status");
  if (go) go.disabled = true;
  if (st) st.textContent = "同名のツリーがあるか確認しています…";
  var modal = document.getElementById("save-modal");
  var attempt = ++saveAttempt;
  ghGet(path).then(function (cur) {
    if (attempt !== saveAttempt || modal.hidden) return; /* cancelled meanwhile */
    if (go) go.disabled = false;
    if (st) st.textContent = "";
    if (cur && cur.sha) ghTreeSha[file] = cur.sha;
    showSaveConfirm("github", name, path, !!cur, cur ? cur.sha : null);
  }).catch(function (err) {
    if (attempt !== saveAttempt) return;
    if (go) go.disabled = false;
    if (st) st.textContent = "まだ保存していません。" + ghErrorText(err) + "。";
  });
}
function showSaveConfirm(dest, name, path, exists, sha, changed) {
  hideModal("save-modal");
  /* a new name replaces nothing, so there is nothing to ask */
  if (!exists && !changed) { doSaveTree(dest, name, path, sha); return; }
  askOverwrite(name, changed, localTrees, ghTreeIndex, function (as) {
    if (as === name) doSaveTree(dest, name, path, sha);
    else doSaveTree(dest, as, "trees/" + ghSafeName(as) + ".json", null);
  });
}
/* a saved name again: go(name) replaces it, go(another name)
   keeps both */
function askOverwrite(name, changed, local, index, go) {
  var other = freeSaveName(name.replace(/（\d+）$/, ""), local,
    (index || []).concat({ file: ghSafeName(name) + ".json" }));
  showConfirm({
    title: "「" + name + "」は保存済みです",
    bodyHtml: changed ? "たった今、ほかの端末がこの名前で保存しました。上書きすると、その内容は消えます。" : "上書きすると、前に保存した内容は消えます。",
    yesLabel: "上書き保存",
    noLabel: "「" + other + "」で保存",
    onYes: function () { go(name); },
    onNo: function () { go(other); }
  });
}
function doSaveTree(dest, name, path, sha) {
  var payload = treePayload(name), saving = layoutSnapshot;
  var file = path.split("/").pop();
  if (dest === "local") {
    var localKey = ghSafeName(name);
    localTrees = rereadNamed(LOCAL_TREES_KEY, localTrees);
    var prevLocal = localTrees[localKey];
    localTrees[localKey] = payload;
    if (!persistLocalTrees()) {
      if (prevLocal === undefined) delete localTrees[localKey];
      else localTrees[localKey] = prevLocal;
      renderDepotList();
      showConfirm({
        title: "保存できませんでした",
        bodyHtml: "この端末への保存に失敗しました。保存容量を確認してください。",
        yesLabel: "閉じる", cancelLabel: null
      });
      return;
    }
    layoutKept = saving;
    renderDepotList();
    showToast("ツリー「" + name + "」をこの端末に保存しました。");
    return;
  }
  ghPutNamed(path, payload, sha).then(function (res) {
    if (res && res.content && res.content.sha) ghTreeSha[file] = res.content.sha;
    layoutKept = saving;
    ghNoteTreeOp({ kind: "save", entry: { file: file, name: name,
      savedAt: payload.savedAt || "", target: payload.target,
      rate: payload.rate, targets: payload.targets,
      mode: payload.mode, ocCap: payload.ocCap } });
    renderDepotList();
    ghLoadTreeList();
    showToast("ツリー「" + name + "」をGitHubに保存しました。");
  }).catch(function (err) {
    if (err && err.code === "changed") { showSaveConfirm("github", name, path, true, err.sha, true); return; }
    showConfirm({ title: "保存できませんでした", bodyHtml: "ツリーの保存に失敗しました。" + esc(ghErrorText(err)) + "。", yesLabel: "閉じる", cancelLabel: null });
  });
}
(function initDepot() {
  document.getElementById("depot-plans-open").addEventListener("click", function () {
    balState.tool = "floor";
    switchTab("tools");
    renderTools();
    renderFloor();
    floorWinCtrl.setMinimized(false);
    document.getElementById("fp-save-list").scrollIntoView({ block: "center" });
  });
  var saveBtn = document.getElementById("btn-save-tree");
  if (saveBtn) saveBtn.addEventListener("click", function () { openSaveModal(); });
  document.getElementById("btn-floor-bar").addEventListener("click", openFloorWithPlan);
  syncSaveBar();
  var dl = document.getElementById("dest-local");
  if (dl) dl.addEventListener("click", function () { setSaveDest("local"); });
  var dg = document.getElementById("dest-gh");
  if (dg) dg.addEventListener("click", function () { if (ghConfigured()) setSaveDest("github"); });
  var cancelBtn = document.getElementById("save-cancel");
  if (cancelBtn) cancelBtn.addEventListener("click", function () { hideModal("save-modal"); });
  var goBtn = document.getElementById("save-go");
  if (goBtn) goBtn.addEventListener("click", requestSaveTree);
  var saveNameEl = document.getElementById("save-name");
  if (saveNameEl) saveNameEl.addEventListener("keydown", function (e) {
    /* the dialog closes and focus goes back to the button that
       opened it, which this same Enter must not press */
    if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); if (!goBtn.disabled) requestSaveTree(); }
  });
  var renameCancelBtn = document.getElementById("rename-cancel");
  if (renameCancelBtn) renameCancelBtn.addEventListener("click", function () { hideModal("rename-modal"); });
  var renameGoBtn = document.getElementById("rename-go");
  if (renameGoBtn) renameGoBtn.addEventListener("click", requestRenameTree);
  var renameNameEl = document.getElementById("rename-name");
  if (renameNameEl) renameNameEl.addEventListener("keydown", function (e) {
    if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); if (!renameGoBtn.disabled) requestRenameTree(); }
  });
  var cy = document.getElementById("confirm-yes");
  if (cy) cy.addEventListener("click", function () { closeConfirm("yes"); });
  var cn = document.getElementById("confirm-no");
  if (cn) cn.addEventListener("click", function () { closeConfirm("no"); });
  var cc = document.getElementById("confirm-cancel");
  if (cc) cc.addEventListener("click", function () { closeConfirm("cancel"); });
  var refreshBtn = document.getElementById("depot-refresh");
  if (refreshBtn) refreshBtn.addEventListener("click", function () {
    renderDepotList();
    if (ghConfigured()) ghLoadTreeList();
  });
  renderDepotList();
})();

/* the stored token is never put back into the page: the field
   stays empty and an empty field keeps the stored one */
function ghFillConfigForm() {
  var repoEl = document.getElementById("gh-repo");
  var tokenEl = document.getElementById("gh-token");
  var keepEl = document.getElementById("gh-keep-token");
  var offBtn = document.getElementById("gh-disconnect");
  if (repoEl) repoEl.value = ghConfig.repo;
  if (tokenEl) {
    tokenEl.value = "";
    tokenEl.placeholder = ghConfig.token ? "設定済み（変更するときだけ入力）" : "Contents権限のfine-grainedトークン";
  }
  if (keepEl) keepEl.checked = ghConfig.keepToken;
  if (offBtn) offBtn.hidden = !ghConfig.repo && !ghConfig.token;
}
(function initGithub() {
  var repoEl = document.getElementById("gh-repo");
  var tokenEl = document.getElementById("gh-token");
  var keepEl = document.getElementById("gh-keep-token");
  /* what the form asks for; a pasted repository URL is accepted.
     null (with a message) when it is incomplete */
  function formConfig() {
    var repo = (repoEl ? repoEl.value : "").trim()
      .replace(/^https?:\/\/github\.com\//i, "").replace(/\/+$/, "").replace(/\.git$/i, "");
    var token = (tokenEl ? tokenEl.value : "").trim() || ghConfig.token;
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || !/^[\x21-\x7e]+$/.test(token)) {
      ghStatus("リポジトリ（owner/repo）とトークンを入力してください。");
      return null;
    }
    return { repo: repo, token: token, keepToken: !keepEl || keepEl.checked };
  }
  ghFillConfigForm();
  var saveBtn = document.getElementById("gh-save-config");
  if (saveBtn) saveBtn.addEventListener("click", function () {
    var next = formConfig();
    if (!next) return;
    if (next.repo.toLowerCase() !== ghConfig.repo.toLowerCase()) ghResetSyncState();
    ghConfig = next;
    ghPersist();
    ghFillConfigForm();
    renderFpSaveList();
    ghStatus("接続情報を保存しました。");
    ghStartupSync();
  });
  /* checks the entered values only: nothing is stored or sent
     until they are saved */
  var testBtn = document.getElementById("gh-test");
  if (testBtn) testBtn.addEventListener("click", function () {
    var c = formConfig();
    if (!c) return;
    ghStatus("接続を確認しています…");
    var opts = function () { return { headers: ghHeaders(null, c.token), cache: "no-store" }; };
    ghFetch(ghRepoUrl(c.repo), opts()).then(function (repo) {
      if (!repo) { var err = new Error("gh"); err.status = 404; throw err; }
      /* an empty repository answers 404 here, which is fine */
      return ghFetch(ghRepoUrl(c.repo) + "/contents/", opts()).then(function () {
        ghStatus("接続できました：" + c.repo + "。書き込みの権限は、最初の保存で確認します。"
          + (repo.private === false ? "このリポジトリは公開されているため、保存した内容は誰でも見られます。" : ""));
      });
    }).catch(function (err) { ghStatus("接続できませんでした。" + ghErrorText(err) + "。"); });
  });
  var offBtn = document.getElementById("gh-disconnect");
  if (offBtn) offBtn.addEventListener("click", function () {
    showConfirm({
      title: "接続の解除",
      bodyHtml: "トークンと接続情報をこの端末から消します。<br>GitHubとこの端末に保存したデータは残ります。",
      yesLabel: "解除する",
      onYes: function () {
        ghResetSyncState();
        ghConfig = { repo: "", token: "", keepToken: true };
        ghPersist();
        ghFillConfigForm();
        ghLoadTreeList();
        ghLoadFloorList();
        ghStatus("接続を解除しました。");
      }
    });
  });
  if (ghConfigured()) ghStatus("GitHub接続は設定済みです。");
  else if (ghConfig.repo) ghStatus("同期を再開するには、トークンを入力してください。");
})();
