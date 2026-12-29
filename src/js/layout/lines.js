/* ---------- item buses （幹線） ----------
   Between steps, flow rides one vertical spine per item in
   the gutter — never an exact-ratio split, which the game's
   splitters cannot build. A producer's output merges into
   the spine in cap-sized segments; consumers tap off it
   with splitters, so the flow left in each segment is the
   running total after that segment's upper event: it drops
   at every tap and rises at every merge. A byproduct
   merged below its consumer makes the segment between them
   run upward, drawn with upward chevrons. Extraction
   merges in at the top in cap-sized lines of its own, and
   whatever is left at the bottom is the target's exit
   and/or surplus. A stage split into lines still taps and
   merges per plate: one external line per feed bundle of
   its lines (see feedBins), distributed / collected along
   the plate's edge run. When a spine's flow exceeds one
   line's cap it stands as parallel vertical lines, each
   carrying at most the cap (see assignLane) — no segment
   ever carries the item's total on one bar. The exception
   is a dedicated-line item (see planGroups): each of its
   links rides its own gutter lane, one lane per link, so
   separate groups never share a vertical. */
/* lane pitch packs down as the spine count grows, so a large
   plan's gutter stays a gutter and not half the canvas. A
   parallel spine's verticals stand at a fixed 16px pitch
   with 12px of padding either side, wide enough for each
   line's head tag to stagger over its neighbours */
function busLaneW(count) {
  return count <= 2 ? 46 : count <= 4 ? 38 : count <= 8 ? 32
    : count <= 16 ? 26 : 20;
}
var LANE_PITCH = 16;
function laneWidthOf(L, singleW) {
  return L.nLines > 1 ? 24 + (L.nLines - 1) * LANE_PITCH : singleW;
}
function laneVerticalX(cx, L, v) {
  return cx + (v - (L.nLines - 1) / 2) * LANE_PITCH;
}
var busModel = null;
/* the largest of a list, 0 at least. Math.max.apply takes the list as
   arguments, and a step of 100,000 machines is too many of them */
function largest(list) {
  return list.reduce(function (m, v) { return Math.max(m, v); }, 0);
}
/* one stage's line split, shared by the plate drawing and the
   bus model so both agree on lines, per-line rates and counts.
   Per-machine rates follow the actual clock split (the
   hi / lo grid split, lo machines first), so rates[]
   holds each machine's actual in/out, summing to the
   step's total exactly, and per / perOut the largest
   per-machine rate (what a drop must be sized for). A
   line holds at most machinesPerLine machines and the
   count spreads over the fewest lines as evenly as
   possible (two screw constructors at 30 + 30/min ride
   one 60/min belt, exactly like two iron-plate
   constructors). One exception: when the output past
   the cap does not divide into equal external lines by
   whole lines (three screw constructors at 44/min on a
   120/min cap would leave as 88 + 44 against the spine's
   two 66/min lines), a stage of up to six machines
   stands as single-machine lines instead, so the
   balanced segments (see balancedBins) split the end
   machine's own output between the lines — one machine
   halved, each half merged with a whole machine,
   66 + 66 — rather than splitting a merged
   belt at the plate edge. Past six machines the same
   idea stands as a pool line: when the output needs
   k parallel lines and the machine count does not
   divide by k, the remainder machines form the first
   line and the rest stand base machines to a line
   (seven screw constructors at 250/min on a 120/min
   cap: 1 + 2 + 2 + 2, not 3 + 2 + 2), so the balanced
   segments split the pool line's output across the
   k lines — the one remainder machine three ways,
   each part merged with a whole pair, 83.33/min a
   line — instead of splitting a merged line at the
   plate edge into fragments. The pool form only
   stands where every line's every flow stays within
   its cap; where an input or byproduct binds tighter
   than the output, the even spread above stays */
function stageLineCounts(row) {
  var iid = row.itemId || row.id;
  var n = row.count || Math.max(1, Math.ceil(row.machines - 1e-9));
  var cp = row.cp, factors = [], sumF = 0, i;
  for (i = 0; i < n; i++) {
    var f = cp && cp.units != null
      ? (i < cp.count - cp.hiCount ? cp.lo : cp.hi)
      : cp ? cp.each : row.machines / n;
    factors.push(f); sumF += f;
  }
  function ratesFor(total) {
    return factors.map(function (f) { return sumF > 0 ? total * f / sumF : 0; });
  }
  function lineSums(rates, lineCounts) {
    var out = [], at = 0;
    lineCounts.forEach(function (lc) {
      var s = 0;
      for (var j = 0; j < lc; j++) s += rates[at + j];
      out.push(s); at += lc;
    });
    return out;
  }
  var outRates = ratesFor(row.produced);
  var perOut = largest(outRates);
  var inputs = Object.keys(row.inputs || {}).map(function (k) {
    var total = row.machines * row.inputs[k];
    var rates = ratesFor(total);
    return { id: k, total: total, rates: rates,
      per: largest(rates), fluid: !!ITEMS[k].fluid };
  });
  var bys = Object.keys(row.by || {}).map(function (k) {
    var total = row.machines * row.by[k];
    var rates = ratesFor(total);
    return { id: k, total: total, rates: rates,
      per: largest(rates), fluid: !!ITEMS[k].fluid };
  });
  var outCap = topCap(!!ITEMS[iid].fluid);
  function spreadCounts(perLine) {
    var lines = Math.ceil(n / perLine), counts = [], ci;
    for (ci = 0; ci < lines; ci++) {
      counts.push(Math.floor(n / lines) + (ci < n % lines ? 1 : 0));
    }
    return counts;
  }
  /* every flow's actual per-line sum within its cap: the
     hard check behind machinesPerLine's average judgement */
  function lineSumsFit(counts) {
    return lineSums(outRates, counts).every(function (v) {
        return v <= outCap + 1e-9;
      }) && inputs.every(function (inp) {
        return lineSums(inp.rates, counts).every(function (v) {
          return v <= topCap(inp.fluid) + 1e-9;
        });
      }) && bys.every(function (b) {
        return lineSums(b.rates, counts).every(function (v) {
          return v <= topCap(b.fluid) + 1e-9;
        });
      });
  }
  var maxPerLine = machinesPerLine(inputs, outRates,
    !!ITEMS[iid].fluid, bys);
  var lineCounts = spreadCounts(maxPerLine);
  if (!lineSumsFit(lineCounts)) {
    maxPerLine = machinesPerLine(inputs, outRates,
      !!ITEMS[iid].fluid, bys, true);
    lineCounts = spreadCounts(maxPerLine);
  }
  var numLines = lineCounts.length;
  var pool = false;
  if (n > 1 && n <= 6 && numLines > 1
      && perOut <= outCap + 1e-9 && row.produced > outCap + 1e-9) {
    var outBins = feedBins(lineSums(outRates, lineCounts),
      !!ITEMS[iid].fluid);
    var outK = Math.ceil(row.produced / outCap - 1e-9);
    var outShare = row.produced / outK;
    if (outBins.length !== outK || outBins.some(function (b) {
      return Math.abs(b.rate - outShare) > 1e-9;
    })) {
      lineCounts = outRates.map(function () { return 1; });
    }
  } else if (n > 6 && perOut <= outCap + 1e-9
      && row.produced > outCap + 1e-9) {
    var kLines = Math.ceil(row.produced / outCap - 1e-9);
    var base = Math.floor(n / kLines);
    var rem = n - base * kLines;
    /* the pool form only stands when the remainder is
       nearly a full line: a one-machine pool line in
       front of five-machine lines (eleven foundries
       split 1 + 5 + 5) reads as a stray machine over a
       blank row, and the even spread (6 + 5) with the
       balanced segments splitting the longer line at
       the plate edge is the clearer construction */
    if (base >= 1 && rem >= Math.max(1, base - 1)) {
      var cand = [rem], ci;
      for (ci = 0; ci < kLines; ci++) cand.push(base);
      /* every line's every flow within its cap, read
         off the actual clock-split rates */
      var fits = lineSums(outRates, cand).every(function (a) {
        return a <= outCap + 1e-9;
      }) && inputs.every(function (inp) {
        return lineSums(inp.rates, cand).every(function (a) {
          return a <= topCap(inp.fluid) + 1e-9;
        });
      }) && bys.every(function (b) {
        return lineSums(b.rates, cand).every(function (a) {
          return a <= topCap(b.fluid) + 1e-9;
        });
      });
      if (fits) { lineCounts = cand; pool = true; }
    }
  }
  inputs.forEach(function (inp) { inp.lineRates = lineSums(inp.rates, lineCounts); });
  bys.forEach(function (b) { b.lineRates = lineSums(b.rates, lineCounts); });
  return { n: n, perOut: perOut, outRates: outRates,
    lineOut: lineSums(outRates, lineCounts),
    inputs: inputs, bys: bys, lineCounts: lineCounts,
    pool: pool };
}
function sumRates(rates, from, to) {
  var s = 0;
  for (var i = from; i < to; i++) s += rates[i] || 0;
  return s;
}
/* ---------- external feed segments ----------
   A plate's lines are internal: the flow between plates is
   consolidated per consumer / producer plate, never tapped
   line by line. One external line carries a whole plate's
   demand whenever it fits one belt / pipe; only past that
   cap does the feed split, into the fewest contiguous
   bundles of the plate's lines that each fit the cap
   (feedBins). A bundle of several lines is distributed /
   collected by the vertical run at the plate's gutter edge
   (see stageModel's feed bars), so the spine sees one tap
   per bundle — iron rod 73.55/min taps 15.48 + 25 + 7.26 +
   25.81 for its four consumer plates, not the line-sized
   taps the consumers' internal line splits would force. A
   single line whose own flow is over the cap (one machine
   faster than the belt) stays one segment and draws framed
   in red as 上限超過.
   A producer's output segments are balanced instead
   (balancedBins): past the cap they leave as
   ceil(total / cap) equal lines — the same equal lines
   the spine itself rides — splitting the end line's
   flow between the segments where whole lines would
   leave unevenly (88 + 44 becomes 66 + 66). On a
   single-machine-line stage that split is the end
   machine's own output halved by a splitter, each half
   merged with a whole machine; on a manifold stage it
   splits the line
   at the plate edge. Consumer taps stay whole-line
   bundles: whether they fit the equal spine lines is
   the dedicated-line decision (see planGroups), and
   balancing the taps too would dissolve it. */
function feedBins(amounts, fluid) {
  var cap = topCap(fluid), bins = [], lines = [], sum = 0;
  amounts.forEach(function (a, li) {
    if (lines.length && sum + a > cap + 1e-9) {
      bins.push({ lines: lines, rate: sum });
      lines = []; sum = 0;
    }
    lines.push(li); sum += a;
  });
  if (lines.length) bins.push({ lines: lines, rate: sum });
  return bins;
}
/* equal external lines for a producer's output (or
   byproduct): each segment carries total / k and lists
   its parts. A caller that has already assigned the
   consumer taps to the parallel lines may pass those
   bins' sums as targets instead of the equal share:
   the segments then carry exactly what each line's
   taps take, so a tap bundle that stands one clock-grid
   step over the equal share (see clockBundleTol) is
   fed whole from its own line instead of collecting a
   sliver from the next line. Targets only ever differ
   from the equal share by that grid step — the caller
   checks the assignment first — so the construction
   below is unchanged. The split line is the FIRST line — the
   unit farthest from the gutter, at the row's end —
   whenever the remaining lines divide into k whole-line
   groups that each leave a real part of it to add
   (three 44/min constructors into two 66/min lines:
   the end machine halved, 22 + 44 and 22 + 44, instead
   of the middle machine halved between its neighbours,
   whose two halves then have to cross the row to leave).
   The end machine's drop splits once and each part runs
   straight toward the exit, merging the whole machines
   on its way; the device count is the same either way
   (parts total n + k - 1 in both constructions). Where
   no such grouping exists the segments fall back to
   contiguous runs — whole lines plus at most the two
   partial lines at their ends, where the segment
   boundary falls inside a line. Falls back to whole-line
   bundles when they are already equal, when one line
   alone is over the cap (splitting it would hide the
   上限超過 belt behind in-cap segments), or when two
   segments would leave from the same line port */
function balancedBins(amounts, fluid, targets) {
  var cap = topCap(fluid), total = 0, li;
  for (li = 0; li < amounts.length; li++) total += amounts[li];
  var bins = feedBins(amounts, fluid);
  if (total <= cap + 1e-9) return bins;
  if (amounts.some(function (a) { return a > cap + 1e-9; })) return bins;
  var k = Math.ceil(total / cap - 1e-9);
  var shares = null;
  if (targets && targets.length === k) {
    var tSum = 0;
    targets.forEach(function (t) { tSum += t; });
    if (Math.abs(tSum - total) <= 1e-6
        && targets.every(function (t) {
          return t > 1e-9 && t <= cap + 1e-9;
        })) shares = targets.slice();
  }
  if (!shares) {
    shares = [];
    for (li = 0; li < k; li++) shares.push(total / k);
  }
  if (bins.length === k && bins.every(function (b, bi) {
    return Math.abs(b.rate - shares[bi]) <= 1e-9;
  })) return bins;
  /* end-machine split: line 0 is the pool every segment
     draws a part from, the other lines partition into k
     contiguous whole-line groups. A group must leave a
     part worth splitting for — at least half the average
     part — so a degenerate sliver never replaces the
     contiguous split below */
  if (amounts.length >= 3 && amounts.length - 1 >= k
      && amounts[0] > 1e-9) {
    var pool = amounts[0], groups = null;
    (function rec(idx, left, acc) {
      if (groups) return;
      if (left === 0) {
        if (idx === amounts.length) groups = acc.slice();
        return;
      }
      if (amounts.length - idx < left) return;
      var sum = 0, end;
      for (end = idx; end < amounts.length - left + 1; end++) {
        sum += amounts[end];
        var part = shares[k - left] - sum;
        if (part < pool / (2 * k) - 1e-9) break;
        if (part > pool - pool / (2 * k) + 1e-9) continue;
        acc.push({ from: idx, to: end, part: part });
        rec(end + 1, left - 1, acc);
        acc.pop();
        if (groups) return;
      }
    })(1, k, []);
    if (groups) {
      return groups.map(function (g, gi) {
        var gparts = [{ line: 0, rate: g.part }], gl;
        for (gl = g.from; gl <= g.to; gl++) {
          gparts.push({ line: gl, rate: amounts[gl] });
        }
        return { lines: gparts.map(function (p) { return p.line; }),
          parts: gparts, rate: shares[gi] };
      });
    }
  }
  var segs = [], parts = [], segRate = 0, cum = 0, boundary = shares[0];
  amounts.forEach(function (a, line) {
    var rem = a;
    while (rem > 1e-9) {
      var take = Math.min(rem, boundary - cum);
      if (take <= 1e-9) break;
      parts.push({ line: line, rate: take });
      segRate += take; cum += take; rem -= take;
      if (segs.length < k - 1 && Math.abs(cum - boundary) <= 1e-9) {
        segs.push({ lines: parts.map(function (p) { return p.line; }),
          parts: parts, rate: segRate });
        parts = []; segRate = 0; boundary += shares[segs.length];
      }
    }
  });
  if (parts.length) {
    segs.push({ lines: parts.map(function (p) { return p.line; }),
      parts: parts, rate: segRate });
  }
  if (segs.length !== k) return bins;
  var seen = {};
  for (li = 0; li < segs.length; li++) {
    var last = segs[li].lines[segs[li].lines.length - 1];
    if (seen[last]) return bins;
    seen[last] = true;
  }
  return segs;
}
/* the part count of a segment list (whole-line bundles
   count one part per line), for the splitter / merger
   totals: collecting p parts into one segment takes
   p - 1 mergers, and a line split across s segments
   takes s - 1 splitters */
function segParts(segs) {
  var total = 0;
  (segs || []).forEach(function (seg) {
    total += seg.parts ? seg.parts.length : seg.lines.length;
  });
  return total;
}
/* how far one consumer bundle's demand can stand from
   the demand it would carry at the plate's average
   clock, purely from the 0.0001% clock grid: the total
   clock splits over the plate's count machines with at
   most one grid step between them (see clockPlan), so
   a bundle of b of the count machines deviates by at
   most b * (count - b) / count grid steps of the
   per-machine rate. Three rotor assemblers at a total
   of 250.0000% clock 83.3333 / 83.3333 / 83.3334%, and
   the hi machine's screw tap stands 0.0000667/min over
   the 250/3 equal share of the screw spine's three
   parallel lines — that excess is the grid split, not
   a tap the lines cannot feed, and it must not switch
   the item to dedicated lines (whose link segments then
   fragment at every producer / consumer boundary).
   The tap assignment below therefore sizes each tap at
   its rate minus this tolerance, and the producer's
   segments are sized to the assigned bins' real sums
   (see balancedBins targets), so the hi tap is fed
   whole from a line carrying its exact rate. A bundle
   spanning the whole plate deviates by nothing. Legacy
   restores keep the exact assignment they were
   generated under */
function clockBundleTol(count, perMachineRate, bundleMachines) {
  if (layoutClockPin === "legacy") return 0;
  if (!(count > 0) || !(bundleMachines > 0)
      || bundleMachines >= count || !(perMachineRate > 0)) return 0;
  return CLOCK_UNIT * perMachineRate
    * bundleMachines * (count - bundleMachines) / count + 1e-12;
}
/* assign every tap whole to one of nLines parallel
   lines of lineFlow each, a tap sized at its rate minus
   its clock-grid tolerance (tols, parallel to taps).
   Returns the bins as arrays of tap indices, or null
   when no whole-tap assignment exists — the dedicated-
   line decision (see planGroups) and the producer
   segment sizing (see feedPartitions) read this one
   assignment, so they cannot disagree. First-fit
   decreasing first: most manifold items assign
   greedily, and only a greedy failure needs the exact
   proof. The node budget only guards pathological
   packings: past it the item groups, which is always
   buildable, rather than risk a manifold whose taps no
   line assignment can serve */
function tapBinAssign(taps, lineFlow, nLines, tols) {
  var eff = taps.map(function (t, i) {
    return t - (tols ? tols[i] || 0 : 0);
  });
  var sum = 0, ti;
  for (ti = 0; ti < eff.length; ti++) {
    if (eff[ti] > lineFlow + 1e-9) return null;
    sum += eff[ti];
  }
  if (sum > lineFlow * nLines + 1e-6) return null;
  var order = eff.map(function (_, i) { return i; })
    .sort(function (a, b) { return eff[b] - eff[a]; });
  var grem = [], gbins = [], gj;
  for (gj = 0; gj < nLines; gj++) { grem.push(lineFlow); gbins.push([]); }
  /* best fit, the first line of equal ones. Only the lines begun
     and still able to take the smallest tap are looked through:
     thousands of taps over thousands of lines took seconds */
  var begun = [], fresh = 0, least = order.length ? eff[order[order.length - 1]] : 0;
  var greedyOk = order.every(function (i) {
    var at = -1;
    for (var j = 0; j < begun.length; j++) {
      if (grem[begun[j]] + 1e-9 >= eff[i]
          && (at < 0 || grem[begun[j]] < grem[begun[at]])) at = j;
    }
    if (fresh < nLines && (at < 0 || !(grem[begun[at]] <= lineFlow))) {
      begun.push(fresh++);
      at = begun.length - 1;
    }
    if (at < 0) return false;
    var line = begun[at];
    grem[line] -= eff[i];
    gbins[line].push(i);
    if (grem[line] + 1e-9 < least) begun.splice(at, 1);
    return true;
  });
  if (greedyOk) return gbins;
  var rem = [], bins = [], j;
  for (j = 0; j < nLines; j++) { rem.push(lineFlow); bins.push([]); }
  var nodes = 0;
  /* the exact search, on an explicit stack instead of
     recursion: the depth is the tap count, so a huge rate
     (tens of thousands of taps) overflowed the call stack
     and the whole render died silently — even inside the
     rate ceiling, e.g. turbo motors at 5,000/min under the
     default conditions. Search order, candidate order, the
     seen-key pruning and the 50,000-node budget are exactly
     the recursive version's, so every assignment it found
     is the same; only the crash is gone. */
  /* past this many taps the exact proof is not attempted:
     measured on v1.9.29, the largest succeeding search had
     4,267 taps (turbo motors 2,000/min, ~5.7s) while the
     crashing ones had ~10,000+ (turbo 5,000/min, rotor
     60,000/min) and an unbounded explicit stack only turns
     the crash into a minutes-long hang. Returning null
     groups the item onto dedicated lines, which the node
     budget comment above already defines as the always-
     buildable fallback; production and alternates do not
     change. */
  if (eff.length > 4500) return null;
  var found = false, stack = [];
  function pushFrame(i) {
    if (i >= eff.length) { found = true; return; }
    if (++nodes > 50000) return;
    var tap = eff[i];
    var cand = rem.map(function (r, jj) { return jj; })
      .filter(function (jj) { return rem[jj] + 1e-9 >= tap; })
      .sort(function (a, b) { return rem[a] - rem[b]; });
    stack.push({ i: i, tap: tap, cand: cand, oi: 0, seen: {}, jj: -1 });
  }
  pushFrame(0);
  while (stack.length && !found) {
    var f = stack[stack.length - 1];
    if (f.jj >= 0) {
      /* the child frame failed: undo this tap, as the
         recursive return did */
      bins[f.jj].pop();
      rem[f.jj] += f.tap;
      f.jj = -1;
      if (nodes > 50000) break;
    }
    var advanced = false;
    while (f.oi < f.cand.length) {
      var jj = f.cand[f.oi++], key = Math.round(rem[jj] * 1e6);
      if (f.seen[key]) continue;
      f.seen[key] = true;
      rem[jj] -= f.tap;
      bins[jj].push(f.i);
      f.jj = jj;
      pushFrame(f.i + 1);
      advanced = true;
      break;
    }
    if (!advanced && !found) stack.pop();
  }
  return found ? bins : null;
}
/* one plate's per-line demand for an input / per-line
   output, from the same line split the plate draws.
   rowLike is anything stageLineCounts reads: a plan row, a
   display unit, or a grouping plate below */
function inputLineAmounts(rowLike, item) {
  var info = stageLineCounts(rowLike), inp = null;
  info.inputs.forEach(function (x) { if (x.id === item) inp = x; });
  if (!inp) return [];
  return inp.lineRates.slice();
}
function outputLineAmounts(rowLike) {
  return stageLineCounts(rowLike).lineOut.slice();
}
/* an extraction row's parallel lines: the raw total split
   evenly into the fewest lines that each fit the cap, one
   drawn row and one spine merge per line — the extraction
   plate and the bus model read this one split, so the
   rows and the merges always agree. Whether the specified
   nodes can feed that many lines is the extraction row's
   own warning (see extractionModel) */
function extractionLineRates(rate, fluid) {
  var cap = topCap(fluid);
  var n = Math.max(1, Math.ceil(rate / cap - 1e-9));
  var out = [], i;
  for (i = 0; i < n; i++) out.push(rate / n);
  return out;
}
/* a byproduct's external segments: balanced equal lines
   like the main output, one footer row and one spine
   merge per segment */
function byproductSegments(rowLike, item) {
  var info = stageLineCounts(rowLike), by = null;
  info.bys.forEach(function (b) { if (b.id === item) by = b; });
  if (!by) return [];
  return balancedBins(by.lineRates, by.fluid);
}
/* tapsFit results by rounded tap set: the alternate
   search regroups hundreds of similar plans, and the
   exact assignment proof is the expensive part */
var tapsFitCache = {};
var tapsFitCount = 0; /* its size: counting the keys on every miss is slow */
/* orderLanesNoCross's search: from the order 0..n-1, apply the
   insertion move that cuts the cost most (of equal ones the first
   lane's, nearest slot first, left before right) until none does.
   A move only changes the sums inside the stretch it passes over,
   so each lane keeps its own best move and rereads that stretch
   alone: a gutter of 600 lanes takes hundreds of moves, and
   scanning every lane against every slot each time took seconds */
function bestInsertions(gain, n) {
  var cur = [], i, p, guard = 0;
  /* by lane: sum[a * n + p] is the cost change of moving a to slot
     p; best / slot are a's best move (0 and -1 where none helps) */
  var sum = new Float64Array(n * n), best = new Float64Array(n), slot = new Int32Array(n);
  for (i = 0; i < n; i++) cur.push(i);
  function scan(a, at) {
    var row = a * n, d = 0, b = 0, t = -1, q;
    for (q = at - 1; q >= 0; q--) {
      d += gain[row + cur[q]]; sum[row + q] = d;
      if (d < b) { b = d; t = q; }
    }
    sum[row + at] = d = 0;
    for (q = at + 1; q < n; q++) {
      d -= gain[row + cur[q]]; sum[row + q] = d;
      if (d < b) { b = d; t = q; }
    }
    best[a] = b; slot[a] = t;
  }
  /* reread slots lo..hi of a lane standing outside them */
  function rescan(a, at, lo, hi) {
    if (slot[a] >= lo && slot[a] <= hi) { scan(a, at); return; }
    var row = a * n, b = best[a], t = slot[a], d, q;
    if (at < lo) {
      d = sum[row + lo - 1];
      for (q = lo; q <= hi; q++) {
        d -= gain[row + cur[q]]; sum[row + q] = d;
        if (d < b || (d === b && t > hi)) { b = d; t = q; }
      }
    } else {
      d = sum[row + hi + 1];
      for (q = hi; q >= lo; q--) {
        d += gain[row + cur[q]]; sum[row + q] = d;
        if (d < b || (d === b && t >= 0 && (t < lo || t > at))) { b = d; t = q; }
      }
    }
    best[a] = b; slot[a] = t;
  }
  for (i = 0; i < n; i++) scan(i, i);
  while (guard++ < 200 + n * 4) {
    var from = -1, delta = 0;
    for (p = 0; p < n; p++) if (best[cur[p]] < delta) { delta = best[cur[p]]; from = p; }
    if (from < 0) break;
    var moved = cur[from], to = slot[moved], lo = Math.min(from, to), hi = Math.max(from, to);
    cur.splice(from, 1);
    cur.splice(to, 0, moved);
    for (p = 0; p < n; p++) {
      if (p >= lo && p <= hi) scan(cur[p], p);
      else rescan(cur[p], p, lo, hi);
    }
  }
  return cur;
}
