/* ===== parallel exact search (Web Workers) =====
   The 中 / 大 / 最大 search runs on several workers when the
   environment allows it: the main thread prepares the search
   once (demands, candidates, structural floor, and the greedy
   / seed / floor incumbents), expands the search tree's
   frontier into disjoint prefix tasks, and hands tasks to
   workers as they free up, so a heavy subtree never leaves
   the other cores idle behind one static shard. Every
   incumbent improvement is broadcast to the other workers
   and merged by the same canonical rule the single-thread
   search uses, so pruning strength is shared, not per-shard.
   Budget semantics stay the depth's own: the node budget is
   a total across the split expansion and all workers
   (granted to workers as credit, unused credit returning
   when a task finishes), and the time budget is the same
   wall-clock deadline — parallel workers simply reach the
   node total, or finish the proof, sooner. A budget-stopped
   parallel search can therefore return a better combination
   (or a proof) than the single thread would have in the
   same wall time; a completed search proves the same
   objective. Worker code is built from the very functions
   above (Function.prototype.toString) plus a data snapshot
   sent by postMessage, so the single-file Pages build and
   the Space build run identical code with no extra file.
   Any worker failure — construction, load, or a runtime
   error — falls back to the single-thread search seeded
   with the best combination found so far and the remaining
   budget. */
function bestSnapBetter(a, b) {
  if (!a || !a.obj) return false;
  if (!b || !b.obj) return true;
  if (objBetter(a.obj, b.obj)) return true;
  if (a.obj.length !== b.obj.length) return false;
  for (var i = 0; i < a.obj.length; i++) if (Math.abs(a.obj[i] - b.obj[i]) > 1e-9) return false;
  function key(s) {
    return Object.keys(s.chosen || {}).sort().map(function (id) { return id + "=" + s.chosen[id]; }).join(",");
  }
  return key(a) < key(b);
}
function exactWorkerCount() {
  var hc = (typeof navigator !== "undefined" && navigator.hardwareConcurrency) || 0;
  if (!hc) return 1;
  var smallTouch = false;
  try {
    smallTouch = !!(window.matchMedia && window.matchMedia("(pointer: coarse)").matches
      && Math.min(screen.width, screen.height) <= 820);
  } catch (e) { smallTouch = false; }
  return Math.max(1, Math.min(smallTouch ? 4 : 8, hc));
}
/* runs only inside the worker (its source is appended to the
   worker program); on the page it is never called */
function exactWorkerMain() {
  var ctx = null, ctrl = null, sharedBest = null, taskId = null;
  var paused = false, pumping = false;
  function send(m) { postMessage(m); }
  function pump() {
    if (!ctrl || paused || pumping) return;
    pumping = true;
    try {
      var st = ctrl.step(2000, 40);
      send({
        type: st === "paused" ? "needCredit" : (st === "running" ? "progress" : "done"),
        taskId: taskId, nodes: ctrl.nodes(), status: st, best: ctrl.bestSnapshot()
      });
      pumping = false;
      if (st === "running") setTimeout(pump, 0);
      else if (st !== "paused") ctrl = null;
    } catch (e) {
      pumping = false;
      send({ type: "error", message: String((e && e.message) || e) });
    }
  }
  onmessage = function (e) {
    var m = e.data || {};
    try {
      if (m.type === "init") {
        MACHINES = m.data.MACHINES; FOOTPRINTS = m.data.FOOTPRINTS; ITEMS = m.data.ITEMS;
        ALT_RECIPES = m.data.ALT_RECIPES; ALT_TIER = m.data.ALT_TIER; ALT_ROUTES = m.data.ALT_ROUTES;
        BASE_RESEARCH = m.data.BASE_RESEARCH; MINERS = m.data.MINERS; PURITIES = m.data.PURITIES;
        OC_RESEARCH = m.data.OC_RESEARCH; MAM_BY_NAME = m.data.MAM_BY_NAME;
        ALT_BY_ID = {}; ALT_BY_OUT = {};
        ALT_RECIPES.forEach(function (r) {
          ALT_BY_ID[r.id] = r;
          (ALT_BY_OUT[r.out] = ALT_BY_OUT[r.out] || []).push(r);
        });
        state = m.state; altAcquired = m.altAcquired; researchDone = m.researchDone;
        nodeSpec = m.nodeSpec; layoutNodePin = m.layoutNodePin;
        layoutLegacyTargetPin = !!m.layoutLegacyTargetPin;
        layoutLegacyWastePin = !!m.layoutLegacyWastePin;
        layoutAllocPin = m.layoutAllocPin || null;
        layoutSparePin = !!m.layoutSparePin;
        layoutWeightPin = m.layoutWeightPin || null;
        layoutNodeEditedPin = m.layoutNodeEditedPin; layoutTransportPin = m.layoutTransportPin;
        layoutClockPin = m.layoutClockPin; layoutCapPin = m.layoutCapPin;
        ctx = m; sharedBest = m.best;
        send({ type: "initReady" });
      } else if (m.type === "task") {
        taskId = m.taskId;
        ctrl = createExactSearch(
          { nodes: m.credit, ms: 0 },
          { prepared: ctx.prepared, prefix: m.prefix, initialBest: sharedBest,
            deadline: ctx.deadline, pauseAtNodeCap: true, memoCap: 60000,
            onBest: function (b) {
              if (bestSnapBetter(b, sharedBest)) sharedBest = b;
              send({ type: "best", taskId: taskId, best: b });
            } });
        if (!ctrl) { send({ type: "done", taskId: taskId, nodes: 0, status: "done", best: sharedBest }); return; }
        pump();
      } else if (m.type === "credit") {
        if (ctrl && m.taskId === taskId) { ctrl.setNodeCap(ctrl.nodes() + m.credit); pump(); }
      } else if (m.type === "best") {
        if (bestSnapBetter(m.best, sharedBest)) sharedBest = m.best;
        if (ctrl) ctrl.setBest(m.best);
      } else if (m.type === "pause") {
        paused = true;
      } else if (m.type === "resume") {
        paused = false; pump();
      }
    } catch (err) {
      send({ type: "error", message: String((err && err.message) || err) });
    }
  };
  send({ type: "ready" });
}
function exactWorkerSource() {
  var fns = [minerFor, beltCapFor, nodeKind, nodeRates, autoNodeSpec, usedNodeSpec, effectiveNodeSpec,
    autoSpecStrategy,
    nodeSupply, specifiedSupplyCap, specifiedNodeSupply, limitRateFor, limitAllowedRaw, limitForbiddenRaws,
    ocResearchDone, effectiveOcCap, groupModeForPlan, capVariants, shardsFor, clockPlan, clockMw,
    clockFloored, lineLimitMode, lineClockCap, clockToleranceMode, clockFallbackMode, clockScaleTooDeep, roundedClockUnits, clockUnitsFor,
    extractorClockUnits, clockErrorLimitFor, clockErrorFor,
    transportTable, topCap, machinesPerLine, largest, stageLineCounts, feedBins,
    inputLineAmounts, outputLineAmounts, clockBundleTol, tapBinAssign, planGroups, planFlowsClocks, boundaryFactors,
    gcdInt, clockUnitRational, scaleUnitFor, bestScaleForUnit, intersectScaleUnits,
    clockRational, gcdBig, clockGridScale, flowScaleFor, extractorClock,
    extractorGridClock, groupingModeForPlan, displayCapBinGrouping,
    solveMulti, targetList, primaryTarget, syncTargetMirror, isTargetDemand,
    targetDemandsAt, targetRateAt, isPriorityRow, priorityActive,
    typedDemands, targetDifficulty, difficultyShare, shareWeights, targetWeight, shareScore, uncheckedActive, allocationActive,
    scaleDemands, representativeRate, priorityScaleLimit,
    growOnSpare, waterfillUnchecked, prioritySolve, targetIdsOf,
    tierCap, researchNameDone, altResearchOk, altOwned, altUsable, searchScaleRate,
    altAsOvr, solveLinear, recipeLoops, loopGains, assignmentHasCycle, objectiveOf, evalAssignment, evalAssignmentSoft, objBetter,
    stageFoundations, bestSnapBetter, createExactSearch];
  return "\"use strict\";\n"
    + "var MACHINES=null,FOOTPRINTS=null,ITEMS=null,ALT_RECIPES=[],ALT_TIER={},ALT_ROUTES={},"
    + "BASE_RESEARCH={},SEED_MAPS={},MINERS=[],PURITIES=[],OC_RESEARCH=\"\",MAM_BY_NAME={},"
    + "ALT_BY_ID={},ALT_BY_OUT={};\n"
    + "var state=null,altAcquired={},researchDone={},nodeSpec={},layoutNodePin=null,layoutLegacyTargetPin=false,layoutLegacyWastePin=false,"
    + "layoutAllocPin=null,layoutSparePin=false,layoutWeightPin=null,layoutNodeEditedPin=null,layoutTransportPin=null,layoutClockPin=null,layoutCapPin=null;\n"
    + "var clockCapPin=null,lineClockCaps=new WeakMap(),transportCapTier=9,tapsFitCache={},tapsFitCount=0,autoSpecOverride=null,usedSpecOverride=null,MINED=null;\n"
    + "var difficultyCache={},DIFFICULTY_POWER=" + DIFFICULTY_POWER + ",RECIPE_TIER=" + JSON.stringify(RECIPE_TIER) + ";\n"
    + "var BELTS=" + JSON.stringify(BELTS) + ",PIPES=" + JSON.stringify(PIPES) + ";\n"
    + "var CLOCK_UNIT=" + CLOCK_UNIT + ",CLOCK_MIN=" + CLOCK_MIN
    + ",CLOCK_ERROR_LIMIT_PPM=" + CLOCK_ERROR_LIMIT_PPM
    + ",CLOCK_ERROR_LIMIT_MIX_PPM=" + CLOCK_ERROR_LIMIT_MIX_PPM
    + ",CLOCK_ERROR_FALLBACK_PPM=" + CLOCK_ERROR_FALLBACK_PPM + ";\n"
    + "var SEARCH_NODE_BUDGET=800000;\n"
    + "var LAYOUT_MAX=" + LAYOUT_MAX + ",FLOW_UNIT=" + FLOW_UNIT + ",FLOW_QUANTA=" + JSON.stringify(FLOW_QUANTA)
    + ",FLOW_MIN_SCALE=" + FLOW_MIN_SCALE + ",FLOW_CLOCK_WINDOW=" + FLOW_CLOCK_WINDOW + ";\n"
    + fns.map(function (f) { return f.toString(); }).join("\n") + "\n"
    + exactWorkerMain.toString() + "\nexactWorkerMain();\n";
}
function cloneForWorker(v) { return v == null ? v : JSON.parse(JSON.stringify(v)); }
/* returns a controller-shaped adapter (nodes / bestObj /
   resultOvr, plus start / pause / resume / dispose and the
   onDone / onProgress callbacks the generation flow sets),
   or null when workers are unavailable here */
function createParallelExactSearch(limits) {
  var count = exactWorkerCount();
  if (count < 2 || typeof Worker === "undefined" || typeof Blob === "undefined"
    || typeof URL === "undefined" || !URL.createObjectURL) return null;
  var workers = [], blobUrl = null;
  var deadline = limits && limits.ms ? Date.now() + limits.ms : 0;
  var nodeBudget = limits && limits.nodes ? limits.nodes : 0;
  var best = null, tasks = [], nextTask = 0, splitNodes = 0, completedNodes = 0;
  var active = {}; /* taskId -> { worker, nodes, granted } */
  var creditPool = nodeBudget ? nodeBudget : Infinity;
  var grantSize = nodeBudget
    ? Math.max(500, Math.min(5000, Math.floor(nodeBudget / (count * 10)))) : 100000;
  var immediateStatus = null, prepared = null;
  var prep = createExactSearch(limits, { deadline: deadline });
  if (!prep) {
    immediateStatus = "done";
  } else if (prep.empty) {
    immediateStatus = "done";
  } else {
    var ctx = prep.context();
    prepared = { demands: ctx.demands, candIds: ctx.candIds, floorRows: ctx.floorRows };
    best = ctx.best;
    var split = prep.splitTasks(count * 16);
    splitNodes = split.nodes;
    if (split.best) best = split.best;
    tasks = split.tasks;
    if (nodeBudget) creditPool = Math.max(0, nodeBudget - splitNodes);
    if (!tasks.length) immediateStatus = split.budgetHit ? "budget" : "done";
    else if (split.budgetHit) immediateStatus = "budget";
  }
  var workerState = [];
  for (var wsi = 0; wsi < count; wsi++) {
    workerState.push({ ready: false, initReady: false, busy: false, waiting: false, taskId: null });
  }
  var started = false, finished = false, disposed = false, paused = false, failed = false;
  var pendingFinish = null; /* a finish that lands while the cancel dialog is up */
  var fallbackCtrl = null, fallbackBaseNodes = 0, fallbackTimer = null, readyTimer = null;
  var lastProgressAt = 0;
  var adapter = {
    isParallel: true, workerCount: count, taskCount: tasks.length,
    onDone: null, onProgress: null
  };
  function totalNodes() {
    var n = splitNodes + completedNodes;
    Object.keys(active).forEach(function (id) { n += active[id].nodes; });
    if (fallbackCtrl) n = fallbackBaseNodes + fallbackCtrl.nodes();
    return n;
  }
  function progressNotify(force) {
    var now = Date.now();
    if (!force && now - lastProgressAt < 100) return;
    lastProgressAt = now;
    if (adapter.onProgress) adapter.onProgress();
  }
  function disposeWorkers() {
    workers.forEach(function (w) { try { w.terminate(); } catch (e) { /* already gone */ } });
    workers = [];
    if (blobUrl) { try { URL.revokeObjectURL(blobUrl); } catch (e2) { /* ignore */ } blobUrl = null; }
  }
  function finish(status) {
    if (finished || disposed) return;
    /* workers stop within one chunk of a pause, but that
       chunk can still complete the search; hold the finish
       until the cancel dialog is answered, like the
       single-thread timer being cleared did */
    if (paused) { pendingFinish = status; return; }
    finished = true;
    if (readyTimer) { clearTimeout(readyTimer); readyTimer = null; }
    if (fallbackTimer) { clearTimeout(fallbackTimer); fallbackTimer = null; }
    disposeWorkers();
    if (adapter.onDone) adapter.onDone(status);
  }
  function mergeBest(snap, fromIdx) {
    if (!bestSnapBetter(snap, best)) return;
    best = snap;
    workers.forEach(function (w, i) {
      if (i !== fromIdx) { try { w.postMessage({ type: "best", best: best }); } catch (e) { /* worker gone */ } }
    });
    progressNotify(true);
  }
  function checkBudgetExhausted() {
    if (!nodeBudget || creditPool > 0 || finished) return;
    var anyRunning = false, anyActive = false;
    workerState.forEach(function (ws) {
      if (ws.busy) { anyActive = true; if (!ws.waiting) anyRunning = true; }
    });
    /* a running worker may still hand unused credit back by
       finishing its task; only when nobody can move is the
       total really spent */
    if (!anyRunning && (anyActive || nextTask < tasks.length)) finish("budget");
  }
  function assignTasks() {
    if (finished || disposed || paused || fallbackCtrl) return;
    var i, ws;
    for (i = 0; i < workers.length; i++) {
      ws = workerState[i];
      if (!ws.waiting || creditPool <= 0) continue;
      var grantW = Math.min(grantSize, creditPool);
      creditPool -= grantW;
      active[ws.taskId].granted += grantW;
      ws.waiting = false;
      workers[i].postMessage({ type: "credit", taskId: ws.taskId, credit: grantW });
    }
    for (i = 0; i < workers.length && nextTask < tasks.length; i++) {
      ws = workerState[i];
      if (!ws.initReady || ws.busy || creditPool <= 0) continue;
      var grant = Math.min(grantSize, creditPool);
      creditPool -= grant;
      var taskId = nextTask++;
      active[taskId] = { worker: i, nodes: 0, granted: grant };
      ws.busy = true; ws.waiting = false; ws.taskId = taskId;
      workers[i].postMessage({ type: "task", taskId: taskId, prefix: tasks[taskId], credit: grant });
    }
    checkBudgetExhausted();
  }
  function scheduleFallback() {
    if (finished || disposed || paused || !fallbackCtrl) return;
    fallbackTimer = setTimeout(function () {
      fallbackTimer = null;
      if (finished || disposed || paused) return;
      var st = fallbackCtrl.step();
      mergeBest(fallbackCtrl.bestSnapshot(), -1);
      progressNotify(false);
      if (st === "running") scheduleFallback();
      else finish(st === "done" ? "done" : "budget");
    }, 0);
  }
  function fallback() {
    if (finished || disposed || fallbackCtrl) return;
    disposeWorkers();
    if (readyTimer) { clearTimeout(readyTimer); readyTimer = null; }
    var used = totalNodes();
    var remaining = nodeBudget ? nodeBudget - used : 0;
    if (nodeBudget && remaining <= 0) { finish("budget"); return; }
    if (deadline && Date.now() > deadline) { finish("budget"); return; }
    fallbackBaseNodes = used;
    fallbackCtrl = createExactSearch(
      { nodes: remaining, ms: 0 }, { deadline: deadline, initialBest: best });
    if (!fallbackCtrl) { finish("done"); return; }
    mergeBest(fallbackCtrl.bestSnapshot(), -1);
    scheduleFallback();
  }
  /* workers spawn only once the split shows there is real
     work to share; a search the expansion already finished
     never pays for them, and a spawn failure here still
     falls back seeded with the prepared best */
  if (!immediateStatus) {
    try {
      blobUrl = URL.createObjectURL(new Blob([exactWorkerSource()], { type: "text/javascript" }));
      for (var wi = 0; wi < count; wi++) workers.push(new Worker(blobUrl));
    } catch (e) {
      failed = true;
      disposeWorkers();
    }
  }
  workers.forEach(function (w, idx) {
    w.onmessage = function (e) {
      var m = e.data || {};
      var ws = workerState[idx];
      if (m.type === "ready") { ws.ready = true; return; }
      if (m.type === "initReady") {
        ws.initReady = true;
        if (workerState.every(function (s) { return s.initReady; })) {
          if (readyTimer) { clearTimeout(readyTimer); readyTimer = null; }
          assignTasks();
        }
        return;
      }
      if (m.type === "error") { failed = true; if (started) fallback(); return; }
      if (finished || disposed || fallbackCtrl) return;
      if (m.type === "best") { mergeBest(m.best, idx); return; }
      var act = active[m.taskId];
      if (!act || act.worker !== idx) return;
      act.nodes = m.nodes || 0;
      mergeBest(m.best, idx);
      if (m.type === "progress") { progressNotify(false); return; }
      if (m.type === "needCredit") {
        ws.waiting = true;
        assignTasks();
        progressNotify(false);
        return;
      }
      if (m.type === "done") {
        if (m.status === "budget") { finish("budget"); return; }
        completedNodes += act.nodes;
        creditPool += act.granted - act.nodes;
        delete active[m.taskId];
        ws.busy = false; ws.waiting = false; ws.taskId = null;
        if (nextTask >= tasks.length && !Object.keys(active).length) { finish("done"); return; }
        assignTasks();
        progressNotify(false);
      }
    };
    w.onerror = function () { failed = true; if (started) fallback(); };
  });
  adapter.start = function () {
    if (started) return;
    started = true;
    if (immediateStatus) { disposeWorkers(); finish(immediateStatus); return; }
    if (failed) { fallback(); return; }
    var mamByName = {};
    Object.keys(MAM_BY_NAME).forEach(function (name) { mamByName[name] = { id: MAM_BY_NAME[name].id }; });
    var initMsg = {
      type: "init",
      data: { MACHINES: MACHINES, FOOTPRINTS: FOOTPRINTS, ITEMS: ITEMS, ALT_RECIPES: ALT_RECIPES,
        ALT_TIER: ALT_TIER, ALT_ROUTES: ALT_ROUTES, BASE_RESEARCH: BASE_RESEARCH,
        MINERS: MINERS, PURITIES: PURITIES, OC_RESEARCH: OC_RESEARCH, MAM_BY_NAME: mamByName },
      state: cloneForWorker(state), altAcquired: cloneForWorker(altAcquired),
      researchDone: cloneForWorker(researchDone), nodeSpec: cloneForWorker(nodeSpec),
      layoutNodePin: cloneForWorker(layoutNodePin),
      layoutLegacyTargetPin: layoutLegacyTargetPin,
      layoutLegacyWastePin: layoutLegacyWastePin,
      layoutAllocPin: layoutAllocPin,
      layoutSparePin: layoutSparePin,
      /* worked out here: the workers do not carry the program */
      layoutWeightPin: cloneForWorker(allocationWeights()),
      layoutNodeEditedPin: cloneForWorker(layoutNodeEditedPin),
      layoutTransportPin: cloneForWorker(layoutTransportPin),
      layoutClockPin: layoutClockPin, layoutCapPin: layoutCapPin,
      prepared: cloneForWorker(prepared), best: cloneForWorker(best), deadline: deadline
    };
    try {
      workers.forEach(function (w) { w.postMessage(initMsg); });
    } catch (e) { fallback(); return; }
    readyTimer = setTimeout(function () {
      readyTimer = null;
      if (!workerState.every(function (s) { return s.initReady; })) fallback();
    }, 5000);
  };
  adapter.pause = function () {
    paused = true;
    if (readyTimer) { clearTimeout(readyTimer); readyTimer = null; }
    if (fallbackTimer) { clearTimeout(fallbackTimer); fallbackTimer = null; }
    workers.forEach(function (w) { try { w.postMessage({ type: "pause" }); } catch (e) { /* worker gone */ } });
  };
  adapter.resume = function () {
    paused = false;
    if (pendingFinish) { var pf = pendingFinish; pendingFinish = null; finish(pf); return; }
    workers.forEach(function (w) { try { w.postMessage({ type: "resume" }); } catch (e) { /* worker gone */ } });
    if (fallbackCtrl) scheduleFallback();
    else if (started && !finished && !workerState.every(function (s) { return s.initReady; })) {
      readyTimer = setTimeout(function () {
        readyTimer = null;
        if (!workerState.every(function (s) { return s.initReady; })) fallback();
      }, 5000);
    } else assignTasks();
  };
  adapter.dispose = function () {
    disposed = true;
    if (readyTimer) { clearTimeout(readyTimer); readyTimer = null; }
    if (fallbackTimer) { clearTimeout(fallbackTimer); fallbackTimer = null; }
    disposeWorkers();
  };
  adapter.checkDeadline = function () {
    if (!paused && deadline && Date.now() > deadline) finish("budget");
  };
  adapter.nodes = totalNodes;
  adapter.bestObj = function () { return best ? best.obj : null; };
  adapter.bestSnapshot = function () { return cloneForWorker(best); };
  adapter.resultOvr = function () {
    var o = {};
    if (best) Object.keys(best.chosen || {}).forEach(function (id) {
      if (ALT_BY_ID[best.chosen[id]]) o[id] = altAsOvr(ALT_BY_ID[best.chosen[id]]);
    });
    return o;
  };
  return adapter;
}

/* the chosen assignment depends only on the inputs and the
   acquired set, so it is cached and shared by the calc render,
   the layout generation */
var optCache = { key: "", ovr: null };
/* while a saved layout is being restored, the overrides are
   pinned to the snapshot's saved alt map (see the restore code
   at the bottom), so the restored layout is exactly the one
   that was generated, without re-running the search */
var layoutOvrPin = null;
/* the search depth picked next to the generate button. It is
   deliberately NOT persisted: every page load starts at "small".
   The calc tab's own calculation only ever uses the light end
   of it — "off" is the plain standard-recipe plan and
   anything above it is the fast small search — while the exact
   searches （中 / 大 / 最大） run only from the generate button,
   in the generation flow further down. */
var searchDepth = "small";
var DEPTH_LEVELS = [
  { id: "off", ja: "オフ" }, { id: "small", ja: "小" }, { id: "mid", ja: "中" },
  { id: "large", ja: "大" }, { id: "max", ja: "最大" }
];
var DEPTH_HINTS = {
  off: "代替レシピを使わず、標準レシピで計算します。",
  small: "速い探索で代替を選びます。資源ノードを指定すると、レシピの併用も試します。計算タブの表示にも反映されます（最良の保証はありません）。",
  mid: "配置の生成時に探索します（上限の目安：5万ノード／10秒）。",
  large: "配置の生成時に探索します（上限の目安：80万ノード／2分）。",
  max: "配置の生成時に、上限なしで探索します。"
};
function depthJa(id) {
  for (var i = 0; i < DEPTH_LEVELS.length; i++) if (DEPTH_LEVELS[i].id === id) return DEPTH_LEVELS[i].ja;
  return id;
}
function optimizedOverrides() {
  if (layoutOvrPin) return layoutOvrPin;
  var key = [JSON.stringify(targetList()), state.mode, state.ocCap, state.flowUnit, layoutClockPin || "", layoutCapPin || "", layoutLegacyTargetPin ? "legacyTarget" : "", layoutLegacyWastePin ? "legacyWaste" : "", layoutAllocPin || "", layoutSparePin ? "noSpare" : "", JSON.stringify(nodeSpec),
    state.useUnacquiredAlt ? "1" : "0", searchDepth === "off" ? "off" : "small",
    state.tier, state.useTierAlt ? "1" : "0", state.useUnresearchedAlt ? "1" : "0",
    state.nodeMaximize ? "1" : "0", state.recipeMix ? "1" : "0",
    Object.keys(researchDone).filter(function (id) { return researchDone[id]; }).sort().join("+"),
    Object.keys(altAcquired).filter(function (id) { return altAcquired[id]; }).sort().join("+")].join("|");
  if (optCache.key === key && optCache.ovr) { quickSearchCut = optCache.cut; return optCache.ovr; }
  quickSearchCut = false;
  var ovr = searchDepth === "off" ? {} : withRecipeMix(chooseAltOverrides());
  optCache = { key: key, ovr: ovr, cut: quickSearchCut };
  return ovr;
}
/* a cheap pre-estimate of one exact search's scale: how many
   chain items have a usable alternate (candidates) and the
   combination count they span. The acquired set and the
   unacquired-alt setting feed in through altUsable, so the
   estimate moves with them, with the target and with the rate —
   never with the depth slider alone. The generation flow uses
   it to decide whether to warn before a long search and how
   long a 最大 search is likely to take. */
function estimateSearchScale() {
  var none = { cands: 0, combos: 1 };
  if (state.mode !== "limit" && !(state.rate > 0)) return none;
  if (!ALT_RECIPES.some(function (r) { return altUsable(r.id); })) return none;
  /* scale is measured on the items the current (standard)
     plan actually demands — the search branches on demanded
     items, so this tracks the real branching far better than
     the any-option closure, which counts chains no completion
     ever reaches */
  var base = runPlan({});
  var locked = { coal: true, biomass: true };
  var seen = {}, cands = 0, logCombos = 0;
  (base.compositionRes || base.res).rows.forEach(function (r) {
    var id = r.itemId || r.id;
    if (seen[id]) return;
    seen[id] = true;
    if (locked[id] || !ITEMS[id] || ITEMS[id].raw) return;
    var n = 0;
    (ALT_BY_OUT[id] || []).forEach(function (a) { if (altUsable(a.id)) n++; });
    if (n > 0) { cands++; logCombos += Math.log(n + 1); }
  });
  return { cands: cands, combos: Math.exp(Math.min(logCombos, 27)) };
}
/* the same inputs always produce the same plan, and a
   render plus a layout generation ask for it back to
   back; cache the last one so the clock-grid ladder in
   an extreme grouped plan is not re-run per ask. The
   key carries every input the plan reads, pins included */
var planCache = { key: "", plan: null };
function computePlan() {
  autoSpecOverride = null;
  usedSpecOverride = null;
  var ovr = optimizedOverrides();
  var key = [JSON.stringify(targetList()), state.mode, state.ocCap,
    state.tier, state.useTierAlt ? "1" : "0",
    state.useUnacquiredAlt ? "1" : "0",
    state.useUnresearchedAlt ? "1" : "0",
    state.nodeMaximize ? "1" : "0",
    layoutClockPin || "", layoutCapPin || "",
    layoutLegacyTargetPin ? "legacyTarget" : "", layoutLegacyWastePin ? "legacyWaste" : "",
    layoutAllocPin || "", layoutSparePin ? "noSpare" : "", JSON.stringify(allocationWeights()),
    JSON.stringify(nodeSpec),
    JSON.stringify(layoutNodePin), JSON.stringify(layoutNodeEditedPin),
    JSON.stringify(layoutTransportPin),
    Object.keys(ovr).sort().map(function (id) {
      return id + "=" + (ovr[id].mix ? JSON.stringify(autoAltMap(ovr)[id])
        : ovr[id].altId || "");
    }).join(","),
    Object.keys(researchDone).filter(function (id) { return researchDone[id]; }).sort().join("+")
  ].join("|");
  if (planCache.key === key && planCache.plan) {
    autoSpecOverride = planCache.plan.autoSpecs || null;
    usedSpecOverride = planCache.plan.usedSpecs || null;
    return planCache.plan;
  }
  var plan = runPlan(ovr);
  autoSpecOverride = plan.autoSpecs || null;
  usedSpecOverride = plan.usedSpecs || null;
  planCache = { key: key, plan: plan };
  return plan;
}
/* the auto-selected part of an override map (item -> alt recipe
   id); saved with the layout snapshot */
function autoAltMap(ovr) {
  var map = {};
  Object.keys(ovr).forEach(function (id) {
    if (ovr[id].mix) map[id] = ovr[id].mix.map(function (part) {
      return { alt: part.recipe.altId || null, share: part.share };
    });
    else if (ovr[id].altId) map[id] = ovr[id].altId;
  });
  return map;
}
/* the way back: a snapshot's alt map as solver overrides.
   An entry that no longer names a real recipe of its item
   is dropped, like an unknown alternate always was */
function ovrFromAltMap(map) {
  var out = {};
  Object.keys(map || {}).forEach(function (id) {
    if (!ITEMS[id]) return;
    if (Array.isArray(map[id])) {
      var parts = [], ok = true;
      map[id].forEach(function (p) {
        var a = p && p.alt ? ALT_BY_ID[p.alt] : null;
        var recipe = a ? (a.out === id ? altAsOvr(a) : null)
          : p && !p.alt ? (ITEMS[id].raw ? MINED : ITEMS[id].recipe) : null;
        if (!recipe || !(p.share > 0) || !isFinite(p.share)) ok = false;
        else parts.push({ recipe: recipe, share: p.share });
      });
      if (ok && parts.length) out[id] = mixOvr(parts);
      return;
    }
    var alt = ALT_BY_ID[map[id]];
    if (alt && alt.out === id) out[id] = altAsOvr(alt);
  });
  return out;
}
/* every alternate an alt map uses, mixed entries included */
function altMapIds(map) {
  var ids = {};
  Object.keys(map || {}).forEach(function (id) {
    (Array.isArray(map[id]) ? map[id].map(function (p) { return p && p.alt; })
      : [map[id]]).forEach(function (altId) {
        if (ALT_BY_ID[altId]) ids[altId] = true;
      });
  });
  return ids;
}
