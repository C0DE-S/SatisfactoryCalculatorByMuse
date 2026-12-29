/* ================= alternate recipe gates ================= */
/* an alternate recipe is usable in the calculation when it
   passes all three gates: its required tier is at or below the
   tier cap, it is acquired, and its prerequisite MAM research
   (if any) is complete. Each gate has a matching "include"
   setting under the depth slider that lifts it: the tier cap
   becomes 9, unacquired alternates count as acquired, and
   unresearched ones count as researched. The tier gate is the
   entrance — an alternate above the cap never passes, whatever
   the other settings say.
   A selected alternate that is not usable falls back to the
   standard recipe / mining (see the effective* functions). */
function tierCap() { return state.useTierAlt ? 9 : state.tier; }
function researchNameDone(name) {
  var n = MAM_BY_NAME[name];
  return !!(n && researchDone[n.id]);
}
/* an alternate's prerequisite gate: ALT_ROUTES lists every
   dependency the game file puts on the alternate's schematic
   (mRequireAllSchematicsToBePurchased), so all of them must
   hold — a research entry when that node is complete, a
   milestone entry when its tier is at or below the current
   cap. No entries means no prerequisite. (The tier gate in
   altUsable already covers the milestone entries; the
   research entries are what this adds.) */
function altResearchOk(id) {
  var routes = ALT_ROUTES[id] || [];
  var cap = tierCap();
  for (var i = 0; i < routes.length; i++) {
    var r = routes[i];
    if (r.t != null) { if (r.t > cap) return false; }
    else if (r.r && !researchNameDone(r.r)) return false;
  }
  return true;
}
/* a few entries of the alternate table are second standard
   recipes of their item (residual plastic / rubber / fuel):
   their milestone unlocks them, no hard drive is involved, so
   only the tier gate applies */
function altOwned(id) {
  return !!altAcquired[id] || !!(ALT_BY_ID[id] && ALT_BY_ID[id].std);
}
function altUsable(id) {
  var t = ALT_TIER[id];
  if (t != null && t > tierCap()) return false;
  if (!altOwned(id) && !state.useUnacquiredAlt) return false;
  if (!state.useUnresearchedAlt && !altResearchOk(id)) return false;
  return true;
}
/* node-limit mode makes the target from the specified
   resources only: a resource the user actually edited a node
   count for is usable up to that supply, and every other raw
   input — an unspecified node resource and the
   hand-gathered materials, which have no specification to
   edit — makes an assignment infeasible. With nothing
   specified at all the plan is a diagnosis ("specify the
   resources to use"), never a fall back to the target rate.
   The one exception is a restored layout: its recorded
   effective node counts are the usable resources (the
   supplies that had no specification when it was generated
   stay as they were), the limit still reads only the edited
   counts, and the layout comes back as generated. In target
   mode the typed rate is a hard cap and unspecified
   resources are covered automatically, but a specified
   resource still caps the plan at its supply: the plan runs
   at the smaller of the target and the specified supply's
   limit rate, and whether the target is reachable from the
   specified nodes (and what falls short when it is not)
   rides on the plan as targetCheck. The limit rate for one
   assignment is
   the smallest supply / unit-demand over the specified
   resources the chain really consumes; the resource that
   binds is the bottleneck. A feasible chain that consumes
   no specified resource at all (its inputs are covered by
   byproducts, or it has none) is not node-limited, so it
   runs at the target rate. */
function specifiedNodeSupply() {
  /* while a saved layout regenerates, layoutNodePin holds the
     effective (automatic-inclusive) counts for the extraction
     display; the limit must read only the edited counts, kept
     apart in layoutNodeEditedPin */
  var src = layoutNodeEditedPin || (layoutNodePin ? {} : nodeSpec);
  var cond = layoutTransportPin || { tier: state.tier, useTierAlt: state.useTierAlt };
  var out = {}, any = false;
  Object.keys(src).forEach(function (id) {
    var kind = nodeKind(id);
    if (!kind) return;
    out[id] = specifiedSupplyCap(id, src[id], cond);
    any = true;
  });
  return any ? out : null;
}
function limitRateFor(res, scaleRate) {
  var supply = specifiedNodeSupply();
  if (!supply || !(scaleRate > 0)) return null;
  var best = null;
  res.raws.forEach(function (r) {
    if (!(r.id in supply) || !(r.rate > 0)) return;
    var rate = supply[r.id] / (r.rate / scaleRate);
    if (!best || rate < best.rate) best = { rate: rate, bottleneck: r.id, supply: supply[r.id] };
  });
  return best;
}
/* target mode's reachability check for one solved chain at
   scaleRate: null when nothing is specified; otherwise
   whether the specified supplies cover the chain's needs at
   the typed target, the supply-limited rate and its
   bottleneck, and each specified resource that falls short
   at the target (need / supply / shortfall). A chain that
   consumes no specified resource is reachable with
   consumed false — the specification simply does not bind */
function targetCheckFor(res, scaleRate) {
  var supply = specifiedNodeSupply();
  if (!supply || !(scaleRate > 0) || !(state.rate > 0)) return null;
  var lr = limitRateFor(res, scaleRate);
  var shortages = [];
  res.raws.forEach(function (r) {
    if (!(r.id in supply) || !(r.rate > 0)) return;
    var need = r.rate / scaleRate * state.rate;
    if (need > supply[r.id] + 1e-9 * Math.max(1, supply[r.id])) {
      shortages.push({ id: r.id, need: need, supply: supply[r.id],
        short: need - supply[r.id] });
    }
  });
  return { reachable: shortages.length === 0,
    consumed: !!lr,
    limitRate: lr ? lr.rate : null,
    bottleneck: lr ? lr.bottleneck : null,
    supply: lr ? lr.supply : null,
    shortages: shortages };
}
/* may this raw input be used at all under the current mode?
   Fresh node-limit: only an edited node specification makes
   a resource usable. Restoring a layout: the recorded
   effective counts (and the edited counts) are usable, and
   a supply that never had a specification — hand-gathered,
   a research-gated intermediate taken as a raw input, and
   nitrogen in a snapshot recorded before it could be
   specified — stays usable so the generated layout is
   reproduced. Every other mode: everything is usable. */
function limitAllowedRaw(id) {
  if (state.mode !== "limit") return true;
  var kind = nodeKind(id);
  if (layoutNodePin) {
    if (layoutNodePin[id] || (layoutNodeEditedPin && layoutNodeEditedPin[id])) return true;
    return !kind || kind === "nitrogen";
  }
  var src = layoutNodeEditedPin || nodeSpec;
  return !!src[id] && !!kind;
}
/* the raw inputs of one solved assignment that node-limit
   mode forbids, in the solver's order; empty outside the
   mode and for a feasible assignment. The check is on the
   net raw demand, so an input a byproduct fully covers
   does not forbid the assignment. */
function limitForbiddenRaws(res) {
  var out = [];
  if (state.mode !== "limit" || !res) return out;
  res.raws.forEach(function (r) {
    if (r.rate > 1e-9 && !limitAllowedRaw(r.id)) out.push(r.id);
  });
  return out;
}
function searchScaleRate() { return state.rate > 0 ? state.rate : 1; }
/* every material flow and clock a plan actually runs at:
   the raw totals, each step's input / output / byproduct
   totals (the final product included), a dedicated-line
   producer's group demands and their input / byproduct
   totals, and any surplus; each step's shared clock (the
   groups' clocks instead of the whole step's, which no
   machine runs at); and the total clocks the 0.0001%
   grid constrains — each step's machine-equivalents, or
   each dedicated-line group's instead of the whole
   step's, plus each raw resource's extractor clock,
   automatic and specified alike (every extractor on
   those nodes runs at it, so the one uniform clock is
   the whole constraint; no per-unit split is needed
   or used) */
function planFlowsClocks(plan, lite) {
  var cond = layoutTransportPin || { tier: state.tier, useTierAlt: state.useTierAlt };
  if (lite) cond = { tier: cond.tier, useTierAlt: cond.useTierAlt, lite: true };
  var groups = planGroups(plan, plan.res.rows.slice(), cond).map;
  var flows = [], clocks = [], totals = [];
  plan.res.rows.forEach(function (r) {
    flows.push(r.produced);
    Object.keys(r.inputs || {}).forEach(function (k) {
      flows.push(r.machines * r.inputs[k]);
    });
    if (r.by) Object.keys(r.by).forEach(function (k) {
      flows.push(r.machines * r.by[k]);
    });
    var grp = groups[r.itemId || r.id];
    if (grp && grp.producer === r) {
      grp.groups.forEach(function (g) {
        clocks.push(g.clock);
        totals.push(g.demand / r.outRate);
        flows.push(g.demand);
        var units = g.demand / r.outRate;
        Object.keys(r.inputs || {}).forEach(function (k) {
          flows.push(units * r.inputs[k]);
        });
        if (r.by) Object.keys(r.by).forEach(function (k) {
          flows.push(units * r.by[k]);
        });
      });
    } else { clocks.push(r.clock); totals.push(r.machines); }
  });
  plan.res.raws.forEach(function (r) {
    flows.push(r.rate);
    var c = extractorGridClock(r.id, r.rate, cond);
    if (c != null) { clocks.push(c); totals.push(c); }
  });
  plan.res.surplus.forEach(function (r) { flows.push(r.rate); });
  /* a machine at the lowest clock waits out the difference, so
     it asks nothing of the grid */
  totals = totals.filter(function (t) { return !clockFloored(t); });
  return { flows: flows, clocks: clocks, totals: totals, groups: groups };
}
/* the flow error of running one solved chain at the
   nominal rate with every total clock on the grid (see
   the clock section note): each step / dedicated-line
   group total takes its nearest grid value (the final
   step floored, so actual production never passes the
   nominal rate, and any total floored where rounding
   up would pass a belt / pipe line cap), each
   extractor its nearest (never past 100%, so
   extraction never passes the nodes' supply, floored
   at a line cap likewise), and every material's
   actual supply and
   consumption are recomputed from those clocks. The
   error is the largest relative imbalance over the
   materials that are meant to balance — intermediate
   and raw materials, byproducts fed back into the
   chain, and the final product against the nominal
   rate. An intentionally surplus byproduct counts only
   if the actual supply would starve its consumers, and
   a hand-gathered / external supply, which adjusts to
   whatever is consumed, does not count at all. A
   rounding that would push a belt / pipe line past its
   cap floors to the grid value below instead
   (clockUnitsFor / extractorClockUnits), so capacity
   is never part of the tolerance; a configuration
   whose combined flows still cross a cap is rejected
   (ppm Infinity) and the exact search decides
   instead. exact says every total
   already stood on the grid; exactSteps /
   exactExtractors split that, so applyCleanFlows can
   tell whether a different automatic node composition
   could still make the plan exact. Null outside the
   tolerance rule */
/* the largest flow error a plan may stand at its nominal rate
   with. A mixed plan runs some recipes for a small share only,
   and one 0.0001% clock step is a larger part of a small step's
   flow, so 1ppm is out of its reach; 0.01% is still far below
   anything a belt shows, against the output the mix gains */
function clockErrorLimitFor(res) {
  return res.rows.some(function (r) { return r.itemId && r.id !== r.itemId; })
    ? CLOCK_ERROR_LIMIT_MIX_PPM : CLOCK_ERROR_LIMIT_PPM;
}
function clockErrorFor(res, rate, mode, capVariant, demandsOverride) {
  if (!clockToleranceMode() || !(rate > 0) || !res) return null;
  var cond = layoutTransportPin
    || { tier: state.tier, useTierAlt: state.useTierAlt };
  var liteCond = { tier: cond.tier, useTierAlt: cond.useTierAlt, lite: true };
  var cap = capVariant != null ? capVariant : effectiveOcCap();
  var prevCap = clockCapPin, prevCapTier = transportCapTier;
  clockCapPin = cap;
  transportCapTier = cond.useTierAlt ? 9 : cond.tier;
  try {
    var groups = planGroups(
      { res: res, rate: rate, groupMode: mode, clockCap: cap },
      res.rows.slice(), liteCond).map;
    var supplyIdeal = {}, supplyActual = {};
    var consumeIdeal = {}, consumeActual = {};
    var external = {}, grouped = {};
    var exactSteps = true, exactExtractors = true, rejected = false;
    function add(map, id, v) { map[id] = (map[id] || 0) + v; }
    function lineOverCap(rates, fluid, f) {
      var capF = topCap(fluid);
      return (rates || []).some(function (r) {
        return r <= capF + 1e-9 && r * f > capF + 1e-9;
      });
    }
    function entity(row, demand, floorOnly) {
      var iid = row.itemId || row.id;
      var total = demand / row.outRate;
      if (!(total > 0)) return;
      var f = 1;
      if (!clockFloored(total)) {
        var units = clockUnitsFor(row, demand, floorOnly, cap);
        var count = Math.max(1, Math.ceil(total / lineClockCap(row, cap) - 1e-9));
        if (Math.abs(total / CLOCK_UNIT - units) > 0.02) exactSteps = false;
        if (units < count) { rejected = true; return; }
        f = units * CLOCK_UNIT / total;
      }
      add(supplyIdeal, iid, demand);
      add(supplyActual, iid, demand * f);
      var maxFlow = demand, minCap = topCap(!!ITEMS[iid].fluid);
      Object.keys(row.inputs || {}).forEach(function (k) {
        var ideal = total * row.inputs[k];
        add(consumeIdeal, k, ideal);
        add(consumeActual, k, ideal * f);
        if (ideal > maxFlow) maxFlow = ideal;
        minCap = Math.min(minCap, topCap(!!ITEMS[k].fluid));
      });
      if (row.by) Object.keys(row.by).forEach(function (k) {
        var ideal = total * row.by[k];
        add(supplyIdeal, k, ideal);
        add(supplyActual, k, ideal * f);
        if (ideal > maxFlow) maxFlow = ideal;
        minCap = Math.min(minCap, topCap(!!ITEMS[k].fluid));
      });
      /* a line can only cross its cap when this entity
         rounds up and some flow already runs near a
         cap; only then read the plate's line split */
      if (f > 1 && maxFlow > minCap * 0.999999) {
        var pseudo = { id: row.id, itemId: iid, machine: row.machine,
          produced: demand, machines: total, count: count,
          cp: clockPlan(demand, row.outRate, floorOnly, row),
          inputs: row.inputs, by: row.by || null, outRate: row.outRate };
        var info = stageLineCounts(pseudo);
        if (lineOverCap(info.lineOut, !!ITEMS[iid].fluid, f)) rejected = true;
        info.inputs.forEach(function (inp) {
          if (lineOverCap(inp.lineRates, inp.fluid, f)) rejected = true;
        });
        info.bys.forEach(function (by) {
          if (lineOverCap(by.lineRates, by.fluid, f)) rejected = true;
        });
      }
    }
    res.rows.forEach(function (r) {
      var grp = groups[r.itemId || r.id];
      if (grp && grp.producer === r) {
        grouped[r.itemId || r.id] = true;
        grp.groups.forEach(function (g) { entity(r, g.demand, false); });
      } else entity(r, r.produced, !!r.isTarget);
    });
    res.raws.forEach(function (r) {
      var kind = nodeKind(r.id);
      if (!kind) { external[r.id] = true; return; }
      var spec = effectiveNodeSpec(r.id, r.rate, cond,
        layoutNodePin || nodeSpec);
      var supply = nodeSupply(r.id, spec, cond);
      if (!(supply > 0)
          || r.rate > supply + 1e-9 * Math.max(1, supply)) {
        rejected = true;
        return;
      }
      var idealClock = Math.min(1, r.rate / supply);
      if (clockFloored(idealClock)) {
        add(supplyIdeal, r.id, r.rate);
        add(supplyActual, r.id, r.rate);
        return;
      }
      var units = extractorClockUnits(r.id, r.rate, supply,
        spec, cond);
      if (Math.abs(idealClock / CLOCK_UNIT - units) > 0.02) {
        exactExtractors = false;
      }
      if (units < 1) { rejected = true; return; }
      var actualClock = units * CLOCK_UNIT;
      var actual = actualClock * supply;
      add(supplyIdeal, r.id, r.rate);
      add(supplyActual, r.id, actual);
      if (actual > r.rate) {
        var capF = topCap(!!ITEMS[r.id].fluid);
        var lines = Math.max(1, Math.ceil(r.rate / capF - 1e-9));
        if (actual > lines * capF + 1e-9) rejected = true;
        var rates = nodeRates(r.id, cond), maxUnit = 0;
        Object.keys(spec || {}).forEach(function (k) {
          if ((spec[k] || 0) > 0 && rates[k] > maxUnit) maxUnit = rates[k];
        });
        if (maxUnit * idealClock <= capF + 1e-9
            && maxUnit * actualClock > capF + 1e-9) rejected = true;
      }
    });
    var ppm = 0;
    /* a mixed plan runs whole resources out, so the summed
       flow of several rounded steps can sit a hair over the
       lines it fills exactly; the machines then wait for the
       belt within the same tolerance */
    var over = 1 + (clockErrorLimitFor(res) > CLOCK_ERROR_LIMIT_PPM
      ? CLOCK_ERROR_LIMIT_MIX_PPM * 1e-6 : 0);
    var mats = {};
    Object.keys(supplyIdeal).forEach(function (id) { mats[id] = true; });
    Object.keys(consumeIdeal).forEach(function (id) { mats[id] = true; });
    Object.keys(mats).forEach(function (id) {
      if (external[id]) return;
      var sI = supplyIdeal[id] || 0, sA = supplyActual[id] || 0;
      var cI = consumeIdeal[id] || 0, cA = consumeActual[id] || 0;
      if (!grouped[id] && !isTargetDemand(id)) {
        var capF = topCap(!!ITEMS[id].fluid);
        if (sI > 0 && sA > Math.max(1, Math.ceil(sI / capF - 1e-9)) * capF * over + 1e-9) rejected = true;
        if (cI > 0 && cA > Math.max(1, Math.ceil(cI / capF - 1e-9)) * capF * over + 1e-9) rejected = true;
      }
      var err;
      var tRate = demandsOverride
        ? (demandsOverride[id] || 0) : targetRateAt(id, rate);
      if (tRate > 0 && !layoutLegacyWastePin && sI - cI > tRate * (1 + 1e-9) + 1e-12) {
        /* a target that comes off as a byproduct in excess: what
           is over leaves on its own lines, and only too little of
           it would be an error */
        err = Math.max(0, tRate - (sA - cA)) / tRate;
      } else if (tRate > 0) {
        var capT = topCap(!!ITEMS[id].fluid);
        if (sA - cA > Math.max(1, Math.ceil(tRate / capT - 1e-9)) * capT * over + 1e-9) rejected = true;
        err = Math.abs((sA - cA) - tRate) / tRate;
      } else if (sI > cI * (1 + 1e-9) + 1e-12) {
        err = cI > 0 ? Math.max(0, cA - sA) / cI : 0;
      } else {
        err = Math.abs(sA - cA) / Math.max(sI, cI);
      }
      if (err * 1e6 > ppm) ppm = err * 1e6;
    });
    var exact = exactSteps && exactExtractors && !rejected;
    return { ppm: rejected ? Infinity : exact ? 0 : ppm,
      exact: exact, exactSteps: exactSteps,
      exactExtractors: exactExtractors, groups: groups };
  } finally {
    clockCapPin = prevCap;
    transportCapTier = prevCapTier;
  }
}
/* the coarsest unit on the relaxation ladder that every
   flow actually lands on, or null when some flow is off
   even 1/128 — read off the final plan, since a count
   or grouping change in the last re-solve can move a
   flow off the unit the scale was chosen at. The result
   note names this unit, so it never claims a cleaner
   unit than the flows stand on */
function flowUnitUsedFor(flows) {
  for (var qi = 0; qi < FLOW_QUANTA.length; qi++) {
    var q = FLOW_QUANTA[qi], clean = true;
    for (var i = 0; i < flows.length; i++) {
      var v = flows[i];
      if (!(v > 0) || !isFinite(v)) continue;
      if (Math.abs(v - Math.round(v / q) * q) > 1e-9 + 1e-12 * Math.abs(v)) {
        clean = false; break;
      }
    }
    if (clean) return q;
  }
  return null;
}
/* scale a solved plan down as a whole until every total
   clock stands on the 0.0001% grid (see the clock
   section note). Re-solving at the scaled rate keeps
   every displayed number — flows, counts, power, shards
   — at the rate that will actually run, extractors
   included: in node-limit mode the bottleneck miner
   underclocks below its nodes' maximum by the same
   factor, so the limit rate is the scaled one and
   plan.pureRate keeps the unscaled limit (or typed
   target) the loss is measured against. A count or a
   dedicated-line grouping can change at the scaled rate
   and move a group total off the grid, so this iterates
   until the grouping stands still on it; for the
   grouping it settles on, clockGridScale's scale is the
   largest feasible one at or below the starting rate.
   When that grouping has no feasible scale, or only a
   deep one, applyCleanFlows also tries other starting
   rates — where the grouping differs — and other
   grouping configurations, and keeps the best feasible
   rate it finds; that search only runs in that case, so
   an ordinary plan costs one lattice computation. A
   pre-clock-grid snapshot restore takes the legacy
   1/16-flow path instead, exactly as it was generated */
function applyClockGrid(plan, ovr, factor, mode, capVariant) {
  var total = factor, i, s;
  /* intermediate plans only need the solver rows and the
     grouping; the full plan (power included) is built
     once at the settled rate. The whole trial builds at
     capVariant, so its counts and grouping are that
     configuration's own */
  var rate = plan.rate * factor, res = null, totalsCount = 0;
  var baseDemands = plan.demands || targetDemandsAt(plan.rate);
  var prevClockCap = clockCapPin;
  clockCapPin = capVariant;
  try {
    for (i = 0; i < 16; i++) {
      var demands = scaleDemands(baseDemands, total);
      res = solveMulti(demands, { targetId: state.target, targetIds: targetIdsOf(demands), ovr: ovr });
      var totals = planFlowsClocks({ res: res, rate: rate, groupMode: mode, clockCap: capVariant }, true).totals;
      totalsCount = totals.length;
      s = clockGridScale(totals);
      if (s == null) return { ok: false, total: total, plan: null, totalsCount: totalsCount, mode: mode, capVariant: capVariant };
      if (s >= 1 - 1e-12) break;
      total *= s;
      rate *= s;
    }
    if (i >= 16) return { ok: false, total: total, plan: null, totalsCount: totalsCount, mode: mode, capVariant: capVariant };
    var next = runPlanAt(ovr, rate, scaleDemands(baseDemands, total));
    next.modeEff = plan.modeEff;
    next.limit = plan.limit;
    next.limitFallback = plan.limitFallback;
    next.targetCheck = plan.targetCheck;
    next.priorityInfo = plan.priorityInfo || null;
    next.pureDemands = plan.pureDemands || null;
    next.groupMode = mode;
    next.clockCap = capVariant;
    return { ok: true, total: total, plan: next, totalsCount: totalsCount, mode: mode, capVariant: capVariant };
  } finally {
    clockCapPin = prevClockCap;
  }
}
/* starting factors just under the boundaries where a
   grouping can change: a step's flow crossing a whole
   number of belt / pipe lines, and its machine count
   crossing an integer (at the clock cap or at 100%);
   and where an automatic extractor count can change:
   a raw need crossing a whole number of pure nodes
   (or water / nitrogen units), below which one fewer
   extractor covers the need at a different clock. The
   configuration just below such a boundary differs
   from the one at the pure rate, and its lattice can
   be far finer. Specified counts never move, so they
   contribute no boundary; pre-7 snapshots keep the
   boundary set they were generated with */
function boundaryFactors(plan, capVariant) {
  var cond = layoutTransportPin || { tier: state.tier, useTierAlt: state.useTierAlt };
  var prevCapTier = transportCapTier;
  transportCapTier = cond.useTierAlt ? 9 : cond.tier;
  var seen = {}, out = [];
  function add(f) {
    if (!(f > 0.85 && f < 1 - 1e-12)) return;
    var key = f.toFixed(10);
    if (seen[key]) return;
    seen[key] = true;
    out.push(f * (1 - 1e-9));
  }
  /* the whole numbers of steps below a total: from where add begins
     to take them, and only the last of millions (80 are kept) */
  function addSteps(step, total) {
    var n = total / step, k = Math.max(1, Math.floor(0.85 * n), Math.floor(n) - 400);
    for (; k * step < total; k++) add(k * step / total);
  }
  try {
    plan.res.rows.forEach(function (r) {
      addSteps(topCap(!!ITEMS[r.itemId || r.id].fluid), r.produced);
      addSteps(1, r.machines);
      var capClock = lineClockCap(r, capVariant != null ? capVariant : effectiveOcCap());
      addSteps(capClock, r.machines);
    });
    if (!layoutClockPin || layoutClockPin === "plate7"
        || layoutClockPin === "plate8"
        || layoutClockPin === "plate11"
        || layoutClockPin === "plate12"
        || layoutClockPin === "plate13") {
      var editedSrc = layoutNodeEditedPin
        || (layoutNodePin ? {} : nodeSpec);
      plan.res.raws.forEach(function (r) {
        var kind = nodeKind(r.id);
        if (!kind || !(r.rate > 0)) return;
        if (editedSrc[r.id] && !layoutLegacyTargetPin) {
          /* a specified resource runs its fewest covering
             nodes, so the used subset — and with it the
             extractor clock — changes where the scaled
             need crosses a purity-ordered prefix supply of
             the specification; those rates are grouping
             boundaries like an automatic count change */
          var specB = editedSrc[r.id], ratesB = nodeRates(r.id, cond);
          var prefix = 0;
          ["pure", "normal", "impure", "count"].forEach(function (k) {
            var cntB = specB[k] || 0;
            for (var bi2 = 0; bi2 < cntB; bi2++) {
              prefix += ratesB[k] || 0;
              if (prefix > 0 && prefix < r.rate) add(prefix / r.rate);
            }
          });
          return;
        }
        if (editedSrc[r.id]) return;
        if (layoutNodePin && layoutNodePin[r.id]) return;
        var rates = nodeRates(r.id, cond);
        var unitRate = kind === "water" ? rates.count : rates.pure;
        if (!(unitRate > 0)) return;
        var count = Math.ceil(r.rate / unitRate - 1e-9);
        for (var k2 = 1; k2 < count; k2++) {
          add(k2 * unitRate / r.rate);
        }
      });
    }
  } finally {
    transportCapTier = prevCapTier;
  }
  out.sort(function (a, b) { return b - a; });
  return out.slice(0, 80);
}
function applyCleanFlows(plan, ovr) {
  /* a previous plan's rescue composition never leaks into
     this plan's trials; the rescue below sets its own */
  autoSpecOverride = null;
  usedSpecOverride = null;
  if (!(plan.rate > 0)) return plan;
  if (layoutClockPin === "legacy") {
    var ltotal = 1, clockBase = null, finalFlows = null, i, q, next, fc;
    for (i = 0; i < 8; i++) {
      fc = planFlowsClocks(plan);
      q = flowScaleFor(fc.flows, fc.clocks, {
        minScale: Math.min(1, FLOW_MIN_SCALE / ltotal),
        clockMinScale: clockBase == null ? 0 : clockBase * FLOW_CLOCK_WINDOW / ltotal
      });
      if (q.scale >= 1 - 1e-12) { finalFlows = fc.flows; break; }
      if (q.clockStep != null) {
        if (clockBase == null) clockBase = ltotal * q.flowScale;
      } else clockBase = null;
      ltotal *= q.scale;
      next = runPlanAt(ovr, plan.rate * q.scale,
        plan.demands ? scaleDemands(plan.demands, q.scale) : null);
      next.modeEff = plan.modeEff;
      next.limit = plan.limit;
      next.limitFallback = plan.limitFallback;
      next.targetCheck = plan.targetCheck;
      next.priorityInfo = plan.priorityInfo || null;
      next.pureDemands = plan.pureDemands || null;
      plan = next;
    }
    plan.cleanScale = ltotal;
    plan.pureRate = plan.rate / ltotal;
    plan.clockGridOk = false;
    plan.clockErrorPpm = null;
    plan.clockExact = false;
    plan.groupMode = "bundle";
    plan.clockCap = layoutCapPin != null ? layoutCapPin : effectiveOcCap();
    plan.flowUnitUsed = flowUnitUsedFor(finalFlows || planFlowsClocks(plan).flows);
    return plan;
  }
  var pureRate = plan.rate;
  /* one grouping configuration over the starting rates:
     the pure rate first; when its lattice is missing or
     cuts over 1%, the boundary factors and a small-step
     scan down to -10% (feasibility flips with small rate
     moves); when it still cuts over 5%, a coarse ladder.
     A starting factor at or below the best feasible
     total found cannot beat it and is skipped. The scan
     step widens with the plan's total-clock count, since
     each trial re-runs the grouping: a huge grouped plan
     gets a coarser scan rather than a multi-second render */
  function searchMode(mode, capVariant, light) {
    var best = applyClockGrid(plan, ovr, 1, mode, capVariant);
    function consider(f) {
      if (best.ok && f <= best.total) return;
      var trial = applyClockGrid(plan, ovr, f, mode, capVariant);
      if (trial.ok && (!best.ok || trial.total > best.total)) best = trial;
    }
    if (!best.ok || best.total < 0.99) {
      boundaryFactors(plan, capVariant).forEach(function (f) {
        if (!best.ok || best.total < 0.99) consider(f);
      });
    }
    if (!light && (!best.ok || best.total < 0.99)) {
      var scanEvals = Math.max(8, Math.min(160,
        Math.floor(120000 / Math.max(1, best.totalsCount * best.totalsCount))));
      var scanStep = 0.1 / scanEvals;
      for (var k = 1; k * scanStep <= 0.1001; k++) {
        if (best.ok && best.total >= 0.99) break;
        consider(1 - k * scanStep);
      }
    }
    if (!light && (!best.ok || best.total < 0.95)) {
      var ladder = best.totalsCount > 50
        ? [0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0.2, 0.1, 0.05, 0.01]
        : [0.92, 0.9, 0.85, 0.8, 0.7, 0.6, 0.5, 0.4,
          0.3, 0.2, 0.15, 0.1, 0.07, 0.05, 0.03, 0.02, 0.01];
      ladder.forEach(consider);
    }
    return best;
  }
  /* rate first; an exact rate tie goes to fewer machines,
     then fewer foundations, counted as the layout counts
     them (grouped producers as their groups) */
  function betterConfig(a, b) {
    if (!b || !b.ok) return !!a && a.ok;
    if (!a || !a.ok) return false;
    if (Math.abs(a.total - b.total) > 1e-12) return a.total > b.total;
    var cond = layoutTransportPin || { tier: state.tier, useTierAlt: state.useTierAlt };
    var ta = planTotals(a.plan, cond), tb = planTotals(b.plan, cond);
    if (ta.machines !== tb.machines) return ta.machines < tb.machines;
    var fa = 0, fb = 0;
    a.plan.res.rows.forEach(function (r) { fa += stageFoundations(r.machine, r.count).count; });
    b.plan.res.rows.forEach(function (r) { fb += stageFoundations(r.machine, r.count).count; });
    return fa < fb;
  }
  /* the nominal-rate plan first (see the clock section
     note): at every clock cap at or below the selected
     one (a restored plate8 snapshot only at its own
     cap), the configuration whose nearest-grid clocks
     keep the largest flow imbalance within 1ppm stands
     at the pure rate — exact first, then the smallest
     error, then fewest machines and foundations. When
     the steps are already exact and only an extractor
     clock is off the grid, the rescue compositions
     below get their chance to make the plan exact at
     the nominal rate before a tolerance plan stands;
     a composition is adopted only for that exactness,
     never to shave the error. No candidate within the
     limit falls through to the exact scaling search */
  function nominalPlan(capVariant) {
    var prevCap = clockCapPin;
    clockCapPin = capVariant;
    try {
      var next = runPlanAt(ovr, pureRate, plan.demands || null);
    } finally {
      clockCapPin = prevCap;
    }
    next.modeEff = plan.modeEff;
    next.limit = plan.limit;
    next.limitFallback = plan.limitFallback;
    next.targetCheck = plan.targetCheck;
    next.priorityInfo = plan.priorityInfo || null;
    next.pureDemands = plan.pureDemands || null;
    next.groupMode = "plate8";
    next.clockCap = capVariant;
    return next;
  }
  function nominalCandidate(err, capVariant, autoSpecs, usedSpecs) {
    var candPlan = nominalPlan(capVariant);
    var condN = layoutTransportPin
      || { tier: state.tier, useTierAlt: state.useTierAlt };
    var found = 0;
    candPlan.res.rows.forEach(function (r) {
      var g = err.groups[r.itemId || r.id];
      if (g && g.producer === r) {
        g.groups.forEach(function (gr) {
          found += stageFoundations(r.machine, gr.count).count;
        });
      } else found += stageFoundations(r.machine, r.count).count;
    });
    return { err: err, capVariant: capVariant, plan: candPlan,
      machines: planTotals(candPlan, condN).machines, foundations: found,
      autoSpecs: autoSpecs || null, usedSpecs: usedSpecs || null };
  }
  function betterNominal(a, b) {
    if (!b) return !!a;
    if (!a) return false;
    if (a.err.exact !== b.err.exact) return a.err.exact;
    if (Math.abs(a.err.ppm - b.err.ppm) > 1e-9) return a.err.ppm < b.err.ppm;
    if (a.machines !== b.machines) return a.machines < b.machines;
    return a.foundations < b.foundations;
  }
  function finishNominal(cand) {
    var done = cand.plan;
    done.cleanScale = 1;
    done.pureRate = pureRate;
    done.clockGridOk = true;
    done.groupMode = "plate8";
    done.clockCap = cand.capVariant;
    done.clockModesTried = ["plate8"];
    done.flowUnitUsed = null;
    done.clockErrorPpm = cand.err.ppm;
    done.clockExact = cand.err.exact;
    if (cand.autoSpecs) done.autoSpecs = cand.autoSpecs;
    autoSpecOverride = cand.autoSpecs;
    if (cand.usedSpecs) done.usedSpecs = cand.usedSpecs;
    usedSpecOverride = cand.usedSpecs;
    var condF = layoutTransportPin
      || { tier: state.tier, useTierAlt: state.useTierAlt };
    done.mw = planTotals(done, condF).mw;
    return done;
  }
  if (clockToleranceMode() && !layoutClockPin && plan.res.totalCeil > LAYOUT_MAX) {
    /* too large to draw, so no belt line is given out (see
       planGroups) and there are no clocks to bring in step */
    return finishNominal({ plan: nominalPlan(effectiveOcCap()),
      capVariant: effectiveOcCap(), err: { ppm: 0, exact: false } });
  }
  if (clockToleranceMode()) {
    var tolCaps = layoutClockPin
      ? [layoutCapPin != null ? layoutCapPin : effectiveOcCap()]
      : capVariants().slice().reverse();
    var tolBest = null, tolStepsExact = false, fallback = null;
    /* the best configuration within the 0.01% fallback,
       adopted only after the exact scale proved too deep */
    function considerFallback(err, capVariant, autoSpecs, usedSpecs) {
      if (!clockFallbackMode()
          || err.ppm > CLOCK_ERROR_FALLBACK_PPM + 1e-9
          || (fallback && err.ppm > fallback.err.ppm + 1e-9)) return;
      var cand = nominalCandidate(err, capVariant, autoSpecs, usedSpecs);
      if (betterNominal(cand, fallback)) fallback = cand;
    }
    tolCaps.forEach(function (capVariant) {
      var err = clockErrorFor(plan.res, pureRate, "plate8", capVariant,
        plan.demands || null);
      if (!err) return;
      if (err.exactSteps && !err.exact) tolStepsExact = true;
      if (err.ppm <= clockErrorLimitFor(plan.res) + 1e-9) {
        var cand = nominalCandidate(err, capVariant, null, null);
        if (betterNominal(cand, tolBest)) tolBest = cand;
      } else considerFallback(err, capVariant, null, null);
    });
    if (tolBest && tolBest.err.exact) return finishNominal(tolBest);
    if (!layoutClockPin && (tolStepsExact || !tolBest)) {
      /* a different node composition may still make
         the extractors exact at the nominal rate: the
         specified subsets that put each extractor on
         the grid, combined, and the automatic rescue
         compositions, alone and with that subset. The
         same compositions are also tried when no
         nominal candidate stands within the tolerance
         at all — a pure-node automatic composition (or
         the pure composition a hand-typed flow was
         given) can put an extractor clock at a third,
         whose rounding alone pushes the imbalance past
         1ppm and scales the whole line down, while a
         compact composition stands at the nominal rate
         within the tolerance; adopting it only then
         keeps the real rate strictly higher, exactly
         like the exact rescue */
      var condE = { tier: state.tier, useTierAlt: state.useTierAlt };
      var usedCombined = null;
      plan.res.raws.forEach(function (r) {
        if (!nodeSpec[r.id] || !(r.rate > 0)) return;
        var alts = usedSpecAlternatives(r.id, r.rate, condE, nodeSpec[r.id]);
        for (var ai = 0; ai < alts.length; ai++) {
          var supplyAlt = nodeSupply(r.id, alts[ai], condE);
          if (supplyAlt > 0 && Math.abs(r.rate / supplyAlt / CLOCK_UNIT
              - Math.round(r.rate / supplyAlt / CLOCK_UNIT)) <= 0.02) {
            if (!usedCombined) usedCombined = {};
            usedCombined[r.id] = alts[ai];
            break;
          }
        }
      });
      /* another node composition is a fallback only when the
         plan's own nodes have none */
      var exactBest = null, ownNodesFallback = !!fallback;
      function tryExactComposition(autoSpecs, usedSpecs) {
        autoSpecOverride = autoSpecs;
        usedSpecOverride = usedSpecs;
        try {
          tolCaps.forEach(function (capVariant) {
            var err = clockErrorFor(plan.res, pureRate, "plate8",
              capVariant, plan.demands || null);
            if (err && (err.exact
                || (!tolBest
                  && err.ppm <= clockErrorLimitFor(plan.res) + 1e-9))) {
              var cand = nominalCandidate(err, capVariant,
                autoSpecs, usedSpecs);
              if (betterNominal(cand, exactBest)) exactBest = cand;
            } else if (err && !tolBest && !ownNodesFallback) {
              considerFallback(err, capVariant, autoSpecs, usedSpecs);
            }
          });
        } finally {
          autoSpecOverride = null;
          usedSpecOverride = null;
        }
      }
      if (usedCombined) tryExactComposition(null, usedCombined);
      var strategiesE = ["grid", "compact", "normal", "compact1", "purePlus"];
      strategiesE.forEach(function (strategy) {
        var overrideE = {}, anyDiffE = false;
        var usedOverrideE = null;
        if (usedCombined) {
          usedOverrideE = {};
          Object.keys(usedCombined).forEach(function (k) {
            usedOverrideE[k] = usedCombined[k];
          });
        }
        plan.res.raws.forEach(function (r) {
          var specE = nodeSpec[r.id];
          if (!specE) {
            var sp = autoSpecStrategy(r.id, r.rate, condE, strategy);
            if (sp) { overrideE[r.id] = sp; anyDiffE = true; }
            return;
          }
          /* a hand-typed flow carries a composition the
             app invented (the fewest pure nodes), not a
             purity the user chose: when the typed flow
             differs from that composition's capacity, an
             alternative composition covering the need may
             stand at the nominal rate where the pure one
             scales the line down. A button-built flow
             equals its composition's capacity and is the
             user's own nodes, so it is never replaced */
          if (typeof specE.flow !== "number" || !(r.rate > 0)) return;
          if (Math.abs(specE.flow
              - nodeSupply(r.id, specE, condE)) <= 1e-9) return;
          var needE = specE.flow > 0
            ? Math.min(r.rate, specE.flow) : r.rate;
          var spF = autoSpecStrategy(r.id, needE, condE, strategy);
          if (spF) {
            if (!usedOverrideE) usedOverrideE = {};
            usedOverrideE[r.id] = spF;
            anyDiffE = true;
          }
        });
        if (anyDiffE) {
          tryExactComposition(
            Object.keys(overrideE).length ? overrideE : null,
            usedOverrideE);
        }
      });
      if (exactBest) return finishNominal(exactBest);
    }
    if (tolBest) return finishNominal(tolBest);
    if (fallback && tolCaps.every(function (capVariant) {
      var scaled = applyClockGrid(plan, ovr, 1, "plate8", capVariant);
      return !scaled.ok || clockScaleTooDeep(scaled.total);
    })) return finishNominal(fallback);
  }
  var modesTried = [];
  var best = null;
  if (layoutClockPin) {
    /* a restored snapshot regenerates under its own
       grouping and clock cap only, exactly as generated */
    modesTried.push(layoutClockPin);
    best = searchMode(layoutClockPin,
      layoutCapPin != null ? layoutCapPin : effectiveOcCap());
  } else {
    /* fresh: manifold stays the default and dedicated
       lines stay the exception (plate grouping only where
       whole taps cannot be assigned), so the searched
       configurations are that grouping at every clock
       cap at or below the selected one — building below
       the cap is a different machine count and grouping,
       and including the lower caps is what keeps the
       rate monotone in the cap. Bundle grouping and a
       partial-tap manifold are not searched fresh: the
       first multiplies dedicated plates to gain rate, the
       second drops the dedicated exception the layout
       rule requires */
    modesTried.push("plate8");
    /* selected cap first, so an exact tie on rate,
       machines and foundations keeps the selected cap's
       own configuration */
    capVariants().slice().reverse().forEach(function (capVariant) {
      var cand = searchMode("plate8", capVariant);
      /* keep the first candidate even when no cap found a
         grid rate, so the fallback below always has a
         configuration to read */
      if (!best || betterConfig(cand, best)) best = cand;
    });
  }
  /* rescue automatic compositions (see the clock section
     note): fresh plans only, and only when the pure-node
     automatic specification found no grid rate or cut
     over 1%. A composition is kept only when it runs at
     a strictly higher real rate than the pure one, so an
     ordinary plan's automatic nodes never change. The
     trials run light (pure rate and grouping boundaries,
     no scan or ladder): the composition itself is the
     variable being tested */
  var chosenAutoSpecs = null;
  if (!layoutClockPin && (!best.ok || best.total < 0.99)) {
    var condR = { tier: state.tier, useTierAlt: state.useTierAlt };
    var strategies = ["grid", "compact", "normal", "compact1", "purePlus"];
    var rescueCaps = best.ok ? [best.capVariant]
      : capVariants().slice().reverse();
    for (var si2 = 0; si2 < strategies.length; si2++) {
      var override = {}, anyDiff = false;
      plan.res.raws.forEach(function (r) {
        if (nodeSpec[r.id]) return; /* specified: never moved */
        var sp = autoSpecStrategy(r.id, r.rate, condR, strategies[si2]);
        if (sp) { override[r.id] = sp; anyDiff = true; }
      });
      if (!anyDiff) continue;
      autoSpecOverride = override;
      try {
        for (var ci2 = 0; ci2 < rescueCaps.length; ci2++) {
          var cand2 = searchMode("plate8", rescueCaps[ci2], true);
          if (cand2.ok && (!best.ok
              || cand2.total > best.total + 1e-12)) {
            best = cand2;
            chosenAutoSpecs = override;
          }
          if (best.ok && best.total >= 0.99) break;
        }
      } finally {
        autoSpecOverride = chosenAutoSpecs;
      }
      if (best.ok && best.total >= 0.99) break;
    }
  }
  /* the specified nodes' subset, the same rescue in the
     other direction: the fewest covering nodes run by
     default, but when that subset cannot stand on the
     clock grid without cutting over 1% (or at all), the
     next subsets of the specified nodes — same count in
     purity order first, then one node more — are tried
     light, one resource at a time, and kept only at a
     strictly higher real rate. Every candidate covers
     the pure need, so the target cap / limit rate the
     plan was built at never moves; only which specified
     nodes run does */
  var chosenUsedSpecs = null;
  if (!layoutClockPin && (!best.ok || best.total < 0.99)) {
    var condU = { tier: state.tier, useTierAlt: state.useTierAlt };
    var rescueCapsU = best.ok ? [best.capVariant]
      : capVariants().slice().reverse();
    plan.res.raws.forEach(function (r) {
      if (!nodeSpec[r.id] || !(r.rate > 0)) return;
      if (best.ok && best.total >= 0.99) return;
      usedSpecAlternatives(r.id, r.rate, condU, nodeSpec[r.id])
        .forEach(function (alt) {
          if (best.ok && best.total >= 0.99) return;
          var overrideU = {};
          if (chosenUsedSpecs) {
            Object.keys(chosenUsedSpecs).forEach(function (k) {
              overrideU[k] = chosenUsedSpecs[k];
            });
          }
          overrideU[r.id] = alt;
          usedSpecOverride = overrideU;
          try {
            for (var ci3 = 0; ci3 < rescueCapsU.length; ci3++) {
              var cand3 = searchMode("plate8", rescueCapsU[ci3], true);
              if (cand3.ok && (!best.ok
                  || cand3.total > best.total + 1e-12)) {
                best = cand3;
                chosenUsedSpecs = overrideU;
              }
              if (best.ok && best.total >= 0.99) break;
            }
          } finally {
            usedSpecOverride = chosenUsedSpecs;
          }
        });
    });
  }
  if (!best.ok) {
    /* no feasible grid rate found in any explored
       configuration even at 1% of the pure rate: keep
       the pure plan and let the result note say the
       clocks are rounded to the grid */
    best = { ok: false, total: 1, plan: plan, mode: groupModeForPlan(plan),
      capVariant: effectiveOcCap() };
  }
  /* a secured priority target is never scaled down by
     the clock grid: whole-line scaling would cut the
     priority rate the user typed (concrete 50 standing
     at 41.84 in one difficulty trial), which breaks the
     priority contract. When the grid would cut the
     line, only the unchecked side scales: scan its
     factor down for a plan whose rounded clocks stay
     within the 1ppm tolerance with the priority demands
     untouched, and when no such factor stands, keep the
     nominal demands (priority exact, clocks rounded,
     the note says so) rather than cut the priority */
  var prioInfo = plan.priorityInfo;
  var prioSecured = prioInfo && layoutAllocPin !== "legacy"
    && layoutAllocPin !== "waterfill"
    && targetList().some(function (t) {
      return isPriorityRow(t) && t.rate > 0
        && (prioInfo.actual[t.id] || 0) >= t.rate - 1e-9;
    });
  if (prioSecured && best.ok && best.total < 1 - 1e-12) {
    var pureDem = plan.pureDemands || plan.demands || {};
    var prioDem = {}, unDem = {};
    targetList().forEach(function (t) {
      if (isPriorityRow(t))
        prioDem[t.id] = prioInfo.actual[t.id] || 0;
    });
    Object.keys(pureDem).forEach(function (id) {
      var rest = pureDem[id] - (prioDem[id] || 0);
      if (rest > 1e-12) unDem[id] = rest;
      if (!(id in prioDem)) prioDem[id] = 0;
    });
    var kept = null;
    if (Object.keys(unDem).length) {
      var capsTry = [best.capVariant, effectiveOcCap()]
        .filter(function (c, i, a) { return a.indexOf(c) === i; });
      for (var fk = 1; fk <= 60 && !kept; fk++) {
        var ff = 1 - fk * 0.002;
        var demF = {};
        Object.keys(prioDem).forEach(function (id) {
          demF[id] = prioDem[id] + (unDem[id] || 0) * ff;
        });
        var resF = solveMulti(demF, { targetId: state.target,
          targetIds: targetIdsOf(demF), ovr: ovr });
        for (var ciF = 0; ciF < capsTry.length && !kept; ciF++) {
          var errF = clockErrorFor(resF, pureRate, "plate8",
            capsTry[ciF], demF);
          if (errF && errF.ppm <= clockErrorLimitFor(resF) + 1e-9)
            kept = { factor: ff, demands: demF,
              capVariant: capsTry[ciF], ppm: errF.ppm,
              exact: errF.exact };
        }
      }
    }
    if (kept) {
      var keptPlan = runPlanAt(ovr, pureRate, kept.demands);
      keptPlan.modeEff = plan.modeEff;
      keptPlan.limit = plan.limit;
      keptPlan.limitFallback = plan.limitFallback;
      keptPlan.targetCheck = plan.targetCheck;
      keptPlan.priorityInfo = prioInfo;
      keptPlan.pureDemands = plan.pureDemands || null;
      keptPlan.groupMode = "plate8";
      keptPlan.clockCap = kept.capVariant;
      best = { ok: true, total: 1, plan: keptPlan,
        mode: "plate8", capVariant: kept.capVariant,
        priorityKeptPpm: kept.ppm,
        priorityKeptExact: kept.exact,
        uncheckedFactor: kept.factor };
    } else {
      best = { ok: false, total: 1, plan: plan,
        mode: groupModeForPlan(plan),
        capVariant: effectiveOcCap(), priorityKept: true };
    }
  }
  plan = best.plan;
  plan.cleanScale = best.total;
  plan.pureRate = pureRate;
  plan.clockGridOk = best.ok;
  plan.clockErrorPpm = best.priorityKeptPpm != null
    ? best.priorityKeptPpm : best.ok ? 0 : null;
  plan.clockExact = best.priorityKeptExact != null
    ? best.priorityKeptExact : best.ok;
  if (best.priorityKept) plan.priorityKept = true;
  if (best.uncheckedFactor != null)
    plan.uncheckedFactor = best.uncheckedFactor;
  plan.groupMode = best.mode;
  plan.clockCap = best.capVariant;
  plan.clockModesTried = modesTried;
  plan.flowUnitUsed = null;
  if (chosenAutoSpecs) plan.autoSpecs = chosenAutoSpecs;
  autoSpecOverride = chosenAutoSpecs;
  if (chosenUsedSpecs) plan.usedSpecs = chosenUsedSpecs;
  usedSpecOverride = chosenUsedSpecs;
  /* power under the grouping actually chosen (runPlanAt
     counted it under the default grouping) */
  var cond2 = layoutTransportPin || { tier: state.tier, useTierAlt: state.useTierAlt };
  plan.mw = planTotals(plan, cond2).mw;
  return plan;
}
function runPlan(ovr) {
  if (state.mode !== "limit" && !layoutLegacyTargetPin) {
    /* target mode: the typed rate caps the plan whether or
       not nodes are specified. Specified supplies cap it
       further at their limit rate, so an unreachable target
       still yields the reachable plan (never above the
       target) with the shortfall named in targetCheck; a
       reachable one runs at the target, the clock grid
       aside. A zero reachable rate keeps the chain's
       composition at the target apart in compositionRes, so
       the search estimate and the steppers still see the
       chain while the plan itself honestly runs at 0 */
    var tp = runPlanAt(ovr, state.rate);
    var check = targetCheckFor(tp.res, state.rate);
    var pure = check && check.limitRate != null
      ? Math.min(state.rate, check.limitRate) : state.rate;
    if (pure < state.rate - 1e-12) {
      var rp = runPlanAt(ovr, pure > 0 ? pure : 0);
      if (!(pure > 0)) rp.compositionRes = tp.res;
      tp = rp;
    }
    tp.modeEff = "target";
    tp.limitFallback = false;
    tp.targetCheck = check;
    if (!(tp.rate > 0)) {
      tp.cleanScale = 1;
      tp.pureRate = pure;
      tp.clockGridOk = true;
      tp.clockErrorPpm = null;
      tp.clockExact = true;
      tp.flowUnitUsed = null;
      tp.clockCap = layoutCapPin != null ? layoutCapPin : effectiveOcCap();
      return tp;
    }
    return applyCleanFlows(tp, ovr);
  }
  if (state.mode !== "limit" && !specifiedNodeSupply()) {
    var tp2 = runPlanAt(ovr, state.rate);
    tp2.modeEff = "target";
    tp2.limitFallback = false;
    return applyCleanFlows(tp2, ovr);
  }
  if (allocationActive() && specifiedNodeSupply()) {
    var prio = prioritySolve(ovr);
    if (prio.priorityForbidden.length) {
      /* the priority chain itself needs a resource outside
         the specified ones: the existing forbidden diagnosis,
         with the typed chain as its composition */
      var compDemands = typedDemands();
      var comp = solveMulti(compDemands,
        { targetId: state.target,
          targetIds: targetIdsOf(compDemands), ovr: ovr });
      var pdp = runPlanAt(ovr, 0, scaleDemands(compDemands, 0));
      pdp.res = comp;
      pdp.modeEff = "limit";
      pdp.limit = null;
      pdp.limitFallback = false;
      pdp.limitDiag = "forbidden";
      pdp.limitForbidden = prio.priorityForbidden;
      pdp.priorityInfo = prio;
      pdp.pureDemands = prio.demands;
      pdp.cleanScale = 1;
      pdp.pureRate = 0;
      pdp.clockGridOk = true;
      pdp.clockErrorPpm = null;
      pdp.clockExact = true;
      pdp.flowUnitUsed = null;
      pdp.groupMode = groupModeForPlan(null);
      pdp.clockCap = layoutCapPin != null ? layoutCapPin
        : effectiveOcCap();
      return pdp;
    }
    var pplan = runPlanAt(ovr, prio.repRate, prio.demands);
    pplan.modeEff = "limit";
    pplan.limit = prio.bottleneck
      ? { rate: prio.repRate, bottleneck: prio.bottleneck.id,
          supply: prio.bottleneck.supply }
      : null;
    pplan.limitFallback = false;
    pplan.priorityInfo = prio;
    pplan.pureDemands = prio.demands;
    if (!(pplan.rate > 0)) {
      var compDemands0 = typedDemands();
      pplan.compositionRes = solveMulti(compDemands0,
        { targetId: state.target,
          targetIds: targetIdsOf(compDemands0), ovr: ovr });
      pplan.cleanScale = 1;
      pplan.pureRate = 0;
      pplan.clockGridOk = true;
      pplan.clockErrorPpm = null;
      pplan.clockExact = true;
      pplan.flowUnitUsed = null;
      pplan.clockCap = layoutCapPin != null ? layoutCapPin
        : effectiveOcCap();
      return pplan;
    }
    return applyCleanFlows(pplan, ovr);
  }
  /* a fresh node-limit plan first has to be feasible: with
     no resource specified, or with a raw input outside the
     specified resources, it is a diagnosis at rate 0 — the
     chain's composition at the search scale rides along so
     the display can name what is missing and keep the node
     steppers where the user can specify it. A restored
     layout skips this and reproduces as generated. */
  var rate = searchScaleRate(), plan = null, lr = null, i;
  if (state.mode === "limit" && !layoutNodePin) {
    plan = runPlanAt(ovr, rate);
    var forbidden = limitForbiddenRaws(plan.res);
    if (!specifiedNodeSupply() || forbidden.length) {
      var dp = runPlanAt(ovr, 0);
      dp.res = plan.res;
      dp.modeEff = "limit";
      dp.limit = null;
      dp.limitFallback = false;
      dp.limitDiag = specifiedNodeSupply() ? "forbidden" : "no-spec";
      dp.limitForbidden = forbidden;
      dp.cleanScale = 1;
      dp.pureRate = 0;
      dp.clockGridOk = true;
      dp.clockErrorPpm = null;
      dp.clockExact = true;
      dp.flowUnitUsed = null;
      dp.groupMode = groupModeForPlan(null);
      dp.clockCap = layoutCapPin != null ? layoutCapPin : effectiveOcCap();
      return dp;
    }
  }
  /* iterate: re-solve at the limit rate until it stops moving
     (the raw demands scale with the rate, so this settles at
     once in practice). No limit rate means the chain consumes
     no specified resource — a feasible node-limit chain with
     nothing to limit it, a restored layout with no edited
     counts, or target mode with counts the chain does not
     use — and the plan runs at the target rate. */
  for (i = 0; i < 4; i++) {
    if (!plan || plan.rate !== rate) plan = runPlanAt(ovr, rate);
    lr = limitRateFor(plan.res, rate);
    if (!lr) {
      plan.modeEff = "target";
      plan.limitFallback = state.mode === "limit";
      return applyCleanFlows(plan, ovr);
    }
    if (Math.abs(lr.rate - rate) < 1e-7) break;
    rate = lr.rate;
    if (!(rate > 0)) { plan = runPlanAt(ovr, 0); break; }
  }
  if (plan.rate !== rate) plan = runPlanAt(ovr, rate);
  plan.modeEff = "limit";
  plan.limit = lr;
  return applyCleanFlows(plan, ovr);
}
/* one full plan under a fixed recipe assignment. The power
   total is the consumption the build really draws: a grouped
   producer runs at its groups' clocks, not the whole step's,
   so the total comes from planTotals under the same transport
   condition the layout groups by */
function runPlanAt(ovr, rate, demandsOverride) {
  var demands = demandsOverride || targetDemandsAt(rate);
  var res = solveMulti(demands, { targetId: state.target, targetIds: targetIdsOf(demands), ovr: ovr });
  var cond = layoutTransportPin || { tier: state.tier, useTierAlt: state.useTierAlt };
  var mw = planTotals({ res: res, rate: rate }, cond).mw;
  return { res: res, rate: rate, demands: demands, mw: mw,
    groupMode: groupModeForPlan(null) };
}
