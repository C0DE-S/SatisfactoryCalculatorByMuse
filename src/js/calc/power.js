/* the extractors' power for one plan: every raw input's
   units in use at their shared clock on the same
   base x clock^1.321928 curve as the production machines.
   Nitrogen's satellites draw through one pressurizer
   (EXTRACTOR_MW), not per satellite. A shortfall runs
   flat out at 100%, as its display says; no units or no
   need draws nothing. The specification read is the one
   the raw cells and STEP 0 draw (effectiveNodeSpec under
   the same pin), so the total cannot disagree with them */
function extractorPowerMw(plan, cond) {
  var mw = 0;
  (plan.res.raws || []).forEach(function (r) {
    var kind = nodeKind(r.id);
    if (!kind || !(r.rate > 0)) return;
    var spec = effectiveNodeSpec(r.id, r.rate, cond,
      layoutNodePin || nodeSpec);
    var info = extractorInfo(r.id, r.rate, cond, spec);
    if (!info || !(info.total > 0)) return;
    var clock = info.clock == null ? 1 : info.clock;
    var base = kind === "miner" ? minerFor(cond).mw
      : EXTRACTOR_MW[kind];
    var units = kind === "nitrogen" ? 1 : info.total;
    mw += base * units * Math.pow(clock, 1.321928);
  });
  return mw;
}
/* installed machines / shards / consumed power for the calc
   summary, with grouped producers counted as their groups at
   the groups' own clocks (the layout plates show the same
   numbers). The power total is production plus extraction;
   both parts ride along for the summary's breakdown */
function planTotals(plan, cond) {
  var units = planUnits(plan, cond);
  var groups = planGroups(plan, units, cond).map;
  var machines = plan.res.totalCeil, shards = plan.res.totalShards, mw = plan.res.totalMw;
  Object.keys(groups).forEach(function (item) {
    var g = groups[item];
    machines -= g.producer.count;
    shards -= g.producer.shards;
    mw -= g.producer.mw;
    g.groups.forEach(function (gr) {
      machines += gr.count; shards += gr.shards;
      mw += clockMw(g.producer.mwEach, gr.cp);
    });
  });
  var extractorMw = extractorPowerMw(plan, cond);
  return { machines: machines, shards: shards,
    mw: mw + extractorMw, productionMw: mw,
    extractorMw: extractorMw, generatedMw: generatedMw(plan.res), groups: groups };
}
function powerFuel(id) {
  return POWER_FUELS.filter(function (f) { return f.id === id; })[0] || null;
}
/* the MW a fuel flow gives, and the flow a MW figure takes */
function fuelMw(f, rate) { return rate * f.mj / 60; }
function fuelRateFor(f, mw) { return mw * 60 / f.mj; }
/* the generators that give a MW figure within a clock cap:
   the fewest that can, all at one clock */
function generatorPlan(f, mw, cap) {
  var g = GENERATORS[f.gen], rate = fuelRateFor(f, mw);
  var count = mw > 0 ? Math.max(1, Math.ceil(mw / (g.mw * cap) - 1e-9)) : 0;
  return { count: count, clock: count ? mw / (count * g.mw) : 0, rate: rate,
    water: g.water * mw / g.mw, waste: f.waste ? rate * f.wastePer : 0 };
}
/* what a set of geysers gives: the average, and the range the
   sum can swing in at worst (their cycles are not in step) */
function geothermalPlan(geysers) {
  var out = { count: 0, mw: 0, min: 0, max: 0, storage: 0 };
  GEYSERS.forEach(function (g) {
    var n = geysers[g.key] || 0;
    out.count += n; out.mw += n * g.mw; out.storage += n * g.storage;
  });
  out.min = out.mw * 0.5; out.max = out.mw * 1.5;
  out.storage = Math.ceil(out.storage);
  return out;
}
/* what a set of augmenters gives by itself, and the factor on
   everything the grid generates */
function augmenterPlan(counts) {
  var out = { count: 0, mw: 0, boost: 1, matrices: (counts.fed || 0) * AUGMENTER.feed };
  AUGMENTER.kinds.forEach(function (k) {
    var n = counts[k.key] || 0;
    out.count += n; out.mw += n * AUGMENTER.mw; out.boost += n * k.boost;
  });
  return out;
}
/* what the power plants inside a production chain give (they
   stand there as the makers of nuclear waste) */
function generatedMw(res) {
  return res.rows.reduce(function (sum, r) {
    return sum + r.machines * (MACHINES[r.machine].genMw || 0);
  }, 0);
}
/* the pumps' power for a generator's water */
function pumpMw(water) { return water / 120 * EXTRACTOR_MW.water; }
/* the most power one fuel gives from the specified nodes, as
   a node-limit plan of that fuel alone. The generators' own
   water is not part of that plan, so where water runs short
   the whole of it is scaled down until chain and generators
   fit the specified water together. Net is what is left
   after the fuel's own production, extraction and water */
function powerFromNodes(f) {
  var g = GENERATORS[f.gen], cond = { tier: state.tier, useTierAlt: state.useTierAlt };
  var out = { fuel: f, rate: 0, gross: 0, used: 0, net: 0, reason: "" };
  var supply = specifiedNodeSupply() || {};
  if (!state.useTierAlt && Math.max(f.tier, g.tier) > state.tier) {
    out.reason = "ティア" + Math.max(f.tier, g.tier) + "で解放";
    return out;
  }
  if (f.biomass) {
    out.reason = "葉や木など、手で集める原料が必要";
    return out;
  }
  var research = BASE_RESEARCH[f.id];
  if (research && !state.useUnresearchedAlt && !researchNameDone(research)) {
    out.reason = "MAM研究『" + mamNodeJa(research) + "』が未完了";
    return out;
  }
  if (g.water && !(supply.water > 0)) {
    out.reason = "発電機に使う水のノード指定が必要";
    return out;
  }
  var rate, chainWater = 0, used, own = 0;
  if (ITEMS[f.id].raw) {
    rate = supply[f.id] || 0;
    used = extractorPowerMw({ res: { raws: [{ id: f.id, rate: rate }] } }, cond);
  } else {
    var keep = { targets: state.targets, mode: state.mode, max: state.nodeMaximize,
      plan: planCache, ovr: optCache, auto: autoSpecOverride, spec: usedSpecOverride };
    try {
      state.targets = [{ id: f.id, rate: ITEMS[f.id].recipe.out, rateText: null }];
      state.mode = "limit";
      state.nodeMaximize = false;
      syncTargetMirror();
      var plan = computePlan();
      rate = plan.modeEff === "limit" && !plan.limitDiag ? plan.rate : 0;
      var totals = planTotals(plan, cond);
      used = totals.mw;
      own = totals.generatedMw;
      plan.res.raws.forEach(function (r) { if (r.id === "water") chainWater = r.rate; });
    } finally {
      state.targets = keep.targets;
      state.mode = keep.mode;
      state.nodeMaximize = keep.max;
      syncTargetMirror();
      planCache = keep.plan;
      optCache = keep.ovr;
      autoSpecOverride = keep.auto;
      usedSpecOverride = keep.spec;
    }
  }
  if (!(rate > 0)) {
    out.reason = "指定したノードだけでは作れない";
    return out;
  }
  var genWater = g.water * fuelMw(f, rate) / g.mw;
  var fit = genWater > 0 ? Math.min(1, supply.water / (genWater + chainWater)) : 1;
  out.rate = rate * fit;
  out.gross = fuelMw(f, out.rate) + own * fit;
  out.used = used * fit + pumpMw(genWater * fit);
  out.net = out.gross - out.used;
  out.waterShort = fit < 1 - 1e-9;
  return out;
}
/* the plan's STEP order: production rows in display order
   (upstream first, target last, as the solver sorts them),
   reordered for the manifold usage order below when the
   caller asks for display order (cond.orderManifold; the
   search's totals calls do not, so the objective and the
   chosen plan never see it). The calc tab's process list
   and the layout number their STEPs from this one order */
function planUnits(plan, cond) {
  var units = plan.res.rows.slice();
  if (!cond || !cond.orderManifold || !manifoldOrderEnabled())
    return units;
  return manifoldUsageOrder(plan, units, cond);
}
/* the machines and extractors a plan installs, and the parts that
   placing them takes, most first */
function buildCost(plan, groups, cond) {
  /* no prototype: one machine is named "constructor" */
  var counts = Object.create(null);
  function add(key, n) { if (n > 0) counts[key] = (counts[key] || 0) + n; }
  plan.res.rows.forEach(function (r) {
    var grp = groups[r.itemId || r.id];
    if (grp && grp.producer === r) grp.groups.forEach(function (g) { add(r.machine, g.count); });
    else add(r.machine, r.count);
  });
  plan.res.raws.forEach(function (r) {
    var kind = nodeKind(r.id);
    if (!kind || !(r.rate > 0)) return;
    var info = extractorInfo(r.id, r.rate, cond, effectiveNodeSpec(r.id, r.rate, cond, layoutNodePin || nodeSpec));
    if (!info) return;
    add(kind === "miner" ? "miner" + minerFor(cond).mk : kind, info.total);
    if (kind === "nitrogen" && info.total) add("pressurizer", 1);
  });
  var names = { oil: "原油抽出機", water: "揚水ポンプ", nitrogen: "地下資源抽出機", pressurizer: "資源井加圧機",
    miner1: "採鉱機 Mk.1", miner2: "採鉱機 Mk.2", miner3: "採鉱機 Mk.3" };
  return {
    buildings: Object.keys(counts).map(function (key) {
      return { ja: MACHINES[key] ? MACHINES[key].ja : names[key], count: counts[key] };
    }),
    items: buildParts(counts)
  };
}
/* the parts for { machine: count }, most first */
function buildParts(counts) {
  var sum = {};
  Object.keys(counts).forEach(function (key) {
    var parts = BUILD_COSTS[key] || {};
    Object.keys(parts).forEach(function (id) { sum[id] = (sum[id] || 0) + parts[id] * counts[key]; });
  });
  return Object.keys(sum).map(function (id) { return { id: id, amount: sum[id] }; })
    .sort(function (a, b) { return b.amount - a.amount || (a.id < b.id ? -1 : 1); });
}
