var layoutSnapshot = null; /* { target, rate, … } the layout was generated for */
/* the transport condition a restore regenerates under: the tier
   and 「未解放ティアを含める」 the layout was generated with, pinned
   around generateLayout (like layoutOvrPin) so the same belt /
   pipe caps — and so the same line splitting — come back even
   when the current settings have moved on. Snapshots written
   before the condition was recorded have no tier field and read
   as uncapped, the behaviour they were generated under. */
var layoutTransportPin = null;
var layoutNodeEditedPin = null;
var layoutUsesOc = false; /* the generated plan runs a machine over 100% */
function transportCondFrom(snap) {
  if (!snap || typeof snap.tier !== "number" || !isFinite(snap.tier)) return { tier: 9, useTierAlt: true };
  return { tier: Math.min(9, Math.max(0, Math.floor(snap.tier))), useTierAlt: snap.useTierAlt === true };
}
var currentTab = "calc";
var savedTab = "calc";
/* the wide layout tab's column order: false is the side
   column (plan / index / notes) on the left and the diagram
   on the right, true swaps them. A display preference of
   this device only, kept in the browser save below like the
   current tab; it is not part of the synced conditions */
var layoutSwapped = false;
var savedToolsRaw = null; /* the tools tab's saved settings, normalized below once its helpers exist */
/* saves from before the generator / fuel settings were removed
   carry gen / fuel / fuelRecipe / coalSupply / biomassSrcs /
   powerOn fields; they are ignored on load, here and in the
   layout snapshot / depot trees below */
/* node-limit is the default calculation mode (first chip in
   the conditions panel); a saved mode always wins over it.
   flowUnit is the fixed FLOW_UNIT, kept in the state (and
   in saves / snapshots / synced settings) only so those
   formats keep their shape; a saved 0.1 / 0.25 from when
   the unit was selectable is ignored on load */
var state = { target: "reinforced_iron_plate", rate: 5, rateText: null,
  targets: [{ id: "reinforced_iron_plate", rate: 5, rateText: null }],
  mode: "limit", ocCap: 1, flowUnit: FLOW_UNIT, useUnacquiredAlt: false, tier: 1, useTierAlt: false, useUnresearchedAlt: false, nodeMaximize: false, recipeMix: true };
var activeTargetIdx = 0;
var pendingAddTarget = false;
/* while true, saveState does not treat the current conditions
   as a user change for the repository sync below: the layout
   restore temporarily swaps the snapshot's conditions in, and
   applying the repository's settings is not a local change */
var settingsSyncGuard = false;
var altAcquired = {};
var researchDone = {}; /* MAM research node id -> true */
var progressView = "alt"; /* the progress tab's inner view: "alt" or "mam" */
/* foldable sections (picker tier groups / process list):
   open unless the save says closed, so old saves read as
   before. The picker fold covers only the tier groups under
   the search box; the target rows and the search box itself
   always stay visible */
var foldOpen = { picker: true, process: false, build: false };
/* the process list defaults closed; only an explicit toggle
   (recorded as folds.processTouched) restores an open state,
   so saves from before this default read as closed */
var processFoldTouched = false;
var altSearch = "";
/* hidden tabs render on first entry, not at startup: the
   progress tab alone is ~2800 elements. A render asked for
   while its tab is hidden only marks it dirty */
var altDirty = true, mamDirty = true, toolsDirty = true;
var altFilter = "all";
try {
  var saved = readStored(SAVE_KEY);
  if (saved) {
    if (isTargetId(saved.target)) state.target = saved.target;
    if (typeof saved.rate === "number" && isFinite(saved.rate) && saved.rate >= 0) {
      state.rate = clampRateValue(saved.rate, true);
      state.rateText = state.rate === saved.rate
        ? validRateText(saved.rateText, saved.rate) : null;
    }
    state.targets = normTargets(saved.targets, true)
      || [{ id: state.target, rate: state.rate, rateText: state.rateText }];
    syncTargetMirror();
    if (saved.mode === "target" || saved.mode === "limit") state.mode = saved.mode;
    if ([1, 1.5, 2, 2.5].indexOf(saved.ocCap) !== -1) state.ocCap = saved.ocCap;
    if (typeof saved.useUnacquiredAlt === "boolean") state.useUnacquiredAlt = saved.useUnacquiredAlt;
    if (typeof saved.tier === "number" && isFinite(saved.tier)) state.tier = Math.min(9, Math.max(1, Math.floor(saved.tier)));
    if (typeof saved.useTierAlt === "boolean") state.useTierAlt = saved.useTierAlt;
    if (typeof saved.useUnresearchedAlt === "boolean") state.useUnresearchedAlt = saved.useUnresearchedAlt;
    if (typeof saved.nodeMaximize === "boolean") state.nodeMaximize = saved.nodeMaximize;
    if (typeof saved.recipeMix === "boolean") state.recipeMix = saved.recipeMix;
    if (saved.progressView === "mam") progressView = "mam";
    if (saved.folds && typeof saved.folds === "object") {
      /* v1.9.0 saved the whole-panel fold as folds.target;
         it now reads as the tier-groups fold */
      if (saved.folds.picker === false
          || (saved.folds.picker === undefined
              && saved.folds.target === false))
        foldOpen.picker = false;
      if (saved.folds.processTouched === true) {
        processFoldTouched = true;
        foldOpen.process = saved.folds.process === true;
      }
    }
    if (Array.isArray(saved.research)) saved.research.forEach(function (id) { if (MAM_IDS[id]) researchDone[id] = true; });
    /* edited node counts; saves from before they existed have
       none and every resource reads as automatic */
    nodeSpec = normNodeSpec(saved.nodeSpec);
    sampleNode = saved.sampleNode === true;
    if (saved.layout && isTargetId(saved.layout.target)
        && typeof saved.layout.rate === "number" && isFinite(saved.layout.rate)
        && (saved.layout.rate > 0 || saved.layout.mode === "limit")) {
      layoutSnapshot = { target: saved.layout.target, rate: clampRateValue(saved.layout.rate), rateText: validRateText(saved.layout.rateText, saved.layout.rate),
        targets: normTargets(saved.layout.targets) || undefined,
        /* snapshots from before the mode / clock cap were
           recorded read as target mode at 100% */
        mode: saved.layout.mode === "limit" ? "limit" : "target",
        /* generated under the target-rate cap; absent in
           older snapshots, which restore at the rate they
           were generated at (layoutLegacyTargetPin) */
        targetCap: saved.layout.targetCap === true ? true : undefined,
        byproducts: saved.layout.byproducts === true ? true : undefined,
        allocation: validAllocation(saved.layout.allocation),
        allocWeights: validAllocWeights(saved.layout.allocWeights),
        spare: saved.layout.spare === true ? true : undefined,
        ocCap: [1, 1.5, 2, 2.5].indexOf(saved.layout.ocCap) !== -1 ? saved.layout.ocCap : 1,
        flowUnit: FLOW_UNIT,
        useUnresearchedAlt: saved.layout.useUnresearchedAlt === true,
        nodeMaximize: saved.layout.nodeMaximize === true,
        recipeMix: typeof saved.layout.recipeMix === "boolean" ? saved.layout.recipeMix : undefined,
        nodeSpecEdited: saved.layout.nodeSpecEdited ? normNodeSpec(saved.layout.nodeSpecEdited) : null,
        useUnacquiredAlt: saved.layout.useUnacquiredAlt === true,
        /* the generation tier / include toggle the belt and pipe
           caps were set by; saves from before they were recorded
           have neither and restore uncapped (transportCondFrom) */
        tier: (typeof saved.layout.tier === "number" && isFinite(saved.layout.tier)) ? saved.layout.tier : null,
        useTierAlt: saved.layout.useTierAlt === true,
        /* the node counts the layout was generated with; saves
           from before they were recorded have none and restore
           as automatic (null keeps that distinction) */
        nodeSpec: saved.layout.nodeSpec ? normNodeSpec(saved.layout.nodeSpec) : null,
        /* layouts generated under the 0.0001% clock grid
           carry a clockGrid marker naming their grouping
           and clock rule (4 bundle, 5 plate, 6 manifold,
           7 plate exact, 8 to 11 plate with a tolerance)
           and the clock cap they built at; older ones have
           no marker and restore under the legacy 1/16-flow
           rule */
        clockGrid: validClockMarker(saved.layout.clockGrid),
        clockCap: [1, 1.5, 2, 2.5].indexOf(saved.layout.clockCap) !== -1
          ? saved.layout.clockCap : undefined,
        altMap: (saved.layout.altMap && typeof saved.layout.altMap === "object") ? saved.layout.altMap : null };
    }
    if (saved.tab === "layout" || saved.tab === "calc" || saved.tab === "alt" || saved.tab === "depot" || saved.tab === "tools") savedTab = saved.tab;
    if (saved.layoutSwapped === true) layoutSwapped = true;
    if (Array.isArray(saved.alt)) saved.alt.forEach(function (id) { if (ALT_IDS[id]) altAcquired[id] = true; });
    if (saved.tools && typeof saved.tools === "object") savedToolsRaw = saved.tools;
  } else {
    /* the very first visit: something the first tier can build,
       from one node, so that there is a result to look at and
       change instead of 「生産不可」 */
    state.target = "iron_plate"; state.rate = ITEMS.iron_plate.recipe.out;
    state.targets = [{ id: state.target, rate: state.rate, rateText: null }];
    sampleNode = true;
    nodeSpec.iron_ore = { pure: 0, normal: 1, impure: 0, flow: nodeRates("iron_ore", { tier: state.tier, useTierAlt: false }).normal };
  }
} catch (e) { /* storage unavailable: run without persistence */ }
var storeFailing = false; /* the last write did not go through */
function noteStoreResult(ok) {
  if (storeFailing === !ok) return;
  storeFailing = !ok;
  renderStoreNotice();
}
function downloadBlob(blob, name) {
  var a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(function () { URL.revokeObjectURL(a.href); }, 60000);
}
function renderStoreNotice() {
  var box = document.getElementById("store-notice");
  if (!box) return;
  var broken = [];
  try {
    broken = [SAVE_KEY, LOCAL_TREES_KEY, LOCAL_FLOORPLANS_KEY].map(function (k) { return k + BROKEN_SUFFIX; })
      .filter(function (k) { return localStorage.getItem(k) !== null; });
  } catch (e) { /* storage unavailable: nothing was set aside */ }
  document.getElementById("store-failing").hidden = !storeFailing;
  document.getElementById("store-broken").hidden = !broken.length;
  box.hidden = !storeFailing && !broken.length;
  document.getElementById("store-export").onclick = function () {
    var data = {};
    broken.forEach(function (k) { data[k] = localStorage.getItem(k); });
    downloadBlob(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }), "satisfactory-broken-save.json");
  };
  document.getElementById("store-discard").onclick = function () {
    showConfirm({
      title: "読み取れないデータの削除",
      bodyHtml: "読み取れなかった元のデータを、この端末から削除します。<br>今の保存データには影響しません。",
      yesLabel: "削除する",
      onYes: function () {
        broken.forEach(function (k) { localStorage.removeItem(k); });
        renderStoreNotice();
      }
    });
  };
}
/* ---- the same app open in several tabs ----
   The browser save is one record, so a tab writing its own old
   copy would undo what another tab recorded. The records a
   person builds up (acquired alternates, MAM research, tools
   settings with the working floor plan) are therefore taken
   over from the stored save when another tab changes them; the
   calculation conditions and the layout stay each tab's own. */
var adoptingSave = false;
var adoptRenderDue = false;
function savedTools() {
  return { tool: balState.tool, inCount: balState.inCount, inputs: balState.inputs.slice(), out: balState.out, powRows: balState.powRows.slice(), powItems: balState.powItems.slice(), powMk: balState.powMk, powAuto: balState.powAuto, genMw: balState.genMw, genAuto: balState.genAuto, genClock: balState.genClock, geysers: Object.assign({}, balState.geysers), augmenters: Object.assign({}, balState.augmenters), floor: JSON.parse(JSON.stringify(balState.floor)) };
}
function idMap(list, known) {
  var out = {};
  list.forEach(function (id) { if (known[id] === true) out[id] = true; });
  return out;
}
function adoptStoredSave() {
  /* while writes fail, this tab is ahead of the stored save */
  if (storeFailing) return;
  var s = null;
  try { s = parseStored(localStorage.getItem(SAVE_KEY)); } catch (e) { return; }
  if (!s) return;
  var keys = function (m) { return Object.keys(m).filter(function (id) { return m[id]; }).sort().join(","); };
  var alt = Array.isArray(s.alt) ? idMap(s.alt, ALT_IDS) : altAcquired;
  var research = Array.isArray(s.research) ? idMap(s.research, MAM_IDS) : researchDone;
  var tools = s.tools ? balNormalize(s.tools) : balState;
  tools.tool = balState.tool;
  var altMoved = keys(alt) !== keys(altAcquired);
  var toolsMoved = JSON.stringify(tools) !== JSON.stringify(savedTools());
  if (altMoved || toolsMoved || keys(research) !== keys(researchDone)) {
    altAcquired = alt;
    var researchMoved = keys(research) !== keys(researchDone);
    researchDone = research;
    if (altMoved) ghAlts.rev++;
    if (researchMoved) ghResearch.rev++;
    if (toolsMoved) {
      balState = tools;
      fpPick = null;
      fpClearSel();
      fpPasteGroup = null;
    }
    adoptRenderDue = true;
    /* undoing to an older step would delete the other tab's work */
    historyUndoStack = [];
    settingsSyncGuard = true;
    try { noteHistory(); } finally { settingsSyncGuard = false; }
  }
  if (!adoptRenderDue || document.visibilityState === "hidden") return;
  adoptRenderDue = false;
  altDirty = mamDirty = toolsDirty = true;
  adoptingSave = true;
  try {
    if (currentTab === "alt") { if (progressView === "mam") renderMam(); else renderAlt(); }
    if (currentTab === "tools") renderToolsAll();
    render();
  } finally { adoptingSave = false; }
}
function saveState() {
  if (adoptingSave) return;
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({
      target: state.target, rate: state.rate, rateText: state.rateText || undefined,
      targets: targetsPayload(),
      mode: state.mode, ocCap: state.ocCap, flowUnit: state.flowUnit,
      useUnacquiredAlt: state.useUnacquiredAlt,
      tier: state.tier, useTierAlt: state.useTierAlt, useUnresearchedAlt: state.useUnresearchedAlt,
      nodeMaximize: state.nodeMaximize, recipeMix: state.recipeMix,
      progressView: progressView,
      folds: { picker: foldOpen.picker, process: foldOpen.process,
        processTouched: processFoldTouched },
      nodeSpec: nodeSpec, sampleNode: sampleNode || undefined,
      research: Object.keys(researchDone).filter(function (id) { return researchDone[id]; }),
      layout: layoutSnapshot, tab: currentTab, layoutSwapped: layoutSwapped,
      alt: Object.keys(altAcquired).filter(function (id) { return altAcquired[id]; }),
      tools: savedTools()
    }));
    noteStoreResult(true);
  } catch (e) { noteStoreResult(false); }
  /* every state change funnels through here (render() calls
     saveState), so the repository sync watches for a change
     in the synced conditions here instead of at each control:
     a toggle-only, depth-only or tools-only change leaves the
     synced payload identical and uploads nothing */
  noteSettingsMaybeChanged();
  noteHistory();
}
/* ---------- tools tab state (balancer settings) ----------
   Kept in the same save object as everything else (one extra
   "tools" field; saves written before it existed simply lack
   the field and fall back to the defaults here). Declared next
   to saveState because saveState reads it. */
var BAL_MAX_IN = 8, BAL_MAX_OUT = 28, BAL_MAX_RATE = 100000;
var FP_MAX_ITEMS = 400; /* per floor */
var POW_MAX_ROWS = 40, POW_MAX_PER = 30;
var GEN_MAX_MW = 10000000;
function balNormalize(t) {
  var d = { tool: "balancer", inCount: 1, inputs: [600], out: 4, powRows: [6, 6], powItems: [], powMk: 1, powAuto: true, genMw: 1000, genAuto: true, genClock: 1, geysers: {}, augmenters: {},
    floor: { cols: 10, rows: 8, cur: 0, floors: [{ items: [] }], need: {}, make: [], goal: "", rot45: true, snap1m: true, memo: "" } };
  if (!t || typeof t !== "object") return d;
  if (t.tool === "power" || t.tool === "gen" || t.tool === "floor") d.tool = t.tool;
  if (typeof t.genMw === "number" && t.genMw >= 0 && isFinite(t.genMw)) d.genMw = Math.min(GEN_MAX_MW, t.genMw);
  /* before v1.9.90 1000 was only the figure to begin with */
  d.genAuto = typeof t.genAuto === "boolean" ? t.genAuto : d.genMw === 1000;
  if ([1, 1.5, 2, 2.5].indexOf(t.genClock) !== -1) d.genClock = t.genClock;
  GEYSERS.forEach(function (g) {
    var c = Math.floor(Number((t.geysers || {})[g.key]));
    d.geysers[g.key] = c > 0 ? Math.min(g.count, c) : 0;
  });
  var augLeft = AUGMENTER.max;
  AUGMENTER.kinds.forEach(function (k) {
    var c = Math.floor(Number((t.augmenters || {})[k.key]));
    augLeft -= d.augmenters[k.key] = c > 0 ? Math.min(augLeft, c) : 0;
  });
  var n = Math.floor(Number(t.inCount));
  if (isFinite(n)) d.inCount = Math.min(BAL_MAX_IN, Math.max(1, n));
  if (Array.isArray(t.inputs)) {
    d.inputs = t.inputs.slice(0, BAL_MAX_IN).map(function (v) {
      var x = Number(v); return isFinite(x) && x > 0 ? Math.min(BAL_MAX_RATE, x) : 0;
    });
  }
  while (d.inputs.length < d.inCount) d.inputs.push(600);
  d.inputs.length = d.inCount;
  var o = Math.floor(Number(t.out));
  if (isFinite(o)) d.out = Math.min(BAL_MAX_OUT, Math.max(2, o));
  /* power map settings ride in the same tools object; saves
     written before they existed simply fall back to the
     defaults above */
  if (Array.isArray(t.powRows) && t.powRows.length) {
    d.powRows = t.powRows.slice(0, POW_MAX_ROWS).map(function (v) {
      var x = Math.floor(Number(v)); return isFinite(x) ? Math.min(POW_MAX_PER, Math.max(0, x)) : 0;
    });
  }
  /* before v1.9.90 two rows of six were only what it began with */
  d.powAuto = typeof t.powAuto === "boolean" ? t.powAuto : d.powRows.join() === "6,6" && !(t.powItems || []).length;
  /* what each row makes, when the rows came from a plan */
  if (Array.isArray(t.powItems)) {
    d.powItems = t.powItems.slice(0, d.powRows.length).map(function (id) {
      return typeof id === "string" && Object.prototype.hasOwnProperty.call(ITEMS, id) ? id : "";
    });
  }
  var pm = Math.floor(Number(t.powMk));
  if (pm === 2 || pm === 3) d.powMk = pm;
  /* floor plan settings ride in the same tools object too;
     only the shape is normalized here — machine ids, bounds
     and overlaps are checked where the machine table lives
     (fpSanitize, tools section) */
  if (t.floor && typeof t.floor === "object") {
    var fc = Math.floor(Number(t.floor.cols));
    var fr = Math.floor(Number(t.floor.rows));
    if (isFinite(fc)) d.floor.cols = Math.min(30, Math.max(2, fc));
    if (isFinite(fr)) d.floor.rows = Math.min(30, Math.max(2, fr));
    var normItems = function (arr) {
      if (!Array.isArray(arr)) return [];
      return arr.slice(0, FP_MAX_ITEMS).filter(function (it) {
        return it && typeof it.t === "string"
          && isFinite(Number(it.x)) && isFinite(Number(it.y));
      }).map(function (it) {
        var r = Math.floor(Number(it.r)) || 0;
        /* centres snap to 0.5m; keep the half metre
           through save/load (older 1m centres are
           integers and pass through unchanged) */
        var out = { t: it.t, x: Math.round(Number(it.x) * 2) / 2,
          y: Math.round(Number(it.y) * 2) / 2, r: ((r % 8) + 8) % 8 };
        if (typeof it.p === "string" && Object.prototype.hasOwnProperty.call(ITEMS, it.p)) out.p = it.p;
        if (out.p && typeof it.a === "string" && it.a && ALT_BY_ID[it.a] && ALT_BY_ID[it.a].out === out.p) out.a = it.a;
        if (it.b === true && it.t !== "blocked") out.b = true; /* built in the game */
        if (it.t === "blocked") {
          var bw = Number(it.w), bh = Number(it.h);
          out.w = isFinite(bw) ? Math.min(240, Math.max(0.5,
            Math.round(bw * 2) / 2)) : 8;
          out.h = isFinite(bh) ? Math.min(240, Math.max(0.5,
            Math.round(bh * 2) / 2)) : 8;
        }
        return out;
      });
    };
    if (Array.isArray(t.floor.floors) && t.floor.floors.length) {
      d.floor.floors = t.floor.floors.slice(0, 10).map(function (fl) {
        return { items: normItems(fl && fl.items) };
      });
    } else if (Array.isArray(t.floor.items)) {
      /* the first form kept one floor's items at the top */
      d.floor.floors = [{ items: normItems(t.floor.items) }];
    }
    var cur = Math.floor(Number(t.floor.cur));
    if (isFinite(cur)) d.floor.cur = Math.min(d.floor.floors.length - 1, Math.max(0, cur));
    if (typeof t.floor.memo === "string") d.floor.memo = t.floor.memo.slice(0, 4000);
    /* which calculation the machines are of: see fpGoalOf */
    if (typeof t.floor.goal === "string") d.floor.goal = t.floor.goal.slice(0, 12);
    d.floor.rot45 = t.floor.rot45 === true;
    d.floor.snap1m = t.floor.snap1m === true;
    /* what the imported count's machines make: { t: machine,
       p: item, a: recipe ("" standard), n: count, c: clock } in building order */
    if (Array.isArray(t.floor.make)) {
      d.floor.make = t.floor.make.slice(0, 300).filter(function (m) {
        return m && typeof m.t === "string" && Object.prototype.hasOwnProperty.call(ITEMS, m.p) && Number(m.n) > 0;
      }).map(function (m) {
        var out = { t: m.t, p: m.p, n: Math.min(9999, Math.floor(Number(m.n))), c: Number(m.c) > 0 ? Number(m.c) : 0 };
        if (typeof m.a === "string" && (!m.a || ALT_BY_ID[m.a] && ALT_BY_ID[m.a].out === m.p)) out.a = m.a;
        /* i / o: what the row takes in and gives out a minute */
        if (m.i && m.o) ["i", "o"].forEach(function (side) {
          out[side] = {};
          Object.keys(m[side]).slice(0, 8).forEach(function (id) {
            if (Object.prototype.hasOwnProperty.call(ITEMS, id) && Number(m[side][id]) > 0) out[side][id] = Number(m[side][id]);
          });
        });
        return out;
      });
    }
    /* the rows as laid out by the button: see fpArrangedMark */
    var au = t.floor.auto;
    if (au && typeof au.mark === "string" && [au.cols, au.rows].every(function (n) {
      return n === Math.floor(n) && n >= 1 && n <= 30;
    })) d.floor.auto = { mark: au.mark.slice(0, 40), cols: au.cols, rows: au.rows, fixed: au.fixed === true };
    if (t.floor.need && typeof t.floor.need === "object") {
      Object.keys(t.floor.need).forEach(function (k) {
        var v = Math.floor(Number(t.floor.need[k]));
        if (isFinite(v) && v > 0) d.floor.need[k] = Math.min(9999, v);
      });
    }
  }
  return d;
}
var balState = balNormalize(savedToolsRaw);
