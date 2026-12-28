/* ================= recipe planning by linear program =================
   With node supplies specified, "the most of the target these
   nodes can make" is a linear program: one variable per usable
   recipe, every item produced at least as fast as it is used,
   every specified resource within its supply. Its optimum runs
   several recipes of one item side by side wherever that moves
   load off the resource that binds — an assignment of one
   recipe per item always leaves the other nodes idle once one
   resource runs out — and it is a proven upper bound on every
   assignment, found in milliseconds. Two results are read off
   it: the mixed plan itself (withRecipeMix, the レシピの併用
   switch) and the best one-recipe-per-item assignment
   (lpSingleAssignment), which seeds the search. Both are then
   scored by the same evaluation as every other candidate, so
   the program only ever proposes. */

/* several recipes of one item as one solver override: inputs
   and byproducts blended per unit of the item, the parts
   kept so solveMulti can lay out one row per recipe. A
   converted resource has its own extraction as one part,
   the recipe-less MINED */
var MINED = { m: null, in: {}, out: 1, by: null, altId: null };
function mixOvr(parts) {
  var total = parts.reduce(function (s, p) { return s + p.share; }, 0);
  var list = parts.map(function (p) {
    return { recipe: p.recipe, share: p.share / total };
  }).sort(function (a, b) { return b.share - a.share; });
  if (list.length === 1) return list[0].recipe;
  var ins = {}, by = {};
  list.forEach(function (p) {
    var r = p.recipe, k;
    for (k in r.in) ins[k] = (ins[k] || 0) + p.share * r.in[k] / r.out;
    if (r.by) for (k in r.by) by[k] = (by[k] || 0) + p.share * r.by[k] / r.out;
  });
  return { m: list[0].recipe.m, in: ins, out: 1,
    by: Object.keys(by).length ? by : null, altId: null, mix: list };
}
/* maximise each objective in turn over x >= 0 and rows
   { a, b, eq } (a x <= b, or a x = 0 where eq), every later
   objective only among the optima of those before it: a
   column with a nonzero reduced cost in a finished objective
   never enters again. b must be >= 0, so the origin starts
   feasible. The tableau holds the nonbasic columns only, and
   a column that can no longer enter is dropped, so it shrinks
   as it goes. Bland's rule takes over when the steps stop
   moving, so degenerate rows cannot cycle. In exact numbers,
   that is: ore conversion lets nearly every resource feed
   every other, and hundreds of steps on the spot can wear the
   tableau out. It is then solved once more with every limit
   nudged by its own hair, so that no step stands still; the
   last column carries the true limits along, and the answer
   is read off those. Null when an objective is unbounded. */
function lexSimplex(rows, objectives) {
  return simplexRun(rows, objectives, false) || simplexRun(rows, objectives, true);
}
function simplexRun(rows, objectives, nudged) {
  var m = rows.length, n = objectives[0].length;
  var T = [], basis = [], nonbasic = [], dead = [], i, j;
  /* rows, then columns, scaled to a largest entry of 1: a
     recipe's amounts span 0.1 to 1000 and the pivot
     tolerances below read plain numbers */
  var colScale = new Float64Array(n);
  rows.forEach(function (r, ri) {
    var top = 0, k;
    for (k = 0; k < n; k++) top = Math.max(top, Math.abs(r.a[k]));
    top = top || 1;
    var line = new Float64Array(n + 2);
    for (k = 0; k < n; k++) {
      line[k] = r.a[k] / top;
      colScale[k] = Math.max(colScale[k], Math.abs(line[k]));
    }
    line[n] = line[n + 1] = r.b / top;
    if (nudged && !r.eq) line[n] += 1e-7 * (1 + (ri * 0.618034) % 1);
    T.push(line); basis.push(n + ri);
  });
  for (j = 0; j < n; j++) {
    colScale[j] = colScale[j] || 1;
    nonbasic.push(j); dead.push(false);
    for (i = 0; i < m; i++) T[i][j] /= colScale[j];
  }
  objectives.forEach(function (c) {
    var top = 0, k, line = new Float64Array(n + 2);
    for (k = 0; k < n; k++) top = Math.max(top, Math.abs(c[k] / colScale[k]));
    for (k = 0; k < n; k++) line[k] = -c[k] / colScale[k] / (top || 1);
    T.push(line);
  });
  function isEq(v) { return v >= n && rows[v - n].eq; }
  for (var stage = 0; stage < objectives.length; stage++) {
    var z = T[m + stage], stalled = 0;
    for (var iter = 0; ; iter++) {
      if (iter > 2000) return null;
      var e = -1, most = -1e-9;
      for (j = 0; j < n; j++) {
        if (dead[j] || z[j] >= -1e-9) continue;
        if (stalled > 40 ? e < 0 || nonbasic[j] < nonbasic[e] : z[j] < most) {
          e = j; most = z[j];
        }
      }
      if (e < 0) break;
      var l = -1, ratio = Infinity;
      for (i = 0; i < m; i++) {
        var v = T[i][e];
        /* an equality's slack stays 0, so it blocks either way */
        if (isEq(basis[i])) v = Math.abs(v);
        if (!(v > 1e-8)) continue;
        var rt = isEq(basis[i]) ? 0 : Math.max(0, T[i][n]) / v;
        if (rt < ratio - 1e-12 || (rt <= ratio + 1e-12 && l >= 0
            && (stalled > 40 ? basis[i] < basis[l] : v > Math.abs(T[l][e])))) {
          ratio = rt; l = i;
        }
      }
      if (l < 0) return null;
      stalled = ratio <= 1e-12 ? stalled + 1 : 0;
      var p = T[l], inv = 1 / p[e], cols = [];
      for (j = 0; j <= n + 1; j++) {
        if (j === e || p[j] === 0 || (j < n && dead[j])) continue;
        p[j] *= inv; cols.push(j);
      }
      p[e] = inv;
      for (i = 0; i < T.length; i++) {
        var row = T[i], f = row[e];
        if (i === l || f === 0) continue;
        for (var q = 0; q < cols.length; q++) row[cols[q]] -= f * p[cols[q]];
        row[e] = -f * inv;
      }
      var out = basis[l];
      basis[l] = nonbasic[e]; nonbasic[e] = out;
      if (isEq(out)) dead[e] = true;
    }
    for (j = 0; j < n; j++) if (z[j] > 1e-9) dead[j] = true;
  }
  var x = new Float64Array(n);
  basis.forEach(function (v, bi) {
    if (v < n) x[v] = Math.max(0, T[bi][n + 1]) / colScale[v];
  });
  /* an answer that rounding pushed off its own constraints
     is no answer */
  for (i = 0; i < m; i++) {
    var lhs = 0, size = Math.abs(rows[i].b);
    for (j = 0; j < n; j++) {
      lhs += rows[i].a[j] * x[j];
      size = Math.max(size, Math.abs(rows[i].a[j] * x[j]));
    }
    var off = rows[i].eq ? Math.abs(lhs) : lhs - rows[i].b;
    if (off > 1e-6 * Math.max(1e-3, size)) return null;
  }
  return { x: x, values: objectives.map(function (c) {
    var v = 0;
    for (var k = 0; k < n; k++) v += c[k] * x[k];
    return v;
  }) };
}
/* the current targets, supplies and usable recipes as a
   program, or null where the plan is not supply-limited:
   nothing specified, or a restored snapshot reproducing its
   own recipes. solve(banned, sumFirst) returns the recipe
   amounts with some recipes ("item|alternate") left out.
   The objectives follow objectiveOf's order: the priority
   rows top-down, the node utilisation while ノード最大化 is
   on, then the target rate, and last the fewest machines so
   an equal plan never carries idle detours. Several
   unchecked targets rise together first and then take what
   is left (sumFirst drops the "together"). With convert set,
   a specified resource may be made by ore conversion as well,
   and an unspecified one by conversion alone, as long as SAM
   is specified: without it, conversion would only move a
   resource nobody counts */
function recipeProgram(convert) {
  var supply = specifiedNodeSupply();
  if (!supply || layoutNodePin || layoutClockPin || layoutLegacyTargetPin) return null;
  if (state.mode !== "limit" && !(state.rate > 0)) return null;
  var locked = { coal: true, biomass: true };
  convert = !!convert && supply.sam_ore > 0 && tierCap() >= CONVERSION_TIER;
  var recipes = [], options = {}, items = [], seen = {};
  var queue = targetList().map(function (t) { return t.id; });
  while (queue.length) {
    var id = queue.shift();
    if (seen[id]) continue;
    seen[id] = true;
    items.push(id);
    var opts = [];
    var gated = BASE_RESEARCH[id] && !state.useUnresearchedAlt
      && !researchNameDone(BASE_RESEARCH[id]);
    if (ITEMS[id].recipe && !gated) opts.push(ITEMS[id].recipe);
    if (!locked[id] && !ITEMS[id].raw) (ALT_BY_OUT[id] || []).forEach(function (a) {
      if (altUsable(a.id)) opts.push(altAsOvr(a));
    });
    if (convert && ITEMS[id].raw && (id in supply || state.mode === "limit")) {
      ORE_CONVERSIONS.forEach(function (a) { if (a.out === id) opts.push(altAsOvr(a)); });
      if (opts.length && id in supply) opts.push(MINED);
    }
    options[id] = opts.map(function (r) {
      var rec = { item: id, recipe: r, key: id + "|" + (r === MINED ? "mined" : r.altId || "") };
      recipes.push(rec);
      return rec;
    });
    opts.forEach(function (r) {
      var k;
      for (k in r.in) queue.push(k);
      if (r.by) for (k in r.by) queue.push(k);
    });
  }
  var byAble = {};
  recipes.forEach(function (rec) {
    if (rec.recipe.by) Object.keys(rec.recipe.by).forEach(function (k) { byAble[k] = true; });
  });
  /* demand columns after the recipe columns */
  var demandCols = [], stages = [], together = null;
  if (allocationActive()) {
    var free = [];
    targetList().forEach(function (t) {
      var col = { demand: {}, cap: null };
      if (isPriorityRow(t)) {
        if (!(t.rate > 0)) return;
        col.demand[t.id] = t.rate; col.cap = 1;
        stages.push([demandCols.push(col) - 1]);
      } else if (targetWeight(t) > 0) {
        col.demand[t.id] = targetWeight(t);
        free.push(demandCols.push(col) - 1);
      }
    });
    if (free.length > 1) {
      together = { demand: {}, cap: null, n: free.length };
      free.forEach(function (ci) {
        Object.keys(demandCols[ci].demand).forEach(function (k) {
          together.demand[k] = (together.demand[k] || 0) + demandCols[ci].demand[k];
        });
      });
    }
    stages.push(free);
  } else {
    demandCols.push({ demand: state.mode === "limit" ? targetDemandsAt(1)
      : targetDemandsAt(state.rate), cap: state.mode === "limit" ? null : 1 });
    stages.push([0]);
  }
  var priorityStages = allocationActive() ? stages.length - 1 : 0;
  var solved = {};
  function solve(banned, sumFirst) {
    var key = Object.keys(banned).sort().join(",") + (sumFirst ? "+" : "");
    if (!(key in solved)) solved[key] = solveFresh(banned, sumFirst);
    return solved[key];
  }
  function solveFresh(banned, sumFirst) {
    var cols = recipes.filter(function (rec) { return !banned[rec.key]; });
    var dem = together && !sumFirst ? demandCols.concat([together]) : demandCols;
    var n = cols.length + dem.length, rows = [];
    function addRow(fill, limit, eq) {
      var row = new Float64Array(n);
      fill(row);
      rows.push({ a: row, b: limit, eq: !!eq });
    }
    /* net use of one item: inputs and demands less output
       and byproducts, per unit of output */
    function netUse(id) {
      return function (row) {
        cols.forEach(function (rec, j) {
          var r = rec.recipe;
          var v = (r.in[id] || 0) - (r.by && r.by[id] || 0) - (rec.item === id ? r.out : 0);
          row[j] = v / r.out;
        });
        dem.forEach(function (d, di) { row[cols.length + di] = d.demand[id] || 0; });
      };
    }
    items.forEach(function (id) {
      var made = options[id].length > 0;
      if (id in supply && !made) { addRow(netUse(id), supply[id]); return; }
      /* an input nothing here makes: free outside node-limit
         mode, unless the data has no source for it at all */
      if (!made && state.mode !== "limit" && (ITEMS[id].raw || ITEMS[id].recipe)) return;
      /* the solver only makes what is used, so running a
         recipe for its byproduct and dropping its product is
         out; only byproducts may be left over */
      addRow(netUse(id), 0, made && (!byAble[id] || banned["=" + id]));
    });
    function minedOf(id) {
      for (var j = 0; j < cols.length; j++)
        if (cols[j].item === id && cols[j].recipe === MINED) return j;
      return -1;
    }
    cols.forEach(function (rec, j) {
      if (rec.recipe === MINED) addRow(function (row) { row[j] = 1; }, supply[rec.item]);
    });
    dem.forEach(function (d, di) {
      if (d.cap != null) addRow(function (row) { row[cols.length + di] = 1; }, d.cap);
    });
    var objectives = [];
    function demandStage(list) {
      var c = new Float64Array(n);
      list.forEach(function (di) { c[cols.length + di] = 1; });
      objectives.push(c);
    }
    for (var ps = 0; ps < priorityStages; ps++) demandStage(stages[ps]);
    if (state.nodeMaximize) {
      var util = new Float64Array(n);
      Object.keys(supply).forEach(function (id) {
        if (!seen[id] || !(supply[id] > 0)) return;
        if (options[id].length) {
          var mined = minedOf(id);
          if (mined >= 0) util[mined] += 1 / supply[id];
          return;
        }
        var row = new Float64Array(n);
        netUse(id)(row);
        for (var j = 0; j < n; j++) util[j] += row[j] / supply[id];
      });
      objectives.push(util);
    }
    if (dem.length > demandCols.length) demandStage([dem.length - 1]);
    var last = stages[stages.length - 1];
    if (last.length) {
      demandStage(last);
      if (dem.length > demandCols.length)
        objectives[objectives.length - 1][n - 1] = together.n;
    }
    var lead = objectives.length;
    var few = new Float64Array(n);
    cols.forEach(function (rec, j) { few[j] = rec.recipe === MINED ? 0 : -1 / rec.recipe.out; });
    objectives.push(few);
    var sol = lexSimplex(rows, objectives);
    if (!sol) return null;
    var used = {};
    cols.forEach(function (rec, j) {
      if (sol.x[j] > 1e-7) (used[rec.item] = used[rec.item] || []).push({ rec: rec, amount: sol.x[j] });
    });
    /* an item both left over as a byproduct and made by its
       own recipe: the solver uses the byproduct first, so
       the answer has to go one way or the other */
    var spill = items.filter(function (id) {
      if (!byAble[id] || !used[id]) return false;
      var row = new Float64Array(n), net = 0, size = 0;
      netUse(id)(row);
      for (var j = 0; j < n; j++) {
        net += row[j] * sol.x[j];
        size = Math.max(size, Math.abs(row[j] * sol.x[j]));
      }
      return net < -1e-6 * Math.max(1e-3, size);
    })[0] || null;
    return { values: sol.values.slice(0, lead), used: used, spill: spill };
  }
  return { options: options, solve: solve,
    converts: recipes.some(function (rec) { return ITEMS[rec.item].raw && rec.recipe !== MINED; }) };
}
/* is program result a at least b in every leading value, up
   to a relative tolerance, read in order? */
function programCompare(a, b, tol) {
  for (var i = 0; i < b.values.length; i++) {
    var d = a.values[i] - b.values[i];
    if (Math.abs(d) > tol * Math.max(1e-9, Math.abs(b.values[i]))) return d;
  }
  return 0;
}
/* a program result as solver overrides */
function programOverrides(sol) {
  var ovr = {};
  Object.keys(sol.used).forEach(function (id) {
    var o = mixOvr(sol.used[id].map(function (u) {
      return { recipe: u.rec.recipe, share: u.amount };
    }));
    if (o.mix || o.altId) ovr[id] = o;
  });
  return ovr;
}
/* the solver runs a loop of recipes (recycled plastic and
   rubber feeding each other) only while it gains by itself.
   One that lives off byproducts from outside has to be cut:
   the recipes on one loop, one group per step of it. Leaving
   out any one group cuts it. A spilled byproduct is resolved
   the same way: all of it used, or none of it made. With all
   set, loops that gain are named as well */
function programLoop(sol, all) {
  var used = sol.used;
  if (sol.spill) return [["=" + sol.spill],
    used[sol.spill].map(function (u) { return u.rec.key; })];
  var color = {}, path = [], found = null;
  function visit(id) {
    color[id] = 1; path.push(id);
    (used[id] || []).forEach(function (u) {
      Object.keys(u.rec.recipe.in).forEach(function (k) {
        if (found || !used[k]) return;
        if (color[k] === 1) found = path.slice(path.indexOf(k)).concat([k]);
        else if (!color[k]) visit(k);
      });
    });
    path.pop(); color[id] = 2;
  }
  Object.keys(used).forEach(function (id) { if (!color[id] && !found) visit(id); });
  if (!found || (!all && !assignmentHasCycle(programOverrides(sol)))) return null;
  return found.slice(0, -1).map(function (id, i) {
    return used[id].filter(function (u) { return found[i + 1] in u.rec.recipe.in; })
      .map(function (u) { return u.rec.key; });
  });
}
function withBans(banned, keys) {
  var out = Object.assign({}, banned);
  keys.forEach(function (k) { out[k] = true; });
  return out;
}
/* the program's best answer that does not live off a loop of
   recipes, with the bans that cut the loops; null when none */
function programWithoutLoops(program, banned, sumFirst) {
  var sol = program.solve(banned, sumFirst), loop, guard = 0;
  while (sol && (loop = programLoop(sol))) {
    if (guard++ > 16) return null;
    var bestCut = null;
    loop.forEach(function (keys) {
      var bans = withBans(banned, keys), cut = program.solve(bans, sumFirst);
      if (cut && (!bestCut || programCompare(cut, bestCut.sol, 1e-9) > 0))
        bestCut = { bans: bans, sol: cut };
    });
    if (!bestCut) return null;
    banned = bestCut.bans; sol = bestCut.sol;
  }
  return sol ? { banned: banned, sol: sol } : null;
}
/* the best mixed plan as solver overrides, loops cut and
   then simplified: a recipe is dropped again when the rest
   still reach the optimum up to the slack without it, so a
   mix only stands where it really buys output */
function lpMixedOverrides(program, sumFirst, slack) {
  var cutFree = programWithoutLoops(program, {}, sumFirst);
  if (!cutFree) return null;
  var banned = cutFree.banned, sol = cutFree.sol;
  /* a machine cannot run below 1% clock: a recipe the answer
     wants for less than that is left out where the rest can
     do without it */
  var atRate = state.mode === "limit" || allocationActive();
  for (var pass = 0, kept = {}; atRate && pass < 24; pass++) {
    var tiny = null;
    Object.keys(sol.used).forEach(function (id) {
      sol.used[id].forEach(function (u) {
        if (u.rec.recipe === MINED) return;
        var machines = u.amount / u.rec.recipe.out;
        if (machines < 0.01 && !kept[u.rec.key] && (!tiny || machines < tiny.machines))
          tiny = { key: u.rec.key, machines: machines };
      });
    });
    if (!tiny) break;
    kept[tiny.key] = true;
    var bans1 = withBans(banned, [tiny.key]), without = program.solve(bans1, sumFirst);
    if (without && programCompare(without, sol, 1e-2) >= 0 && !programLoop(without)) {
      banned = bans1; sol = without;
    }
  }
  var full = sol, tried = {};
  for (;;) {
    var minor = null;
    Object.keys(sol.used).forEach(function (id) {
      var list = sol.used[id];
      if (list.length < 2) return;
      var sum = list.reduce(function (s, u) { return s + u.amount; }, 0);
      list.forEach(function (u) {
        if (tried[u.rec.key] || u.rec.recipe === MINED) return;
        if (!minor || u.amount / sum < minor.share)
          minor = { key: u.rec.key, share: u.amount / sum };
      });
    });
    if (!minor) break;
    tried[minor.key] = true;
    var bans2 = withBans(banned, [minor.key]);
    var less = program.solve(bans2, sumFirst);
    if (less && programCompare(less, full, slack) >= 0 && !programLoop(less)) {
      banned = bans2; sol = less;
    }
  }
  return programOverrides(sol);
}
/* the best assignment of one recipe per item: branch and
   bound on the program, splitting on an item it answers with
   several recipes. The program's value bounds every branch,
   and only assignments better than known (the overrides the
   descent stands at) are of interest, so few branches need a
   look; the solve limit keeps the calc tab responsive and
   only costs the seed's quality. Null when none is better */
function lpSingleAssignment(known) {
  var program = recipeProgram();
  if (!program) return null;
  var root = program.solve({}, false);
  if (!root) return null;
  var fixed = {};
  Object.keys(program.options).forEach(function (id) {
    var altId = known[id] ? known[id].altId : null;
    program.options[id].forEach(function (rec) {
      if ((rec.recipe.altId || null) !== altId) fixed[rec.key] = true;
    });
  });
  var open = [{ banned: {}, sol: root }], best = null;
  var floor = program.solve(fixed, false);
  if (floor) best = { sol: floor, known: true };
  for (var solves = 0, cutLoops = false; ; ) {
    /* out of solves with branches left: once more from the
       top without any loops, a smaller tree that can hold a
       better answer than the part of the full one seen */
    if (open.length && solves >= 120 && !cutLoops) {
      cutLoops = true; solves = 0;
      open = [{ banned: {}, sol: root }];
    }
    if (!open.length || solves >= 120) break;
    var node = open.pop();
    if (best && programCompare(node.sol, best.sol, 1e-7) <= 0) continue;
    var groups = programLoop(node.sol, cutLoops);
    if (!groups) {
      var split = null, splitShare = 0;
      Object.keys(node.sol.used).forEach(function (id) {
        var list = node.sol.used[id];
        if (list.length < 2) return;
        var sum = 0, top = 0;
        list.forEach(function (u) { sum += u.amount; top = Math.max(top, u.amount); });
        if (1 - top / sum > splitShare) { splitShare = 1 - top / sum; split = id; }
      });
      if (!split) { best = node; continue; }
      var keys = program.options[split].map(function (rec) { return rec.key; });
      groups = keys.filter(function (k) { return !node.banned[k]; }).map(function (keep) {
        return keys.filter(function (k) { return k !== keep; });
      });
    }
    var children = [];
    groups.forEach(function (bans) {
      var banned = withBans(node.banned, bans);
      var sol = program.solve(banned, false);
      solves++;
      if (sol && (!best || programCompare(sol, best.sol, 1e-7) > 0))
        children.push({ banned: banned, sol: sol });
    });
    children.sort(function (a, b) { return programCompare(a.sol, b.sol, 1e-12); });
    open = open.concat(children); /* the best child is popped next */
  }
  if (!best || best.known) return null;
  var chosen = {};
  Object.keys(best.sol.used).forEach(function (id) {
    var altId = best.sol.used[id][0].rec.recipe.altId;
    if (altId) chosen[id] = altId;
  });
  return chosen;
}
/* the objective's leading entries: everything up to and
   including the rate, ahead of exactness, steps and machines */
function objectiveLead() {
  if (!allocationActive()) return state.nodeMaximize ? 5 : 2;
  var prio = targetList().filter(function (t) { return isPriorityRow(t) && t.rate > 0; }).length;
  var free = targetList().filter(function (t) { return !isPriorityRow(t); }).length;
  return 1 + prio + (state.nodeMaximize ? 3 : 0) + (free ? free + 1 : 1);
}
/* the mixed plan in place of a one-recipe-per-item result
   where it makes over 0.1% more; the result itself
   everywhere else, extra steps for nothing being no gain */
function withRecipeMix(ovr) {
  if (!state.recipeMix) return ovr;
  var program = recipeProgram(false);
  if (!program) return ovr;
  var converting = recipeProgram(true);
  var demands = allocationActive() ? typedDemands()
    : targetDemandsAt(state.mode !== "limit" ? state.rate : searchScaleRate());
  var best = ovr, bestEv = evalAssignmentSoft(ovr, demands), lead = objectiveLead();
  var typesAt = state.nodeMaximize ? 1 + (allocationActive()
    ? targetList().filter(function (t) { return isPriorityRow(t) && t.rate > 0; }).length : 0) : -1;
  /* each further slack trades a little output for fewer
     recipes; it wins only when the fuller mix cannot stand
     on the clock grid, or on fewer steps at the same output */
  var trials = [[false, 1e-3], [false, 1e-2], [false, 5e-2]];
  if (allocationActive()) trials.push([true, 1e-3], [true, 1e-2]);
  /* ore conversion comes after the plans without it, so it
     stands only where it makes more */
  var runs = trials.map(function (t) { return [program].concat(t); });
  if (converting.converts) runs = runs.concat(trials.map(function (t) { return [converting].concat(t); }));
  var deadline = Date.now() + QUICK_SEARCH_MS / 2;
  runs.forEach(function (run, runIdx) {
    if (runIdx && Date.now() > deadline) { quickSearchCut = true; return; }
    var mixed = lpMixedOverrides(run[0], run[1], run[2]);
    if (!mixed || (!hasRecipeMix(mixed) && !hasConversion(mixed))) return;
    var ev = evalAssignmentSoft(mixed, demands);
    if (!ev.feasible) return;
    var better = !bestEv.feasible;
    for (var i = 0; !better && i < lead; i++) {
      /* a mix can always touch one more resource a little:
         how much of the nodes runs is what counts here */
      if (i === typesAt) continue;
      var d = bestEv.obj[i] - ev.obj[i];
      var tol = 1e-3 * Math.max(1e-9, Math.abs(bestEv.obj[i]));
      if (Math.abs(d) <= tol) continue;
      if (d < 0) return;
      better = true;
    }
    if (!better && best !== ovr && ev.res.rows.length < bestEv.res.rows.length) better = true;
    if (better) { best = mixed; bestEv = ev; }
  });
  return best;
}
function hasConversion(ovr) {
  return Object.keys(ovr || {}).some(function (id) { return ITEMS[id].raw; });
}
function hasRecipeMix(ovr) {
  return Object.keys(ovr || {}).some(function (id) { return ovr[id].mix; });
}
/* how close a mixed plan stands to the program's own optimum
   (1 = nothing could make more), read in the value that
   leads the search: the rate, or the summed node use with
   ノード最大化. No assignment beats that optimum, so near 1 a
   long search has nothing left to find. 0 where one number
   cannot say it: no mix, or resources shared by targets */
function mixBoundShare(ovr) {
  if (!hasRecipeMix(ovr) || allocationActive()) return 0;
  var program = recipeProgram(true), top = program && program.solve({}, false);
  if (!top || !(top.values[0] > 0)) return 0;
  var ask = state.mode !== "limit" ? state.rate : searchScaleRate();
  var ev = evalAssignmentSoft(ovr, targetDemandsAt(ask));
  if (!ev.feasible) return 0;
  var reached = state.nodeMaximize ? -ev.obj[2]
    : -ev.obj[1] / (state.mode !== "limit" ? state.rate : 1);
  return Math.min(1, reached / top.values[0]);
}
