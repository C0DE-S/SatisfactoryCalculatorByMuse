/* ---------- undo / redo (Ctrl+Z / Ctrl+Y) ----------
   Every edit funnels through saveState(), so the history
   watches there instead of at each control: a snapshot of
   the calculation conditions (targets / mode / tier /
   depth / node spec / acquired alternates / MAM research /
   folds / tools settings — not the current tab or tool, search
   text, generated layout or depot) is taken on each save
   and committed as one step once edits pause for 600ms,
   so typing a rate or tapping a stepper repeatedly is one
   undo step, not one per keystroke. At most 50 steps are
   kept, in memory only; the saved format is unchanged.
   While a text field has focus the browser's own undo
   wins; the confirmed value joins the history through
   saveState as usual. Restores that are not user edits
   (the layout regeneration swap, a remote settings pull)
   run under settingsSyncGuard and only re-baseline. */
var HISTORY_MAX = 50, HISTORY_PAUSE_MS = 600;
var historyUndoStack = [], historyRedoStack = [];
var historyCommitted = null, historyPending = null;
var historyTimer = null, historyApplying = false;
function historySnapshot() {
  var spec = normNodeSpec(nodeSpec), sorted = {};
  Object.keys(spec).sort().forEach(function (id) { sorted[id] = spec[id]; });
  return JSON.stringify({
    targets: targetsPayload(), active: activeTargetIdx,
    mode: state.mode, ocCap: state.ocCap, tier: state.tier,
    useTierAlt: state.useTierAlt,
    useUnacquiredAlt: state.useUnacquiredAlt,
    useUnresearchedAlt: state.useUnresearchedAlt,
    nodeMaximize: state.nodeMaximize, recipeMix: state.recipeMix,
    depth: searchDepth, nodeSpec: sorted,
    alt: Object.keys(altAcquired).filter(function (id) { return altAcquired[id]; }).sort(),
    research: Object.keys(researchDone).filter(function (id) { return researchDone[id]; }).sort(),
    folds: { picker: foldOpen.picker, process: foldOpen.process,
      processTouched: processFoldTouched },
    progressView: progressView, layoutSwapped: layoutSwapped,
    tools: { inCount: balState.inCount,
      inputs: balState.inputs.slice(), out: balState.out,
      powRows: balState.powRows.slice(), powItems: balState.powItems.slice(), powMk: balState.powMk, powAuto: balState.powAuto,
      genMw: balState.genMw, genAuto: balState.genAuto, genClock: balState.genClock,
      geysers: Object.assign({}, balState.geysers),
      floor: JSON.parse(JSON.stringify(balState.floor)) }
  });
}
/* the floor plan's own steps. Its buttons stand by the floor
   plan, so they take back only what was done there: a target
   changed on another tab in between stays as it is. The floor is
   the last thing in a snapshot, so its text is compared as it
   stands, without reading fifty plans */
function historyFloorText(snap) { return snap.slice(snap.indexOf('"floor":')); }
function historyFloorStep() {
  var now = historyFloorText(historyCommitted || ""), i = historyUndoStack.length - 1;
  while (i >= 0 && historyFloorText(historyUndoStack[i]) === now) i--;
  return i;
}
function historyFloorUndo() {
  historyCommitPending();
  var at = historyFloorStep();
  if (at < 0) return false;
  var floor = historyFloorText(historyUndoStack[at]);
  /* the steps since then keep their other changes, on the floor
     that is coming back */
  var states = historyUndoStack.slice(at + 1).concat(historyCommitted).map(function (s) {
    return s.slice(0, s.indexOf('"floor":')) + floor;
  });
  if (states[0] !== historyUndoStack[at]) states.unshift(historyUndoStack[at]);
  historyRedoStack.push(historyCommitted);
  historyCommitted = states.pop();
  historyUndoStack = historyUndoStack.slice(0, at).concat(states);
  return historyApply(historyCommitted);
}
function historyFloorCanRedo() {
  var next = historyRedoStack[historyRedoStack.length - 1];
  return !!next && historyFloorText(next) !== historyFloorText(historyCommitted);
}
/* the buttons say whether there is a step to take */
function historySyncButtons() {
  var changed = historyPending !== null && historyPending !== historyCommitted;
  var floorChanged = changed && historyFloorText(historyPending) !== historyFloorText(historyCommitted);
  var undo = document.getElementById("fp-undo"), redo = document.getElementById("fp-redo");
  if (undo) undo.disabled = !floorChanged && historyFloorStep() < 0;
  if (redo) redo.disabled = changed || !historyFloorCanRedo();
}
function historyCommitPending() {
  if (historyTimer) { clearTimeout(historyTimer); historyTimer = null; }
  if (historyPending === null || historyPending === historyCommitted) {
    historyPending = null;
    return;
  }
  historyUndoStack.push(historyCommitted);
  while (historyUndoStack.length > HISTORY_MAX) historyUndoStack.shift();
  historyRedoStack = [];
  historyCommitted = historyPending;
  historyPending = null;
}
function noteHistory() {
  if (historyApplying) return;
  historyTake();
  historySyncButtons();
}
function historyTake() {
  var snap = historySnapshot();
  if (historyCommitted === null || settingsSyncGuard) {
    /* first sight, or a restore that is not a user edit:
       take the current conditions as the baseline */
    historyCommitted = snap;
    historyPending = null;
    historyRedoStack = [];
    if (historyTimer) { clearTimeout(historyTimer); historyTimer = null; }
    return;
  }
  if (snap === historyCommitted) {
    historyPending = null;
    if (historyTimer) { clearTimeout(historyTimer); historyTimer = null; }
    return;
  }
  historyPending = snap;
  if (historyTimer) clearTimeout(historyTimer);
  historyTimer = setTimeout(historyCommitPending, HISTORY_PAUSE_MS);
}
function historyApply(snap) {
  var s;
  try { s = JSON.parse(snap); } catch (e) { return false; }
  if (!s || typeof s !== "object") return false;
  var altBefore = Object.keys(altAcquired)
    .filter(function (id) { return altAcquired[id]; }).sort().join(",");
  var researchBefore = Object.keys(researchDone).sort().join(",");
  historyApplying = true;
  var list = normTargets(s.targets, true);
  if (list) state.targets = list;
  activeTargetIdx = Math.min(Math.max(0, Math.floor(s.active) || 0),
    targetList().length - 1);
  pendingAddTarget = false;
  syncTargetMirror();
  if (s.mode === "limit" || s.mode === "target") state.mode = s.mode;
  if ([1, 1.5, 2, 2.5].indexOf(s.ocCap) !== -1) state.ocCap = s.ocCap;
  if (typeof s.tier === "number" && isFinite(s.tier))
    state.tier = Math.min(9, Math.max(1, Math.floor(s.tier)));
  ["useTierAlt", "useUnacquiredAlt", "useUnresearchedAlt", "nodeMaximize", "recipeMix"].forEach(function (k) {
    if (typeof s[k] === "boolean") state[k] = s[k];
  });
  if (typeof s.depth === "string"
      && DEPTH_LEVELS.some(function (d) { return d.id === s.depth; }))
    searchDepth = s.depth;
  nodeSpec = normNodeSpec(s.nodeSpec);
  altAcquired = {};
  if (Array.isArray(s.alt)) s.alt.forEach(function (id) {
    if (ALT_IDS[id]) altAcquired[id] = true;
  });
  researchDone = {};
  if (Array.isArray(s.research)) s.research.forEach(function (id) {
    if (MAM_IDS[id]) researchDone[id] = true;
  });
  if (s.folds && typeof s.folds === "object") {
    foldOpen.picker = s.folds.picker !== false;
    foldOpen.process = s.folds.process === true;
    processFoldTouched = s.folds.processTouched === true;
  }
  progressView = s.progressView === "mam" ? "mam" : "alt";
  layoutSwapped = s.layoutSwapped === true;
  balState = balNormalize(Object.assign({}, s.tools, { tool: balState.tool }));
  /* the selection holds item positions, which the restored
     floor no longer shares */
  fpClearSel(); fpPasteGroup = null; fpNotice = "";
  /* refresh every surface the snapshot touches, the same
     way the controls themselves do; hidden tabs only mark
     dirty and re-render on entry */
  renderTargetRows();
  syncPickerPressed();
  syncModeUI();
  syncTierUI();
  syncPickerFold();
  renderProgressView();
  altDirty = true;
  mamDirty = true;
  if (currentTab === "alt") {
    if (progressView === "mam") renderMam(); else renderAlt();
  }
  toolsDirty = true;
  if (currentTab === "tools") renderToolsAll();
  syncSwapBar();
  var altAfter = Object.keys(altAcquired)
    .filter(function (id) { return altAcquired[id]; }).sort().join(",");
  if (altAfter !== altBefore) markAltChanged();
  if (Object.keys(researchDone).sort().join(",") !== researchBefore) markResearchChanged();
  saveState();
  render();
  syncLayoutStale();
  historyApplying = false;
  historySyncButtons();
  return true;
}
function historyUndo() {
  historyCommitPending();
  if (!historyUndoStack.length) return false;
  historyRedoStack.push(historyCommitted);
  historyCommitted = historyUndoStack.pop();
  return historyApply(historyCommitted);
}
function historyRedo() {
  historyCommitPending();
  if (!historyRedoStack.length) return false;
  historyUndoStack.push(historyCommitted);
  historyCommitted = historyRedoStack.pop();
  return historyApply(historyCommitted);
}
document.addEventListener("keydown", function (e) {
  if (e.altKey || !(e.ctrlKey || e.metaKey)) return;
  var key = (e.key || "").toLowerCase();
  var undo = key === "z" && !e.shiftKey;
  var redo = (key === "z" && e.shiftKey) || key === "y";
  if ((!undo && !redo) || openModal()) return;
  /* inside a text field the browser's own undo/redo wins;
     the confirmed value reaches the history via saveState */
  var t = e.target;
  if (t && (t.isContentEditable
      || (t.tagName === "TEXTAREA")
      || (t.tagName === "INPUT"
          && ["text", "search", "number", "password", "email",
              "url", "tel"].indexOf((t.type || "text").toLowerCase()) !== -1)))
    return;
  e.preventDefault();
  historyStep(undo, currentTab === "tools" && balState.tool === "floor");
});
/* undo / redo by key or button, saying what changed: it can
   be on a tab that is not showing. On the floor plan only its
   own steps are taken */
function historyStep(undo, floorOnly) {
  historyCommitPending();
  var before = JSON.parse(historyCommitted || "{}");
  if (!(undo ? (floorOnly ? historyFloorUndo() : historyUndo())
    : (!floorOnly || historyFloorCanRedo()) && historyRedo())) {
    showToast(undo ? "これ以上は戻せません。" : "やり直せる操作はありません。");
    return;
  }
  showToast((undo ? "元に戻しました：" : "やり直しました：") + historyDiffText(before, JSON.parse(historyCommitted)));
}
function historyDiffText(a, b) {
  var names = [];
  function differs(x, y, keys) {
    return keys.some(function (k) { return JSON.stringify((x || {})[k]) !== JSON.stringify((y || {})[k]); });
  }
  if (differs(a, b, ["alt", "research"])) names.push("進捗");
  if (differs(a.tools, b.tools, ["inCount", "inputs", "out"])) names.push("バランサー");
  if (differs(a.tools, b.tools, ["powRows", "powMk", "powAuto"])) names.push("配電マップ");
  if (differs(a.tools, b.tools, ["genMw", "genAuto", "genClock", "geysers"])) names.push("発電計算");
  if (differs(a.tools, b.tools, ["floor"])) names.push("配置レイアウト");
  if (differs(a, b, ["targets", "mode", "ocCap", "tier", "useTierAlt", "useUnacquiredAlt",
    "useUnresearchedAlt", "nodeMaximize", "recipeMix", "depth", "nodeSpec"])) names.push("計算の条件");
  return names.join("、") || "表示の設定";
}
