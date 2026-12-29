/* ================= solver =================
   Processes items deepest-first. Byproducts are credited to a surplus pool
   that offsets later demand for the same item (e.g. silica from alumina
   solution, heavy oil residue from plastic). Takes the target demand
   and an optional recipe-override map (ovr): the alternate
   auto-selection's chosen recipes for the chain's items. Depth is
   computed against the effective recipes, so an override re-orders
   the chain correctly. */
/* ================= multiple fixed targets =================
   state.targets is [{id, rate, rateText}] (no duplicate ids).
   The first row with a positive rate is the primary: its rate
   is the plan's scale (plan.rate is the primary's actual
   rate) and every other target follows at its typed ratio.
   state.target / state.rate / state.rateText mirror the
   primary, so single-target code paths and old saves keep
   their shape. With no positive row (a legacy rate-0 limit
   snapshot) the first row stands at ratio 1. */
function targetList() {
  if (state && Array.isArray(state.targets) && state.targets.length)
    return state.targets;
  return [{ id: state.target, rate: state.rate, rateText: state.rateText || null }];
}
function primaryTarget() {
  var list = targetList();
  for (var i = 0; i < list.length; i++)
    if (list[i].rate > 0) return list[i];
  return list[0];
}
function syncTargetMirror() {
  var p = primaryTarget();
  state.target = p.id; state.rate = p.rate;
  state.rateText = p.rateText || null;
}
function isTargetDemand(id) {
  return targetList().some(function (t) { return t.id === id && t.rate > 0; });
}
/* the demands map at a plan rate (the primary's rate) */
function targetDemandsAt(rate) {
  var list = targetList(), p = primaryTarget(), demands = {};
  if (!(rate > 0)) { list.forEach(function (t) { demands[t.id] = 0; }); return demands; }
  if (!(p.rate > 0)) { demands[p.id] = rate; return demands; }
  if (list.length === 1) { demands[p.id] = rate; return demands; }
  var f = rate / p.rate;
  list.forEach(function (t) {
    if (t.rate > 0) demands[t.id] = (demands[t.id] || 0) + t.rate * f;
  });
  return demands;
}
function targetRateAt(id, rate) {
  var d = targetDemandsAt(rate);
  return d[id] || 0;
}
/* ================= node-limit priority targets =================
   The priority check alone decides whether a row's number
   can be typed in node-limit mode. A checked row is
   secured at its typed rate first, top row first; an
   unchecked row's rate cell is locked and the row joins
   the ratio search (waterfillUnchecked below) over
   whatever specified supply remains, weighted by what it
   could make alone and its difficulty (shareWeights
   below), never by the number shown in its locked cell. When the priority rows
   alone exceed the supply, they are secured top-down: the
   first one that does not fit is cut to what remains and
   every row below it (priority or not) runs at 0. The
   whole thing is still one demands map through
   solveMulti, so shared steps merge and byproducts net
   across priority and unchecked alike — a priority
   byproduct can feed the unchecked side.
   In target mode the check is inert (every target's
   number is typed and caps the plan) and the state is
   simply kept.
   Saves from v1.9.43 and earlier read across: a row
   carrying the old no-number flag (noSet) is an unchecked
   row with its rate as the weight, and an unchecked row
   with a typed cap loses the cap and joins the ratio
   search. Only a layout snapshot regenerating under
   layoutAllocPin "legacy" still reads noSet the old way
   (that row uncapped, the other unchecked rows capped
   inside the search, and no ratio search at all without
   a no-number row), so a restored layout is the one that
   was generated. */
function isPriorityRow(t) {
  return !!t.priority
    && !(layoutAllocPin === "legacy" && t.noSet);
}
function priorityActive() {
  return state.mode === "limit" && !layoutLegacyTargetPin
    && targetList().some(function (t) {
      return isPriorityRow(t) && t.rate > 0;
    });
}
/* an unchecked row's difficulty: the standard recipe's
   unlock tier (RECIPE_TIER, items it does not name are
   tier 0 / MAM and read as 1) plus the number of distinct
   production steps in the standard recipe tree, itself
   included. Standard recipes only, so the difficulty is
   a property of the item and never moves with the
   alternate assignment being scored; tier alone cannot
   tell a steel pipe from a versatile framework, and the
   step count alone cannot tell a late item from an early
   one of the same shape, so the two add. Memoised. */
var difficultyCache = {};
function targetDifficulty(id) {
  if (difficultyCache[id] != null) return difficultyCache[id];
  var seen = {}, stack = [id];
  while (stack.length) {
    var cur = stack.pop(), it = ITEMS[cur];
    if (!it || !it.recipe || seen[cur]) continue;
    seen[cur] = true;
    Object.keys(it.recipe.in || {}).forEach(function (k) {
      stack.push(k);
    });
  }
  var d = (RECIPE_TIER[id] || 1) + Object.keys(seen).length;
  difficultyCache[id] = d;
  return d;
}
/* the most of each target the specified nodes could make if
   it were the only one, over the recipes the search may use
   (standard ones only at depth off). 0 where they cannot
   make it, or where nothing limits it */
var soloCache = { key: "", rates: null };
function soloRates(ids) {
  var key = [ids.join(","), state.mode, state.ocCap, state.tier,
    state.useTierAlt, state.useUnacquiredAlt, state.useUnresearchedAlt,
    searchDepth === "off", JSON.stringify(nodeSpec),
    Object.keys(researchDone).filter(function (id) { return researchDone[id]; }).sort().join("+"),
    Object.keys(altAcquired).filter(function (id) { return altAcquired[id]; }).sort().join("+")].join("|");
  if (soloCache.key === key) return soloCache.rates;
  var keep = { target: state.target, rate: state.rate, rateText: state.rateText,
    targets: state.targets, nodeMaximize: state.nodeMaximize, pin: layoutWeightPin };
  var rates = {};
  try {
    state.nodeMaximize = false;
    ids.forEach(function (id) {
      state.targets = [{ id: id, rate: 1, rateText: null }];
      syncTargetMirror();
      layoutWeightPin = {};
      layoutWeightPin[id] = 1;
      var program = recipeProgram(state.recipeMix), banned = {};
      if (program && searchDepth === "off") Object.keys(program.options).forEach(function (k) {
        program.options[k].forEach(function (rec) { if (rec.recipe.altId) banned[rec.key] = true; });
      });
      var cut = program && programWithoutLoops(program, banned, false);
      var top = cut ? cut.sol.values[0] : 0;
      rates[id] = top > 1e-9 && isFinite(top) ? top : 0;
    });
  } finally {
    state.target = keep.target; state.rate = keep.rate; state.rateText = keep.rateText;
    state.targets = keep.targets; state.nodeMaximize = keep.nodeMaximize;
    layoutWeightPin = keep.pin;
  }
  soloCache = { key: key, rates: rates };
  return rates;
}
/* how much say a target's difficulty has in sharing the
   resources: 1 shares in plain proportion to it, more favours
   the hard targets further, 0 shares evenly */
var DIFFICULTY_POWER = 2;
function difficultyShare(id) {
  return Math.pow(targetDifficulty(id), DIFFICULTY_POWER);
}
/* the unchecked rows' weights: what the row could make alone,
   times its part of the summed difficultyShare. Rates in this
   ratio give every row a share of the resources in proportion
   to its difficultyShare. The difficulty as plain items per minute
   would count twice: a hard item also takes far more ore
   each, and left the easy rows next to nothing. A row with no
   rate of its own keeps the difficulty as its weight */
function shareWeights() {
  if (layoutWeightPin) return layoutWeightPin;
  var ids = targetList().filter(function (t) { return !isPriorityRow(t); })
    .map(function (t) { return t.id; });
  var solo = soloRates(ids), sum = 0, weights = {};
  ids.forEach(function (id) { sum += difficultyShare(id); });
  ids.forEach(function (id) {
    weights[id] = solo[id] > 0 ? solo[id] * difficultyShare(id) / sum
      : targetDifficulty(id);
  });
  return weights;
}
/* an unchecked row's weight in the ratio search. A snapshot
   regenerating under the "difficulty" pin (generated while the
   difficulty itself was the weight) keeps that, and one under the
   "waterfill" pin (generated while the locked cell's
   number was the weight) or the legacy pin keeps that
   number, so the restored layout is the one that was
   generated; a weight of 0 there reads as one machine's
   rate, so the row still takes part */
function targetWeight(t) {
  if (layoutAllocPin === "waterfill"
      || layoutAllocPin === "legacy") {
    if (t.rate > 0) return t.rate;
    var it = ITEMS[t.id];
    return it && it.recipe ? it.recipe.out : 0;
  }
  if (layoutAllocPin === "difficulty") return targetDifficulty(t.id);
  return shareWeights()[t.id] || targetDifficulty(t.id);
}
/* how one assignment serves the unchecked rows, as one number:
   the mean of their scales with the difficultyShare as each
   one's say, multiplied rather than added. A sum let one row take
   everything and the others stand at 0 whenever that row was
   cheap; a product does not. A row that cannot run reads as a
   tiny scale, so the others still count */
function shareScore(scales) {
  var sum = 0, total = 0;
  targetList().forEach(function (t) {
    if (isPriorityRow(t)) return;
    var d = difficultyShare(t.id);
    sum += d * Math.log(Math.max(1e-6, scales[t.id] || 0));
    total += d;
  });
  return total > 0 ? Math.exp(sum / total) : 0;
}
/* the ratio-searched side exists when at least two
   unchecked rows share the remaining supply, or one
   unchecked row stands after secured priority rows. A
   single unchecked target alone keeps the plain limit
   path (its limit rate is the same, and the forbidden /
   no-spec diagnosis stays the established one). Under the
   legacy pin the search exists only with a no-number row,
   as generated */
function uncheckedActive() {
  if (state.mode !== "limit" || layoutLegacyTargetPin)
    return false;
  if (layoutAllocPin === "legacy")
    return targetList().some(function (t) {
      return t.noSet && targetWeight(t) > 0;
    });
  var un = targetList().filter(function (t) {
    return !isPriorityRow(t)
      && (layoutAllocPin !== "waterfill" || targetWeight(t) > 0);
  });
  return un.length >= 2
    || (un.length === 1 && priorityActive());
}
/* the allocation solve (prioritySolve) owns the nominal
   demands whenever priority rows are secured or the
   unchecked side is ratio-searched */
function allocationActive() {
  return priorityActive() || uncheckedActive();
}
function typedDemands() {
  var demands = {};
  targetList().forEach(function (t) {
    var w = isPriorityRow(t) ? t.rate : targetWeight(t);
    if (w > 0) demands[t.id] = (demands[t.id] || 0) + w;
  });
  return demands;
}
function scaleDemands(demands, f) {
  var out = {};
  Object.keys(demands || {}).forEach(function (id) {
    out[id] = demands[id] * f;
  });
  return out;
}
/* the plan's representative rate: the first target row's
   actual demand, so plan.rate stays positive whenever any
   target produces (an unchecked first row can sit at 0
   while a priority row below it runs) */
function representativeRate(demands) {
  var list = targetList();
  for (var i = 0; i < list.length; i++) {
    if (demands[list[i].id] > 0) return demands[list[i].id];
  }
  return 0;
}
/* how far base + scale*increment can go under the specified
   supplies: the largest scale (capped at cap when given)
   whose solved chain uses only allowed resources and stays
   within every specified supply. Net raw demand is
   piecewise linear in the scale (byproduct netting bends
   it), so this brackets the boundary and closes in with
   secant steps on the binding resource, bisection as the
   fallback; feasibility is an interval from 0 because the
   base itself is feasible. Uncapped with no binding
   resource at scale 1 (the increment consumes no specified
   supply, e.g. a byproduct covers it) reports unbounded
   and stands at scale 1, the typed ratio. */
function priorityScaleLimit(base, increment, ovr, cap) {
  var supply = specifiedNodeSupply();
  function evalAt(s) {
    var demands = {};
    Object.keys(base).forEach(function (id) { demands[id] = base[id]; });
    Object.keys(increment).forEach(function (id) {
      demands[id] = (demands[id] || 0) + increment[id] * s;
    });
    var res = solveMulti(demands, { targetId: state.target,
      targetIds: targetIdsOf(demands), ovr: ovr,
      flowsOnly: true });
    var forbidden = limitForbiddenRaws(res), over = [];
    res.raws.forEach(function (r) {
      if (supply && r.id in supply
          && r.rate > supply[r.id]
            + 1e-12 * Math.max(1, supply[r.id])) over.push(r.id);
    });
    return { scale: s, demands: demands, res: res,
      forbidden: forbidden, over: over,
      ok: !forbidden.length && !over.length };
  }
  function rawOf(ev, id) {
    for (var i = 0; i < ev.res.raws.length; i++)
      if (ev.res.raws[i].id === id) return ev.res.raws[i].rate;
    return 0;
  }
  function bottleneckOf(ev) {
    var best = null;
    if (!supply) return null;
    ev.res.raws.forEach(function (r) {
      if (!(r.id in supply) || !(supply[r.id] > 0)) return;
      var ratio = r.rate / supply[r.id];
      if (!best || ratio > best.ratio)
        best = { id: r.id, supply: supply[r.id], ratio: ratio };
    });
    return best && best.ratio > 1 - 1e-6 ? best : null;
  }
  var lo = evalAt(0);
  if (!lo.ok) return { scale: 0, res: lo.res, demands: lo.demands,
    forbidden: lo.forbidden, over: lo.over, bottleneck: null,
    unbounded: false, baseInfeasible: true };
  var hi = null;
  if (cap != null) {
    hi = evalAt(cap);
    if (hi.ok) return { scale: cap, res: hi.res,
      demands: hi.demands, forbidden: [], over: [],
      bottleneck: bottleneckOf(hi), unbounded: false };
  } else {
    var one = evalAt(1);
    if (one.ok) {
      /* estimate where the first specified supply binds */
      var est = Infinity;
      one.res.raws.forEach(function (r) {
        if (!supply || !(r.id in supply)) return;
        var slope = r.rate - rawOf(lo, r.id);
        if (slope > 1e-12) {
          var s = (supply[r.id] - rawOf(lo, r.id)) / slope;
          if (s < est) est = s;
        }
      });
      if (!(est < 1e6)) return { scale: 1, res: one.res,
        demands: one.demands, forbidden: [], over: [],
        bottleneck: null, unbounded: true };
      if (est <= 1 + 1e-12) return { scale: 1, res: one.res,
        demands: one.demands, forbidden: [], over: [],
        bottleneck: bottleneckOf(one), unbounded: false };
      lo = one;
      hi = evalAt(est);
      if (hi.ok) {
        /* a byproduct bend moved the boundary out; walk up */
        var guard = 0;
        while (hi.ok && guard++ < 40) {
          lo = hi;
          hi = evalAt(hi.scale * 2);
          if (hi.scale > 1e6)
            return { scale: 1, res: one.res, demands: one.demands,
              forbidden: [], over: [], bottleneck: null,
              unbounded: true };
        }
      }
    } else hi = one;
  }
  for (var i = 0; i < 80; i++) {
    if (hi.scale - lo.scale <= 1e-12 * Math.max(1, hi.scale)) break;
    var s = null;
    if (hi.over.length) {
      var bind = hi.over[0], bindRatio = -1;
      hi.over.forEach(function (id) {
        var ratio = rawOf(hi, id) / Math.max(supply[id], 1e-12);
        if (ratio > bindRatio) { bindRatio = ratio; bind = id; }
      });
      var slope2 = (rawOf(hi, bind) - rawOf(lo, bind))
        / (hi.scale - lo.scale);
      if (slope2 > 1e-12)
        s = lo.scale + (supply[bind] - rawOf(lo, bind)) / slope2;
    }
    if (!(s > lo.scale && s < hi.scale))
      s = (lo.scale + hi.scale) / 2;
    /* keep clear of the bracket ends so it always shrinks */
    var span = hi.scale - lo.scale;
    s = Math.min(hi.scale - span * 1e-4,
      Math.max(lo.scale + span * 1e-4, s));
    var ev = evalAt(s);
    if (ev.ok) lo = ev; else hi = ev;
  }
  return { scale: lo.scale, res: lo.res, demands: lo.demands,
    forbidden: hi.forbidden, over: hi.over,
    bottleneck: bottleneckOf(lo)
      || (hi.over.length
        ? { id: hi.over[0], supply: supply[hi.over[0]], ratio: 1 }
        : null),
    unbounded: false };
}
/* the ratio search for the unchecked side: the residual
   specified supply (after the
   priority rows are secured) is apportioned among the
   unchecked targets by material consumption, then whatever
   is left over is redistributed to the targets that can
   still grow. a(i,r) is target i's net consumption of
   specified leaf resource r when produced alone at its
   weight under this assignment (intermediates never count
   — only the specified supplies constrain, and counting a
   material at every step would weight deep chains several
   times; byproduct credits net off, a net surplus counts
   as no consumption). Each resource is first split in the
   a(i,r) ratio and every target maximises inside its
   allotment (its scale x, against its weight, is the
   smallest residual/denominator over the resources it
   uses, uncapped — under the legacy pin a typed-number
   row still caps at 1, as generated); supply left over
   because another
   resource bound a target is then redistributed to the
   still-growing targets, all rising by the same scale
   width until a resource they use runs out or a cap is
   reached (under the difficulty pin the highest difficulty
   rises first and alone, then the next one down, as
   generated).
   A target that net-needs a resource outside the specified
   ones — or one whose specified supply is 0 — stands at 0
   with its reason named while the others continue, unless
   the joint chain's byproducts net that need away. A
   target consuming no specified resource stands at its
   weight (x = 1) instead of running unbounded. The joint
   demands are finally checked as one chain: shared steps
   merge and byproducts net, an over-supply remainder
   scales the unchecked side down uniformly, and slack a
   byproduct credit leaves behind raises every growing
   target by the same scale width (caps respected). */
/* once the nodes are shared out, what the steps give off beyond
   the need still stands: plastic left over where coke is made, or
   the residue more coke could be made of. A target that grows on
   that alone, drawing nothing more of the nodes, takes it, so the
   output reads as the target's and not as a leftover. The targets
   that can grow so rise together, each by the same scale width,
   until one of the leftovers is used up, and so on round by round */
function growOnSpare(rows, demandsAt, supply, ovr) {
  function solveWith(growing, width) {
    var demands = demandsAt();
    growing.forEach(function (row) { demands[row.t.id] += row.w * width; });
    var res = solveMulti(demands, { targetId: state.target,
      targetIds: targetIdsOf(demands), ovr: ovr, flowsOnly: true });
    return { raws: ratesOf(res.raws), spare: ratesOf(res.surplus),
      settled: res.settled, forbidden: limitForbiddenRaws(res).length };
  }
  function ratesOf(list) {
    var out = {};
    list.forEach(function (r) { out[r.id] = r.rate; });
    return out;
  }
  for (var round = 0; round < 32; round++) {
    var now = solveWith([], 0);
    if (now.forbidden || !now.settled || !Object.keys(now.spare).length) return;
    var free = function (at) {
      return at.settled && !at.forbidden && Object.keys(supply).every(function (id) {
        return (at.raws[id] || 0) <= (now.raws[id] || 0) + 1e-9 * Math.max(1, supply[id]);
      });
    };
    var probe = 1e-3;
    var growing = rows.filter(function (row) {
      return row.x > 0 && row.x < row.cap && free(solveWith([row], probe));
    });
    if (!growing.length) return;
    var at = solveWith(growing, probe);
    if (!free(at)) { growing = growing.slice(0, 1); at = solveWith(growing, probe); }
    /* the first leftover to run out ends the round */
    var width = Infinity;
    Object.keys(now.spare).forEach(function (id) {
      var used = (now.spare[id] - (at.spare[id] || 0)) / probe;
      if (used > 1e-9) width = Math.min(width, now.spare[id] / used);
    });
    if (!isFinite(width)) return;
    for (var cut = 0; cut < 40 && !free(solveWith(growing, width)); cut++) width /= 2;
    if (cut === 40 || !(width > 1e-9)) return;
    growing.forEach(function (row) { row.x += width; });
  }
}
function waterfillUnchecked(secured, unchecked, ovr) {
  var supply = specifiedNodeSupply();
  var baseRes = solveMulti(secured, { targetId: state.target,
    targetIds: targetIdsOf(secured), ovr: ovr });
  var residual = {};
  Object.keys(supply).forEach(function (id) {
    var net = 0;
    baseRes.raws.forEach(function (r) { if (r.id === id) net += r.rate; });
    baseRes.surplus.forEach(function (r) { if (r.id === id) net -= r.rate; });
    residual[id] = Math.max(0, supply[id] - net);
  });
  /* the joint typed chain decides whether a forbidden need
     is real: a byproduct from another target can net it */
  var jointTyped = Object.assign({}, secured);
  unchecked.forEach(function (t) {
    jointTyped[t.id] = (jointTyped[t.id] || 0) + targetWeight(t);
  });
  var jointRes = solveMulti(jointTyped, { targetId: state.target,
    targetIds: targetIdsOf(jointTyped), ovr: ovr });
  var jointForbidden = {};
  limitForbiddenRaws(jointRes).forEach(function (id) {
    jointForbidden[id] = true;
  });
  var rows = unchecked.map(function (t) {
    var w = targetWeight(t);
    var d = {}; d[t.id] = w;
    var res = solveMulti(d, { targetId: t.id,
      targetIds: targetIdsOf(d), ovr: ovr });
    var a = {}, forbidden = [], zeroSupply = [];
    res.raws.forEach(function (r) {
      if (r.id in supply) {
        var net = r.rate;
        res.surplus.forEach(function (s) {
          if (s.id === r.id) net -= s.rate;
        });
        if (net > 1e-9) {
          a[r.id] = net;
          if (!(supply[r.id] > 0)) zeroSupply.push(r.id);
        }
      } else if (r.rate > 1e-9 && !limitAllowedRaw(r.id)
          && jointForbidden[r.id]) forbidden.push(r.id);
    });
    return { t: t, w: w, diff: targetDifficulty(t.id),
      a: a, forbidden: forbidden,
      zeroSupply: zeroSupply,
      cap: layoutAllocPin === "legacy" && !t.noSet ? 1 : Infinity,
      consumes: Object.keys(a).length > 0, x: 0 };
  });
  var denom = {};
  rows.forEach(function (row) {
    if (row.forbidden.length) return;
    Object.keys(row.a).forEach(function (id) {
      denom[id] = (denom[id] || 0) + row.a[id];
    });
  });
  rows.forEach(function (row) {
    if (row.forbidden.length) row.x = 0;
    else if (!row.consumes) row.x = 1;
    else {
      row.x = row.cap;
      Object.keys(row.a).forEach(function (id) {
        row.x = Math.min(row.x, residual[id] / denom[id]);
      });
    }
  });
  function leftover() {
    var left = Object.assign({}, residual);
    rows.forEach(function (row) {
      Object.keys(row.a).forEach(function (id) {
        left[id] -= row.a[id] * row.x;
      });
    });
    return left;
  }
  /* redistribution rounds: every target that can still
     grow rises by the same scale width until a resource
     it uses runs out or a typed cap is reached */
  for (var round = 0; round < 64; round++) {
    var left = leftover();
    var growing = rows.filter(function (row) {
      return row.consumes && !row.forbidden.length
        && row.x < row.cap - 1e-12
        && Object.keys(row.a).every(function (id) {
          return left[id] > 1e-9 * Math.max(1, residual[id]);
        });
    });
    if (!growing.length) break;
    if (layoutAllocPin === "difficulty") {
      var topDiff = Math.max.apply(null,
        growing.map(function (row) { return row.diff; }));
      growing = growing.filter(function (row) {
        return row.diff === topDiff;
      });
    }
    var delta = Infinity;
    growing.forEach(function (row) {
      delta = Math.min(delta, row.cap - row.x);
    });
    Object.keys(residual).forEach(function (id) {
      var slope = 0;
      growing.forEach(function (row) { slope += row.a[id] || 0; });
      if (slope > 1e-12) delta = Math.min(delta, left[id] / slope);
    });
    if (!(delta > 1e-12) || !isFinite(delta)) break;
    growing.forEach(function (row) { row.x += delta; });
  }
  function demandsAt() {
    var demands = Object.assign({}, secured);
    rows.forEach(function (row) {
      demands[row.t.id] = (demands[row.t.id] || 0)
        + row.w * row.x;
    });
    return demands;
  }
  /* joint feasibility: shared steps and byproduct netting
     can move the real consumption off the standalone sums */
  var inc = {};
  rows.forEach(function (row) { inc[row.t.id] = row.w * row.x; });
  var feas = priorityScaleLimit(secured, inc, ovr, 1);
  if (feas.scale < 1 - 1e-12) {
    rows.forEach(function (row) { row.x *= feas.scale; });
  } else {
    /* byproduct slack: raise every growing target by the
       same scale width into what remains, caps respected;
       a capped row reaching its cap leaves the round and
       the rest keep rising */
    for (var upRound = 0; upRound < 64; upRound++) {
      var jointNow = solveMulti(demandsAt(),
        { targetId: state.target,
          targetIds: targetIdsOf(demandsAt()), ovr: ovr });
      var slack = {};
      Object.keys(supply).forEach(function (id) {
        var used = 0;
        jointNow.raws.forEach(function (r) {
          if (r.id === id) used = r.rate;
        });
        slack[id] = supply[id] - used;
      });
      var growRows = rows.filter(function (row) {
        return row.consumes && !row.forbidden.length
          && row.x < row.cap - 1e-12
          && Object.keys(row.a).every(function (id) {
            return slack[id] > 1e-9 * Math.max(1, supply[id]);
          });
      });
      if (layoutAllocPin === "difficulty" && growRows.length) {
        var topDiff2 = Math.max.apply(null,
          growRows.map(function (row) { return row.diff; }));
        growRows = growRows.filter(function (row) {
          return row.diff === topDiff2;
        });
      }
      var growInc = {}, headroom = Infinity;
      growRows.forEach(function (row) {
        growInc[row.t.id] = row.w;
        headroom = Math.min(headroom, row.cap - row.x);
      });
      if (!Object.keys(growInc).length) break;
      var up = priorityScaleLimit(demandsAt(), growInc, ovr,
        isFinite(headroom) ? headroom : null);
      if (up.unbounded || !(up.scale > 1e-12)
          || !isFinite(up.scale)) break;
      rows.forEach(function (row) {
        if (growInc[row.t.id]) row.x += up.scale;
      });
      /* a resource-bound round drops these rows out of the
         next round's candidates (their slack is spent), so
         the remaining ones get their turn instead of the
         search ending */
    }
  }
  rows.forEach(function (row) { if (row.x < 1e-9) row.x = 0; });
  if (!layoutSparePin) growOnSpare(rows, demandsAt, supply, ovr);
  var demands = demandsAt();
  var joint = solveMulti(demands, { targetId: state.target,
    targetIds: targetIdsOf(demands), ovr: ovr });
  var binding = [], bottleneck = null;
  joint.raws.forEach(function (r) {
    if (!(r.id in supply) || !(supply[r.id] > 0)) return;
    if (r.rate >= supply[r.id] * (1 - 1e-6)) {
      binding.push({ id: r.id, supply: supply[r.id] });
      if (!bottleneck) bottleneck = binding[binding.length - 1];
    }
  });
  var scales = {}, actual = {}, zero = [], unboundedIds = [];
  rows.forEach(function (row) {
    scales[row.t.id] = row.x;
    actual[row.t.id] = row.w * row.x;
    if (!(row.x > 0)) zero.push({ id: row.t.id,
      forbidden: row.forbidden.slice(),
      zeroSupply: row.zeroSupply.slice() });
    if (!row.consumes && !row.forbidden.length)
      unboundedIds.push(row.t.id);
  });
  return { demands: demands, actual: actual, scales: scales,
    zero: zero, binding: binding, bottleneck: bottleneck,
    unbounded: unboundedIds.length > 0,
    unboundedIds: unboundedIds,
    nonForbidden: limitForbiddenRaws(joint) };
}
/* the nominal priority plan for one recipe assignment:
   priority rows secured top-down at their typed rates, the
   unchecked rows scaled into what remains. Null outside
   priority mode or with nothing specified (the caller's
   diagnosis paths own those). */
function prioritySolve(ovr) {
  if (!allocationActive() || !specifiedNodeSupply()) return null;
  var list = targetList().filter(function (t) {
    return isPriorityRow(t) ? t.rate >= 0
      : targetWeight(t) > 0;
  });
  var secured = {}, actual = {}, short = [];
  var blocked = false, bottleneck = null;
  var priorityForbidden = [];
  list.filter(function (t) { return isPriorityRow(t); })
    .forEach(function (t) {
      if (blocked) {
        actual[t.id] = 0;
        short.push({ id: t.id, typed: t.rate, actual: 0,
          short: t.rate, bottleneck: bottleneck,
          forbidden: [] });
        return;
      }
      var inc = {}; inc[t.id] = t.rate;
      var r = priorityScaleLimit(secured, inc, ovr, 1);
      /* a scale this small only reads feasible through the
         forbidden-raw threshold; it is zero production */
      if (r.scale < 1e-9) r.scale = 0;
      else if (r.scale > 1 - 1e-12) r.scale = 1;
      actual[t.id] = t.rate * r.scale;
      if (actual[t.id] > 0) secured[t.id] = actual[t.id];
      if (r.scale < 1 - 1e-9) {
        blocked = true;
        bottleneck = r.bottleneck;
        if (!(actual[t.id] > 0) && r.forbidden.length)
          priorityForbidden = r.forbidden.slice();
        short.push({ id: t.id, typed: t.rate,
          actual: actual[t.id], short: t.rate - actual[t.id],
          bottleneck: r.bottleneck, forbidden: r.forbidden });
      }
    });
  var unchecked = list.filter(function (t) {
    return !isPriorityRow(t);
  });
  var q = null, demands = secured, nonForbidden = [],
    unbounded = false, apportion = null;
  if (unchecked.length) {
    if (blocked) {
      q = 0;
      unchecked.forEach(function (t) { actual[t.id] = 0; });
    } else if (layoutAllocPin !== "legacy"
        || unchecked.some(function (t) { return t.noSet; })) {
      /* the unchecked side is ratio-searched into the
         residual supply (under the legacy pin only when a
         no-number row was present, as generated; without
         one the typed ratio scales, below) */
      apportion = waterfillUnchecked(secured, unchecked, ovr);
      demands = apportion.demands;
      nonForbidden = apportion.nonForbidden;
      unbounded = apportion.unbounded;
      if (apportion.bottleneck) bottleneck = apportion.bottleneck;
      unchecked.forEach(function (t) {
        actual[t.id] = apportion.actual[t.id] || 0;
      });
    } else {
      var inc2 = {};
      unchecked.forEach(function (t) { inc2[t.id] = t.rate; });
      var r2 = priorityScaleLimit(secured, inc2, ovr, null);
      q = r2.scale < 1e-9 ? 0 : r2.scale;
      demands = q === 0 ? Object.assign({}, secured)
        : r2.demands;
      nonForbidden = r2.forbidden;
      unbounded = !!r2.unbounded;
      if (r2.bottleneck) bottleneck = r2.bottleneck;
      unchecked.forEach(function (t) {
        actual[t.id] = t.rate * q;
      });
    }
  }
  /* every typed target stands in the demands map, at 0 when
     it does not run, so exits and echoes read one shape */
  list.forEach(function (t) {
    if (!(t.id in demands)) demands[t.id] = 0;
    if (!(t.id in actual)) actual[t.id] = demands[t.id] || 0;
  });
  return { demands: demands, actual: actual, q: q,
    apportion: apportion,
    short: short, bottleneck: bottleneck,
    priorityForbidden: priorityForbidden,
    nonForbidden: nonForbidden, unbounded: unbounded,
    repRate: representativeRate(demands) };
}
function solveMulti(demands, opts) {
  opts = opts || {};
  var ovr = opts.ovr || {};
  function recipeOf(id) {
    if (ovr[id]) return ovr[id];
    var std = (ITEMS[id] && ITEMS[id].recipe) || null;
    /* a base item whose standard recipe is unlocked by a MAM
       research node has no standard recipe until that research
       is done (unless the "include unresearched" setting is
       on): it then behaves like any recipe-less item and its
       demand shows up as a raw input. An override (a chosen
       alternate) is used as-is, above. */
    if (std && !state.useUnresearchedAlt && BASE_RESEARCH[id] && !researchNameDone(BASE_RESEARCH[id])) return null;
    return std;
  }
  function hasRecipe(id) { return !!recipeOf(id); }
  var dmemo = {}, looped = false;
  function dep(id) {
    if (dmemo[id] !== undefined) {
      if (dmemo[id] < 0) looped = true;
      return dmemo[id];
    }
    var r = recipeOf(id);
    if (!r) { dmemo[id] = 0; return 0; }
    dmemo[id] = -1; /* cycle guard */
    var d = 0, k;
    for (k in r.in) d = Math.max(d, dep(k));
    dmemo[id] = d + 1;
    return dmemo[id];
  }
  var demand, surplus, rows, rawNet, made;

  /* only what the demands can reach is ever made; the order
     among those is the full list's */
  var reach = {}, stack = Object.keys(demands).filter(function (id) { return demands[id] > 0; });
  while (stack.length) {
    var at = stack.pop(), via = reach[at] ? null : recipeOf(at);
    reach[at] = true;
    if (via) for (var need in via.in) if (!reach[need]) stack.push(need);
  }
  var ids = Object.keys(ITEMS).filter(function (id) { return reach[id] && hasRecipe(id); });
  /* from the demands down, so that in a loop of recipes the
     item the rest of the plan asks for stands last */
  Object.keys(demands).forEach(function (id) { if (demands[id] > 0) dep(id); });
  ids.forEach(dep);
  /* recipes that feed each other (recycled plastic and rubber)
     are made together: loopOf names an item's loop, and the
     walk's order takes a whole loop as one step, after all its
     users and before all its inputs */
  var loopOf = {}, walkDep = dmemo;
  if (looped) {
    var loops = recipeLoops(ids, recipeOf);
    if (loops.every(function (loop) { return loopGains(loop, recipeOf); })) {
      loops.forEach(function (loop) { loop.forEach(function (id) { loopOf[id] = loop; }); });
      walkDep = {};
      var stepDep = function (id) {
        if (walkDep[id] !== undefined) return walkDep[id];
        var d = 0, group = loopOf[id] || [id];
        group.forEach(function (g) {
          var r = recipeOf(g);
          if (r) for (var k in r.in) if (group.indexOf(k) < 0) d = Math.max(d, stepDep(k));
        });
        group.forEach(function (g) { walkDep[g] = recipeOf(g) ? d + 1 : 0; });
        return walkDep[id];
      };
      ids.forEach(stepDep);
    } else looped = false;
  }
  ids.sort(function (a, b) {
    var dd = walkDep[b] - walkDep[a];
    if (dd) return dd;
    var ba = ITEMS[a].viaByproduct ? 0 : 1, bb = ITEMS[b].viaByproduct ? 0 : 1;
    if (ba !== bb) return ba - bb;
    var ha = (recipeOf(a) || {}).by ? 0 : 1, hb = (recipeOf(b) || {}).by ? 0 : 1;
    if (ha !== hb) return ha - hb;
    return 0;
  });

  /* one walk down the chain. The order is by depth, so a
     byproduct made after its own item was already walked
     stays a surplus; credit, what each step gave off on the
     previous walk (item -> its byproducts), lets it cover
     that item's need as well. A step's old byproducts give
     way to its new ones as it is walked, so two steps that
     give off each other's item settle instead of both
     standing in for the other */
  function walk(credit) {
  demand = {}; surplus = {}; rows = {}; rawNet = {};
  var drawn = {}, pool = {};
  made = {};
  function give(by, sign) {
    for (var g in by) pool[g] = (pool[g] || 0) + sign * by[g];
  }
  if (credit) Object.keys(credit).forEach(function (id) { give(credit[id], 1); });
  Object.keys(demands).forEach(function (id) {
    var amt = demands[id];
    if (!(amt > 0)) return;
    if (hasRecipe(id)) demand[id] = (demand[id] || 0) + amt;
    else rawNet[id] = (rawNet[id] || 0) + amt;
  });
  /* the amounts of one loop's items, each covering the demand
     from outside and what the others take of it, less the
     byproducts at hand. An item its byproducts cover whole is
     not made at all, and the others are solved without it */
  function balanceLoop(loop) {
    var live = loop.slice(), amount = {};
    function solveLive() {
      var x = solveLinear(live.map(function (id) {
        return live.map(function (by) {
          var r = recipeOf(by);
          return (id === by ? 1 : 0) - (r.in[id] || 0) / r.out;
        });
      }), live.map(function (id) { return (demand[id] || 0) - Math.max(0, pool[id] || 0); }));
      amount = {};
      live.forEach(function (id, i) { amount[id] = x ? x[i] : 0; });
    }
    solveLive();
    for (;;) {
      var kept = live.filter(function (id) { return amount[id] > 0; });
      if (kept.length === live.length) break;
      live = kept;
      solveLive();
    }
    loop.forEach(function (by) {
      var r = recipeOf(by);
      loop.forEach(function (id) {
        if (amount[by] > 0 && r.in[id]) taken[id] = (taken[id] || 0) + amount[by] * r.in[id] / r.out;
      });
    });
    loop.forEach(function (id) { demand[id] = (demand[id] || 0) + (taken[id] || 0); });
  }
  var taken = {}, balanced = {};
  ids.forEach(function (id) {
    var loop = loopOf[id];
    if (loop && !balanced[id]) {
      balanceLoop(loop);
      loop.forEach(function (k) { balanced[k] = true; });
    }
    var need = demand[id] || 0;
    if (credit && credit[id]) give(credit[id], -1);
    if (need <= 0) return;
    if (credit) {
      /* a byproduct that covers the need but for rounding
         covers it: no step for a remainder of nothing */
      var whole = need;
      drawn[id] = Math.min(Math.max(0, pool[id] || 0), need);
      need -= drawn[id];
      if (need <= 1e-7 * whole) return;
    }
    var s = credit ? 0 : surplus[id] || 0;
    if (s > 0) {
      var used = Math.min(s, need);
      surplus[id] = s - used;
      need -= used;
    }
    if (need <= 1e-9) return;
    var r = recipeOf(id);
    var machines = need / r.out;
    /* recipes run side by side (see mixOvr): the item's
       whole need splits by share, one row per recipe; the
       blended inputs below are the same amounts. What a
       converted resource still draws from its nodes is raw
       demand, not a row */
    var mined = !!r.mix && r.mix.some(function (part) { return part.recipe === MINED; });
    if (r.mix) r.mix.forEach(function (part, pi) {
      if (part.recipe === MINED) {
        rawNet[id] = (rawNet[id] || 0) + need * part.share;
        return;
      }
      rows[pi || mined ? id + "~" + (part.recipe.altId || "std") : id] = {
        itemId: id, recipe: part.recipe,
        machines: need * part.share / part.recipe.out,
        produced: need * part.share };
    });
    else rows[id] = { itemId: id, recipe: r, machines: machines, produced: need };
    var k;
    for (k in r.in) {
      var amt = machines * r.in[k];
      if (!hasRecipe(k)) {
        /* raw demand is netted against raw surplus (e.g. water) at the end */
        rawNet[k] = (rawNet[k] || 0) + amt;
        demand[k] = (demand[k] || 0) + amt;
      } else if (!loop || loop.indexOf(k) < 0) {
        demand[k] = (demand[k] || 0) + amt;
      }
    }
    if (r.by) {
      made[id] = {};
      for (k in r.by) {
        made[id][k] = machines * r.by[k];
        surplus[k] = (surplus[k] || 0) + made[id][k];
      }
      if (credit) give(made[id], 1);
    }
  });
  return drawn;
  }
  /* the byproducts of a looped plan, found at once: every item's
     amount is its demand plus what the others use of it less
     what they give off of it, and an item the byproducts cover
     is not made. Walking towards that can swing back and forth
     for ever, since more of a loop also means more byproduct
     for it. Null when no set of made items settles */
  function loopCredit() {
    var live = {}, x = {};
    ids.forEach(function (id) { live[id] = true; });
    function use(id, by) {
      var r = recipeOf(by);
      return ((r.in[id] || 0) - (r.by && r.by[id] || 0)) / r.out;
    }
    for (var round = 0; round < 60; round++) {
      var on = ids.filter(function (id) { return live[id]; });
      var sol = solveLinear(on.map(function (id) {
        return on.map(function (by) { return (id === by ? 1 : 0) - use(id, by); });
      }), on.map(function (id) { return demands[id] || 0; }));
      if (!sol) return null;
      x = {};
      on.forEach(function (id, i) { x[id] = sol[i]; });
      var drop = on.filter(function (id) { return x[id] < -1e-9; });
      var add = drop.length ? [] : ids.filter(function (id) {
        if (live[id]) return false;
        var need = demands[id] || 0;
        on.forEach(function (by) { need += x[by] * use(id, by); });
        return need > 1e-9;
      });
      if (!drop.length && !add.length) {
        var out = {};
        on.forEach(function (id) {
          var by = recipeOf(id).by;
          if (!by || !(x[id] > 0)) return;
          out[id] = {};
          Object.keys(by).forEach(function (k) { out[id][k] = x[id] * by[k] / recipeOf(id).out; });
        });
        return out;
      }
      drop.forEach(function (id) { live[id] = false; });
      add.forEach(function (id) { live[id] = true; });
    }
    return null;
  }
  /* an item made new although another step gives it off: the
     single walk reached the item before that step */
  function wastes() {
    return Object.keys(made).some(function (id) {
      return Object.keys(made[id]).some(function (k) {
        return k !== id && rows[k] && surplus[k] > 1e-7 * rows[k].produced;
      });
    });
  }
  var settled = true, balance = looped
    || Object.keys(ovr).some(function (id) { return ovr[id].mix; });
  var single = !balance;
  if (single) {
    walk(null);
    balance = !layoutLegacyWastePin && wastes();
  }
  if (balance) {
    /* a mixed or looped plan is balanced to its resources, so no
       byproduct may be lost to the walking order: walk again
       with the byproducts found until they stop moving. So is
       a plan whose single walk makes an item that it also
       throws away. The others keep that walk */
    var credit = (looped && loopCredit()) || {}, older = {}, drawn = {}, moved = true;
    for (var pass = 0; moved && pass < 200; pass++) {
      drawn = walk(credit);
      moved = Object.keys(Object.assign({}, credit, made)).some(function (id) {
        var was = credit[id] || {}, now = made[id] || {};
        return Object.keys(Object.assign({}, was, now)).some(function (k) {
          return Math.abs((now[k] || 0) - (was[k] || 0)) > 1e-12 * Math.max(1, now[k] || 0);
        });
      });
      /* a byproduct that comes back round to its own step
         settles by a fixed ratio per walk: now and then jump
         to where that series ends. Only a walk that repeats
         itself stops the loop, so a wrong jump costs time */
      if (moved && pass % 8 === 7) Object.keys(made).forEach(function (id) {
        var a = older[id], b = credit[id];
        if (a && b) Object.keys(made[id]).forEach(function (k) {
          var step = made[id][k] - b[k], ratio = step / (b[k] - a[k]);
          if (Math.abs(ratio) < 0.9999)
            made[id][k] = Math.max(0, made[id][k] + step * ratio / (1 - ratio));
        });
      });
      older = credit;
      credit = made;
    }
    settled = !looped || !moved;
    if (single && moved) { walk(null); drawn = {}; }
    Object.keys(drawn).forEach(function (id) {
      if (surplus[id]) surplus[id] = Math.max(0, surplus[id] - drawn[id]);
    });
  }

  /* raw resources: net demand minus any byproduct surplus (water) */
  var raws = [];
  Object.keys(rawNet).forEach(function (id) {
    var net = rawNet[id] - (surplus[id] || 0);
    if (surplus[id]) surplus[id] = Math.max(0, (surplus[id] || 0) - rawNet[id]);
    if (net > 1e-9) raws.push({ id: id, rate: net });
  });
  raws.sort(function (a, b) { return b.rate - a.rate; });

  var surplusList = Object.keys(surplus)
    .filter(function (id) { return surplus[id] > 1e-9; })
    .map(function (id) { return { id: id, rate: surplus[id] }; })
    .sort(function (a, b) { return b.rate - a.rate; });

  /* the allocation solves probe many scales and read only the
     resource balance off each */
  if (opts.flowsOnly) return { rows: [], raws: raws, surplus: surplusList, settled: settled };

  var rowList = Object.keys(rows).map(function (key) {
    var rec = rows[key];
    var itemId = rec.itemId;
    var r = rec.recipe, mc = MACHINES[r.m];
    var mwEach = (r.mw != null ? r.mw : mc.mw);
    var cp = clockPlan(rec.produced, r.out, itemId === opts.targetId,
      { id: itemId, itemId: itemId, machine: r.m, inputs: r.in,
        by: r.by || null, outRate: r.out });
    return {
      id: key, itemId: itemId, machines: rec.machines, produced: rec.produced,
      count: cp.count, clock: cp.clock, cp: cp, shards: cp.shards, outRate: r.out,
      machine: r.m, mw: clockMw(mwEach, cp), mwEach: mwEach, depth: dep(itemId),
      inputs: r.in, by: r.by || null,
      isTarget: !!(opts.targetIds && opts.targetIds[itemId])
        || itemId === opts.targetId,
      /* the alternate recipe this row is calculated with, if any;
         the standard recipe's note (e.g. "byproduct of …") only
         applies while the standard recipe is really in use */
      altId: r.altId || null,
      note: (!r.altId && ITEMS[itemId].recipe && ITEMS[itemId].recipe.note) || null
    };
  });
  /* upstream first: shallow depth (near raw resources) at the top,
     target (deepest, most downstream) at the very bottom */
  var multiTarget = opts.targetIds
    && Object.keys(opts.targetIds).length > 1;
  rowList.sort(function (a, b) {
    if (!multiTarget) {
      if (a.isTarget) return 1;
      if (b.isTarget) return -1;
    }
    return a.depth - b.depth || b.produced - a.produced;
  });

  var totalMw = 0, totalCeil = 0, totalShards = 0;
  rowList.forEach(function (r) { totalMw += r.mw; totalCeil += r.count; totalShards += r.shards; });
  return { rows: rowList, raws: raws, surplus: surplusList, settled: settled, totalMw: totalMw, totalCeil: totalCeil, totalShards: totalShards };
}

function solve(targetId, rate) {
  var d = {}; d[targetId] = rate;
  return solveMulti(d, { targetId: targetId });
}
function targetIdsOf(demands) {
  var out = {};
  Object.keys(demands || {}).forEach(function (id) {
    if (demands[id] > 0) out[id] = true;
  });
  return out;
}
