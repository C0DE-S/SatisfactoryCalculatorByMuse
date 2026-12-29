/* Manifold usage order: where one item is shared by two
   or more consumer steps on a manifold spine, the bigger
   consumer taps first (upstream), so the line fills and
   stabilises sooner; the smaller consumers follow in
   usage order. Dedicated-line items, extraction (STEP 0)
   and the final output are not ordered by this rule, and
   ordinary splitting is untouched — only the STEP order
   (and with it the plate order, the spine tap order and
   the step index) changes; counts, clocks, flows and the
   chosen alternates do not.
   Dependencies are absolute: a step whose output feeds
   another keeps its generated relative order with it,
   whatever the usages say. Where several manifold items
   want conflicting orders, the item with the larger total
   flow wins and only the conflicting pair of the smaller
   item is given up. Equal usages keep the generated
   order. The result is the stable topological order
   (smallest generated index first) of the dependency
   edges plus the accepted usage edges. */
function manifoldUsageOrder(plan, units, cond) {
  var n = units.length;
  var groupsMap = planGroups(plan, units,
    Object.assign({}, cond, { capBin: false })).map;
  var producer = {}, bySupply = {}, rawSupply = {};
  units.forEach(function (u, i) {
    var iid = u.itemId || u.id;
    if (u.id === iid) producer[iid] = i;
    else (bySupply[iid] = bySupply[iid] || []).push(i);
    if (u.by) Object.keys(u.by).forEach(function (k) {
      (bySupply[k] = bySupply[k] || []).push(i);
    });
  });
  (plan.res.raws || []).forEach(function (r) {
    rawSupply[r.id] = true;
  });
  /* precedence edges, as adjacency sets */
  var adj = units.map(function () { return {}; });
  function addEdge(a, b) { adj[a][b] = true; }
  function reaches(a, b) {
    var seen = {}, stack = [a];
    while (stack.length) {
      var x = stack.pop();
      if (x === b) return true;
      if (seen[x]) continue;
      seen[x] = true;
      Object.keys(adj[x]).forEach(function (y) {
        stack.push(+y);
      });
    }
    return false;
  }
  /* dependency pairs keep their generated relative order */
  units.forEach(function (u, b) {
    Object.keys(u.inputs || {}).forEach(function (item) {
      var srcs = [];
      if (item in producer) srcs.push(producer[item]);
      (bySupply[item] || []).forEach(function (s) {
        if (srcs.indexOf(s) === -1) srcs.push(s);
      });
      srcs.forEach(function (a) {
        if (a !== b) addEdge(Math.min(a, b), Math.max(a, b));
      });
    });
  });
  /* manifold items: shared by 2+ consumers, supplied on a
     spine (producer / extraction / byproduct), not a
     dedicated line and not the final output */
  var consumers = {};
  units.forEach(function (u, i) {
    Object.keys(u.inputs || {}).forEach(function (item) {
      var usage = u.machines * u.inputs[item];
      if (!(usage > 0)) return;
      (consumers[item] = consumers[item] || [])
        .push({ idx: i, usage: usage });
    });
  });
  var items = Object.keys(consumers).filter(function (item) {
    return consumers[item].length >= 2 && !groupsMap[item]
      && (item in producer || rawSupply[item] || bySupply[item])
      && !(isTargetDemand(item) && plan.rate > 0);
  }).map(function (item) {
    var total = 0;
    consumers[item].forEach(function (c) { total += c.usage; });
    return { item: item, total: total,
      consumers: consumers[item].slice().sort(function (a, b) {
        return b.usage - a.usage || a.idx - b.idx;
      }) };
  }).sort(function (a, b) {
    return b.total - a.total
      || a.consumers[0].idx - b.consumers[0].idx;
  });
  var skipped = [];
  items.forEach(function (it) {
    var cs = it.consumers;
    for (var i = 0; i < cs.length; i++) {
      for (var j = i + 1; j < cs.length; j++) {
        var hi = cs[i], lo = cs[j];
        if (hi.usage - lo.usage
            <= 1e-9 * Math.max(1, hi.usage)) continue;
        if (adj[hi.idx][lo.idx]) continue;
        if (reaches(lo.idx, hi.idx)) {
          skipped.push({ item: it.item, hi: hi.idx,
            lo: lo.idx, hiUsage: hi.usage, loUsage: lo.usage });
          continue;
        }
        addEdge(hi.idx, lo.idx);
      }
    }
  });
  /* stable topological order */
  var indeg = units.map(function () { return 0; });
  adj.forEach(function (set) {
    Object.keys(set).forEach(function (b) { indeg[+b]++; });
  });
  var done = {}, order = [];
  while (order.length < n) {
    var pick = -1;
    for (var i = 0; i < n; i++) {
      if (!done[i] && indeg[i] === 0) { pick = i; break; }
    }
    if (pick === -1) break; /* cycle: keep the rest as-is */
    done[pick] = true;
    order.push(pick);
    Object.keys(adj[pick]).forEach(function (b) {
      indeg[+b]--;
    });
  }
  for (var k = 0; k < n; k++) if (!done[k]) order.push(k);
  /* kept for audit: which items drove the order and which
     pairs were given up (transient, never saved) */
  plan._manifoldOrder = { items: items, skipped: skipped,
    order: order.slice() };
  return order.map(function (i) { return units[i]; });
}
/* the external feed segments of every display plate: how
   each input arrives and the output leaves, as bundles of
   the plate's lines (see feedBins). A dedicated item's
   segments are the link segments planGroups computed —
   the producer group's output partition and the consumer
   plate's input partition are the two sides of the same
   links. Every other input / output bundles its lines by
   the cap alone. An output nothing taps (a pure exit or
   surplus) has no segments: no spine carries it, and the
   plate footer alone names it. The bus model, the plate
   edge runs and the splitter / merger totals all read
   this one partition, so they cannot disagree. */
function feedPartitions(units, groupsMap, capBin) {
  var parts = {}, tapped = {};
  units.forEach(function (u) {
    parts[u.anchorKey] = { inputs: {}, output: null, byTapped: {} };
    Object.keys(u.inputs || {}).forEach(function (k) {
      tapped[k] = true;
    });
  });
  units.forEach(function (u) {
    if (!u.groupInfo) return;
    var item = u.groupInfo.item;
    parts[u.anchorKey].output = u.groupInfo.linkSegments.map(function (seg) {
      return { lines: seg.producerLines.slice(), rate: seg.rate,
        parts: seg.producerParts ? seg.producerParts.slice() : undefined };
    });
    var cons = parts[u.groupInfo.consumerKey];
    if (cons) {
      var segs = cons.inputs[item] || (cons.inputs[item] = []);
      u.groupInfo.linkSegments.forEach(function (seg) {
        segs.push({ lines: seg.consumerLines.slice(), rate: seg.rate,
          parts: seg.consumerParts ? seg.consumerParts.slice() : undefined });
      });
    }
  });
  var infos = {};
  units.forEach(function (u) {
    var info = stageLineCounts(u);
    infos[u.anchorKey] = info;
    info.inputs.forEach(function (inp) {
      if (groupsMap[inp.id]) return; /* dedicated, set above */
      parts[u.anchorKey].inputs[inp.id] = feedBins(inp.lineRates, inp.fluid);
    });
    var outId = u.itemId || u.id;
    if (!u.groupInfo && tapped[outId]) {
      parts[u.anchorKey].output = balancedBins(
        outputLineAmounts(u), !!ITEMS[outId].fluid);
    }
    /* whether anything taps each byproduct: an untapped
       one leaves the plan from the plate footer (its
       terminal tag), a tapped one's leftover leaves at
       the spine tail */
    if (u.by) Object.keys(u.by).forEach(function (k) {
      parts[u.anchorKey].byTapped[k] = !!tapped[k];
    });
  });
  Object.keys(parts).forEach(function (k) {
    Object.keys(parts[k].inputs).forEach(function (item) {
      parts[k].inputs[item].sort(function (a, b) {
        return a.lines[0] - b.lines[0];
      });
    });
  });
  /* a manifold item whose parallel lines the taps fill
     whole (the assignment planGroups kept it a manifold
     on) leaves its producer in segments sized to the
     assigned bins' exact sums, not the equal share: a
     tap bundle one clock-grid step over the share then
     draws its whole rate from its own line, instead of
     the line assignment collecting the grid-step sliver
     from a neighbouring line with an extra merger.
     Only where the producer plate is the item's whole
     supply — no byproduct merge and no surplus share
     the lines — and the taps take the whole output;
     extraction supply is sized the same way in the bus
     model, where its merges are built */
  Object.keys(tapped).forEach(function (item) {
    if (groupsMap[item]) return;
    var fluid = !!ITEMS[item].fluid, cap = topCap(fluid);
    var producers = units.filter(function (u) {
      return (u.itemId || u.id) === item && !u.groupInfo
        && parts[u.anchorKey].output;
    });
    if (producers.length !== 1) return;
    if (units.some(function (u) {
      return u.by && item in u.by;
    })) return;
    var prod = producers[0], total = prod.produced;
    if (!(total > cap + 1e-9)) return;
    var taps = [], tols = [], tapTotal = 0;
    units.forEach(function (u) {
      var segs = parts[u.anchorKey].inputs[item];
      if (!segs) return;
      var lineCounts = infos[u.anchorKey].lineCounts;
      segs.forEach(function (seg) {
        var bundleMachines = 0;
        seg.lines.forEach(function (li) {
          bundleMachines += lineCounts[li] || 0;
        });
        taps.push(seg.rate);
        tols.push(clockBundleTol(u.count, u.inputs[item],
          bundleMachines));
        tapTotal += seg.rate;
      });
    });
    if (!taps.length || Math.abs(tapTotal - total) > 1e-4) return;
    var nLines = Math.ceil(total / cap - 1e-9);
    var bins = tapBinAssign(taps,
      capBin ? cap : total / nLines, nLines, tols);
    if (!bins || bins.some(function (b) { return !b.length; })) return;
    var targets = bins.slice()
      .sort(function (a, b) {
        return Math.min.apply(null, a) - Math.min.apply(null, b);
      })
      .map(function (b) {
        var s = 0;
        b.forEach(function (i) { s += taps[i]; });
        return s;
      });
    parts[prod.anchorKey].output = balancedBins(
      outputLineAmounts(prod), fluid, targets);
  });
  return parts;
}
function buildBusModel(units, orderedRaws, groupsMap, feedParts, exitRates) {
  var byItem = {};
  function lane(id) {
    if (!byItem[id]) byItem[id] = { id: id, fluid: !!ITEMS[id].fluid, events: [], taps: 0, total: 0 };
    return byItem[id];
  }
  orderedRaws.forEach(function (rw) {
    var L = lane(rw.id);
    /* one merge per drawn extraction line, each within
       the cap — never the raw's total on one connector */
    extractionLineRates(rw.rate, L.fluid).forEach(function (rate, li) {
      L.events.push({ kind: "merge", rate: rate, step: 0,
        sub: li, anchor: "ext:" + rw.id + "#" + li });
    });
    L.total += rw.rate;
  });
  var unitInfos = {};
  units.forEach(function (u, i) {
    var step = i + 1;
    var anchorKey = u.anchorKey || step;
    /* one tap per feed bundle of the plate, landing on
       the bundle's first line port; the plate's edge run
       distributes it to the bundle's other lines */
    var info = stageLineCounts(u);
    unitInfos[anchorKey] = info;
    info.inputs.forEach(function (inp, ii) {
      if (groupsMap && groupsMap[inp.id]) return; /* dedicated line, drawn direct */
      var L = lane(inp.id);
      (feedParts[anchorKey].inputs[inp.id] || []).forEach(function (seg) {
        L.events.push({ kind: "tap", rate: seg.rate, step: step,
          sub: seg.lines[0] * 100 + ii,
          anchor: "in:" + anchorKey + ":" + seg.lines[0] + ":" + inp.id });
        L.taps++;
      });
    });
    /* one merge per output bundle, leaving from the
       bundle's last line port, where its edge run has
       collected the bundle's lines */
    var outId = u.itemId || u.id;
    if (!u.groupInfo && feedParts[anchorKey].output) {
      var OL = lane(outId);
      feedParts[anchorKey].output.forEach(function (seg) {
        var last = seg.lines[seg.lines.length - 1];
        OL.events.push({ kind: "merge", rate: seg.rate, step: step,
          sub: 500 + last, anchor: "out:" + anchorKey + ":" + last });
        OL.total += seg.rate;
      });
    }
    if (u.by) Object.keys(u.by).forEach(function (k, bi) {
      var BL = lane(k);
      /* one merge per drawn byproduct segment, each
         within the cap, from its own footer row */
      byproductSegments(u, k).forEach(function (seg, si) {
        BL.events.push({ kind: "merge", rate: seg.rate, step: step,
          sub: 600 + bi * 100 + si,
          anchor: "by:" + anchorKey + ":" + k + "#" + si });
        BL.total += seg.rate;
      });
    });
  });
  /* extraction lines sized to their taps, the same
     clock-grid sizing feedPartitions gives a producer
     plate: where the taps fill the raw's parallel lines
     whole and take its whole rate, each extraction line
     carries its assigned bin's exact sum instead of the
     equal share, so a hi-clock tap bundle never collects
     a grid-step sliver from the next line. The sized
     rates ride on the model so the extraction plate's
     rows read the same lines the merges carry */
  var extractionRates = {};
  orderedRaws.forEach(function (rw) {
    var L = byItem[rw.id];
    if (!L || !L.taps || (groupsMap && groupsMap[rw.id])) return;
    if (units.some(function (u) {
      return (u.itemId || u.id) === rw.id
        || (u.by && rw.id in u.by);
    })) return;
    var cap = topCap(L.fluid), total = rw.rate;
    if (!(total > cap + 1e-9)) return;
    var taps = [], tols = [], tapTotal = 0;
    units.forEach(function (u) {
      var anchorKey = u.anchorKey;
      var segs = feedParts[anchorKey]
        && feedParts[anchorKey].inputs[rw.id];
      if (!segs) return;
      var lineCounts = unitInfos[anchorKey].lineCounts;
      segs.forEach(function (seg) {
        var bundleMachines = 0;
        seg.lines.forEach(function (li) {
          bundleMachines += lineCounts[li] || 0;
        });
        taps.push(seg.rate);
        tols.push(clockBundleTol(u.count, u.inputs[rw.id],
          bundleMachines));
        tapTotal += seg.rate;
      });
    });
    if (!taps.length || Math.abs(tapTotal - total) > 1e-4) return;
    var nLines = Math.ceil(total / cap - 1e-9);
    var bins = tapBinAssign(taps, total / nLines, nLines, tols);
    if (!bins || bins.some(function (b) { return !b.length; })) return;
    var targets = bins.slice()
      .sort(function (a, b) {
        return Math.min.apply(null, a) - Math.min.apply(null, b);
      })
      .map(function (b) {
        var s = 0;
        b.forEach(function (i) { s += taps[i]; });
        return s;
      });
    var extEvents = L.events.filter(function (ev) {
      return ev.anchor.indexOf("ext:") === 0;
    });
    if (extEvents.length !== targets.length) return;
    extEvents.forEach(function (ev, li) { ev.rate = targets[li]; });
    extractionRates[rw.id] = targets;
  });
  /* dedicated lines: ONE gutter lane per dedicated link —
     never one lane shared by every group of the item, which
     drew the groups' vertical runs on top of each other so
     separate lines read as one merged spine (the screw
     24/min and 50/min case). Each link is one segment of
     the grouping: whole producer lines collected along the
     group plate's edge run to its last line port, whole
     consumer lines distributed from the consumer plate's
     first line port of the segment, the segment within
     one line's cap. One link (and one lane) per segment,
     so no two dedicated verticals ever share an x, and a
     horizontal connector crossing another link's vertical
     gets the same bridge mask as a spine crossing. The
     pseudo-events give each lane its head chip, barycentre
     and placement order; the overlay draws links, not a
     spine. Each link's label names its segment rate */
  var directLanes = [];
  units.forEach(function (u, i) {
    if (!u.groupInfo) return;
    var item = u.groupInfo.item;
    var cKey = u.groupInfo.consumerKey;
    u.groupInfo.linkSegments.forEach(function (seg) {
      var fromLine = seg.producerLines[seg.producerLines.length - 1];
      var toLine = seg.consumerLines[0];
      directLanes.push({
        id: item, fluid: !!ITEMS[item].fluid, direct: true,
        taps: 1, total: seg.rate,
        links: [{ from: "out:" + u.anchorKey + ":" + fromLine,
          to: "in:" + cKey + ":" + toLine + ":" + item,
          rate: seg.rate, demand: seg.rate, first: true }],
        events: [
          { kind: "merge", rate: seg.rate, step: i + 1,
            sub: 500 + fromLine, anchor: "out:" + u.anchorKey + ":" + fromLine },
          { kind: "tap", rate: seg.rate,
            step: u.groupInfo.consumerDisplayIdx + 1, sub: toLine,
            anchor: "in:" + cKey + ":" + toLine + ":" + item }
        ]
      });
    });
  });
  /* only items something taps off get a bus; a purely surplus
     or exit-only item keeps its existing displays */
  var lanes = Object.keys(byItem).map(function (id) { return byItem[id]; })
    .filter(function (L) { return L.taps > 0; })
    .concat(directLanes);
  var counts = { split: 0, merge: 0, junction: 0 };
  /* dedicated links that land on the same consumer port
     really merge there: count those mergers across the
     item's lanes, since each lane holds a single link */
  var directByConsumer = {};
  directLanes.forEach(function (L) {
    L.links.forEach(function (lk) {
      var e = directByConsumer[lk.to]
        || (directByConsumer[lk.to] = { n: 0, fluid: L.fluid });
      e.n++;
    });
  });
  Object.keys(directByConsumer).forEach(function (k) {
    var e = directByConsumer[k];
    if (e.n > 1) {
      if (e.fluid) counts.junction += e.n - 1;
      else counts.merge += e.n - 1;
    }
  });
  var reverse = false;
  lanes.forEach(function (L) {
    L.events.sort(function (a, b) { return a.step - b.step || a.sub - b.sub; });
    if (L.direct) {
      L.leftover = 0; L.exit = 0; L.surplus = 0; L.tailSplit = false;
      L.firstStep = L.events.length ? L.events[0].step : 0;
      return;
    }
    var cum = 0;
    L.events.forEach(function (ev, i) {
      ev.before = cum;
      cum += ev.kind === "merge" ? ev.rate : -ev.rate;
      ev.after = cum;
      if (i < L.events.length - 1 && cum < -1e-9) reverse = true;
      /* a junction device exists only where the flow really
         splits or merges. Three branches meet at an event:
         the spine above (carrying ev.before, downward when
         positive), the spine below / tail (ev.after), and
         the connector to the plate (in for a merge, out for
         a tap). One branch in and one out is a plain bend —
         the first merge into an empty spine, the last tap
         that drains it — and takes no splitter, no merger
         and no marker; 1 in / 2 out is a split, 2 in / 1
         out a merge (either can arise on a tap or a merge
         event when a segment runs upward). The marker
         drawing and the splitter / merger totals both read
         this one classification — except a pair of taps
         placed at one shared junction, which is one
         splitter marked and counted once (see layoutPlan). */
      var inN = (ev.before > 1e-9 ? 1 : 0) + (ev.after < -1e-9 ? 1 : 0)
        + (ev.kind === "merge" ? 1 : 0);
      var outN = (ev.before < -1e-9 ? 1 : 0) + (ev.after > 1e-9 ? 1 : 0)
        + (ev.kind === "tap" ? 1 : 0);
      ev.junction = inN === 1 && outN >= 2 ? "split"
        : inN >= 2 && outN === 1 ? "merge" : null;
      if (ev.junction) {
        if (L.fluid) counts.junction++;
        else counts[ev.junction]++;
      }
      /* note the Mk this flow rides on for the prerequisite
         list, while the generation tally is live: a spine
         segment rides its parallel lines at most the cap
         each, so the tally reads the capped segment flow */
      beltFor(ev.rate, L.fluid);
      if (i < L.events.length - 1) {
        beltFor(Math.min(Math.abs(cum), topCap(L.fluid)), L.fluid);
      }
    });
    L.leftover = cum;
    var exitRate = (exitRates && exitRates[L.id]) || 0;
    L.exit = exitRate > 0
      ? Math.min(exitRate, Math.max(0, cum)) : 0;
    L.surplus = Math.max(0, cum - L.exit);
    /* the tail really splits when both the target's exit and
       a surplus leave the spine's end */
    L.tailSplit = L.exit > 1e-9 && L.surplus > 1e-9;
    if (L.tailSplit) {
      if (L.fluid) counts.junction++;
      else counts.split++;
    }
    L.firstStep = L.events[0].step;
  });
  lanes.sort(function (a, b) {
    return a.firstStep - b.firstStep || b.total - a.total || (a.id < b.id ? -1 : 1);
  });
  var laneW = busLaneW(lanes.length);
  /* each spine's parallel line count: enough lines that
     no segment — bounded by the merged total above and
     the tapped total below — exceeds one line's cap. The
     assignment itself waits for the placed junction
     heights (assignLane); the width is reserved here so
     every placement candidate spends the same gutter */
  var anyParallel = false, overBranches = 0;
  lanes.forEach(function (L) {
    L.cap = topCap(L.fluid);
    var tapTotal = 0;
    L.events.forEach(function (ev) {
      if (ev.kind === "tap") tapTotal += ev.rate;
      if (ev.rate > L.cap + 1e-9) overBranches++;
    });
    L.tapTotal = tapTotal;
    L.nLines = L.direct ? 1
      : Math.max(1, Math.ceil(
          Math.max(L.total, tapTotal) / L.cap - 1e-9));
    L.width = laneWidthOf(L, laneW);
    if (L.nLines > 1) anyParallel = true;
  });
  var gutterW = lanes.length
    ? lanes.reduce(function (s, L) { return s + L.width; }, 0) + 10
    : 0;
  return {
    lanes: lanes,
    laneW: laneW,
    /* each chip sits at its own lane's head (see
       busOverlayHtml), staggered upward when its spot is
       taken; the top margin is one chip row plus the small
       plate margin, so even a chip wider than its gutter
       (a one-lane plan) has a clear row above the plates
       to stagger into instead of covering a plate edge. A
       parallel spine's per-line tags take three staggered
       rows between the chip and the spine end */
    padTop: lanes.length ? 44 + (anyParallel ? 58 : 0) : 0,
    gutterW: gutterW,
    anyParallel: anyParallel, overBranches: overBranches,
    split: counts.split, merge: counts.merge, junction: counts.junction,
    reverse: reverse, cond: null, extractionRates: extractionRates
  };
}

/* ---- parallel-line assignment from placed junction
   heights ----
   A spine's junctions sit where the plates put them; the
   flow between two junctions is the net supply from above
   (merges above minus taps above, downward positive). In
   the one/two-column layout the junctions land in STEP
   order, so this is exactly the manifold cumulative the
   bus model counted; in the wide layout a producer in the
   left column's lower half feeds a consumer at the next
   column's top, so the segment between them runs upward
   (negative flow) and a merge between two taps splits
   both ways.

   When that flow exceeds one line's cap the spine stands
   as L.nLines parallel verticals, and this assignment
   deals every junction's exchange across them so each
   vertical's segment flow stays within the cap: a merge
   connector splits its flow into the verticals at
   splitter junctions, a tap connector collects from them
   at mergers, and the horizontal pieces between verticals
   carry only the part still to exchange — never the
   item's total on one bar, and never a merge-then-split
   of the whole flow. Production and consumption therefore
   group line by line in the drawing itself, for
   extraction, byproducts, exits and upward recycle flow
   alike, through this one algorithm.

   The deal works junction group by junction group (events
   at one height exchange together). The group's net
   exchange is allocated to the verticals in cap-sized
   chunks: a merge chunk first raises upward-running
   verticals back to zero, then fills toward the cap; a
   tap chunk first drains downward verticals to zero,
   then draws toward the negative cap. Vertical flows
   therefore never stand positive and negative at once, so
   the leftover at the bottom is non-negative on every
   line and the exit / surplus tags hang straight off the
   verticals. The group's own branches then decompose
   onto the verticals (a same-height merge and tap pass
   through one host vertical), and each junction's
   splitter / merger classification reads off the branches
   that really meet there — the drawing and the totals
   never disagree.

   Which vertical each exchange takes is an ordering
   choice, and it is made crossing-first. A stream's top
   end takes a far vertical and its bottom end a near
   one, so stacked parallel lines nest instead of
   crossing (the upper line stays upper, the lower stays
   lower, on either side and either flow direction).
   Several orderings are dealt in full and scored on the
   drawn geometry — own-lane crossings, then junction
   devices, then that nested order and flow balance, then
   connector length — so a bridge-masked crossing inside
   a parallel spine remains only when no ordering avoids
   it. pts[i] is the placed port of L.events[i] (its y is
   the junction height, its side the connector's side)
   ---- */
function laneJunctions(L, pts) {
  var EPS = 1e-9;
  var items = L.events.map(function (ev, i) {
    return { ev: ev, pt: pts[i] };
  }).sort(function (a, b) { return a.pt.y - b.pt.y; });
  /* the exit / surplus tail stands downstream of every
     consumer tap on the same line. When the supply merges
     below the taps (the wide layout's producer under its
     consumer), the leftover must not split off at the
     merge junction before the manifold: it rides past the
     taps and leaves at the spine's top end, modelled as
     tap events beyond the topmost junction so segment
     flows, junction markers and device counts all read
     off this one assignment. Supply above the taps keeps
     the bottom tail, which is already downstream */
  var mergeYW = 0, mergeW2 = 0, tapYW = 0, tapW2 = 0;
  items.forEach(function (it) {
    if (it.ev.kind === "merge") {
      mergeYW += it.pt.y * it.ev.rate; mergeW2 += it.ev.rate;
    } else {
      tapYW += it.pt.y * it.ev.rate; tapW2 += it.ev.rate;
    }
  });
  var tailTop = (L.exit > EPS || L.surplus > EPS)
    && tapW2 > EPS && mergeW2 > EPS
    && mergeYW / mergeW2 > tapYW / tapW2 + 1;
  var tailExitY = null, tailSurplusY = null;
  if (tailTop) {
    var topJ = items[0].pt.y, tailSide = 1;
    for (var ti = 0; ti < items.length; ti++) {
      if (items[ti].ev.kind === "tap") {
        tailSide = items[ti].pt.side; break;
      }
    }
    if (L.exit > EPS) {
      tailExitY = topJ - 40;
      items.push({ ev: { kind: "tap", rate: L.exit,
          anchor: "__tail_exit__", tail: true },
        pt: { y: tailExitY, side: tailSide } });
    }
    if (L.surplus > EPS) {
      tailSurplusY = topJ - (L.exit > EPS ? 64 : 40);
      items.push({ ev: { kind: "tap", rate: L.surplus,
          anchor: "__tail_surplus__", tail: true },
        pt: { y: tailSurplusY, side: tailSide } });
    }
    items.sort(function (a, b) { return a.pt.y - b.pt.y; });
  }
  var rawGroups = [];
  items.forEach(function (it) {
    var g = rawGroups[rawGroups.length - 1];
    if (!g || Math.abs(it.pt.y - g.y) > 0.5) {
      g = { y: it.pt.y, items: [] };
      rawGroups.push(g);
    }
    g.items.push(it);
  });
  /* where the lane's supply enters: the rate-weighted
     height of its merges, which end of the spine the
     head chip belongs at (see busOverlayHtml) */
  var topY = rawGroups.length ? rawGroups[0].y : 0;
  var mergeW = 0, mergeY = topY;
  items.forEach(function (it) {
    if (it.ev.kind !== "merge") return;
    mergeY = (mergeY * mergeW + it.pt.y * it.ev.rate)
      / (mergeW + it.ev.rate);
    mergeW += it.ev.rate;
  });
  return { groups: rawGroups, topY: topY,
    botY: rawGroups.length ? rawGroups[rawGroups.length - 1].y : 0,
    mergeY: mergeY, tailTop: tailTop,
    tailExitY: tailExitY, tailSurplusY: tailSurplusY };
}
/* what a placement's height needs of a lane (see
   laneBottomReserve), without dealing its lines: the ends,
   and whether an exit and a surplus tag hang off the bottom.
   The deal itself decides only when both do on parallel lines
   (one line may carry both tags, or each its own), or when
   the rates leave a rest the tags do not name */
function laneEnds(L, pts) {
  var EPS = 1e-9, ends = laneJunctions(L, pts);
  if (!ends.tailTop) {
    var rest = 0;
    L.events.forEach(function (ev) {
      rest += ev.kind === "merge" ? ev.rate : -ev.rate;
    });
    if (Math.abs(rest - L.exit - L.surplus) > EPS / 2
        || (L.nLines > 1 && L.exit > EPS && L.surplus > EPS)) {
      return assignLane(L, pts, true);
    }
  }
  ends.verticals = [{ exit: L.exit, surplus: L.surplus }];
  return ends;
}
function assignLane(L, pts, quick) {
  var EPS = 1e-9, cap = L.cap, n = L.nLines;
  var lane = laneJunctions(L, pts), rawGroups = lane.groups;
  var tailTop = lane.tailTop;
  /* a vertical's distance from a connector's plate: 0 at
     the lane edge nearest the plate, n - 1 at the far
     edge. A stream's top end (a merge opening downward
     flow, a tap opening upward flow) belongs on a far
     vertical and its bottom end (a tap closing downward
     flow, a merge closing upward flow) on a near one:
     stacked connectors then nest — the upper line stays
     upper, the lower stays lower — instead of the lower
     connector crossing the upper line's vertical to reach
     its own, and mirror-wise on either side and either
     flow direction, for belts and pipes alike */
  function distOf(v, side) { return side > 0 ? (n - 1 - v) : v; }
  function weightedDist(v, sides) {
    var sum = 0, w = 0;
    sides.forEach(function (s) {
      sum += s.rate * distOf(v, s.side); w += s.rate;
    });
    return w > EPS ? sum / w : v;
  }
  function branchOpening(kind, flowAboveSum, flowBelowSum,
                         mergeTotal) {
    if (kind === "merge") {
      return !(flowAboveSum < -EPS && flowBelowSum <= EPS);
    }
    return flowAboveSum <= EPS && mergeTotal <= EPS;
  }
  function prefPenalty(opening, dist) {
    if (n <= 1) return 0;
    return (opening ? (n - 1 - dist) : dist) / (n - 1);
  }
  function sideDists(sides) {
    var out = [];
    for (var v = 0; v < n; v++) out.push(weightedDist(v, sides));
    return out;
  }
  function allocOrder(phase, dists, mode, flows) {
    var opening = phase === "fill" || phase === "draw";
    var order = flows.map(function (f, v) { return v; });
    function balanceKey(v) {
      return phase === "raise" || phase === "fill"
        ? flows[v] : -flows[v];
    }
    order.sort(function (a, b) {
      if (mode.perm) {
        return mode.perm[a] - mode.perm[b];
      }
      var pref = opening
        ? dists[b] - dists[a]
        : dists[a] - dists[b];
      var bal = balanceKey(a) - balanceKey(b);
      if (mode.name === "nested" || mode.name === "reverse") {
        if (mode.name === "reverse") pref = -pref;
        if (Math.abs(pref) > 1e-9) return pref;
        if (Math.abs(bal) > 1e-9) return bal;
      } else if (mode.name === "balance") {
        if (Math.abs(bal) > 1e-9) return bal;
        if (Math.abs(pref) > 1e-9) return pref;
      } else if (Math.abs(bal) > 1e-9) return bal;
      return a - b;
    });
    return order;
  }
  /* deal one signed net exchange across the verticals,
     mutating flows, and return the per-vertical delta.
     A merge chunk first raises upward-running verticals
     back to zero, then fills toward the cap; a tap
     chunk first drains downward verticals to zero, then
     draws toward the negative cap, so vertical flows
     never stand positive and negative at once */
  function allocate(net, sides, mode, flowAbove) {
    var flows = flowAbove.slice();
    var delta = flows.map(function () { return 0; });
    if (n === 1) {
      /* one vertical carries the whole net: when a
         single machine's branch exceeds the cap the
         segment itself is over and draws framed in red,
         rather than the assignment clamping it to the
         cap */
      flows[0] += net; delta[0] = net;
      return { delta: delta, flowBelow: flows };
    }
    var dists = sideDists(sides);
    var rest = net;
    while (Math.abs(rest) > EPS) {
      var chunk = Math.sign(rest)
        * Math.min(cap, Math.abs(rest));
      var left = chunk;
      if (chunk > 0) {
        allocOrder("raise", dists, mode, flows).forEach(function (v) {
          if (left <= EPS || flows[v] >= -EPS) return;
          var take = Math.min(left, -flows[v]);
          flows[v] += take; delta[v] += take; left -= take;
        });
        allocOrder("fill", dists, mode, flows).forEach(function (v) {
          if (left <= EPS) return;
          var take = Math.min(left, cap - flows[v]);
          if (take <= EPS) return;
          flows[v] += take; delta[v] += take; left -= take;
        });
      } else {
        allocOrder("drain", dists, mode, flows).forEach(function (v) {
          if (left >= -EPS || flows[v] <= EPS) return;
          var take = Math.max(left, -flows[v]);
          flows[v] += take; delta[v] += take; left -= take;
        });
        allocOrder("draw", dists, mode, flows).forEach(function (v) {
          if (left >= -EPS) return;
          var take = Math.max(left, -cap - flows[v]);
          if (take >= -EPS) return;
          flows[v] += take; delta[v] += take; left -= take;
        });
      }
      rest -= chunk - left;
      if (Math.abs(left) > 1e-6) {
        /* cannot happen while nLines covers the merged
           and tapped totals; keep conservation anyway */
        flows[0] += left; delta[0] += left;
        break;
      }
    }
    return { delta: delta, flowBelow: flows };
  }
  /* deal a net exchange evenly across the verticals,
     each delta keeping the net's sign and every flow
     within the cap: splitting a branch across all lines
     is device-heavy, but it is the deal that crosses
     nothing when stacked connectors alternate sides so
     often that no whole-line ordering nests */
  function allocateEven(net, flowAbove) {
    var delta = flowAbove.map(function () { return 0; });
    var rest = net;
    while (Math.abs(rest) > EPS) {
      var eligible = [];
      flowAbove.forEach(function (f, v) {
        var room = rest > 0 ? cap - (f + delta[v])
          : (f + delta[v]) + cap;
        if (room > EPS) eligible.push(v);
      });
      if (!eligible.length) break;
      var share = rest / eligible.length, moved = 0;
      eligible.forEach(function (v) {
        var room = rest > 0 ? cap - (flowAbove[v] + delta[v])
          : (flowAbove[v] + delta[v]) + cap;
        var take = Math.sign(rest)
          * Math.min(Math.abs(share), room);
        delta[v] += take; moved += take;
      });
      rest -= moved;
      if (Math.abs(moved) <= EPS) break;
    }
    if (Math.abs(rest) > 1e-6) delta[0] += rest;
    return { delta: delta,
      flowBelow: flowAbove.map(function (f, v) {
        return f + delta[v];
      }) };
  }
  /* decompose per-vertical amounts onto branches of one
     kind, fullest branch first, in the strategy's
     vertical order */
  function decompose(branchItems, alloc, opening, mode) {
    var rem = alloc.slice();
    var sorted = branchItems.slice().sort(function (a, b) {
      return b.ev.rate - a.ev.rate;
    });
    var parts = {};
    sorted.forEach(function (it) {
      var need = it.ev.rate, mine = [];
      var order = rem.map(function (a, v) { return v; })
        .sort(function (a, b) {
          if (mode.perm) {
            return mode.perm[a] - mode.perm[b];
          }
          var pref = opening
            ? distOf(b, it.pt.side) - distOf(a, it.pt.side)
            : distOf(a, it.pt.side) - distOf(b, it.pt.side);
          var full = rem[b] - rem[a];
          if (mode.name === "nested" || mode.name === "reverse") {
            if (mode.name === "reverse") pref = -pref;
            if (pref) return pref;
            if (Math.abs(full) > EPS) return full;
          } else if (mode.name === "balance") {
            if (Math.abs(full) > EPS) return full;
            if (pref) return pref;
          } else if (Math.abs(full) > EPS) return full;
          return a - b;
        });
      order.forEach(function (v) {
        if (need <= EPS || rem[v] <= EPS) return;
        var take = Math.min(need, rem[v]);
        rem[v] -= take; need -= take;
        mine.push({ v: v, amt: take });
      });
      parts[it.ev.anchor] = mine;
    });
    return parts;
  }
  /* one vertical's junction at one group: classify the
     branches that meet (above, below, and each
     connector's toward-plate and away pieces) into
     splitter / merger devices and a marker class */
  function junctionAt(gItems, partsOf, v, flowAbove,
                      flowBelow, hasBelow, exchanges) {
    var inN = 0, outN = 0, outBranch = null, inDir = null;
    if (flowAbove > EPS) { inN++; inDir = "down"; }
    else if (flowAbove < -EPS) { outN++; outBranch = "up"; }
    if (hasBelow && flowBelow > EPS) {
      outN++; outBranch = "down";
    } else if (hasBelow && flowBelow < -EPS) {
      inN++; inDir = "up";
    }
    if (exchanges) gItems.forEach(function (it) {
      var parts = partsOf[it.ev.anchor] || [];
      var side = it.pt.side;
      /* signed exchange at v and at every vertical
         farther from the plate than v */
      var atV = 0, farther = 0;
      parts.forEach(function (p) {
        var signed = it.ev.kind === "merge" ? p.amt : -p.amt;
        if (p.v === v) atV += signed;
        else if (side > 0 ? p.v < v : p.v > v) {
          farther += signed;
        }
      });
      /* a connector that only passes over this vertical
         on its way to a farther one crosses with a
         bridge cut, not a junction: no branches meet
         here */
      if (Math.abs(atV) <= EPS) return;
      /* connector flow toward the plate on each side of
         this junction: positive leaves the junction
         toward the plate, and enters it from the away
         side */
      var toward = -(atV + farther), away = -farther;
      if (toward > EPS) {
        outN++; outBranch = side > 0 ? "r" : "l";
      } else if (toward < -EPS) {
        inN++; inDir = side > 0 ? "l" : "r";
      }
      if (Math.abs(farther) > EPS) {
        if (away > EPS) {
          inN++; inDir = side > 0 ? "r" : "l";
        } else { outN++; outBranch = side > 0 ? "l" : "r"; }
      }
    });
    var dev = { split: 0, merge: 0, junction: 0 }, cls = null;
    /* the split triangle's back is the IN side: its
       tip follows the incoming flow's travel
       direction; the merge tip follows the outgoing */
    var splitCls = "split-" + (inDir === "up" ? "v-up"
      : inDir === "r" ? "r" : inDir === "l" ? "l" : "v");
    var mergeCls = outBranch === "up" ? "merge-v-up"
      : outBranch === "r" ? "merge-r"
      : outBranch === "l" ? "merge-l" : "merge-v";
    if (L.fluid) {
      if (inN + outN >= 3) {
        dev.junction = 1;
        cls = outN > 1 ? splitCls : mergeCls;
      }
    } else {
      if (outN > 1) dev.split = Math.ceil((outN - 1) / 2);
      if (inN > 1) dev.merge = Math.ceil((inN - 1) / 2);
      if (dev.split && dev.merge) {
        cls = "both:" + splitCls + ":" + mergeCls;
      } else if (dev.split) cls = splitCls;
      else if (dev.merge) cls = mergeCls;
    }
    return { v: v, inN: inN, outN: outN, cls: cls, dev: dev };
  }
  /* candidate deals for one junction group, each scored
     crossing first, then junction devices, then nested
     order and flow balance, then connector length. Two
     deal shapes: the net exchange allocated at once (a
     same-height merge and tap pass through one host
     vertical), and the branches dealt one by one — the
     latter is what lets same-height connectors from
     opposite sides take their near lines instead of
     overlapping, and a merge enter a fresh line while a
     same-height tap leaves another, instead of both
     forcing through one host across a live line. The
     ordering modes are nested (top ends far, bottom ends
     near), balance (emptiest / fullest first, nested as
     tie-break), the plain balance order, the reverse
     nesting, an even split across all lines, and fixed
     priority permutations. A caller may bias one mode /
     deal to stand unless a candidate avoids a crossing,
     so separate runs explore genuinely different deals
     for the exact whole-lane scoring */
  function groupCandidates(flowAbove, usedBefore, g, gi,
                           modes, biasName, biasDeal) {
    var stateKey = gi + "|" + flowAbove.join(",") + "|" + usedBefore.join(",") + "|";
    var candidates = [], seen = {};
    modes.forEach(function (mode) {
      var key = stateKey + mode.name + (mode.perm ? mode.perm.join(",") : "");
      var deals = dealt[key]
        || (dealt[key] = modeDeals(flowAbove, usedBefore, g, gi, mode));
      deals.forEach(function (d) {
        if (seen[d.sig]) return;
        seen[d.sig] = true;
        var judged = d.judged || (d.judged = d.judge());
        candidates.push({ partsOf: d.partsOf, junctions: judged.junctions,
          mergeAlloc: d.mergeAlloc, tapAlloc: d.tapAlloc,
          delta: d.delta, flowBelow: d.flowBelow,
          score: judged.score - (mode.name === biasName ? 500 : 0)
            - (d.deal === biasDeal ? 200 : 0) });
      });
    });
    return candidates;
  }
  /* the orderings try the same modes from the same flow states
     over and over, so each mode's deals are kept per state */
  var dealt = {};
  function modeDeals(flowAbove, usedBefore, g, gi, mode) {
    var net = 0, mergeItems = [], tapItems = [];
    var mergeTotal = 0;
    g.items.forEach(function (it) {
      if (it.ev.kind === "merge") {
        net += it.ev.rate; mergeTotal += it.ev.rate;
        mergeItems.push(it);
      } else { net -= it.ev.rate; tapItems.push(it); }
    });
    var sideItems = net > EPS ? mergeItems : tapItems;
    var sides = sideItems.map(function (it) {
      return { side: it.pt.side, rate: it.ev.rate };
    });
    var flowAboveSum = 0;
    flowAbove.forEach(function (f) { flowAboveSum += f; });
    var flowBelowSum = flowAboveSum + net;
    var mergeOpening = branchOpening("merge", flowAboveSum,
      flowBelowSum, mergeTotal);
    var tapOpening = branchOpening("tap", flowAboveSum,
      flowBelowSum, mergeTotal);
    var hasBelow = gi + 1 < rawGroups.length
      || L.exit > EPS || L.surplus > EPS;
    var out = [];
    function addCandidate(deal, delta, flowBelow,
                          mergeAlloc, tapAlloc, partsOf) {
      /* clock-grid slivers are absorbed into the branch's
         main part before scoring: parallel lines sized to
         their taps' exact sums (see clockBundleTol) still
         meet the taps in nested order, which on the same
         side runs opposite the amount order, so a hi tap
         can land on a lo line and collect the grid step
         (0.0001/min on a 120/min cap) from the next line
         with a merger marker for the sliver. A part at
         most a couple of grid steps of the cap is that
         rounding, not a real split: it rides the main
         part's line, and a line left carrying only the
         sliver reads as drained. Branch rates and the
         lane's totals stay exact; one line's leftover
         can stand a grid step off its merged-minus-tapped
         arithmetic, which no label writes */
      if (n > 1) {
        var sliverTol = cap * 2e-6;
        delta = delta.slice();
        flowBelow = flowBelow.slice();
        mergeAlloc = mergeAlloc.slice();
        tapAlloc = tapAlloc.slice();
        g.items.forEach(function (it) {
          var parts = partsOf[it.ev.anchor] || [];
          if (parts.length < 2 || it.ev.rate <= sliverTol * 10) return;
          var main = parts[0];
          parts.forEach(function (p) {
            if (p.amt > main.amt) main = p;
          });
          var kept = [];
          parts.forEach(function (p) {
            if (p === main || p.amt > sliverTol) {
              kept.push(p);
              return;
            }
            main.amt += p.amt;
            var signed = it.ev.kind === "merge" ? p.amt : -p.amt;
            delta[p.v] -= signed;
            delta[main.v] += signed;
            flowBelow[p.v] -= signed;
            flowBelow[main.v] += signed;
            var alloc = it.ev.kind === "merge"
              ? mergeAlloc : tapAlloc;
            alloc[p.v] -= p.amt;
            alloc[main.v] += p.amt;
          });
          partsOf[it.ev.anchor] = kept;
        });
        flowBelow = flowBelow.map(function (f, v) {
          if (Math.abs(f) > sliverTol) return f;
          delta[v] -= f;
          return 0;
        });
      }
      /* the deals of one state differ from it on a few lines
         only: those name the outcome */
      var sig = "";
      flowBelow.forEach(function (f, v) {
        if (f === flowAbove[v]) return;
        var text = f.toFixed(6);
        if (text !== flowAbove[v].toFixed(6)) sig += v + "=" + text + ",";
      });
      sig += "|" + g.items.map(function (it) {
        return (partsOf[it.ev.anchor] || []).map(function (p) {
          return p.v + ":" + p.amt.toFixed(6);
        }).join(",");
      }).join("|");
      out.push({ sig: sig, deal: deal, partsOf: partsOf,
        mergeAlloc: mergeAlloc, tapAlloc: tapAlloc,
        delta: delta, flowBelow: flowBelow, judged: null,
        judge: function () { return judgeDeal(flowBelow, partsOf); } });
    }
    function judgeDeal(flowBelow, partsOf) {
      var junctions = [], devTotal = 0, v, exchanges = [];
      g.items.forEach(function (it) {
        (partsOf[it.ev.anchor] || []).forEach(function (p) { exchanges[p.v] = true; });
      });
      for (v = 0; v < n; v++) {
        var j = junctionAt(g.items, partsOf, v,
          flowAbove[v], flowBelow[v], hasBelow, exchanges[v]);
        junctions.push(j);
        devTotal += j.dev.split + j.dev.merge + j.dev.junction;
      }
      var exchangedBy = {};
      g.items.forEach(function (it) {
        (partsOf[it.ev.anchor] || []).forEach(function (p) {
          if (p.amt > EPS) {
            (exchangedBy[p.v] = exchangedBy[p.v] || [])
              .push(it.ev.anchor);
          }
        });
      });
      var cross = 0, pref = 0, length = 0, invalid = 0;
      var hasPos = false, hasNeg = false;
      flowBelow.forEach(function (f) {
        if (Math.abs(f) > cap + 1e-6) invalid++;
        if (f > EPS) hasPos = true;
        if (f < -EPS) hasNeg = true;
      });
      if (hasPos && hasNeg) invalid++;
      g.items.forEach(function (it) {
        var parts = (partsOf[it.ev.anchor] || [])
          .filter(function (p) { return p.amt > EPS; });
        if (!parts.length) return;
        var opening = it.ev.kind === "merge"
          ? mergeOpening : tapOpening;
        var vs = parts.map(function (p) { return p.v; });
        var far = it.pt.side > 0
          ? Math.min.apply(null, vs)
          : Math.max.apply(null, vs);
        length += distOf(far, it.pt.side);
        parts.forEach(function (p) {
          if (p.amt > cap + 1e-6) invalid++;
          pref += p.amt / cap
            * prefPenalty(opening, distOf(p.v, it.pt.side));
        });
        for (var u = 0; u < n; u++) {
          var between = it.pt.side > 0 ? u > far : u < far;
          if (!between || vs.indexOf(u) >= 0) continue;
          /* crossing a live vertical, or passing the
             junction another same-height connector makes
             on a vertical between this plate and its own
             line (the horizontals would overlap) */
          if (((Math.abs(flowAbove[u]) > EPS
                || usedBefore[u])
              && Math.abs(flowBelow[u]) > EPS)
              || (exchangedBy[u]
                && exchangedBy[u].some(function (a) {
                  return a !== it.ev.anchor;
                }))) cross++;
        }
      });
      var balance = 0;
      flowBelow.forEach(function (f) {
        balance += (f / cap) * (f / cap);
      });
      if (n > 0) balance /= n;
      /* a wide lane can cross ten times at one junction, and a
         deal that cannot be built is still no way out of that */
      var score = invalid * 1e8 + cross * 10000
        + devTotal * 100 + pref * 2 + balance
        + length * 0.01;
      return { junctions: junctions, score: score };
    }
    var deals = mode.deals || ["net", "branch"];
    if (deals.indexOf("net") >= 0) {
      var deal = mode.name === "even"
        ? allocateEven(net, flowAbove)
        : allocate(net, sides, mode, flowAbove);
      var delta = deal.delta, flowBelow = deal.flowBelow;
      var posDelta = 0;
      delta.forEach(function (d) {
        if (d > 0) posDelta += d;
      });
      var through = mergeTotal - posDelta;
      var hosts = through > EPS
        ? delta.map(function (_, v) { return v; }) : [-1];
      hosts.forEach(function (host) {
        var mergeAlloc = delta.map(function (d, v) {
          return Math.max(d, 0) + (v === host ? through : 0);
        });
        var tapAlloc = delta.map(function (d, v) {
          return Math.max(-d, 0) + (v === host ? through : 0);
        });
        var partsOf = {};
        var mp = decompose(mergeItems, mergeAlloc,
          mergeOpening, mode);
        var tp = decompose(tapItems, tapAlloc,
          tapOpening, mode);
        Object.keys(mp).forEach(function (k) {
          partsOf[k] = mp[k];
        });
        Object.keys(tp).forEach(function (k) {
          partsOf[k] = tp[k];
        });
        addCandidate("net", delta, flowBelow,
          mergeAlloc, tapAlloc, partsOf);
      });
    }
    if (n === 1 || deals.indexOf("branch") < 0) return out;
    /* branch deals, merges first and taps first */
    ["merge", "tap"].forEach(function (firstKind) {
      var flows = flowAbove.slice();
      var partsOf = {};
      var mergeAlloc = flows.map(function () { return 0; });
      var tapAlloc = flows.map(function () { return 0; });
      var ordered = g.items.slice().sort(function (a, b) {
        return (a.ev.kind === firstKind ? 0 : 1)
          - (b.ev.kind === firstKind ? 0 : 1);
      });
      ordered.forEach(function (it) {
        var isMerge = it.ev.kind === "merge";
        var signed = isMerge ? it.ev.rate : -it.ev.rate;
        var branchDeal = mode.name === "even"
          ? allocateEven(signed, flows)
          : allocate(signed,
              [{ side: it.pt.side, rate: it.ev.rate }],
              mode, flows);
        flows = branchDeal.flowBelow.slice();
        var parts = [];
        branchDeal.delta.forEach(function (d, v) {
          var amt = isMerge ? d : -d;
          if (amt > EPS) {
            parts.push({ v: v, amt: amt });
            if (isMerge) mergeAlloc[v] += amt;
            else tapAlloc[v] += amt;
          }
        });
        partsOf[it.ev.anchor] = parts;
      });
      var deltaB = flows.map(function (f, v) {
        return f - flowAbove[v];
      });
      addCandidate("branch", deltaB, flows,
        mergeAlloc, tapAlloc, partsOf);
    });
    return out;
  }
  function initialState() {
    var flows = [], merged = [], tapped = [], usedBefore = [];
    for (var v = 0; v < n; v++) {
      flows.push(0); merged.push(0); tapped.push(0);
      usedBefore.push(false);
    }
    return { flows: flows, merged: merged, tapped: tapped,
      usedBefore: usedBefore, dealt: null,
      devices: { split: 0, merge: 0, junction: 0 }, score: 0 };
  }
  function applyCandidate(state, cand, g) {
    var merged = state.merged.slice();
    var tapped = state.tapped.slice();
    var usedBefore = state.usedBefore.slice();
    var devices = { split: state.devices.split,
      merge: state.devices.merge,
      junction: state.devices.junction };
    var branches = {};
    for (var v = 0; v < n; v++) {
      merged[v] += cand.mergeAlloc[v];
      tapped[v] += cand.tapAlloc[v];
      devices.split += cand.junctions[v].dev.split;
      devices.merge += cand.junctions[v].dev.merge;
      devices.junction += cand.junctions[v].dev.junction;
      if (Math.abs(cand.flowBelow[v]) > EPS) {
        usedBefore[v] = true;
      }
    }
    g.items.forEach(function (it) {
      var parts = (cand.partsOf[it.ev.anchor] || [])
        .filter(function (p) { return p.amt > EPS; });
      parts.forEach(function (p) { usedBefore[p.v] = true; });
      branches[it.ev.anchor] = {
        ev: it.ev, pt: it.pt, parts: parts
      };
    });
    return { flows: cand.flowBelow.slice(), merged: merged,
      tapped: tapped, usedBefore: usedBefore,
      /* the groups dealt so far, newest first: states share
         their past instead of copying it at every group */
      dealt: { before: state.dealt, branches: branches, group: {
        y: g.y, items: g.items, delta: cand.delta,
        flowAbove: state.flows,
        flowBelow: cand.flowBelow, junctions: cand.junctions
      } },
      devices: devices, score: state.score + cand.score };
  }
  /* one full deal under one ordering strategy: at each
     group the strategy's own candidate stands unless
     another candidate avoids a crossing */
  function runAssign(strategy) {
    var strategyMode = { name: strategy.mode,
      perm: strategy.perm };
    var modes = [strategyMode];
    if (n > 1 && !quick) {
      ["nested", "balance", "current", "reverse", "even"]
        .forEach(function (name) {
          if (name !== strategy.mode) modes.push({ name: name });
        });
    }
    var state = initialState();
    rawGroups.forEach(function (g, gi) {
      var cands = groupCandidates(state.flows,
        state.usedBefore, g, gi, modes,
        strategy.mode, strategy.deal);
      var best = null;
      cands.forEach(function (cand) {
        if (!best || cand.score < best.score - 1e-9) {
          best = cand;
        }
      });
      state = applyCandidate(state, best, g);
    });
    return finishDeal(state);
  }
  function finishDeal(state) {
    var groups = [], branches = {}, steps = [];
    for (var at = state.dealt; at; at = at.before) steps.push(at);
    steps.reverse().forEach(function (step) {
      groups.push(step.group);
      Object.assign(branches, step.branches);
    });
    var merged = state.merged, tapped = state.tapped;
    var flows = state.flows;
    var devices = { split: state.devices.split,
      merge: state.devices.merge,
      junction: state.devices.junction };
    var topY = lane.topY, botY = lane.botY;
    /* the leftover stands non-negative on every vertical
       (see the allocation invariant); the exit fills whole
       verticals first so at most one line splits between
       the exit and the surplus tag */
    var leftover = flows.slice();
    var exitParts = leftover.map(function () { return 0; });
    var surplusParts = leftover.map(function () { return 0; });
    if (tailTop) {
      /* the leftover left through the synthetic top taps;
         each vertical's share is that tap's dealt parts.
         The split between exit and surplus is a real
         junction in the assignment, so no extra tail
         device is counted here */
      [["__tail_exit__", exitParts],
       ["__tail_surplus__", surplusParts]].forEach(function (pair) {
        var br = branches[pair[0]];
        if (!br) return;
        br.parts.forEach(function (p) { pair[1][p.v] += p.amt; });
      });
      leftover = leftover.map(function (f, v) {
        return exitParts[v] + surplusParts[v];
      });
    } else {
      var exitRest = L.exit;
      leftover.map(function (f, v) { return v; })
        .sort(function (a, b) { return leftover[b] - leftover[a]; })
        .forEach(function (v) {
          if (exitRest <= EPS) return;
          var take = Math.min(exitRest, Math.max(0, leftover[v]));
          exitParts[v] = take; exitRest -= take;
        });
      surplusParts = leftover.map(function (f, v) {
        return Math.max(0, f - exitParts[v]);
      });
    }
    var verticals = [];
    for (var v3 = 0; v3 < n; v3++) {
      var surplusPart = surplusParts[v3];
      var tailSplit = !tailTop
        && exitParts[v3] > EPS && surplusPart > EPS;
      if (tailSplit) {
        if (L.fluid) devices.junction++;
        else devices.split++;
      }
      var segments = [];
      groups.forEach(function (g, gi) {
        var y1 = gi + 1 < groups.length ? groups[gi + 1].y
          : g.y + (!tailTop && leftover[v3] > EPS ? 40 : 0);
        if (y1 <= g.y) return;
        segments.push({ y0: g.y, y1: y1, flow: g.flowBelow[v3],
          live: Math.abs(g.flowBelow[v3]) > EPS });
      });
      if (tailSplit) {
        segments.push({ y0: botY + 40, y1: botY + 64,
          flow: surplusPart, live: true });
      }
      /* trim dead ends: a vertical is drawn only between
         its first and last live segment, and a dead
         stretch between live ones (the flow left the
         vertical and a later junction starts it again)
         is not drawn either — the overlay skips it, so
         the later junction reads as the plain bend it
         is, never as a connector butting into or
         crossing a live vertical */
      var first = -1, last = -1;
      segments.forEach(function (sg, si) {
        if (!sg.live) return;
        if (first < 0) first = si;
        last = si;
      });
      segments = first < 0 ? [] : segments.slice(first, last + 1);
      var maxFlow = 0;
      segments.forEach(function (sg) {
        maxFlow = Math.max(maxFlow, Math.abs(sg.flow));
      });
      verticals.push({ v: v3, merged: merged[v3],
        tapped: tapped[v3], leftover: leftover[v3],
        maxFlow: maxFlow,
        exit: exitParts[v3], surplus: surplusPart,
        tailSplit: tailSplit, segments: segments,
        used: segments.length > 0
          || merged[v3] > EPS || tapped[v3] > EPS });
    }
    return { groups: groups, verticals: verticals,
      branches: branches, topY: topY, botY: botY,
      mergeY: lane.mergeY, devices: devices, tailTop: tailTop,
      tailExitY: lane.tailExitY, tailSurplusY: lane.tailSurplusY };
  }
  /* the exact score of a finished deal, read off the
     drawn geometry: connector crossings over the lane's
     own verticals first (a connector passing a vertical
     it does not exchange with, anywhere along that
     vertical's drawn segments, endpoints included —
     a stretch carrying no flow is not drawn at all, so
     passing where it would have stood crosses nothing),
     then junction devices, then the nested order and
     how evenly the lines share the flow, then connector
     length inside the lane. Corner count and length
     never outrank a crossing */
  function evaluate(res) {
    var spans = res.verticals.map(function (vt) {
      var runs = [];
      vt.segments.forEach(function (sg) {
        if (!sg.live) return;
        var run = runs[runs.length - 1];
        if (run && run.y1 === sg.y0) run.y1 = sg.y1;
        else runs.push({ y0: sg.y0, y1: sg.y1 });
      });
      return runs;
    });
    var cross = 0, pref = 0, length = 0, balance = 0;
    /* lines that end over their cap, or with leftovers that other
       lines owe: tags for a surplus nobody makes */
    var broken = 0, owed = false, spare = false;
    res.verticals.forEach(function (vt) {
      if (vt.maxFlow > cap + 1e-6) broken++;
      if (vt.leftover > 1e-6) spare = true;
      if (vt.leftover < -1e-6) owed = true;
    });
    if (owed && spare) broken++;
    res.groups.forEach(function (g) {
      var flowAboveSum = 0, flowBelowSum = 0, mergeTotal = 0;
      g.flowAbove.forEach(function (f) { flowAboveSum += f; });
      g.flowBelow.forEach(function (f) {
        flowBelowSum += f;
        balance += (f / cap) * (f / cap);
      });
      g.items.forEach(function (it) {
        if (it.ev.kind === "merge") mergeTotal += it.ev.rate;
      });
      g.items.forEach(function (it) {
        var br = res.branches[it.ev.anchor];
        if (!br || !br.parts.length) return;
        var opening = branchOpening(it.ev.kind, flowAboveSum,
          flowBelowSum, mergeTotal);
        var vs = br.parts.map(function (p) { return p.v; });
        var far = it.pt.side > 0
          ? Math.min.apply(null, vs)
          : Math.max.apply(null, vs);
        length += distOf(far, it.pt.side);
        br.parts.forEach(function (p) {
          pref += p.amt / cap
            * prefPenalty(opening, distOf(p.v, it.pt.side));
        });
        for (var u = 0; u < n; u++) {
          var between = it.pt.side > 0 ? u > far : u < far;
          if (between && vs.indexOf(u) < 0 && spans[u].some(
              function (sg) {
                return g.y >= sg.y0 - 0.5 && g.y <= sg.y1 + 0.5;
              })) cross++;
        }
      });
    });
    if (res.groups.length && n > 0) {
      balance /= res.groups.length * n;
    }
    return { broken: broken, cross: cross,
      dev: res.devices.split + res.devices.merge
        + res.devices.junction,
      order: pref * 2 + balance, length: length };
  }
  function betterEval(a, b) {
    if (a.broken !== b.broken) return a.broken < b.broken;
    if (a.cross !== b.cross) return a.cross < b.cross;
    if (a.dev !== b.dev) return a.dev < b.dev;
    if (Math.abs(a.order - b.order) > 1e-9) {
      return a.order < b.order;
    }
    return a.length < b.length;
  }
  var strategies = [{ mode: "nested", deal: "net" }];
  var permModes = [];
  if (n > 1 && !quick) {
    strategies.push({ mode: "nested", deal: "branch" },
      { mode: "balance", deal: "net" },
      { mode: "balance", deal: "branch" },
      { mode: "current", deal: "net" },
      { mode: "current", deal: "branch" },
      { mode: "reverse", deal: "net" },
      { mode: "reverse", deal: "branch" },
      { mode: "even", deal: "net" });
    if (n <= 4) {
      var base = [];
      for (var bv = 0; bv < n; bv++) base.push(bv);
      (function rec(prefix, rest) {
        if (!rest.length) {
          var perm = [];
          prefix.forEach(function (v, i) { perm[v] = i; });
          permModes.push({ name: "perm", perm: perm });
          strategies.push({ mode: "perm", perm: perm,
            deal: "net" });
          return;
        }
        rest.forEach(function (v, i) {
          rec(prefix.concat(v),
            rest.slice(0, i).concat(rest.slice(i + 1)));
        });
      })([], base);
    } else {
      var asc = [], desc = [];
      for (var pv = 0; pv < n; pv++) {
        asc[pv] = pv; desc[pv] = n - 1 - pv;
      }
      permModes.push({ name: "perm", perm: asc },
        { name: "perm", perm: desc });
      strategies.push({ mode: "perm", perm: asc, deal: "net" },
        { mode: "perm", perm: desc, deal: "net" });
    }
  }
  var bestRes = null, bestEval = null;
  strategies.forEach(function (strategy) {
    var res = runAssign(strategy);
    var ev = evaluate(res);
    if (!bestRes || betterEval(ev, bestEval)) {
      bestRes = res; bestEval = ev;
    }
  });
  /* a crossing still standing after every ordering gets
     one wider search: a beam over the same candidate
     deals, keeping the best partial deals by accumulated
     crossing-first score with their flow states diverse,
     so a deal that looks worse at one junction but
     leaves the lines nested for the next is not lost.
     The finished beam deals are scored exactly like the
     strategy deals and only replace them when better */
  if (bestEval.cross > 0 && n > 1 && !quick) {
    var beamModes = [{ name: "nested" }, { name: "balance" },
      { name: "current" }, { name: "reverse" },
      { name: "even" }].concat(permModes);
    var beamWidth = n === 2 ? 32 : n === 3 ? 24
      : n === 4 ? 16 : 10;
    if (rawGroups.length > 12) {
      beamWidth = Math.min(beamWidth, 12);
    }
    var beam = [initialState()];
    rawGroups.forEach(function (g, gi) {
      var next = [];
      beam.forEach(function (state) {
        groupCandidates(state.flows, state.usedBefore,
          g, gi, beamModes, null, null)
          .forEach(function (cand) {
            next.push(applyCandidate(state, cand, g));
          });
      });
      next.sort(function (a, b) { return a.score - b.score; });
      var kept = [], perSig = {};
      next.forEach(function (state) {
        if (kept.length >= beamWidth) return;
        var sig = state.flows.map(function (f) {
          return f.toFixed(6);
        }).join(",") + "|" + state.usedBefore.map(
          function (u) { return u ? 1 : 0; }).join("");
        perSig[sig] = (perSig[sig] || 0) + 1;
        if (perSig[sig] > 3) return;
        kept.push(state);
      });
      beam = kept;
    });
    beam.forEach(function (state) {
      var res = finishDeal(state);
      var ev = evaluate(res);
      if (betterEval(ev, bestEval)) {
        bestRes = res; bestEval = ev;
      }
    });
  }
  bestRes.crossings = bestEval.cross;
  return bestRes;
}
