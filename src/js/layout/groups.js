/* ---------- dedicated-line grouping ----------
   The manifold is the default between steps, drawn as
   parallel lines when its flow exceeds one line's cap
   (see assignLane). It switches to dedicated lines when
   its taps cannot be fed whole from its parallel lines:
   the segment rides nLines = ceil(total / cap) lines,
   each sized to its taps' bin sum up to the cap itself
   (marker 10; older snapshots restore with lines of
   total / nLines each), and every tap — one per feed
   bundle of a consumer plate (see feedBins), in STEP
   order — must fit whole in one line's remaining flow,
   each tap sized at its rate minus the clock-grid
   tolerance its bundle's hi/lo split can put over the
   equal share (see clockBundleTol): lines carrying a
   grid step more or less than the share are still the
   equal parallel lines, sized to their taps' exact
   sums where the producer's segments are built.
   Equal taps often assign one-to-one (two 64.52/min taps
   on two 64.52/min lines) and keep the manifold; mix a
   61.94/min tap in with them and no whole-tap assignment
   exists (the original screw case: 74/min on a 60/min cap
   is two 37/min lines, and the 50/min tap fits neither),
   so the producer groups per consumer instead of the
   tap collecting remainders across lines. The decision
   is that assignment simulation alone — never the
   consumer count or the line split by itself.
   Those items switch to dedicated lines. The grouping
   unit is the consumer plate: the producer's machines
   split into one group per consumer plate, each sized and
   clocked for exactly that plate's demand, drawn as its
   own plate. The group's output links to the consumer
   plate in segments within one line's cap: whole
   producer lines and whole consumer lines at once where
   their cumulative boundaries coincide, and where they
   misalign the common refinement of the two boundary
   sets, splitting a line's flow between segments with a
   splitter / merger exactly as the balanced output
   segments do (the parts ride in the segment, so the
   drawing and the device counts read the same split).
   Keeping the group at plate level is what keeps its
   total clock's lattice fine (see the clock section
   note). The older bundle grouping — one group per feed
   bundle when no whole-line partition exists — and a
   plain manifold for every item (mode "manifold": no
   dedicated groups at all, taps collect remainders
   across the parallel lines) remain only for restoring
   snapshots generated under them; fresh plans keep the
   manifold default with dedicated lines as the
   exception, as decided here.
   Grouping cascades upstream. Items are decided from the
   last STEP backwards, so when an item is judged, every
   consumer plate is already final: a consumer step that
   was itself split into dedicated groups presents one
   plate per group, and the upstream item's taps are
   simulated against those plates' demands, not the
   original step's. If that simulation fails, the upstream
   producer groups per consumer group plate in turn, and
   its own inputs are then judged against the new plates.
   Grouping stops at production machines: extraction and
   byproducts stay on the shared bus, so an item with
   byproduct supply or an exit consumer keeps
   the manifold (its supply or demand is not the
   producer's alone to repartition), as does an item
   consumed at or before its producer STEP (a recycle the
   downstream-first order cannot settle). */
function planGroups(plan, units, cond) {
  var prevCapTier = transportCapTier;
  transportCapTier = cond.useTierAlt ? 9 : cond.tier;
  var prevClockCap = clockCapPin;
  if (plan && plan.clockCap != null) clockCapPin = plan.clockCap;
  try {
    /* the plates as they currently stand: one per unit at
       first, a grouped producer replaced in place by its
       group plates (same STEP, keys stepNo + "g" + index)
       as decisions land downstream-first */
    var plates = units.map(function (u, i) {
      return { row: u, unitIdx: i, stepNo: i + 1, key: String(i + 1),
        plateId: i + 1, id: u.id, itemId: u.itemId, inputs: u.inputs,
        produced: u.produced, machines: u.machines, count: u.count,
        clock: u.clock, cp: u.cp, shards: u.shards, by: u.by || null, groupInfo: null };
    });
    /* an item made by several recipes at once has more than
       one producer row, so its supply is not one step's to
       repartition: it keeps the manifold, like an item with
       byproduct supply */
    var producers = {}, bySupply = {}, consumed = {}, multiSupply = {};
    units.forEach(function (u, i) {
      var iid = u.itemId || u.id;
      if (u.id === iid) producers[iid] = i;
      else multiSupply[iid] = true;
      Object.keys(u.inputs || {}).forEach(function (k) { consumed[k] = true; });
      if (u.by) Object.keys(u.by).forEach(function (k) { bySupply[k] = true; });
    });
    var mode = groupingModeForPlan(plan);
    if (mode === "manifold") return { map: {}, plates: plates };
    /* nothing is drawn past LAYOUT_MAX machines, so no line is
       given out either: for a million machines (a number typed
       with a few digits too many) that took a minute */
    if (units.reduce(function (n, u) { return n + u.count; }, 0) > LAYOUT_MAX) {
      return { map: {}, plates: plates };
    }
    /* one plate's per-line input amounts, memoised for
       this grouping pass: the taps, the group segments
       and the bundle fallback all read the same split */
    var lineAmountsCache = {};
    function plateInputAmounts(c, item) {
      var key = c.key + "|" + item;
      if (!(key in lineAmountsCache)) {
        lineAmountsCache[key] = inputLineAmounts(c, item);
      }
      return lineAmountsCache[key];
    }
    /* one plate's machines per line, memoised the same
       way: a tap bundle's clock-grid tolerance reads how
       many of the plate's machines the bundle holds */
    var lineCountsCache = {};
    function plateLineCounts(c) {
      if (!(c.key in lineCountsCache)) {
        lineCountsCache[c.key] = stageLineCounts(c).lineCounts;
      }
      return lineCountsCache[c.key];
    }
    /* can every tap fit whole in one parallel line's
       remaining flow, each tap sized at its rate minus
       its clock-grid tolerance (see clockBundleTol and
       tapBinAssign)? */
    function tapsFit(taps, lineFlow, nLines, tols) {
      /* runs of equal taps are written once with their count:
         a large supply has thousands of identical ones, and
         spelling each out took most of the search's time */
      var cacheKey = nLines + "|" + lineFlow.toFixed(6) + "|";
      for (var ti = 0, run; ti < taps.length; ti += run) {
        var tol = tols ? tols[ti] || 0 : 0;
        run = 1;
        while (ti + run < taps.length && taps[ti + run] === taps[ti]
            && (tols ? tols[ti + run] || 0 : 0) === tol) run++;
        cacheKey += taps[ti].toFixed(6) + "-" + tol.toExponential(4)
          + "x" + run + ",";
      }
      if (cacheKey in tapsFitCache) return tapsFitCache[cacheKey];
      var result = !!tapBinAssign(taps, lineFlow, nLines, tols);
      if (++tapsFitCount > 20000) { tapsFitCache = {}; tapsFitCount = 1; }
      tapsFitCache[cacheKey] = result;
      return result;
    }
    var out = {};
    Object.keys(producers)
      .filter(function (item) { return consumed[item]; })
      .sort(function (a, b) { return producers[b] - producers[a]; })
      .forEach(function (item) {
        var prodIdx = producers[item], prodPlate = null;
        plates.forEach(function (p) {
          if (p.unitIdx === prodIdx) prodPlate = p;
        });
        if (!prodPlate || bySupply[item] || multiSupply[item]) return;
        if (isTargetDemand(item) && plan.rate > 0) return;
        var cons = plates.filter(function (p) {
          return p.inputs && (item in p.inputs);
        });
        if (!cons.length) return;
        if (cons.some(function (c) { return c.unitIdx <= prodIdx; })) return;
        var fluid = !!ITEMS[item].fluid, cap = topCap(fluid);
        var total = prodPlate.produced;
        if (!(total > cap + 1e-9)) return;
        var taps = [], tols = [];
        cons.forEach(function (c) {
          var lineCounts = plateLineCounts(c);
          feedBins(plateInputAmounts(c, item), fluid).forEach(function (b) {
            var bundleMachines = 0;
            b.lines.forEach(function (li) {
              bundleMachines += lineCounts[li] || 0;
            });
            taps.push(b.rate);
            tols.push(clockBundleTol(c.count, c.inputs[item],
              bundleMachines));
          });
        });
        var nLines = Math.ceil(total / cap - 1e-9);
        if (tapsFit(taps, (cond && cond.capBin) ? cap : total / nLines,
          nLines, tols)) return;
        /* one group for a demand of consumer plate c, with
           the link segments joining it to that plate. A
           whole-plate group (consumerLines null) segments
           at the producer / consumer line boundaries that
           coincide, each segment within the cap. In plate
           mode, where no whole-line partition fits the
           cap, the segments are the common refinement of
           the two boundary sets instead — a line's flow
           splits between segments, parts recorded — so
           the group stays at plate level; in bundle mode
           linkSegments stays null then and the caller
           groups per feed bundle, where the one link
           carries the bundle whole. A single line over
           the cap is never split to hide it: its segment
           stays over the cap and draws framed in red */
        function makeGroup(c, demand, consumerLines) {
          var cp = clockPlan(demand, prodPlate.row.outRate, false,
            prodPlate.row);
          var pseudo = {};
          Object.keys(prodPlate.row).forEach(function (k) { pseudo[k] = prodPlate.row[k]; });
          pseudo.produced = demand;
          pseudo.machines = demand / prodPlate.row.outRate;
          pseudo.count = cp.count; pseudo.clock = cp.clock; pseudo.cp = cp;
          pseudo.shards = cp.shards;
          /* the group's byproduct share rides with it:
             by is per machine, so the group plate's footer
             and spine merges carry exactly its machines'
             share, and the shares sum to the step's total */
          if (cond.lite && mode === "plate") {
            /* totals-only grouping for the search
               objective and the scaling loop: group demand
               and count are all they read, so the link
               segments (the expensive part) are skipped */
            return { consumerKey: c.key, consumerStep: c.stepNo,
              consumerIdx: c.unitIdx, demand: demand,
              count: cp.count, clock: cp.clock, cp: cp, shards: cp.shards,
              linkSegments: [], consumerLineDemands: [] };
          }
          var supplies = outputLineAmounts(pseudo);
          var consumerLineDemands = plateInputAmounts(c, item);
          function wholeParts(amounts, lines) {
            return lines.map(function (li) {
              return { line: li, rate: amounts[li] };
            });
          }
          var linkSegments = null;
          if (consumerLines) {
            var allLines = supplies.map(function (_, li) { return li; });
            linkSegments = [{
              producerLines: allLines,
              consumerLines: consumerLines.slice(), rate: demand,
              producerParts: wholeParts(supplies, allLines),
              consumerParts: wholeParts(consumerLineDemands, consumerLines) }];
          } else {
            linkSegments = [];
            var pi = 0, ci = 0, pCum = 0, cCum = 0, segStart = 0;
            var pLines = [], cLines = [];
            while (pi < supplies.length || ci < consumerLineDemands.length) {
              if (ci >= consumerLineDemands.length
                  || (pi < supplies.length && pCum <= cCum + 1e-9)) {
                pCum += supplies[pi]; pLines.push(pi); pi++;
              } else {
                cCum += consumerLineDemands[ci]; cLines.push(ci); ci++;
              }
              if (Math.abs(pCum - cCum) <= 1e-6) {
                if (pCum - segStart > cap + 1e-9) { linkSegments = null; break; }
                linkSegments.push({ producerLines: pLines,
                  consumerLines: cLines, rate: pCum - segStart,
                  producerParts: wholeParts(supplies, pLines),
                  consumerParts: wholeParts(consumerLineDemands, cLines) });
                pLines = []; cLines = []; segStart = pCum;
              }
            }
            if (linkSegments && (pLines.length || cLines.length)) linkSegments = null;
            if (!linkSegments && mode === "plate") {
              var bounds = [0], acc = 0;
              supplies.forEach(function (a) { acc += a; bounds.push(acc); });
              acc = 0;
              consumerLineDemands.forEach(function (a) { acc += a; bounds.push(acc); });
              bounds.sort(function (a, b) { return a - b; });
              var uniq = [];
              bounds.forEach(function (b) {
                if (!uniq.length || b - uniq[uniq.length - 1] > 1e-9) uniq.push(b);
              });
              /* the lines under x..y. The segments come in rising
                 order, so each look starts at the line the last one
                 began in: from the first line every time, a plan of
                 thousands of lines took half a minute */
              function overlapScan(amounts) {
                var first = 0, base = 0;
                return function (x, y) {
                  while (first < amounts.length && base + amounts[first] <= x) base += amounts[first++];
                  var parts = [], s = base;
                  for (var li = first; li < amounts.length && s < y; li++) {
                    var lo = Math.max(x, s), hi = Math.min(y, s + amounts[li]);
                    if (hi - lo > 1e-9) parts.push({ line: li, rate: hi - lo });
                    s += amounts[li];
                  }
                  return parts;
                };
              }
              var producerParts = overlapScan(supplies);
              var consumerParts = overlapScan(consumerLineDemands);
              var maxLine = Math.max(largest(supplies), largest(consumerLineDemands));
              linkSegments = [];
              for (var bi = 0; bi + 1 < uniq.length; bi++) {
                var segRate = uniq[bi + 1] - uniq[bi];
                if (!(segRate > 1e-9)) continue;
                var chunks = maxLine > cap + 1e-9 ? 1
                  : Math.max(1, Math.ceil(segRate / cap - 1e-9));
                for (var ch = 0; ch < chunks; ch++) {
                  var x = uniq[bi] + segRate * ch / chunks;
                  var y = uniq[bi] + segRate * (ch + 1) / chunks;
                  var pp = producerParts(x, y);
                  var qq = consumerParts(x, y);
                  if (!pp.length || !qq.length) continue;
                  linkSegments.push({
                    producerLines: pp.map(function (p) { return p.line; }),
                    consumerLines: qq.map(function (p) { return p.line; }),
                    producerParts: pp, consumerParts: qq,
                    rate: y - x });
                }
              }
              if (!linkSegments.length) linkSegments = null;
            }
          }
          return { consumerKey: c.key, consumerStep: c.stepNo,
            consumerIdx: c.unitIdx, demand: demand,
            count: cp.count, clock: cp.clock, cp: cp, shards: cp.shards,
            linkSegments: linkSegments,
            consumerLineDemands: consumerLineDemands };
        }
        var groups = [];
        cons.forEach(function (c) {
          var g = makeGroup(c, c.machines * c.inputs[item], null);
          if (g.linkSegments) { groups.push(g); return; }
          feedBins(plateInputAmounts(c, item), fluid).forEach(function (b) {
            groups.push(makeGroup(c, b.rate, b.lines));
          });
        });
        out[item] = { producer: prodPlate.row, groups: groups };
        var groupPlates = groups.map(function (g, gi) {
          return { row: prodPlate.row, unitIdx: prodIdx,
            stepNo: prodPlate.stepNo,
            key: prodPlate.stepNo + "g" + gi,
            plateId: prodPlate.stepNo + (gi ? "-g" + gi : ""),
            id: prodPlate.id, itemId: prodPlate.itemId,
            inputs: prodPlate.inputs, produced: g.demand,
            machines: g.demand / prodPlate.row.outRate,
            count: g.count, clock: g.clock, cp: g.cp, shards: g.shards,
            by: prodPlate.by,
            groupInfo: { item: item, consumerKey: g.consumerKey,
              consumerStep: g.consumerStep, demand: g.demand,
              linkSegments: g.linkSegments,
              consumerLineDemands: g.consumerLineDemands } };
        });
        plates.splice.apply(plates,
          [plates.indexOf(prodPlate), 1].concat(groupPlates));
      });
    return { map: out, plates: plates };
  } finally {
    transportCapTier = prevCapTier;
    clockCapPin = prevClockCap;
  }
}
