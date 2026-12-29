/* ================= programmatic API (window.SatCalc) =================
   A local-only handle so the assistant (voice / browser task)
   can drive this page by function calls instead of tapping:
   read the conditions, set targets / conditions, compute,
   generate the layout, and save / load depot trees on this
   device. Nothing here sends data anywhere; the GitHub side
   of the depot is deliberately not exposed.
   The same conditions travel in a link as #c=<base64url JSON>
   (SatCalc.shareUrl() builds one; opening it applies the
   conditions over the saved state, gen:1 also generates). */
function apiConditions() {
  return {
    targets: targetList().map(function (t) {
      var o = { id: t.id, rate: t.rate };
      if (t.priority && !t.noSet) o.priority = true;
      return o;
    }),
    mode: state.mode, tier: state.tier, ocCap: state.ocCap,
    useTierAlt: state.useTierAlt,
    useUnacquiredAlt: state.useUnacquiredAlt,
    useUnresearchedAlt: state.useUnresearchedAlt,
    nodeMaximize: state.nodeMaximize, recipeMix: state.recipeMix,
    depth: searchDepth,
    nodeSpec: JSON.parse(JSON.stringify(nodeSpec))
  };
}
function apiApplyConditions(c) {
  if (!c || typeof c !== "object") return false;
  var changed = false;
  if (Array.isArray(c.targets)) {
    var list = normTargets(c.targets, true);
    if (list) {
      state.targets = list;
      activeTargetIdx = 0;
      pendingAddTarget = false;
      syncTargetMirror();
      changed = true;
    }
  }
  if (c.mode === "limit" || c.mode === "target") {
    state.mode = c.mode; changed = true;
    if (!c.nodeSpec) dropSampleNode();
  }
  if (typeof c.tier === "number" && isFinite(c.tier)) {
    state.tier = Math.min(9, Math.max(1, Math.floor(c.tier))); changed = true;
  }
  if ([1, 1.5, 2, 2.5].indexOf(c.ocCap) !== -1) { state.ocCap = c.ocCap; changed = true; }
  ["useTierAlt", "useUnacquiredAlt", "useUnresearchedAlt", "nodeMaximize", "recipeMix"].forEach(function (k) {
    if (typeof c[k] === "boolean") { state[k] = c[k]; changed = true; }
  });
  if (c.nodeSpec && typeof c.nodeSpec === "object") {
    nodeSpec = normNodeSpec(c.nodeSpec); sampleNode = false; changed = true;
  }
  if (Array.isArray(c.alt)) {
    altAcquired = {};
    c.alt.forEach(function (id) { if (ALT_IDS[id]) altAcquired[id] = true; });
    markAltChanged();
    changed = true;
  }
  if (typeof c.depth === "string"
      && DEPTH_LEVELS.some(function (d) { return d.id === c.depth; })) {
    searchDepth = c.depth; changed = true;
  }
  if (!changed) return false;
  saveState();
  renderTargetRows();
  syncPickerPressed();
  syncTierUI();
  renderAlt();
  render();
  return true;
}
function apiResult() {
  var plan = computePlan();
  var cond = { tier: state.tier, useTierAlt: state.useTierAlt,
    orderManifold: true, capBin: displayCapBinGrouping() };
  var totals = planTotals(plan, cond);
  return {
    rate: plan.rate,
    demands: plan.demands || null,
    mode: plan.modeEff || state.mode,
    limitDiag: plan.limitDiag || null,
    bottleneck: plan.limit ? plan.limit.bottleneck : null,
    clockErrorPpm: plan.clockErrorPpm != null ? plan.clockErrorPpm : null,
    machines: totals.machines, mw: totals.mw, generatedMw: totals.generatedMw, shards: totals.shards,
    altMap: Object.fromEntries(plan.res.rows.filter(function (r) { return r.altId; })
      .map(function (r) { return [r.itemId || r.id, r.altId]; })),
    raws: plan.res.raws.map(function (r) { return { id: r.id, rate: r.rate }; }),
    summary: summaryEl ? summaryEl.textContent : ""
  };
}
function apiEncode(c) {
  var bytes = new TextEncoder().encode(JSON.stringify(c));
  var bin = "";
  bytes.forEach(function (b) { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function apiDecode(text) {
  var bin = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  var bytes = Uint8Array.from(bin, function (ch) { return ch.charCodeAt(0); });
  return JSON.parse(new TextDecoder().decode(bytes));
}
window.SatCalc = {
  version: 1,
  getConditions: apiConditions,
  setConditions: apiApplyConditions,
  setTargets: function (targets) { return apiApplyConditions({ targets: targets }); },
  compute: apiResult,
  generate: function (depth) {
    if (depth) apiApplyConditions({ depth: depth });
    startGeneration();
    return apiResult();
  },
  switchTab: function (name) { switchTab(name); },
  undo: function () { return historyUndo(); },
  redo: function () { return historyRedo(); },
  history: function () {
    historyCommitPending();
    return { undo: historyUndoStack.length,
      redo: historyRedoStack.length, max: HISTORY_MAX };
  },
  listTrees: function () {
    return Object.keys(localTrees).map(function (key) {
      var p = localTrees[key] || {};
      return { src: "local", key: key, name: p.name || key,
        savedAt: p.savedAt || "", target: p.target, rate: p.rate,
        targets: p.targets, mode: p.mode };
    });
  },
  saveTree: function (name) {
    if (!layoutSnapshot) return null;
    var treeName = (name || "").trim() || defaultTreeName();
    var key = ghSafeName(treeName);
    localTrees = rereadNamed(LOCAL_TREES_KEY, localTrees);
    var prev = localTrees[key];
    localTrees[key] = treePayload(treeName);
    if (!persistLocalTrees()) {
      if (prev === undefined) delete localTrees[key];
      else localTrees[key] = prev;
      return null;
    }
    renderDepotList();
    return key;
  },
  loadTree: function (nameOrKey) {
    var key = localTrees[nameOrKey] ? nameOrKey : ghSafeName(nameOrKey || "");
    if (!localTrees[key]) return false;
    loadTree({ src: "local", key: key, name: localTrees[key].name || key });
    return true;
  },
  shareUrl: function (opts) {
    var c = apiConditions();
    if (opts && opts.gen) c.gen = 1;
    if (opts && opts.alt) {
      c.alt = Object.keys(altAcquired).filter(function (id) { return altAcquired[id]; });
    }
    return location.origin + location.pathname + "#c=" + apiEncode(c);
  }
};
