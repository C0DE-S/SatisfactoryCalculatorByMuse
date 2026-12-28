var SEARCH_NODE_BUDGET = 800000;
function structureFloor(demands, inClosure, anyOptions) {
  var byProducers = {};
  Object.keys(inClosure).forEach(function (id) {
    anyOptions(id).forEach(function (r) {
      if (r.by) Object.keys(r.by).forEach(function (b) { (byProducers[b] = byProducers[b] || []).push({ item: id, recipe: r }); });
    });
  });
  var best = Infinity, bestChosen = null, nodes = 0, capped = false;
  var chosen = {}, produced = {}, covered = {};
  function refreshCovered() {
    covered = {};
    Object.keys(produced).forEach(function (id) {
      var r = chosen[id];
      if (r && r.by) Object.keys(r.by).forEach(function (b) { covered[b] = true; });
    });
  }
  function openRequirements() {
    var open = {}, id;
    for (id in demands) if (!produced[id] && !covered[id] && ITEMS[id] && !ITEMS[id].raw) open[id] = true;
    Object.keys(produced).forEach(function (pid) {
      var r = chosen[pid];
      if (!r) return;
      for (var kk in r.in) if (!produced[kk] && !covered[kk] && ITEMS[kk] && !ITEMS[kk].raw) open[kk] = true;
    });
    return Object.keys(open);
  }
  function dfs() {
    nodes++;
    if (nodes > 250000) { capped = true; return; }
    if (capped) return;
    var open = openRequirements();
    if (!open.length) {
      var n = Object.keys(produced).length;
      if (n < best) { best = n; bestChosen = {}; Object.keys(chosen).forEach(function (id) { bestChosen[id] = chosen[id]; }); }
      return;
    }
    if (Object.keys(produced).length >= best) return;
    open.sort(function (a, b) { return anyOptions(a).length - anyOptions(b).length; });
    var y = open[0];
    anyOptions(y).forEach(function (r) {
      produced[y] = true; chosen[y] = r;
      refreshCovered(); dfs();
      delete produced[y]; delete chosen[y];
      refreshCovered();
    });
    (byProducers[y] || []).forEach(function (bp) {
      if (produced[bp.item]) return;
      produced[bp.item] = true; chosen[bp.item] = bp.recipe;
      refreshCovered();
      if (covered[y]) dfs();
      delete produced[bp.item]; delete chosen[bp.item];
      refreshCovered();
    });
  }
  dfs();
  return { rows: capped ? null : best, chosen: bestChosen };
}

/* ---------- exact search ---------- */
/* per-depth limits for the exact search: 中 stops at a small
   node / time budget, 大 at the large one, 最大 at neither.
   A search that reaches its limit keeps the best combination
   found so far and reports that the shortest plan is not
   guaranteed (budgetHit). */
var SEARCH_LIMITS = {
  mid: { nodes: 50000, ms: 10000 },
  large: { nodes: SEARCH_NODE_BUDGET, ms: 120000 },
  max: { nodes: 0, ms: 0 }
};
/* Builds a resumable branch-and-bound search over the same
   candidates and with the same traversal as a single blocking
   run: step() advances the search in small chunks (an explicit
   stack replaces the recursion, so a chunk boundary never
   changes the order nodes are visited or the result), and the
   caller drives it from a timer while a progress dialog is up.
   Returns null when there is nothing to search (no usable
   alternates at all); a search with candidates always returns
   a controller, even when the candidate list turns out empty
   after locking, so the flow can report uniformly. */
function createExactSearch(limits, opts) {
  opts = opts || {};
  var prepared = opts.prepared || null;
  var searchNodes = 0, budgetHit = false;
  var nodeBudget = limits && limits.nodes ? limits.nodes : 0;
  var timeBudget = limits && limits.ms ? limits.ms : 0;
  var deadline = opts.deadline || (timeBudget ? Date.now() + timeBudget : 0);
  var searchT0 = Date.now();
  if (state.mode !== "limit" && !(state.rate > 0)) return null;
  if (!ALT_RECIPES.some(function (r) { return altUsable(r.id); })) return null;
  var demands;
  if (prepared) {
    demands = {};
    Object.keys(prepared.demands || {}).forEach(function (id) { demands[id] = prepared.demands[id]; });
  } else {
    var base = runPlan({});
    demands = allocationActive() ? typedDemands()
      : targetDemandsAt(state.mode !== "limit" && !layoutLegacyTargetPin
      ? state.rate
      : (base.rate > 0 ? base.rate : searchScaleRate()));
  }
  var locked = { coal: true, biomass: true };

  var stdOptsCache = {};
  function stdOptions(id) {
    if (stdOptsCache[id]) return stdOptsCache[id];
    var opts = [];
    /* a research-gated base item has no standard recipe right
       now (see solveMulti's recipeOf), so it is not an option
       here either — the solver treats it as a raw input */
    if (ITEMS[id] && ITEMS[id].recipe && !(BASE_RESEARCH[id] && !state.useUnresearchedAlt && !researchNameDone(BASE_RESEARCH[id]))) opts.push(ITEMS[id].recipe);
    (ALT_BY_OUT[id] || []).forEach(function (a) { if (altUsable(a.id)) opts.push(altAsOvr(a)); });
    stdOptsCache[id] = opts;
    return opts;
  }
  function anyOptions(id) {
    return stdOptions(id);
  }
  var inClosure = {}, queue = Object.keys(demands);
  while (queue.length) {
    var qid = queue.pop();
    if (inClosure[qid]) continue;
    inClosure[qid] = true;
    anyOptions(qid).forEach(function (r) { for (var kk in r.in) if (!inClosure[kk]) queue.push(kk); });
  }
  var candSet = {};
  var candIds = prepared && prepared.candIds ? prepared.candIds.slice() : Object.keys(inClosure).filter(function (id) {
    return !locked[id] && ITEMS[id] && !ITEMS[id].raw
      && (ALT_BY_OUT[id] || []).some(function (a) { return altUsable(a.id); });
  });
  candIds.forEach(function (id) { candSet[id] = true; });
  if (!candIds.length) return { empty: true, step: function () { return "done"; }, nodes: function () { return 0; }, budgetHit: function () { return false; }, bestObj: function () { return null; }, bestSnapshot: function () { return null; }, setBest: function () { return false; }, setNodeCap: function () {}, context: function () { return { demands: demands, candIds: [], floorRows: null, best: null }; }, splitTasks: function () { return { tasks: [], nodes: 0, budgetHit: false, best: null }; }, resultOvr: function () { return {}; } };
  var candOpts = {};
  candIds.forEach(function (id) {
    var list = [null];
    (ALT_BY_OUT[id] || []).forEach(function (a) { if (altUsable(a.id)) list.push(a); });
    candOpts[id] = list;
  });
  var udepth = {};
  function udep(id, guard) {
    if (udepth[id] !== undefined) return udepth[id];
    if (guard[id]) return 0;
    guard[id] = true;
    var d = 0;
    anyOptions(id).forEach(function (r) { for (var kk in r.in) if (ITEMS[kk]) d = Math.max(d, udep(kk, guard)); });
    udepth[id] = d + 1;
    return udepth[id];
  }
  candIds.forEach(function (id) { udep(id, {}); });
  var byAble = {};
  Object.keys(inClosure).forEach(function (id) {
    anyOptions(id).forEach(function (r) { if (r.by) for (var b in r.by) byAble[b] = true; });
  });

  var floor = prepared ? { rows: prepared.floorRows, chosen: null }
    : structureFloor(demands, inClosure, anyOptions);
  var floorRows = (floor.rows === null || floor.rows === Infinity) ? null : floor.rows;

  /* a parallel worker starts from one prefix of the search
     tree: those candidate decisions are fixed for its whole
     subtree, everything else branches exactly as below */
  var assign = {};
  if (opts.prefix) Object.keys(opts.prefix).forEach(function (id) {
    if (!candSet[id]) return;
    assign[id] = opts.prefix[id] ? (ALT_BY_ID[opts.prefix[id]] || null) : null;
  });
  function optionsNow(id) {
    if (id in assign) {
      if (assign[id]) return [altAsOvr(assign[id])];
      return ITEMS[id] && ITEMS[id].recipe ? [ITEMS[id].recipe] : [];
    }
    return stdOptions(id);
  }
  function ovrFromAssign(a) {
    var o = {};
    Object.keys(a).forEach(function (id) { if (a[id]) o[id] = altAsOvr(a[id]); });
    return o;
  }
  /* one solver run per distinct assignment: returns the raw result
     plus the validated objective (same checks as evalAssignment) */
  var evalMemo = {};
  var evalMemoCount = 0;
  function evalFull(a) {
    var key = candIds.map(function (id) {
      if (!(id in a)) return ".";
      return a[id] ? a[id].id : "-";
    }).join(",");
    if (key in evalMemo) return evalMemo[key];
    var o = ovrFromAssign(a);
    var out = { res: null, ev: null };
    var prio = allocationActive() ? prioritySolve(o) : null;
    var effDemands = prio ? prio.demands : demands;
    var res = solveMulti(effDemands, { targetId: state.target, targetIds: targetIdsOf(effDemands), ovr: o });
    out.res = res;
    if (!assignmentHasCycle(o)) {
      var bad = !res.settled, i;
      for (i = 0; i < res.raws.length; i++) if (!ITEMS[res.raws[i].id].raw && !ITEMS[res.raws[i].id].recipe) { bad = true; break; }
      if (!bad && !(prio && (prio.priorityForbidden.length
          || !(prio.repRate > 0)))) {
        /* a null objective is an infeasible assignment
           (node-limit mode: a raw input outside the
           specified resources) and never becomes incumbent */
        var obj = objectiveOf(res,
          prio ? prio.repRate : demands[state.target], prio,
          best ? best.obj : null);
        if (obj) out.ev = { obj: obj, res: res };
      }
    }
    if (evalMemoCount > (opts.memoCap || 400000)) { evalMemo = {}; evalMemoCount = 0; }
    evalMemo[key] = { res: null, ev: out.ev };
    evalMemoCount++;
    return out;
  }
  var best = null;
  /* the incumbent is kept in one canonical form — only the
     alternates its own plan actually runs, keyed in sorted
     order — and an exact objective tie goes to the
     lexicographically smaller map. One thread and many
     workers therefore merge incumbents by the same rule,
     and a shared incumbent never carries decisions its plan
     does not use into another subtree's guidance. */
  function chosenKey(chosen) {
    return Object.keys(chosen).sort().map(function (id) { return id + "=" + chosen[id].id; }).join(",");
  }
  function objEqual(a, b) {
    if (!a || !b || a.length !== b.length) return false;
    for (var i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 1e-9) return false;
    return true;
  }
  function bestSnapshot() {
    if (!best) return null;
    var chosen = {};
    Object.keys(best.chosen).sort().forEach(function (id) { chosen[id] = best.chosen[id].id; });
    return { obj: best.obj.slice(), chosen: chosen };
  }
  function adoptBest(obj, chosen) {
    best = { obj: obj.slice(), chosen: chosen };
    if (opts.onBest) opts.onBest(bestSnapshot());
  }
  function setBest(snap) {
    if (!snap || !snap.obj) return false;
    var chosen = {};
    Object.keys(snap.chosen || {}).forEach(function (id) {
      if (candSet[id] && ALT_BY_ID[snap.chosen[id]]) chosen[id] = ALT_BY_ID[snap.chosen[id]];
    });
    if (best && !objBetter(snap.obj, best.obj)
      && !(objEqual(snap.obj, best.obj) && chosenKey(chosen) < chosenKey(best.chosen))) return false;
    best = { obj: snap.obj.slice(), chosen: chosen };
    return true;
  }
  function considerMap(a) {
    var out = evalFull(a);
    if (out.ev) {
      var rowItems = {};
      out.ev.res.rows.forEach(function (r) { rowItems[r.itemId || r.id] = true; });
      var snap = {};
      Object.keys(a).sort().forEach(function (id) { if (a[id] && rowItems[id]) snap[id] = a[id]; });
      if (!best || objBetter(out.ev.obj, best.obj)
        || (objEqual(out.ev.obj, best.obj) && chosenKey(snap) < chosenKey(best.chosen))) {
        adoptBest(out.ev.obj, snap);
      }
    }
    return out.ev;
  }
  if (prepared) {
    /* the coordinator already ran the greedy / seed / floor
       incumbents once on the main thread; every worker
       starts from that same best instead of redoing them */
    if (opts.initialBest) setBest(opts.initialBest);
  } else {
    var greedyOvr = chooseAltOverrides();
    var gChosen = {};
    Object.keys(greedyOvr).forEach(function (id) {
      if (greedyOvr[id].altId && ALT_BY_ID[greedyOvr[id].altId]) gChosen[id] = ALT_BY_ID[greedyOvr[id].altId];
    });
    considerMap(gChosen);
    considerMap({});
    /* the projected proven seed maps join the incumbents, so the
       branch-and-bound prunes against the best of them from the
       start */
    targetList().forEach(function (tt) {
    seedAssignments(tt.id).forEach(function (sc) {
      var sChosen = {};
      Object.keys(sc).forEach(function (id) { if (candSet[id]) sChosen[id] = sc[id]; });
      if (Object.keys(sChosen).length) considerMap(sChosen);
    });
    });
    if (floor.chosen) {
      var sChosen = {};
      Object.keys(floor.chosen).forEach(function (id) {
        var r = floor.chosen[id];
        if (r && r.altId && candSet[id]) sChosen[id] = ALT_BY_ID[r.altId];
      });
      considerMap(sChosen);
    }
    if (opts.initialBest) setBest(opts.initialBest);
  }

  function regionSet() {
    var region = {}, q = [];
    candIds.forEach(function (id) { if (!(id in assign)) { region[id] = true; q.push(id); } });
    while (q.length) {
      var x = q.pop();
      optionsNow(x).forEach(function (r) {
        for (var kk in r.in) if (!region[kk]) { region[kk] = true; q.push(kk); }
        if (r.by) for (var b in r.by) if (!region[b]) { region[b] = true; q.push(b); }
      });
    }
    return region;
  }
  function boundPrunes(P, region, limit) {
    /* the objective leads with the reachability tier and
       the real rate, so a step bound can only prune once
       the incumbent is reachable (tier 0) and already runs
       at the full pure rate (target mode: the demanded
       rate, which no completion can exceed), is exact
       (a tolerance incumbent can still be beaten by an
       exact completion, whatever its step count), and
       only the step / machine / foundation tie-breaks
       remain. An
       unreachable incumbent can always be beaten by a
       reachable completion, whatever its step count. In
       node-limit mode the pure rate is not bounded by the
       demand, so the walk enumerates with only the
       validity prunes and the depth budget */
    if (state.nodeMaximize) return false;
    if (allocationActive()) return false;
    if (state.mode === "limit" && (specifiedNodeSupply() || !layoutNodePin)) return false;
    if (limit[0] > 0) return false;
    if (limit[2] > 0) return false;
    if (-limit[1] < demands[state.target] - 1e-9) return false;
    var outR = 0, outC = 0, outF = 0;
    P.res.rows.forEach(function (r) {
      var iid = r.itemId || r.id;
      if (region[iid]) return;
      var c = r.count;
      outR++; outC += c; outF += stageFoundations(r.machine, c).count;
    });
    if (outR > limit[4]) return true;
    if (outR === limit[4] && outC > limit[5]) return true;
    if (outR === limit[4] && outC === limit[5] && outF >= limit[6]) return true;
    var entry = {};
    Object.keys(demands).forEach(function (id) { if (region[id]) entry[id] = demands[id]; });
    P.res.rows.forEach(function (r) {
      var iid = r.itemId || r.id;
      if (region[iid]) return;
      for (var kk in r.inputs) if (region[kk]) entry[kk] = (entry[kk] || 0) + r.machines * r.inputs[kk];
    });
    var rids = Object.keys(region);
    var minRatio = {}, maxOut = {};
    rids.forEach(function (id) {
      var opts = optionsNow(id);
      var keys = {}, mm = {}, mx = 0;
      opts.forEach(function (r) {
        if (r.out > mx) mx = r.out;
        for (var kk in r.in) if (region[kk]) keys[kk] = true;
      });
      Object.keys(keys).forEach(function (kk) {
        var mn = Infinity;
        opts.forEach(function (r) { var v = r.in[kk] ? r.in[kk] / r.out : 0; if (v < mn) mn = v; });
        if (mn > 0) mm[kk] = mn;
      });
      minRatio[id] = mm; maxOut[id] = mx;
    });
    var fdepth = {}, cyclic = false;
    function fdep(id, guard) {
      if (fdepth[id] !== undefined) return fdepth[id];
      if (guard[id]) { cyclic = true; return 0; }
      guard[id] = true;
      var d = 0;
      for (var kk in minRatio[id]) d = Math.max(d, fdep(kk, guard));
      fdepth[id] = d + 1;
      return fdepth[id];
    }
    rids.forEach(function (id) { fdep(id, {}); });
    if (cyclic) return false;
    var dmin = {};
    rids.forEach(function (id) { if (entry[id]) dmin[id] = entry[id]; });
    var order = rids.slice().sort(function (a, b) { return fdepth[b] - fdepth[a]; });
    order.forEach(function (id) {
      var g = dmin[id] || 0;
      if (!(g > 0) || byAble[id]) return;
      for (var kk in minRatio[id]) dmin[kk] = (dmin[kk] || 0) + g * minRatio[id][kk];
    });
    var regionRows = 0;
    var needOf = {};
    rids.forEach(function (id) {
      var g = dmin[id] || 0;
      if (!(g > 1e-9) || byAble[id] || !ITEMS[id] || ITEMS[id].raw) return;
      var producible = ITEMS[id].recipe || (id in assign && assign[id]);
      if (!producible) return;
      needOf[id] = g;
      regionRows += 1;
    });
    if (floorRows !== null) regionRows = Math.max(regionRows, floorRows - outR);
    var lbR = outR + regionRows;
    if (lbR > limit[4]) return true;
    if (lbR < limit[4]) return false;
    var lbC = outC;
    rids.forEach(function (id) {
      var g = needOf[id];
      if (g === undefined) return;
      if (maxOut[id] > 0) lbC += Math.ceil(g / (maxOut[id] * effectiveOcCap()) - 1e-9);
    });
    if (lbC > limit[5]) return true;
    if (lbC < limit[5]) return false;
    var lbF = outF;
    rids.forEach(function (id) {
      var g = needOf[id];
      if (g === undefined) return;
      var bf = Infinity;
      optionsNow(id).forEach(function (r) {
        var f = stageFoundations(r.m, Math.max(1, Math.ceil(g / (r.out * effectiveOcCap()) - 1e-9))).count;
        if (f < bf) bf = f;
      });
      if (bf < Infinity) lbF += bf;
    });
    return lbF >= limit[6];
  }

  /* sound whole-subtree validity prunes, checked before any
     completion is evaluated:
     - a loop without a gain that runs only through fixed recipes (decided
       candidates / non-candidate items) is present
       in every completion, so none of them can be valid;
     - an item that is force-demanded (reachable from the demands
       through inputs every remaining option shares), cannot be
       produced under any completion, and cannot be covered by any
       reachable byproduct either, dooms every completion too;
     - in fresh node-limit mode, a force-demanded raw input
       outside the specified resources that no completion can
       produce and no byproduct in the closure can cover makes
       every completion infeasible the same way. */
  function fixedRecipe(id) {
    if (candSet[id] && !(id in assign)) return null; /* can still change */
    return optionsNow(id)[0] || null;
  }
  function fixedEdges(id) {
    var r = fixedRecipe(id);
    return r ? Object.keys(r.in) : [];
  }
  function hasFixedCycle() {
    return recipeLoops(Object.keys(inClosure), fixedRecipe).some(function (loop) {
      return !loopGains(loop, fixedRecipe);
    });
  }
  /* possible-reachable (items some completion may demand)
     and forced-reachable (items every completion demands,
     through inputs every remaining option shares) */
  function forcedSets() {
    var poss = {}, q = Object.keys(demands);
    while (q.length) {
      var x = q.pop();
      if (poss[x]) continue;
      poss[x] = true;
      optionsNow(x).forEach(function (r) { for (var kk in r.in) if (!poss[kk]) q.push(kk); });
    }
    var forced = {}, q2 = Object.keys(demands);
    while (q2.length) {
      var y = q2.pop();
      if (forced[y]) continue;
      forced[y] = true;
      var es;
      if (candSet[y] && !(y in assign)) {
        var opts = stdOptions(y), inter = null;
        opts.forEach(function (r) {
          var keys = {};
          for (var kk in r.in) keys[kk] = true;
          if (inter === null) inter = keys;
          else for (var k2 in inter) if (!keys[k2]) delete inter[k2];
        });
        es = inter ? Object.keys(inter) : [];
      } else {
        es = fixedEdges(y);
      }
      es.forEach(function (k) { if (!forced[k]) q2.push(k); });
    }
    return { poss: poss, forced: forced };
  }
  function forcedPhantom() {
    var sets = forcedSets(), poss = sets.poss, forced = sets.forced;
    for (var id in forced) {
      if (!ITEMS[id] || ITEMS[id].raw) continue;
      /* producible under some completion? */
      var prod;
      if (candSet[id] && !(id in assign)) prod = anyOptions(id).length > 0;
      else if (id in assign) prod = !!assign[id] || !!(ITEMS[id] && ITEMS[id].recipe);
      else prod = !!(ITEMS[id] && ITEMS[id].recipe);
      if (prod) continue;
      /* coverable by a reachable byproduct? */
      var coverable = false;
      Object.keys(inClosure).forEach(function (p) {
        if (coverable || !poss[p]) return;
        anyOptions(p).forEach(function (r) { if (r.by && r.by[id]) coverable = true; });
      });
      if (!coverable) return true;
    }
    return false;
  }
  function forcedForbidden() {
    if (state.mode !== "limit" || layoutNodePin) return false;
    var forced = forcedSets().forced;
    for (var id in forced) {
      if (!ITEMS[id] || limitAllowedRaw(id)) continue;
      /* producible as a step under some completion? A
         research-gated standard recipe does not produce
         until the research is done, decided or not. */
      var prod;
      if (candSet[id] && !(id in assign)) prod = anyOptions(id).length > 0;
      else if (id in assign && assign[id]) prod = true;
      else prod = !!(ITEMS[id].recipe
        && !(BASE_RESEARCH[id] && !state.useUnresearchedAlt
             && !researchNameDone(BASE_RESEARCH[id])));
      if (prod) continue;
      /* a byproduct anywhere in the closure might cover the
         net demand, so only an uncoverable input prunes */
      if (byAble[id]) continue;
      return true;
    }
    return false;
  }
  /* one node visit: exactly the work one call of the former
     recursive dfs did, except that instead of recursing it
     returns the branch to descend into ({ id, opts }), or null
     when this node is a leaf / pruned and the walk backtracks */
  function enterNode() {
    searchNodes++;
    if (hasFixedCycle() || forcedPhantom() || forcedForbidden()) { return null; }
    if (nodeBudget && searchNodes > nodeBudget) { budgetHit = true; return null; }
    var guided = null;
    if (best) {
      guided = {};
      candIds.forEach(function (cid) {
        if (cid in assign) guided[cid] = assign[cid];
        else if (best.chosen[cid]) guided[cid] = best.chosen[cid];
      });
    }
    var guidedSame = true;
    if (guided) {
      for (var gk in guided) if (!(gk in assign)) { guidedSame = false; break; }
    }
    var P = (guided && !guidedSame) ? considerMap(guided) : null;
    if (!P) P = considerMap(assign);
    if (!P) {
      var stdRes0 = evalFull(assign).res;
      var needRepair = stdRes0 && stdRes0.raws.some(function (r) { return candSet[r.id] && !ITEMS[r.id].recipe; });
      if (needRepair) {
        var repaired = {};
        candIds.forEach(function (cid) {
          if (cid in assign) repaired[cid] = assign[cid];
          else if (!ITEMS[cid].recipe && candOpts[cid].length > 1) repaired[cid] = candOpts[cid][1];
        });
        P = considerMap(repaired);
      }
    }
    var stdOut = evalFull(assign);
    if (!stdOut.res) {
      stdOut = { res: solveMulti(demands, { targetId: state.target, targetIds: targetIdsOf(demands), ovr: ovrFromAssign(assign) }), ev: stdOut.ev };
    }
    var frontier = [];
    var seenF = {};
    var phantomF = {};
    if (stdOut.res) {
      stdOut.res.rows.forEach(function (r) {
        var iid = r.itemId || r.id;
        if (candSet[iid] && !(iid in assign) && !seenF[iid]) { seenF[iid] = true; frontier.push(iid); }
      });
      stdOut.res.raws.forEach(function (r) {
        if (candSet[r.id] && !(r.id in assign) && !seenF[r.id]) { seenF[r.id] = true; phantomF[r.id] = true; frontier.push(r.id); }
      });
    } else {
      /* cyclic standard completion: frontier = all undecided */
      candIds.forEach(function (cid) { if (!(cid in assign)) frontier.push(cid); });
    }
    var completionInvalid = !stdOut.ev;
    if (best && P) {
      if (boundPrunes(P, regionSet(), best.obj)) { return null; }
    } else if (best) {
      if (boundPrunes({ res: { rows: [] } }, inClosure, best.obj)) { return null; }
    }
    if (!frontier.length) { return null; }
    if (completionInvalid) {
      /* an invalid completion means some shallow item blocks every
         plan below (a phantom raw, or a cycle member): decide those
         first instead of wandering the demanded items above them */
      frontier.sort(function (a, b) {
        var pa = phantomF[a] ? 0 : 1, pb = phantomF[b] ? 0 : 1;
        if (pa !== pb) return pa - pb;
        return (udepth[a] - udepth[b]) || (a < b ? -1 : 1);
      });
    } else {
      frontier.sort(function (a, b) { return (udepth[b] - udepth[a]) || (a < b ? -1 : 1); });
    }
    var id = frontier[0];
    var opts = candOpts[id].slice();
    if (best && best.chosen[id]) {
      var bi = opts.indexOf(best.chosen[id]);
      if (bi > 0) { opts.splice(bi, 1); opts.unshift(best.chosen[id]); }
    }
    return { id: id, opts: opts };
  }
  /* the walk itself, on an explicit stack: each frame is one
     branching node whose options are tried in order, exactly
     mirroring the recursive descent (same visit order, same
     incumbent updates, same result). step() runs the walk for
     one chunk — a bounded number of node visits and a bounded
     slice of wall time — then reports "running", "done" (the
     whole tree was walked: the incumbent is provably shortest)
     or "budget" (a node / time limit stopped the walk early:
     the incumbent is the best found, not proven shortest). */
  var walkStack = [];
  var walkDone = false;
  function step(maxNodes, maxMs) {
    if (walkDone) return budgetHit ? "budget" : "done";
    if (deadline && Date.now() > deadline) { budgetHit = true; walkDone = true; return "budget"; }
    var chunkNodes = maxNodes || 30, chunkMs = maxMs || 24;
    var chunkStartNodes = searchNodes, chunkStartMs = Date.now();
    while (true) {
      if (budgetHit) { walkDone = true; break; }
      /* a worker's node cap is a credit line, not the depth
         budget itself: reaching it pauses the walk in place
         ("paused") until the coordinator grants more, so the
         workers together never pass the depth's total */
      if (opts.pauseAtNodeCap && nodeBudget && searchNodes >= nodeBudget) return "paused";
      var br = enterNode();
      if (br) {
        walkStack.push({ id: br.id, opts: br.opts, idx: 1 });
        assign[br.id] = br.opts[0];
      } else {
        var advanced = false;
        while (walkStack.length) {
          var f = walkStack[walkStack.length - 1];
          if (f.idx < f.opts.length) { assign[f.id] = f.opts[f.idx]; f.idx++; advanced = true; break; }
          delete assign[f.id];
          walkStack.pop();
        }
        if (!advanced) { walkDone = true; break; }
      }
      if ((searchNodes & 63) === 0 && deadline && Date.now() > deadline) budgetHit = true;
      if (searchNodes - chunkStartNodes >= chunkNodes || Date.now() - chunkStartMs >= chunkMs) break;
    }
    if (walkDone) return budgetHit ? "budget" : "done";
    return "running";
  }
  /* split the unexplored tree into prefix tasks for the
     workers: expand frontier nodes (the same enterNode the
     walk uses, so branching choices, validity prunes and
     incumbent updates are the search's own) breadth-first
     until enough tasks exist. The returned prefixes are
     disjoint and cover every subtree not already exhausted
     or pruned here; the nodes spent expanding count toward
     the depth budget like any other. */
  function splitTasks(target) {
    function cloneAssign(a) {
      var c = {};
      Object.keys(a).forEach(function (id) { c[id] = a[id]; });
      return c;
    }
    var savedAssign = assign;
    var queue = [cloneAssign(assign)];
    var expansions = 0;
    while (queue.length && queue.length < target && expansions < target * 3) {
      expansions++;
      if (nodeBudget && searchNodes >= nodeBudget) { budgetHit = true; break; }
      if (deadline && Date.now() > deadline) { budgetHit = true; break; }
      var cur = queue.shift();
      assign = cloneAssign(cur);
      var br = enterNode();
      if (!br) continue;
      br.opts.forEach(function (opt) {
        var child = cloneAssign(cur);
        child[br.id] = opt;
        queue.push(child);
      });
    }
    assign = savedAssign;
    var tasks = queue.map(function (a) {
      var t = {};
      Object.keys(a).forEach(function (id) { t[id] = a[id] ? a[id].id : null; });
      return t;
    });
    return { tasks: tasks, nodes: searchNodes, budgetHit: budgetHit, best: bestSnapshot() };
  }
  return {
    empty: false,
    step: step,
    nodes: function () { return searchNodes; },
    budgetHit: function () { return budgetHit; },
    bestObj: function () { return best ? best.obj : null; },
    bestSnapshot: bestSnapshot,
    setBest: setBest,
    setNodeCap: function (n) { nodeBudget = n; },
    context: function () {
      return { demands: demands, candIds: candIds.slice(), floorRows: floorRows, best: bestSnapshot() };
    },
    splitTasks: splitTasks,
    resultOvr: function () {
      var o = {};
      if (best) Object.keys(best.chosen).forEach(function (id) { if (best.chosen[id]) o[id] = altAsOvr(best.chosen[id]); });
      return o;
    }
  };
}
