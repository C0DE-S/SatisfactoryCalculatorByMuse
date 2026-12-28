/* the quick search runs on the page itself, which cannot be
   used meanwhile. A supply of tens of thousands per minute
   makes each trial slow enough to add up to minutes, so it
   stops here; ordinary conditions finish well before */
var QUICK_SEARCH_MS = 8000;
var quickSearchCut = false;
function chooseAltOverrides() {
  quickSearchCut = false;
  var ovr = {};
  if (state.mode !== "limit" && !(state.rate > 0)) return ovr;
  if (!ALT_RECIPES.some(function (r) { return altUsable(r.id); })) return ovr;
  /* the standard plan fixes the demand the search scores
     against; an infeasible standard plan still fixes it at
     the search scale, and the descent repairs from there */
  var base = runPlan({});
  var demands = allocationActive() ? typedDemands()
    : targetDemandsAt(state.mode !== "limit" && !layoutLegacyTargetPin
    ? state.rate
    : (base.rate > 0 ? base.rate : searchScaleRate()));
  var candIds = altClosureCandidates();
  var candSet = {};
  candIds.forEach(function (id) { candSet[id] = true; });
  var chosen = {}; /* itemId -> ALT_RECIPES entry, auto-selected */
  function mergedOvr(trial) {
    var o = {};
    Object.keys(trial).forEach(function (id) { o[id] = altAsOvr(trial[id]); });
    return o;
  }
  function cloneChosen(ch) {
    var c = {};
    Object.keys(ch).forEach(function (id) { c[id] = ch[id]; });
    return c;
  }
  /* one evaluation per distinct assignment, memoised across
     the passes: the descent revisits the same trials often.
     The evaluation to beat only ever improves, so a trial
     cut short against it (see objectiveOf's bar) stays cut */
  var memo = {}, evalCount = 0;
  var deadline = Date.now() + QUICK_SEARCH_MS;
  function evalChosen(ch, toBeat) {
    var key = Object.keys(ch).sort().map(function (id) {
      return id + "=" + ch[id].id;
    }).join(",");
    if (key in memo) return memo[key];
    /* out of time: nothing further is tried, so the descent
       ends on the best assignment it has */
    if (evalCount && Date.now() > deadline) {
      quickSearchCut = true;
      return { feasible: false, obj: null, res: null, forbidden: [],
               penalty: [Infinity, Infinity, Infinity] };
    }
    evalCount++;
    var ev = evalAssignmentSoft(mergedOvr(ch), demands,
      toBeat && toBeat.feasible ? toBeat.obj : null);
    memo[key] = ev;
    return ev;
  }
  function demandedSet(ev) {
    var set = {};
    if (!ev || !ev.res) return set;
    ev.res.rows.forEach(function (r) { set[r.itemId || r.id] = true; });
    ev.res.raws.forEach(function (r) { set[r.id] = true; });
    return set;
  }
  function optionsFor(id, ch) {
    var options = [];
    if (ch[id]) options.push(null); /* back to the standard recipe */
    (ALT_BY_OUT[id] || []).forEach(function (a) {
      if (altUsable(a.id) && (!ch[id] || ch[id].id !== a.id)) options.push(a);
    });
    return options;
  }
  var cur = evalChosen(chosen);
  /* seed the descent with the best projected proven map for
     this target, when one beats the standard plan */
  targetList().forEach(function (tt) {
  seedAssignments(tt.id).forEach(function (sc) {
    var filt = {};
    Object.keys(sc).forEach(function (id) { if (candSet[id]) filt[id] = sc[id]; });
    if (!Object.keys(filt).length) return;
    var ev = evalChosen(filt);
    if (softBetter(ev, cur)) { chosen = filt; cur = ev; }
  });
  });
  /* when no single swap improves, follow the items an
     alternate newly introduces: swap one demanded item, then
     keep swapping the candidate items that swap brings into
     the chain (wire, brought in by stitched iron plate, then
     iron wire for it), up to three introduced items deep and
     a bounded number of fresh evaluations. That crosses the
     valley a single swap cannot — stitched iron plate alone
     needs copper, iron wire alone changes nothing — while
     the budget keeps the calc tab responsive on large
     chains, where this phase is only a bonus on top of the
     descent. */
  function introductionBest() {
    var origDemanded = demandedSet(cur);
    var startCount = evalCount, budget = 160;
    var best = null, expanded = {};
    function consider(ch) {
      var ev = evalChosen(ch, best ? best.ev : cur);
      if (softBetter(ev, cur) && (!best || softBetter(ev, best.ev))) {
        best = { chosen: cloneChosen(ch), ev: ev };
      }
      return ev;
    }
    function expand(ch, depth) {
      if (depth <= 0 || evalCount - startCount >= budget) return;
      var key = Object.keys(ch).sort().map(function (id) {
        return id + "=" + ch[id].id;
      }).join(",");
      if (expanded[key]) return;
      expanded[key] = true;
      var ev = evalChosen(ch, best ? best.ev : cur);
      var demanded = demandedSet(ev);
      candIds.forEach(function (id) {
        if (!demanded[id] || origDemanded[id] || ch[id]) return;
        (ALT_BY_OUT[id] || []).forEach(function (a) {
          if (!altUsable(a.id) || evalCount - startCount >= budget) return;
          var trial = cloneChosen(ch);
          trial[id] = a;
          consider(trial);
          expand(trial, depth - 1);
        });
      });
    }
    candIds.forEach(function (id) {
      if (!origDemanded[id] && !chosen[id]) return;
      optionsFor(id, chosen).forEach(function (opt) {
        if (evalCount - startCount >= budget) return;
        var trial = cloneChosen(chosen);
        if (opt) trial[id] = opt; else delete trial[id];
        consider(trial);
        expand(trial, 3);
      });
    });
    return best;
  }
  var lpTried = false;
  for (var pass = 0; pass < 20; pass++) {
    var demanded = demandedSet(cur);
    var best = null;
    candIds.forEach(function (id) {
      if (!demanded[id] && !chosen[id]) return;
      optionsFor(id, chosen).forEach(function (opt) {
        var trial = cloneChosen(chosen);
        if (opt) trial[id] = opt; else delete trial[id];
        var ev = evalChosen(trial, best ? best.ev : cur);
        if (softBetter(ev, cur) && (!best || softBetter(ev, best.ev))) {
          best = { chosen: trial, ev: ev };
        }
      });
    });
    if (!best) best = introductionBest();
    if (!best && !lpTried) {
      /* where every nearby swap is spent, the linear program
         looks for a better assignment anywhere; the descent
         then goes on from it */
      lpTried = true;
      var lpSeed = lpSingleAssignment(mergedOvr(chosen));
      if (lpSeed) {
        var lpChosen = {};
        Object.keys(lpSeed).forEach(function (id) {
          if (candSet[id]) lpChosen[id] = ALT_BY_ID[lpSeed[id]];
        });
        var lpEv = evalChosen(lpChosen, cur);
        if (softBetter(lpEv, cur)) best = { chosen: lpChosen, ev: lpEv };
      }
    }
    if (!best) break;
    chosen = best.chosen;
    cur = best.ev;
  }
  /* only the alternates the final plan actually runs are
     kept, so a choice the descent later made irrelevant does
     not ride into the snapshot as a requirement */
  var rowItems = {};
  if (cur.res) cur.res.rows.forEach(function (r) { rowItems[r.itemId || r.id] = true; });
  Object.keys(chosen).forEach(function (id) {
    if (rowItems[id]) ovr[id] = altAsOvr(chosen[id]);
  });
  return ovr;
}
