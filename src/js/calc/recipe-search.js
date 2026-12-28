/* ================= alternate recipe auto-selection =================
   When alternate recipes are usable (acquired, or the setting
   under the depth slider allows unacquired ones), the chain's recipes are chosen
   automatically: among the usable alternates for the candidate
   items — the closure from the target through the standard
   recipes and the usable alternates' inputs, so an item only
   an alternate introduces (wire, for stitched iron plate) is
   a candidate with its own alternates (iron wire) — the
   combination with the highest nominal rate wins first
   (exact or within the 1ppm clock tolerance at that
   rate, grouping included, in target mode as in
   node-limit mode), then an exact plan, then the
   smallest maximum error, then fewest steps
   (solver rows), fewest installed machines, and fewest
   foundations, the same numbers the results and the
   layout display. Coal (mined) and biomass (from leaves) keep
   their standard supply and are never auto-selected, so the
   charcoal / biocoal alternates stay out of the search.
   chooseAltOverrides below is a fast steepest-descent pass over
   single-item recipe swaps, with a bounded follow-up that
   also swaps the items an alternate newly introduces, so a
   pair like stitched iron plate + iron wire is reachable in
   one move; its result seeds the exact search
   (createExactSearch), a branch-and-bound over the same
   closure candidates. Every node scores real
   completions of the partial assignment with one solve at the
   standard plan's rate, and prunes assignments that no
   completion can make valid (a loop without a gain running only through
   fixed recipes, or an item every completion demands but
   none can produce or cover with a byproduct). The step
   bound (exact rows outside the region that can still
   change, forced-demand minima inside it, plus a rate-free
   structural floor on the step count) only prunes once the
   incumbent already runs at the full pure rate, since the
   rate leads the objective and no step count can beat a
   higher rate; otherwise the walk enumerates completions
   until its node / time budget, so a budget-stopped search
   keeps the best combination found without a guarantee —
   the generation flow reports that. Which search runs
   where is decided by the
   depth setting (see the generation flow): the calc tab only
   ever shows the off / small result, and the exact search runs
   in resumable chunks when a layout is generated. The winning
   assignment is then run through the full plan, so every
   displayed number stays exact. An assignment is rejected when its input
   graph has a loop that puts out no more than it takes in (one
   that gains, e.g. recycled plastic and recycled rubber
   together, is balanced by the solver) or when it would leave an item that has no
   recipe of its own as a "raw" input (polymer resin without its
   alternate, for instance). */
function altAsOvr(a) { return { m: a.m, mw: a.mw, in: a.in, out: a.outRate, by: a.by || null, altId: a.id }; }
/* the proven seed maps for a target, each projected through the
   current gates: an entry survives only while its alternate is
   usable and really produces the item it is keyed under. The
   searches evaluate the projections like any other candidate
   assignment (a cyclic one scores null and is dropped). */
function seedAssignments(targetId) {
  var maps = SEED_MAPS[targetId];
  if (!maps) return [];
  var out = [];
  maps.forEach(function (m) {
    var chosen = {};
    Object.keys(m).forEach(function (itemId) {
      var a = ALT_BY_ID[m[itemId]];
      if (a && a.out === itemId && altUsable(a.id)) chosen[itemId] = a;
    });
    out.push(chosen);
  });
  return out;
}
/* solve the square system m x = v by elimination with row
   pivoting; null when it is singular */
function solveLinear(m, v) {
  var n = v.length, i, j, k;
  var rows = m.map(function (row, ri) { return row.concat([v[ri]]); });
  for (i = 0; i < n; i++) {
    var top = i;
    for (j = i + 1; j < n; j++) if (Math.abs(rows[j][i]) > Math.abs(rows[top][i])) top = j;
    if (Math.abs(rows[top][i]) < 1e-9) return null;
    var held = rows[i]; rows[i] = rows[top]; rows[top] = held;
    for (j = i + 1; j < n; j++) {
      var f = rows[j][i] / rows[i][i];
      if (f) for (k = i; k <= n; k++) rows[j][k] -= f * rows[i][k];
    }
  }
  var x = [];
  for (i = n - 1; i >= 0; i--) {
    var sum = rows[i][n];
    for (k = i + 1; k < n; k++) sum -= rows[i][k] * x[k];
    x[i] = sum / rows[i][i];
  }
  return x;
}
/* the recipe loops among some items: the groups of items that
   feed each other (recycled plastic and recycled rubber), each
   as a list of ids. recipeOf gives an item's recipe, or null
   where it has none (or none decided yet) */
function recipeLoops(ids, recipeOf) {
  var index = {}, low = {}, onStack = {}, stack = [], next = 0, loops = [];
  function visit(id) {
    index[id] = low[id] = next++;
    stack.push(id); onStack[id] = true;
    var r = recipeOf(id), self = false, k;
    if (r) for (k in r.in) {
      if (k === id) self = true;
      if (!ITEMS[k]) continue;
      if (index[k] === undefined) { visit(k); low[id] = Math.min(low[id], low[k]); }
      else if (onStack[k]) low[id] = Math.min(low[id], index[k]);
    }
    if (low[id] !== index[id]) return;
    var group = [], at;
    do { at = stack.pop(); onStack[at] = false; group.push(at); } while (at !== id);
    if (group.length > 1 || self) loops.push(group);
  }
  ids.forEach(function (id) { if (index[id] === undefined) visit(id); });
  return loops;
}
/* does a loop put out more of its items than it takes back in?
   Only then can it deliver anything: every item can be made at
   one unit net with finite, positive amounts of all of them */
function loopGains(loop, recipeOf) {
  var made = solveLinear(loop.map(function (id) {
    return loop.map(function (by) {
      var r = recipeOf(by);
      return (id === by ? 1 : 0) - (r.in[id] || 0) / r.out;
    });
  }), loop.map(function () { return 1; }));
  return !!made && made.every(function (x) { return x > 0 && x < 1e6; });
}
/* an assignment that cannot run because some of its recipes
   feed each other without a gain. A loop that gains is fine:
   solveMulti balances it */
function assignmentHasCycle(ovr) {
  function recipeOf(id) { return ovr[id] || (ITEMS[id] && ITEMS[id].recipe) || null; }
  return recipeLoops(Object.keys(ITEMS), recipeOf).some(function (loop) {
    return !loopGains(loop, recipeOf);
  });
}
/* one assignment's objective, or null when the assignment is
   not a buildable plan under the current mode. The vector
   leads with the reachability tier — in target mode with
   specified nodes, an assignment whose specified supplies
   cover the typed target (tier 0) always beats one they
   cannot cover (tier 1), whatever the clock grid does to
   either real rate; every other mode is tier 0 throughout —
   then the highest nominal rate first (among tier-1
   assignments that is the highest rate the specified
   supplies can reach, capped at the target)
   (negated, so smaller still wins): the pure rate when
   a configuration there is exact or within the 1ppm
   clock tolerance, else the exact clock-grid scaled
   rate, grouping totals included, evaluated with the
   same configuration search applyCleanFlows runs
   (manifold default with dedicated plate grouping as
   the exception, at every clock cap at or below the
   selected one, over the boundary starting rates when
   the exact scale still loses over 1%) — then an exact
   plan over a tolerance one, then the smallest maximum
   error in ppm, then fewest steps, fewest installed
   machines (grouped producers as their groups, as the
   layout counts them), and fewest foundations, all at
   that assignment's own nominal rate. In
   node-limit mode the pure rate is the assignment's limit
   rate; a fresh node-limit assignment that needs a resource
   outside the specified ones — or any assignment while
   nothing is specified — is infeasible and scores null, so
   the searches exclude it. An assignment that consumes no
   specified resource is not node-limited at all; it scores
   at the target rate, the rate the plan would fall back to.
   An assignment with no grid scale at all scores null, like
   any other infeasible one. The res rows are scaled copies
   (the solver's rows are never mutated), so the grouping
   the objective reads is the grouping at the real rate */
function objectiveOf(res, scaleRate, prio, bar) {
  /* the alternate search scores the plain automatic
     specification and the fewest-nodes specified subset;
     a rescue composition is the final plan's own choice,
     never a trial's */
  autoSpecOverride = null;
  usedSpecOverride = null;
  var cond = layoutTransportPin || { tier: state.tier, useTierAlt: state.useTierAlt };
  var pureRate, tier = 0;
  if (prio) {
    /* res already stands at the nominal priority demands:
       priority rows secured top-down, unchecked scaled into
       the remainder. The objective leads with each priority
       row's nominal secured rate in row order — nominal, not
       clock-factored, so a sub-0.1% grid scale-down on one
       assignment cannot outweigh any unchecked scale on
       another (the priority rows stand at their typed rate
       in both) — then the unchecked scale after the clock
       adjustment below (factor 1 under the tolerance, the
       grid scale otherwise), then the factor itself, then
       the usual exact / error / steps / machines /
       foundations order */
    pureRate = scaleRate;
  } else if (state.mode === "limit" && (specifiedNodeSupply() || !layoutNodePin)) {
    if (!layoutNodePin) {
      if (!specifiedNodeSupply()) return null;
      if (limitForbiddenRaws(res).length) return null;
    }
    var lr = limitRateFor(res, scaleRate);
    pureRate = lr ? lr.rate : state.rate;
  } else {
    pureRate = scaleRate;
    if (specifiedNodeSupply()) {
      var lr2 = limitRateFor(res, scaleRate);
      if (lr2) {
        if (!layoutLegacyTargetPin
            && lr2.rate < state.rate - 1e-9 * Math.max(1, state.rate)) tier = 1;
        if (lr2.rate < pureRate) pureRate = lr2.rate;
      }
    }
    /* the typed target caps the scored rate too, so no
       assignment is ever rewarded for producing past it
       (a legacy snapshot restore scores as it generated) */
    if (!layoutLegacyTargetPin && state.mode !== "limit"
        && pureRate > state.rate) pureRate = state.rate;
  }
  if (!(pureRate > 0) || !(scaleRate > 0)) return null;
  /* the last tiebreak: how many of the specified nodes
     this assignment actually runs at its pure rate, so a
     combination that reaches the same rate with fewer of
     the specified nodes wins only after reachability,
     real rate, steps, machines and foundations all tie */
  var usedNodes = 0;
  var specSrc = layoutNodeEditedPin || (layoutNodePin ? {} : nodeSpec);
  res.raws.forEach(function (r) {
    if (!specSrc[r.id] || !(r.rate > 0)) return;
    var used = layoutLegacyTargetPin ? specSrc[r.id]
      : usedNodeSpec(r.id, r.rate / scaleRate * pureRate, cond, specSrc[r.id]);
    Object.keys(used).forEach(function (k) { usedNodes += used[k] || 0; });
  });
  var pureFactor = pureRate / scaleRate;
  var prioErrO = null;
  /* node maximization (the ノード最大化 switch): how much of
     the specified nodes this assignment runs at a given
     factor — the number of specified resource types it
     actually consumes, the sum of the per-type utilisation
     (used / specified supply, capped at 1 per type, every
     type weighted alike), and the least-used type's
     utilisation. Only specified supplies count; with
     nothing specified every metric is 0 and the switch
     changes nothing. The metrics lead the objective (after
     the reachability tier and, in a priority plan, the
     secured priority rates, which are never traded away),
     ahead of the target rate and the step / machine /
     foundation counts, so an ON search prefers a
     combination that runs more of the specified nodes even
     at a lower target rate or with more steps. OFF, the
     vector is exactly the one it has always been. */
  var nodeMaxSupply = state.nodeMaximize ? specifiedNodeSupply() : null;
  function nodeMaxMetrics(factor) {
    if (!nodeMaxSupply) return [0, 0, 0];
    var rawById = {};
    res.raws.forEach(function (r) { rawById[r.id] = r.rate; });
    var types = 0, total = 0, least = null;
    Object.keys(nodeMaxSupply).forEach(function (id) {
      var cap = nodeMaxSupply[id];
      if (!(cap > 0)) return;
      var util = Math.min(1, (rawById[id] || 0) * factor / cap);
      if (util > 1e-9) types++;
      total += util;
      if (least === null || util < least) least = util;
    });
    return [-types, -total, -(least || 0)];
  }
  function objVector(factor, exactFlag, ppm, cnt, found) {
    if (!prio) {
      var head = [tier];
      if (state.nodeMaximize) head = head.concat(nodeMaxMetrics(factor));
      return head.concat([-scaleRate * factor, exactFlag, ppm,
        res.rows.length, cnt, found, usedNodes]);
    }
    var v = [tier];
    targetList().forEach(function (t) {
      if (isPriorityRow(t) && t.rate > 0)
        v.push(-(prio.actual[t.id] || 0));
    });
    if (state.nodeMaximize) v = v.concat(nodeMaxMetrics(factor));
    if (prio.apportion) {
      /* the unchecked scales' shareScore first (their sum
         under an allocation pin), then the scales
         smallest-first as the tiebreak: an assignment that
         produces far more of most targets (and runs far
         more of the specified nodes) must not lose to one
         whose worst-off target is a hair higher while the
         rest fall well behind — the water-filling itself
         already raises the smallest scale first inside
         each assignment. Nominal scales, like the priority
         rows above, so a clock grid scale-down cannot
         outweigh the ratio search. Under the legacy pin
         only the no-number rows carry scales in the
         objective, as generated */
      var xs = targetList()
        .filter(function (t) {
          return layoutAllocPin === "legacy"
            ? !!t.noSet : !isPriorityRow(t);
        })
        .map(function (t) {
          return prio.apportion.scales[t.id] || 0;
        })
        .sort(function (a, b) { return a - b; });
      v.push(layoutAllocPin
        ? -xs.reduce(function (s, x) { return s + x; }, 0)
        : -shareScore(prio.apportion.scales));
      xs.forEach(function (x) { v.push(-x); });
    } else v.push(-(prio.q || 0) * factor);
    v.push(-factor, exactFlag, ppm, res.rows.length, cnt, found,
      usedNodes);
    return v;
  }
  /* what this assignment could score at the very best: its
     pure rate, exact, with no machines at all. Where bar (the
     objective to beat) is better even than that, the clock
     search below cannot change the outcome and is skipped;
     the optimistic vector stands in, worse than bar by
     construction */
  if (bar && layoutClockPin !== "legacy") {
    var ideal = objVector(pureFactor, 0, 0, 0, 0);
    if (objBetter(bar, ideal)) return ideal;
  }
  function scaledRes(f, capVariant) {
    var prevClockCap = clockCapPin;
    clockCapPin = capVariant;
    try {
      var rows = res.rows.map(function (r) {
        var cp = clockPlan(r.produced * f, r.outRate, r.isTarget, r);
        var copy = {};
        Object.keys(r).forEach(function (k) { copy[k] = r[k]; });
        copy.produced = r.produced * f;
        copy.machines = r.machines * f;
        copy.count = cp.count; copy.clock = cp.clock; copy.cp = cp;
        copy.shards = cp.shards;
        return copy;
      });
      return { rows: rows,
        raws: res.raws.map(function (r) { return { id: r.id, rate: r.rate * f }; }),
        surplus: res.surplus.map(function (r) { return { id: r.id, rate: r.rate * f }; }) };
    } finally {
      clockCapPin = prevClockCap;
    }
  }
  function countsFor(sr, mode, capVariant, groups) {
    if (!groups) {
      var liteCond = { tier: cond.tier, useTierAlt: cond.useTierAlt, lite: true };
      groups = planGroups({ res: sr, rate: scaleRate, groupMode: mode, clockCap: capVariant },
        sr.rows.slice(), liteCond).map;
    }
    var cnt = 0, found = 0;
    sr.rows.forEach(function (r) {
      var g = groups[r.itemId || r.id];
      if (g && g.producer === r) {
        g.groups.forEach(function (gr) {
          cnt += gr.count;
          found += stageFoundations(r.machine, gr.count).count;
        });
      } else {
        cnt += r.count;
        found += stageFoundations(r.machine, r.count).count;
      }
    });
    return { cnt: cnt, found: found };
  }
  if (layoutClockPin === "legacy") {
    var flows = [], clocks = [];
    res.rows.forEach(function (r) {
      clocks.push(clockPlan(r.produced * pureFactor, r.outRate).each);
      flows.push(r.produced * pureFactor);
      Object.keys(r.inputs || {}).forEach(function (k) {
        flows.push(r.machines * pureFactor * r.inputs[k]);
      });
      if (r.by) Object.keys(r.by).forEach(function (k) {
        flows.push(r.machines * pureFactor * r.by[k]);
      });
    });
    res.raws.forEach(function (r) {
      flows.push(r.rate * pureFactor);
      var c = extractorGridClock(r.id, r.rate * pureFactor, cond);
      if (c != null) clocks.push(c);
    });
    res.surplus.forEach(function (r) { flows.push(r.rate * pureFactor); });
    var lf = pureFactor * flowScaleFor(flows, clocks).scale;
    var lcap = layoutCapPin != null ? layoutCapPin : effectiveOcCap();
    var lsr = scaledRes(lf, lcap);
    var lc = countsFor(lsr, "bundle", lcap);
    var legacyHead = [tier];
    if (state.nodeMaximize)
      legacyHead = legacyHead.concat(nodeMaxMetrics(lf));
    return legacyHead.concat([-scaleRate * lf, 0, 0,
      res.rows.length, lc.cnt, lc.found, usedNodes]);
  }
  /* the nominal rate first: a configuration at the pure
     rate that is exact or within the 1ppm tolerance
     beats every scaled-down exact rate, exact before
     tolerance, then the smaller error, then machines
     and foundations (the steps are this assignment's
     own either way). Every cap is read, since a lower
     cap's grouping can be exact where the selected
     cap's is only within tolerance */
  if (clockToleranceMode()) {
    var tolCapsO = layoutClockPin
      ? [layoutCapPin != null ? layoutCapPin : effectiveOcCap()]
      : capVariants().slice().reverse();
    var tolBestO = null, fallbackO = null;
    tolCapsO.forEach(function (capVariant) {
      var sr = scaledRes(pureFactor, capVariant);
      var err = clockErrorFor(sr, pureRate, "plate8", capVariant,
        prio ? scaleDemands(prio.demands, pureFactor) : null);
      if (!err) return;
      var counts = countsFor(sr, "plate8", capVariant, err.groups);
      var cand = { err: err, cnt: counts.cnt, found: counts.found };
      if (prio && isFinite(err.ppm)
          && (!prioErrO || cand.err.ppm < prioErrO.err.ppm - 1e-9
            || (Math.abs(cand.err.ppm - prioErrO.err.ppm) <= 1e-9
              && (cand.cnt < prioErrO.cnt
                || (cand.cnt === prioErrO.cnt
                  && cand.found < prioErrO.found)))))
        prioErrO = cand;
      function betterThan(b) {
        return !b
          || (cand.err.exact !== b.err.exact ? cand.err.exact
            : Math.abs(cand.err.ppm - b.err.ppm) > 1e-9
              ? cand.err.ppm < b.err.ppm
              : cand.cnt !== b.cnt ? cand.cnt < b.cnt
              : cand.found < b.found);
      }
      if (err.ppm > clockErrorLimitFor(res) + 1e-9) {
        if (clockFallbackMode()
            && err.ppm <= CLOCK_ERROR_FALLBACK_PPM + 1e-9
            && betterThan(fallbackO)) fallbackO = cand;
        return;
      }
      if (betterThan(tolBestO)) tolBestO = cand;
    });
    if (tolBestO) {
      return objVector(pureFactor, tolBestO.err.exact ? 0 : 1,
        tolBestO.err.ppm, tolBestO.cnt, tolBestO.found);
    }
  }
  /* the grid factor one configuration settles at from a
     starting factor, iterating while the grouping moves,
     exactly as applyClockGrid does with re-solves (scaling
     the rows is the same arithmetic: every flow is linear
     in the rate) */
  function gridFactor(mode, startFactor, capVariant) {
    var f = startFactor, i;
    for (i = 0; i < 16; i++) {
      var sr = scaledRes(f, capVariant);
      var fc = planFlowsClocks({ res: sr, rate: scaleRate * f, groupMode: mode, clockCap: capVariant }, true);
      var s = clockGridScale(fc.totals);
      if (s == null) return null;
      if (s >= 1 - 1e-12) return { factor: f, res: sr, mode: mode, capVariant: capVariant, groups: fc.groups };
      f *= s;
    }
    return null;
  }
  function betterCand(a, b) {
    if (!b) return !!a;
    if (!a) return false;
    if (Math.abs(a.factor - b.factor) > 1e-12) return a.factor > b.factor;
    var ca = countsFor(a.res, a.mode, a.capVariant, a.groups), cb = countsFor(b.res, b.mode, b.capVariant, b.groups);
    if (ca.cnt !== cb.cnt) return ca.cnt < cb.cnt;
    return ca.found < cb.found;
  }
  var best = null;
  var configs = layoutClockPin
    ? [{ mode: layoutClockPin,
        capVariant: layoutCapPin != null ? layoutCapPin : effectiveOcCap() }]
    : capVariants().map(function (capVariant) {
        return { mode: "plate8", capVariant: capVariant };
      });
  /* the selected cap first; the lower caps are evaluated
     when they could still gain more than 0.01% of the pure
     rate (or the selected cap found nothing) — below that
     the possible gain is bounded by the selected cap's own
     loss, and grouping every assignment at every cap is
     what made the small search crawl. The final plan
     (applyCleanFlows) always searches every cap, so the
     displayed rate stays monotone in the cap */
  var ordered = configs.slice().sort(function (a, b) {
    return b.capVariant - a.capVariant;
  });
  ordered.forEach(function (cfg, idx) {
    if (idx > 0 && best && best.factor >= pureFactor * 0.9999) return;
    var cand = gridFactor(cfg.mode, pureFactor, cfg.capVariant);
    if (betterCand(cand, best)) best = cand;
  });
  /* the rounded clocks within the 0.01% fallback, over an
     exact scale that cuts more, as in applyCleanFlows */
  if (fallbackO && (!best || clockScaleTooDeep(best.factor / pureFactor))) {
    return objVector(pureFactor, 1, fallbackO.err.ppm,
      fallbackO.cnt, fallbackO.found);
  }
  if (!best || best.factor < pureFactor * 0.99) {
    /* boundary starting rates, as in applyCleanFlows,
       bounded per configuration for search speed */
    configs.forEach(function (cfg) {
      var bfs = boundaryFactors(
        { res: scaledRes(pureFactor, cfg.capVariant) }, cfg.capVariant).slice(0, 12);
      for (var bi = 0; bi < bfs.length; bi++) {
        if (best && best.factor >= pureFactor * 0.99) break;
        if (best && pureFactor * bfs[bi] <= best.factor) continue;
        var cand2 = gridFactor(cfg.mode, pureFactor * bfs[bi], cfg.capVariant);
        if (betterCand(cand2, best)) best = cand2;
      }
    });
  }
  if (!best) {
    /* a priority assignment whose nominal clocks miss the
       1ppm limit and whose grouping has no exact grid scale
       still stands at its nominal demands in the final plan
       (the rounded-clock fallback), so it scores there with
       exactFlag 2 and its real error instead of dropping out
       of the search and losing the priority securing */
    if (prio && prioErrO)
      return objVector(pureFactor, 2, prioErrO.err.ppm,
        prioErrO.cnt, prioErrO.found);
    return null;
  }
  var counts = countsFor(best.res, best.mode, best.capVariant, best.groups);
  return objVector(best.factor, 0, 0, counts.cnt, counts.found);
}
function evalAssignment(ovr, demands) {
  var ev = evalAssignmentSoft(ovr, demands);
  return ev.feasible ? { obj: ev.obj, res: ev.res } : null;
}
/* the same evaluation without dropping an infeasible
   assignment: the small search descends through infeasible
   ground when the standard plan itself cannot be made from
   the specified resources, so it needs the forbidden inputs
   and a penalty to repair by — fewest forbidden resources,
   then the least forbidden demand per unit of target, then
   fewest steps. A cycle or a phantom raw (an item with no
   recipe in the data at all; a research-gated item is a
   legitimate raw input outside node-limit mode) is the
   worst penalty there is. */
function evalAssignmentSoft(ovr, demands, bar) {
  if (assignmentHasCycle(ovr)) {
    return { feasible: false, obj: null, res: null, forbidden: [],
             penalty: [Infinity, Infinity, Infinity] };
  }
  var prio = allocationActive() ? prioritySolve(ovr) : null;
  var effDemands = prio ? prio.demands : demands;
  var res = solveMulti(effDemands, { targetId: state.target, targetIds: targetIdsOf(effDemands), ovr: ovr });
  /* a loop whose amounts never settle is no plan either */
  var i, phantom = !res.settled;
  for (i = 0; i < res.raws.length; i++) {
    if (!ITEMS[res.raws[i].id].raw && !ITEMS[res.raws[i].id].recipe) phantom = true;
  }
  var forbidden = prio ? prio.priorityForbidden.slice()
    : limitForbiddenRaws(res);
  var obj = phantom || (prio && prio.priorityForbidden.length)
    || (prio && !(prio.repRate > 0)) ? null
    : objectiveOf(res, prio ? prio.repRate : demands[state.target],
        prio, bar);
  if (!obj && prio) {
    /* penalty guidance reads the typed chain, so the descent
       can repair a priority chain that needs an unspecified
       resource; a zero-rate priority plan is feasible as a
       diagnosis but never an incumbent */
    res = solveMulti(demands, { targetId: state.target,
      targetIds: targetIdsOf(demands), ovr: ovr });
    forbidden = limitForbiddenRaws(res);
    if (prio.priorityForbidden.length)
      forbidden = prio.priorityForbidden.slice();
  }
  if (obj) return { feasible: true, obj: obj, res: res, forbidden: [], penalty: null };
  var scale = demands[state.target] > 0 ? demands[state.target] : 1;
  var demandSum = 0;
  res.raws.forEach(function (r) {
    if (forbidden.indexOf(r.id) !== -1) demandSum += r.rate / scale;
  });
  return { feasible: false, obj: null, res: res, forbidden: forbidden,
           penalty: phantom ? [Infinity, Infinity, res.rows.length]
                            : [forbidden.length, demandSum, res.rows.length] };
}
function objBetter(a, b) {
  for (var i = 0; i < a.length; i++) {
    if (Math.abs(a[i] - b[i]) > 1e-9) return a[i] < b[i];
  }
  return false;
}
/* is soft evaluation a strictly better than b? Feasible beats
   infeasible; two feasible compare by objective, two
   infeasible by penalty. */
function softBetter(a, b) {
  if (!a) return false;
  if (!b) return true;
  if (a.feasible !== b.feasible) return a.feasible;
  return objBetter(a.feasible ? a.obj : a.penalty, b.feasible ? b.obj : b.penalty);
}
/* the alternate-search candidates: every item reachable from
   the target through the standard recipes and the inputs of
   the usable alternates, that has a usable alternate of its
   own, in breadth-first order from the target. Usable is
   altUsable's three gates, so the closure widens over the
   acquired alternates normally and over every alternate
   while "include unacquired" is on, with the tier and
   research gates applied separately either way. Coal and
   biomass stay locked out, inputs included. */
function altClosureCandidates() {
  var locked = { coal: true, biomass: true };
  var seen = {}, order = [], queue = targetList().map(function (t) { return t.id; });
  while (queue.length) {
    var id = queue.shift();
    if (seen[id]) continue;
    seen[id] = true;
    order.push(id);
    var inputSets = [];
    if (!locked[id]) (ALT_BY_OUT[id] || []).forEach(function (a) {
      if (altUsable(a.id)) inputSets.push(a.in);
    });
    var std = ITEMS[id] && ITEMS[id].recipe;
    if (std && !(BASE_RESEARCH[id] && !state.useUnresearchedAlt
        && !researchNameDone(BASE_RESEARCH[id]))) inputSets.push(std.in);
    inputSets.forEach(function (ins) {
      for (var k in ins) if (!seen[k]) queue.push(k);
    });
  }
  return order.filter(function (id) {
    return !locked[id] && ITEMS[id] && !ITEMS[id].raw
      && (ALT_BY_OUT[id] || []).some(function (a) { return altUsable(a.id); });
  });
}
