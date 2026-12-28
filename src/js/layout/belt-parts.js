/* one manifold main bar, drawn segment by segment in x order.
   dir is the flow's direction along the bar (+1 rightward,
   -1 leftward): EVERY segment of the bar carries that one
   direction's tile — a belt never mixes directions. The tile
   phase is anchored to the CANVAS coordinate grid (phaseBase
   is the group's absolute left edge): every horizontal run
   in the plan — connector, manifold segment — shares
   the one grid, so digit and chevrons keep their
   pitch across segment boundaries AND across the butt joint
   where the connector meets this bar, instead of restarting
   or shifting at either. The phase is computed from the
   segment element's own left edge, half-drop overhang
   included, so the overhang segment's tile sits on the same
   grid as its neighbours. The bar spans from the feed/exit
   edge of the group to the farthest drop, with the half-drop
   overhang on the drop end: at that corner the bar and the
   drop share the drop's full width, flush with its far
   edge. With the Mk scheme off the bar is one plain element
   in the same direction, on the same grid. */
function maniBarHtml(segs, side, fluid, dir, groupW, overEnd, phaseBase) {
  /* a terminal collection bar flows toward its centre from
     both sides, so a segment may carry its own direction
     (sg.dir) instead of the bar's one dir, and the half-drop
     overhang sits past BOTH outermost drops (overEnd
     "both") — the bar ends at the outermost machines and
     never tails past them toward a plate edge */
  function segDir(sg) { return sg.dir != null ? sg.dir : dir; }
  var mixed = overEnd === "both"
    || segs.some(function (sg) { return segDir(sg) !== dir; });
  var x0 = segs[0].from, x1 = segs[segs.length - 1].to;
  if (!BELT_STYLE.enabled && !mixed) {
    var flow0 = dir < 0 ? "l" : "r";
    var legacy = "left:" + (overEnd === "l" ? "calc(" + x0 + "% - var(--drop-w) * 0.5)" : x0 + "%")
      + ";width:calc(" + (x1 - x0) + "% + var(--drop-w) * 0.5)";
    var legacyPhase = "background-position:"
      + (2 - (phaseBase + x0 * groupW / 100 - (overEnd === "l" ? 4 : 0))) + "px 50%";
    return '<div class="mani-bar ' + side
      + (segs.some(function (sg) { return overCap(sg.rate, fluid); }) ? " over" : "")
      + '" data-flow="' + flow0 + '" style="' + legacy + '">'
      + (dir < 0 ? chevHtmlL(null, fluid, legacyPhase) : chevHtml(null, fluid, legacyPhase)) + '</div>';
  }
  var n = segs.length, html = "";
  segs.forEach(function (sg, i) {
    var b = beltFor(sg.rate, fluid);
    var w = sg.to - sg.from;
    var sd = segDir(sg);
    /* the overhang sits on the end away from the connector:
       half a drop past the farthest drop */
    var overL = (overEnd === "l" || overEnd === "both") && i === 0;
    var overR = (overEnd === "r" || overEnd === "both") && i === n - 1;
    var style = "left:" + (overL
        ? "calc(" + sg.from + "% - var(--drop-w) * 0.5)" : sg.from + "%")
      + ";width:calc(" + w + "%"
      + (overL || overR ? " + var(--drop-w) * " + (overL && overR ? 1 : 0.5) : "")
      + ")";
    var phase = "background-position:"
      + (2 - (phaseBase + sg.from * groupW / 100 - (overL ? 4 : 0))) + "px 50%";
    html += '<div class="mani-bar ' + side + overClass(sg.rate, fluid) + beltBgClass(b.mk, fluid)
      + '" data-flow="' + (sd < 0 ? "l" : "r") + '" style="' + style + '">'
      + (!BELT_STYLE.enabled
          ? (sd < 0 ? chevHtmlL(null, fluid, phase) : chevHtml(null, fluid, phase))
          : (sd < 0 ? chevHtmlL(b.mk, fluid, phase) : chevHtml(b.mk, fluid, phase)))
      + '</div>';
  });
  return html;
}
/* Manifolds are drawn as ONE continuous bar per line: no per-column
   seams. Each run of belt between two nodes (feed -> splitter,
   splitter -> splitter, merger -> exit) gets its rate label
   centered over that run. Vertical branch bars overlap the main
   bar, so every bend is a filled corner; the node marker plates
   sit on the joints. */
function centerPct(j, g) { return (j + 0.5) * 100 / g; }
/* the label band of one manifold bar: its height is part of
   the plate's band stack, so it is computed from the segment
   geometry (label centres in plate px at the group's known
   width), never measured. Labels stay on one row unless
   neighbouring labels would actually overlap, in which case
   they stagger over two rows — the balancer's balLabels
   estimate at natural size. With the Mk colour scheme on,
   per-segment rates are not written at all (the lane's head
   chip carries the merged flow, the bar's own pattern the
   Mk), so the band collapses to nothing and only the small
   gap beside the track remains; the labels return whole
   when the scheme is reverted off. An over-cap segment —
   one machine faster than the belt — keeps its warning
   row in the band either way. */
function segLabelInfo(segs, groupW) {
  var anyOver = segs.some(function (sg) {
    return overCap(sg.rate, sg.fluid);
  });
  if (BELT_STYLE.enabled && !anyOver) {
    return { stagger: false, showChip: false, tall: false, h: 0 };
  }
  var showChip = !BELT_STYLE.enabled;
  var maxW = 0;
  segs.forEach(function (sg) {
    var chip = plugMkLabel(sg.rate, sg.fluid);
    maxW = Math.max(maxW, fmt(sg.rate).length * 6.3,
      showChip ? estTextW(chip, 5.2, 10) + 8
        : estTextW("上限超過", 5.4, 10));
  });
  var pitchPx = Infinity, prevC = null;
  segs.forEach(function (sg) {
    var c = (sg.from + sg.to) / 2 * groupW / 100;
    if (prevC !== null) pitchPx = Math.min(pitchPx, c - prevC);
    prevC = c;
  });
  var stagger = isFinite(pitchPx) && maxW > pitchPx - 4;
  /* two rows when the Mk chip shows, or when an over-cap
     warning row shows in its place */
  var tall = anyOver && !showChip;
  var rowH = showChip || tall ? 30 : 15;
  return { stagger: stagger, showChip: showChip, tall: tall,
    h: stagger ? rowH * 2 : rowH };
}
function segLabelsHtml(segs, side, info) {
  if (BELT_STYLE.enabled && !info.tall) return "";
  return '<div class="mani-labels ' + side + (info.stagger ? " stagger" : "")
    + (info.showChip ? "" : " flat") + (info.tall ? " tall" : "") + '">'
    + segs.map(function (sg, i) {
      var over = overCap(sg.rate, sg.fluid);
      return '<span class="lab' + (sg.fluid ? " pipe" : "") + (info.stagger && i % 2 === 1 ? " alt" : "")
        + '" style="left:' + sg.from + '%;width:' + (sg.to - sg.from) + '%"><span class="srate num">' + fmt(sg.rate)
        + '</span>' + (info.showChip ? '<span class="smk">' + plugMkLabel(sg.rate, sg.fluid)
          + '</span>' : over ? '<span class="sover">上限超過</span>' : "") + '</span>';
    }).join("") + '</div>';
}
/* one line's capacity is the top Mk of its transport the
   generation tier has unlocked (uncapped: belt Mk.6 = 1200/min,
   pipe Mk.2 = 600 m3/min; at tier 2 the belt cap is Mk.2's
   120/min): merging never speeds a belt up in game, so a stage
   whose flow exceeds the cap is split into independent lines,
   each with its own manifolds. Returns how many machines
   one line can hold so that every input run and the output
   run of that line stay within the cap (see
   stageLineCounts). The per-machine rate judged is the
   flow's average over the step's machines, not the largest
   machine's: a clock-grid split puts the hi machines one
   0.0001% unit over the shared clock, so three foundries
   making exactly 120/min of steel ingot on a 120/min belt
   carry 39.99997 + 40.000015 + 40.000015 — judging by the
   hi machine alone (floor(120 / 40.000015) = 2) split that
   one serial trunk into lines of 2 + 1 although every
   segment of the trunk, a partial sum of the line, stays
   within the cap. The average restores the exact-rate
   arithmetic; stageLineCounts then checks the actual
   per-line sums and falls back to the largest-machine
   judgement (useMax) if any line would break the cap, so
   the cap itself is never relaxed. A byproduct collects
   along the line like the main output, so its rate bounds
   the line too — otherwise the footer could hide an
   over-cap collection behind one sample */
function topCap(fluid) { var t = transportTable(fluid); return t[t.length - 1].cap; }
function machinesPerLine(inputs, outRates, fluidOut, bys, useMax) {
  function flowRate(flow) {
    if (useMax || !flow.rates || !flow.rates.length) return flow.per;
    return flow.total / flow.rates.length;
  }
  var limit = Infinity;
  inputs.forEach(function (inp) {
    var r = flowRate(inp);
    if (r > 0) limit = Math.min(limit, Math.floor(topCap(inp.fluid) / r + 1e-9));
  });
  var outRate = Array.isArray(outRates)
    ? (useMax ? Math.max.apply(null, outRates.concat(0))
       : outRates.length
         ? outRates.reduce(function (a, b) { return a + b; }, 0)
           / outRates.length
         : 0)
    : outRates;
  if (outRate > 0) limit = Math.min(limit, Math.floor(topCap(fluidOut) / outRate + 1e-9));
  (bys || []).forEach(function (b) {
    var r = flowRate(b);
    if (r > 0) limit = Math.min(limit, Math.floor(topCap(b.fluid) / r + 1e-9));
  });
  return isFinite(limit) && limit >= 1 ? limit : 1;
}
/* ================= coordinate layout =================
   The diagram is generated by one general algorithm, the
   balancer's manner, for any chain and rate:

   1. MODEL. Every STEP (extraction, production, generator)
      becomes a plate model: a fixed width (its widest machine
      row / plug column count at the 116px pitch, at least
      360px) and a height accumulated from fixed bands
      (header, input label + segment labels + track per input,
      machine row, output track + labels, footer). Every bus
      event of the plate is a port with a computed (dx, dy)
      anchor for each side it could sit on. No DOM is measured
      anywhere: text bands are fixed-height, so a port's
      coordinate is exact by construction.

   2. PLACEMENT. Item buses are vertical spines in a gutter;
      plates sit in columns around it: the inner column each
      side of the gutter, and — when the display area is wide
      enough to spend on width — an outer column beyond each
      inner one, separated by a routing channel. In that wide
      layout (three or four columns) the one central gutter
      is distributed instead: each lane takes the column gap
      nearest its own events and a plate flows through from
      its inputs' side to its output's side, so no line
      travels back across the diagram to a central spine and
      out again (see scheduleWide; the one/two-column
      placement below is unchanged). A tap from
      the spine reaches an inner column crossing only other
      spines (bridged), never a plate. An outer plate's
      connector instead leaves the spine at a junction height
      that threads the horizontal gap between two inner
      plates (the corridor), runs vertically in the channel,
      and enters the plate horizontally at its port height:
      two plain bends, bridged where they cross other runs,
      never a plate. In this central-gutter layout the
      corridor height is the event's height on the spine,
      so event order constrains it, not the port (the
      wide layout instead puts each junction at its port
      height and lets the spine flow either way; see
      scheduleWide); corridors on one side keep one connector's
      pitch apart, and inner plates placed later are pushed
      clear of corridors already reserved, so a corridor
      always stays a gap. Channel verticals that overlap in
      height take separate lanes across the channel, so no
      two verticals share an x. Plates are scheduled in STEP
      order into the columns (list scheduling): in the
      central-gutter layout a plate's top is the later of
      its column's current bottom and the event-order
      constraints — every bus event of the
      plate must land below the previous event of the same
      item, so the order of junctions along each spine is
      exactly STEP order and the segment flow after each
      tap/merge is the manifold cumulative (74 merged, 24
      tapped, 50 left, 50 tapped). Each plate tries every
      column and takes the one with the smaller resulting
      bottom, with small penalties for widening a column,
      for breaking depth parity (even depth right of the
      spine, odd depth left, so a producer and its consumer
      usually face each other across the gutter) and, in an
      outer column, a flat charge plus its connectors'
      vertical travel, so the outer columns are overflow
      and only win once the inner ones are deep. That plain
      greedy fill zigzags the STEP order across the columns
      (a later plate drops into whichever column is
      shallowest), so each column set is also scheduled
      several STEP-ordered ways and the candidates compete
      on one score: guided greedy, where a plate pays for
      sitting away from the column its place in the STEP
      sequence points to (the first plates leftmost, the
      last rightmost) and for stepping back to a column
      left of one the sequence has already reached, and
      chunk assignments that cut the sequence into one
      contiguous run per column (01, 23, 45 across three
      columns). The score charges every
      candidate for STEP disorder — the share of plate
      pairs whose column order runs against STEP order,
      the first plate not starting in the leftmost column,
      the last not ending in the rightmost, and the last
      plate's bottom falling short of the diagram's — on
      top of the size score, at every column count, so the
      plan reads from the top-left to the bottom-right
      unless keeping that order would stretch the diagram
      far out of shape. When the last plate ends in the
      rightmost outer column, that column settles down so
      its bottom meets the diagram's: junctions in a
      plate's own entry gap move with the plate (the
      connector stays straight), corridor junctions keep
      their height and their channel verticals lengthen
      or shorten.
      Column-set candidates — one column (all plates right
      of the gutter, the old stack), two, three (the extra
      column either side) and four — are scheduled the same
      way. Every candidate competes in display pixels —
      the fitted diagram's on-screen height plus a charge
      for shrinking below natural size, plus the
      STEP-order charge and the left-backbone charge (a
      spine in the diagram's left strip that every flow
      returns to) in display pixels — so a column layout
      that reads from the top-left to the bottom-right is
      never traded away for a shorter one-column stack
      whose spines hug the left edge. A three- or
      four-column candidate only enters when the display
      area is wide enough to spend on it. A chain folds
      into two columns even at phone width, and a wide
      screen spreads a large plan over three or four.
      Left-side plates are mirrored: inputs enter from
      the gutter on their right and flow leftward, the output
      manifold flows rightward back to the gutter, so an
      inner connector is one straight horizontal run and the
      only corners in the whole diagram are the splitter /
      merger junctions themselves, the plug-in turns and an
      outer connector's two bends. Two consecutive taps of
      one spine that land in opposite inner columns share
      ONE junction when they can: the branch height is the
      first tap's port height, and the second plate is
      placed so its input port sits at exactly that height —
      the plate moves, never the port — so both connectors
      leave the junction horizontally, mirror images, with
      no spine segment (and no extra corner) between them.
      That is one splitter with two or three outputs, so it
      is marked and counted once. It needs the second
      plate's column free at that height, the first tap to
      still be the spine's latest event, every other port of
      the plate to keep its event order, and a single supply
      direction (in from above or from below, never both —
      that pair would need a merger and a splitter). When
      any of that fails the taps keep the usual event
      separation as two junctions, each still one straight
      horizontal connector at its own port height; no elbow
      is ever drawn to force them level. A merge followed
      by a tap (or a tap by a merge) across the gutter
      shares a junction the same way when the spine flow
      runs downward through the pair: a producer draining
      straight into the next consumer is then one straight
      horizontal line, not a jog of two corners around a
      stub of spine the event separation forced between
      them.

   3. ROUTING. Each spine stands as one vertical element
      per parallel line, spanning its first to last live
      segment (plus the exit / surplus tail), split into
      clipped pattern layers only where Mk or flow
      direction changes, the tile phase anchored to the
      line's top. Each tap/merge connector to an inner
      plate is ONE horizontal element from spine to port, in
      the flow's direction along its whole length; to an
      outer plate it is the corridor horizontal, the channel
      vertical and the entry horizontal, each in the flow's
      direction. Where a horizontal crosses another spine or
      a channel vertical it is masked with a bridge gap at
      that run's computed x, so the belt reads as passing
      under and its chevrons never flip or restart. Every
      corner
      is one shared cell, derived from the two runs' centre
      coordinates: the horizontal run spans the vertical
      run's full width and ends flush with its far edge (at
      the spine, and at a plug bar), and the vertical run
      extends to the horizontal run's far edge (a plug bar's
      top is its connector's top edge, its bottom the machine
      edge), so no corner has a notch, a tab or an offset —
      and every horizontal tile sits on the one canvas grid,
      so the pattern does not shift at a joint either.

   4. MULTI-INPUT PLUG-IN. A single machine's inputs are
      ordered from the gutter side (input 1 nearest the
      spine, the last input farthest), mirrored on the left
      column. The FARTHER an input's port is from the gutter,
      the HIGHER its connector line runs; the nearest input
      runs lowest, one step (20px) per input, and the machine
      tile drops by exactly the stack's height. That order
      is the one that never crosses: the far line passes
      above the near plug bar's top, and the near line ends
      before the far bar, so the elbows nest instead of
      intersecting (near-on-top would force the far line
      through the near bar, bridge cut and all). It holds
      unchanged for 2, 3 and 4 inputs, on both columns.
      A stage split into single-machine lines standing in
      one row (the plug row) applies the same rule to lines
      and inputs together: one shared heading band at the
      plate's top, then one level per (line, input) at the
      same 20px pitch — farthest line highest — so no
      input connector wraps around a nearer unit; each run
      passes one pitch clear of the bars it crosses. The
      output side is one item, so it needs no nesting:
      every line that collects into one feed segment
      shares ONE level below the tiles and the farthest
      machine's run extends straight toward the exit
      corner at that level, the nearer drops merging into
      it on the way — never dropping a step below the
      nearer line and rising back up at the corner. Only
      lines in different feed segments (separate external
      lines, because together they exceed one belt) take
      separate levels at the same pitch, the nearest
      segment highest, so a farther segment passes under
      the nearer bars without joining them. A single-input
      plug row distributes the same way: one level per
      feed segment, farthest segment highest, the far run
      straight to its bar and the nearer bars splitting
      off it. */
var LAY = { header: 49, /* 48px head + stage border */ padX: 8, padY: 10, inLabel: 26, track: 20,
  labelGap: 6, machine: 54, plugOut: 26, /* output bar only: no output heading */
  footPad: 16, footRow: 30,
  /* an extraction group: 6px top padding, the 26px head
     line, then per external line the extractor tiles and
     their output manifold in the production plate's own
     bands (machine 54 + track 20 + label gap 6 + labels),
     and a 30px exit row under each line's bar. The port's
     dy is the last tile row's collection-bar centre, the
     production output port's own coordinate, so the
     connector joins the bar's end exactly as it does on
     every other plate (see extractionModel) */
  extPadY: 6, extHead: 26, extExit: 30,
  gap: 14, eventSep: 24,
  /* every plate — extraction, production, generator — shares
     this standard width and only grows past it when its
     machine row / plug columns need the room, so plates in
     one column line up on the same edge */
  plateW: 360 };
/* half the height of the horizontal run that carries a
   flow: 4px, one line's 8px bar, over-cap or not — an
   over-cap run is framed red, never widened. A corner
   cell is this tall, and the vertical run extends
   exactly to its edge */
function connHalfH(rate, fluid) {
  return 4;
}
/* the plug area's height: the label band, then the connector
   stack — one 20px step per input past the first, so the
   lines and their rate labels both clear each other —
   then the nearest line's drop to the
   machine. The machine tile sits below the whole stack */
function plugInputsH(inputs) {
  return !inputs.length ? 0 : inputs.length === 1 ? 50
    : 54 + 24 + 20 * (inputs.length - 1);
}
/* a plug input's connector height inside the plug area.
   Inputs are indexed from the gutter side (0 = nearest the
   spine); the farthest input's line is the topmost and each
   nearer input runs one step lower (see the multi-input
   rule above), the nearest landing 14px above the machine's
   top edge. A single input's line is centred on its plug
   bar's top cell */
function plugTapDy(inputs, ii, inp) {
  if (inputs.length === 1) return 24 + connHalfH(inp.per, inp.fluid);
  return 54 + 10 + (inputs.length - 1 - ii) * 20;
}
/* a plug bar's top edge: its connector's top edge, so the
   corner cell is shared whole. The bar runs from there
   straight down to the machine's top edge */
function plugBarTopDy(inputs, ii, inp) {
  return plugTapDy(inputs, ii, inp) - connHalfH(inp.per, inp.fluid);
}

/* ---------- serial manifold trunks ----------
   Inside a plate every flow rides ONE serial trunk per
   line — and one trunk across the whole plate when its
   total fits one belt / pipe, whatever the row fold or
   the output line split (stageModel assigns each row
   group its place in the trunk: grp.inTrunk[slot] /
   grp.outTrunk carry the rate tapped / collected in the
   groups before and after this one). The trunk taps the
   machines in row order, turning at the row's end into
   the next row (the snake connector stageModel draws),
   so the direction alternates row by row and segment
   rates are the trunk's cumulative remainder (input) or
   collected total (output) — never a row's or a line's
   share alone. The heading stands once per trunk with
   the trunk's total. A flow past one line's cap keeps
   one trunk per line, each headed by its line total */
/* input manifold segments in x order for one row group.
   dir is this row's flow direction along the trunk
   (+1 rightward). startOff / endOff are the snake
   channel's distance past the group edge in px (0 at
   the trunk's entry edge and at its last drop) */
function inputSegs(inp, grp, slotIdx, slotCount, dir, groupW, colOffset, startOff, endOff, slotSign) {
  var g = grp.g, start = grp.start;
  var trunk = grp.inTrunk[slotIdx];
  /* the drop slot inside a machine column is the input's
     own place, mirrored by ONE sign shared by every input
     of the group (slotSign), never by this input's own
     flow direction: in the wide layout each input enters
     from its own lane's side, so two inputs can flow in
     opposite directions along their bars, and mirroring
     each slot by its own dir landed both drops on the
     same x — the upper input's through run and the lower
     input's drop and splitter stacked into one line, and
     the lower input read as passing straight over the
     machines without connecting (stator: steel pipe and
     wire). With one shared sign the slots stay distinct
     for every direction mix, and a group whose inputs all
     flow the same way (slotSign = that dir) draws exactly
     as before */
  var fBase = (slotCount - slotIdx) / (slotCount + 1);
  var f = (slotSign == null ? dir : slotSign) > 0 ? fBase : 1 - fBase;
  /* the drop lands on the machine box's top edge, never
     beside it: the box is centred in its column at
     min(column - 8, 132) wide, so the slot offset is clamped
     into the box's span (only a lone machine in a wide group
     — the last group of a split line — ever reaches the
     clamp; ordinary columns already contain every slot) */
  /* the row's machines stand at the plate's column
     pitch (groupW / grp.cols) whatever the row's own
     machine count, offset toward the entry edge: a
     folded row of two under a row of six keeps the
     six-row pitch instead of stretching its two
     machines across the plate */
  var cols = grp.cols || g, off = colOffset || 0;
  var colW = groupW / cols;
  var boxW = Math.min(colW - 8, 132), boxOff = (colW - boxW) / 2;
  var dropOff = Math.max(boxOff + 8, Math.min(boxOff + boxW - 8, f * colW));
  function dropPct(j) { return ((off + j) * colW + dropOff) * 100 / groupW; }
  var order = [], j;
  for (j = 0; j < g; j++) order.push(dir > 0 ? j : g - 1 - j);
  var startX = dir > 0 ? -(startOff || 0) * 100 / groupW
    : 100 + (startOff || 0) * 100 / groupW;
  var bounds = [startX];
  order.forEach(function (oj) { bounds.push(dropPct(oj)); });
  if (trunk.groupIdx < trunk.groups - 1) {
    bounds.push(dir > 0 ? 100 + (endOff || 0) * 100 / groupW
      : -(endOff || 0) * 100 / groupW);
  }
  var remaining = trunk.after
    + sumRates(inp.rates, start, start + g);
  var segs = [];
  for (j = 0; j + 1 < bounds.length; j++) {
    segs.push({ from: Math.min(bounds[j], bounds[j + 1]),
      to: Math.max(bounds[j], bounds[j + 1]),
      rate: Math.max(0, remaining), fluid: inp.fluid });
    if (j < g) remaining -= inp.rates[start + order[j]] || 0;
  }
  segs.sort(function (a, b) { return a.from - b.from; });
  return { segs: segs, dropPct: dropPct };
}
/* output manifold segments in x order for one row
   group: the trunk collects in row order, dir this
   row's direction (the last row flows toward the exit
   edge). The first row's bar starts at its first drop;
   later rows start at the snake channel carrying what
   the rows above collected, and every row but the last
   ends at its turn channel */
function outputSegs(outRates, fluidOut, grp, dir, groupW, colOffset, startOff, endOff) {
  var g = grp.g, start = grp.start, trunk = grp.outTrunk;
  var cols = grp.cols || g, off = colOffset || 0;
  function dropPct(j) {
    return centerPct(grp.dropCols ? grp.dropCols[j] : off + j, cols);
  }
  var order = [], j;
  for (j = 0; j < g; j++) order.push(dir > 0 ? j : g - 1 - j);
  var bounds = [];
  if (trunk.groupIdx > 0) {
    bounds.push(dir > 0 ? -(startOff || 0) * 100 / groupW
      : 100 + (startOff || 0) * 100 / groupW);
  }
  order.forEach(function (oj) { bounds.push(dropPct(oj)); });
  bounds.push(trunk.groupIdx < trunk.groups - 1
    ? (dir > 0 ? 100 + (endOff || 0) * 100 / groupW
      : -(endOff || 0) * 100 / groupW)
    : (dir > 0 ? 100 : 0));
  var collected = trunk.before, segs = [];
  var firstDrop = trunk.groupIdx > 0 ? 1 : 0;
  for (j = 0; j + 1 < bounds.length; j++) {
    /* a segment starting at a machine's drop carries
       that machine's output too; only the channel
       segment into the first drop carries the rows
       above alone */
    var oj = j - firstDrop;
    if (oj >= 0 && oj < g) {
      collected += outRates[start + order[oj]] || 0;
    }
    /* two entries can join at one shared drop (an extraction
       split remainder at the next tile's column): the segment
       between the coincident bounds has no extent and is not
       drawn; the flow joins at the drop and the next segment
       carries the collected sum */
    if (Math.abs(bounds[j + 1] - bounds[j]) < 1e-9) continue;
    segs.push({ from: Math.min(bounds[j], bounds[j + 1]),
      to: Math.max(bounds[j], bounds[j + 1]),
      rate: collected, fluid: fluidOut });
  }
  segs.sort(function (a, b) { return a.from - b.from; });
  return segs;
}
/* terminal output segments: the flow leaves the plan from
   this plate's own output tag, so instead of running to a
   plate edge it collects toward the plate centre from
   both sides — the segment left of centre carries the
   machines already passed flowing right, the segment
   right of centre carries the machines still to come
   flowing left, and the two meet over the tag, where one
   drop belt carries the whole output down into it. The
   bar spans only the outermost machine drops: no tail
   runs past them toward either edge. Only a one-row
   plate (one manifold group) collects this way; a
   stacked plate collects along its trunk to the exit
   edge and drops into the tag there (see stageModel) */
function terminalOutputSegs(outRates, fluidOut, g, start) {
  var segs = [], j;
  for (j = 0; j < g - 1; j++) {
    var from = centerPct(j, g), to = centerPct(j + 1, g);
    if (to <= 50) {
      segs.push({ from: from, to: to, dir: 1, fluid: fluidOut,
        rate: sumRates(outRates, start, start + j + 1) });
    } else if (from >= 50) {
      segs.push({ from: from, to: to, dir: -1, fluid: fluidOut,
        rate: sumRates(outRates, start + j + 1, start + g) });
    } else {
      segs.push({ from: from, to: 50, dir: 1, fluid: fluidOut,
        rate: sumRates(outRates, start, start + j + 1) });
      segs.push({ from: 50, to: to, dir: -1, fluid: fluidOut,
        rate: sumRates(outRates, start + j + 1, start + g) });
    }
  }
  return segs;
}
function inputManifoldHtml(inp, grp, slotIdx, slotCount, dir, groupW, phaseBase, colOffset, slotSign) {
  var trunk = grp.inTrunk[slotIdx];
  var m = inputSegs(inp, grp, slotIdx, slotCount, dir, groupW,
    colOffset,
    trunk.startConn ? 14 * trunk.startConn.channel : 0,
    trunk.endConn ? 14 * trunk.endConn.channel : 0, slotSign);
  var info = grp.inInfos[slotIdx];
  var dropMk = beltFor(inp.per, inp.fluid).mk;
  var drops = "", j, idx;
  for (j = 0; j < grp.g; j++) {
    idx = grp.start + j;
    drops += '<span class="mani-drop' + overClass(inp.per, inp.fluid) + beltBgClass(dropMk, inp.fluid) + '" data-flow="d" style="left:'
      + m.dropPct(j) + '%">' + chevHtmlV(dropMk, inp.fluid) + '</span>';
    /* every drop splits off its machine except the
       trunk's very last tap, which is a plain bend */
    var lastInFlow = dir > 0 ? j >= grp.g - 1 : j <= 0;
    var lastOverall = lastInFlow
      && trunk.groupIdx >= trunk.groups - 1;
    if (!lastOverall) {
      drops += '<span class="nd split-' + (dir > 0 ? "r" : "l")
        + (inp.fluid ? " pipe" : "") + '" style="left:' + m.dropPct(j) + '%" aria-hidden="true"></span>';
    }
  }
  return '<div class="mani-wrap" style="height:' + (info.h + LAY.labelGap + LAY.track) + 'px">'
    + segLabelsHtml(m.segs, "in", info)
    /* with no label band the gap sits above the track
       itself, so the track still lands where the band
       stack (and the port dy) puts it */
    + '<div class="mani-track in' + (inp.fluid ? " pipe" : "") + '"'
    + (info.h ? "" : ' style="margin-top:' + LAY.labelGap + 'px"') + '>'
    + maniBarHtml(m.segs, "in", inp.fluid, dir, groupW,
        trunk.groupIdx > 0 ? "both" : dir > 0 ? "r" : "l",
        phaseBase)
    + drops + '</div></div>';
}
function outputManifoldHtml(outRates, perOut, fluidOut, grp, dir, groupW, phaseBase, terminal, colOffset) {
  var trunk = grp.outTrunk;
  var segs = terminal
    ? terminalOutputSegs(outRates, fluidOut, grp.g, grp.start)
    : outputSegs(outRates, fluidOut, grp, dir, groupW, colOffset,
        trunk.startConn ? 14 * trunk.startConn.channel : 0,
        trunk.endConn ? 14 * trunk.endConn.channel : 0);
  var drops = "", j, idx;
  var dropCols = terminal ? grp.g : (grp.cols || grp.g);
  var dropOff = terminal ? 0 : (colOffset || 0);
  for (j = 0; j < grp.g; j++) {
    idx = grp.start + j;
    /* perOut is one rate for a production step; an
       extraction row passes each unit's own rate, since
       purities differ by up to fourfold on one bar */
    var dropRate = Array.isArray(perOut) ? perOut[idx] : perOut;
    var dropCol = grp.dropCols ? grp.dropCols[j] : dropOff + j;
    var dropMk = beltFor(dropRate, fluidOut).mk;
    /* an entry with no machine of its own (an extraction split
       remainder joining at a tile's drop) draws no vertical
       drop into the empty space above the bar; its merge
       marker below still stands at the join */
    if (!(grp.hiddenDrops && grp.hiddenDrops[j])) {
      drops += '<span class="mani-drop' + overClass(dropRate, fluidOut) + beltBgClass(dropMk, fluidOut) + '" data-flow="d" style="left:'
        + centerPct(dropCol, dropCols) + '%">' + chevHtmlV(dropMk, fluidOut) + '</span>';
    }
    if (terminal) {
      /* the outermost drops are plain bends (their flow
         starts toward the centre); every inner drop merges
         into the flow already collected, and the centre
         drop — or the centre point between two machines —
         merges both sides into the drop to the tag */
      var c = centerPct(j, grp.g);
      if (Math.abs(c - 50) < 1e-9) {
        drops += '<span class="nd merge merge-v' + (fluidOut ? " pipe" : "")
          + '" style="left:50%" aria-hidden="true"></span>';
      } else if (j > 0 && j < grp.g - 1) {
        drops += '<span class="nd merge' + (c > 50 ? " merge-l" : "")
          + (fluidOut ? " pipe" : "") + '" style="left:' + c
          + '%" aria-hidden="true"></span>';
      }
    } else {
      /* every drop merges into the trunk except its
         very first collection, a plain bend; the marker
         stands on the drop's own column, the same
         coordinate the drop itself is drawn at */
      var firstInFlow = dir > 0 ? j <= 0 : j >= grp.g - 1;
      var firstOverall = firstInFlow && trunk.groupIdx === 0;
      if (!firstOverall) {
        drops += '<span class="nd merge' + (dir < 0 ? " merge-l" : "") + (fluidOut ? " pipe" : "")
          + '" style="left:' + centerPct(dropCol, dropCols) + '%" aria-hidden="true"></span>';
      }
    }
  }
  if (terminal && grp.g % 2 === 0) {
    drops += '<span class="nd merge merge-v' + (fluidOut ? " pipe" : "")
      + '" style="left:50%" aria-hidden="true"></span>';
  }
  var overEnd = terminal || trunk.groups > 1
      && trunk.groupIdx < trunk.groups - 1
    ? "both"
    : dir > 0 ? "l" : "r";
  return '<div class="mani-wrap" style="height:' + (LAY.track + LAY.labelGap + grp.outInfo.h) + 'px">'
    + '<div class="mani-track out' + (fluidOut ? " pipe" : "") + '">'
    + maniBarHtml(segs, "out", fluidOut, dir, groupW,
        overEnd, phaseBase)
    + drops + '</div>'
    + segLabelsHtml(segs, "out", grp.outInfo) + '</div>';
}
/* the Mk chip beside a rate. In the layout diagram an
   over-cap rate — one machine faster than the belt —
   reads Mk.1（上限超過）: the flow is drawn as the one
   line it is, framed red, never as a bundle. The tools
   tab's balancer passes keepBundle and keeps its
   breakdown form (74 … Mk.1（37/分×2ライン）) */
function plugMkLabel(rate, fluid, keepBundle) {
  var b = beltFor(rate, fluid);
  if (keepBundle) {
    var bd = bundleBreakdown(rate, fluid);
    return (fluid ? "P Mk." : "Mk.") + b.mk + (bd ? "（" + bd + "）" : "");
  }
  return (fluid ? "P Mk." : "Mk.") + b.mk
    + (overCap(rate, fluid) ? "（上限超過）" : "");
}
/* the plug labels' Mk chip: rendered only while the Mk colour
   scheme is off — with it on, the Mk is read off the plug bar's
   own colour and digit pattern instead */
function plugMkHtml(rate, fluid) {
  if (BELT_STYLE.enabled) return "";
  return '<span class="plug-mk' + (fluid ? " pipe" : "") + '">' + plugMkLabel(rate, fluid) + '</span>';
}
/* plug-in inputs: one column per input, ordered from the
   gutter side (input 1 nearest the spine, mirrored on the
   left column). Each bar starts at its own connector's top
   edge — the farthest input's bar is the longest, the
   nearest the shortest — and plugs straight down into the
   machine's top edge, so the connector lines stack with a
   step and never cross a bar (see the multi-input rule) */
/* idx is the plug machine's index in its plate, so the
   label reads that machine's actual rate at its clock
   (the generator plate passes none: its per is the total) */
function plugInputsHtml(inputs, side, idx) {
  function rateOf(inp) {
    return inp.rates && idx != null && inp.rates[idx] != null
      ? inp.rates[idx] : inp.per;
  }
  if (!inputs.length) return "";
  if (inputs.length === 1) {
    var one = inputs[0], oneRate = rateOf(one);
    return '<div class="plug-input-one"><div class="plug-one-label">'
      + '<span class="plug-name">' + iconImg(one.id, ITEMS[one.id].ja) + '<span class="pname">' + esc(ITEMS[one.id].ja) + '</span></span>'
      + '<span class="plug-rate num">' + fmt(oneRate) + ' <span class="pu">' + (one.fluid ? "m³/分" : "個/分") + '</span></span>'
      + plugMkHtml(oneRate, one.fluid)
      + '</div><span class="plug-bar' + (one.fluid ? " pipe" : "") + overClass(oneRate, one.fluid) + beltBgClass(beltFor(oneRate, one.fluid).mk, one.fluid)
      + '" data-flow="d" style="height:26px" aria-hidden="true">' + chevHtmlV(beltFor(oneRate, one.fluid).mk, one.fluid) + '</span></div>';
  }
  var order = inputs.map(function (_, ii) { return ii; });
  if (side < 0) order.reverse();
  var html = '<div class="plug-inputs" style="grid-template-columns:repeat(' + inputs.length
    + ',minmax(0,1fr));height:' + plugInputsH(inputs) + 'px">';
  order.forEach(function (ii) {
    var inp = inputs[ii], rate = rateOf(inp);
    var barH = plugInputsH(inputs) - plugBarTopDy(inputs, ii, inp);
    html += '<div class="plug-col"><div class="plug-label">'
      + '<span class="plug-name">' + iconImg(inp.id, ITEMS[inp.id].ja) + '<span class="pname">' + esc(ITEMS[inp.id].ja) + '</span></span>'
      + '<span class="plug-rate num">' + fmt(rate) + ' <span class="pu">' + (inp.fluid ? "m³/分" : "個/分") + '</span></span>'
      + plugMkHtml(rate, inp.fluid)
      + '</div><span class="plug-bar' + (inp.fluid ? " pipe" : "") + overClass(rate, inp.fluid) + beltBgClass(beltFor(rate, inp.fluid).mk, inp.fluid)
      + '" data-flow="d" style="height:' + barH + 'px" aria-hidden="true">'
      + chevHtmlV(beltFor(rate, inp.fluid).mk, inp.fluid) + '</span></div>';
  });
  return html + '</div>';
}
/* a plug row's input headings, once over the whole row:
   every unit takes the same inputs at the same
   per-machine rate (the even clock split), so the
   heading a lone plug-in line carries per machine is
   written a single time here instead of repeated over
   each unit. headH is the band stageModel reserved */
function plugRowHeadHtml(inputs, side, headH) {
  if (!inputs.length || !headH) return "";
  function rateOf(inp) {
    return inp.rates && inp.rates[0] != null ? inp.rates[0] : inp.per;
  }
  if (inputs.length === 1) {
    var one = inputs[0], oneRate = rateOf(one);
    return '<div class="plug-row-head" style="height:' + headH + 'px">'
      + '<div class="plug-one-label">'
      + '<span class="plug-name">' + iconImg(one.id, ITEMS[one.id].ja) + '<span class="pname">' + esc(ITEMS[one.id].ja) + '</span></span>'
      + '<span class="plug-rate num">' + fmt(oneRate) + ' <span class="pu">' + (one.fluid ? "m³/分" : "個/分") + '</span></span>'
      + plugMkHtml(oneRate, one.fluid)
      + '</div></div>';
  }
  var order = inputs.map(function (_, ii) { return ii; });
  if (side < 0) order.reverse();
  var html = '<div class="plug-row-head" style="height:' + headH + 'px">'
    + '<div class="plug-inputs" style="grid-template-columns:repeat('
    + inputs.length + ',116px)">';
  order.forEach(function (ii) {
    var inp = inputs[ii], rate = rateOf(inp);
    html += '<div class="plug-label">'
      + '<span class="plug-name">' + iconImg(inp.id, ITEMS[inp.id].ja) + '<span class="pname">' + esc(ITEMS[inp.id].ja) + '</span></span>'
      + '<span class="plug-rate num">' + fmt(rate) + ' <span class="pu">' + (inp.fluid ? "m³/分" : "個/分") + '</span></span>'
      + plugMkHtml(rate, inp.fluid)
      + '</div>';
  });
  return html + '</div></div>';
}
/* one plug-row unit's input bars, under the row's shared
   heading band: the connector levels stack at one pitch
   per (line, input) — the farthest line's levels
   highest, the nearest line's lowest — so a far unit's
   connector passes below the heading and above every
   nearer bar with no whole-stack step of detour. inH is
   the level stack's height below the heading band and
   barHs[ii] each bar's height, from its own level's top
   edge down to the tile top; both are computed in
   stageModel, where the port heights live */
function plugRowInputsHtml(inputs, side, idx, inH, barHs) {
  function rateOf(inp) {
    return inp.rates && idx != null && inp.rates[idx] != null
      ? inp.rates[idx] : inp.per;
  }
  if (!inputs.length) return "";
  if (inputs.length === 1) {
    var one = inputs[0], oneRate = rateOf(one);
    return '<div class="plug-input-one" style="height:' + inH + 'px">'
      + '<span class="plug-bar' + (one.fluid ? " pipe" : "") + overClass(oneRate, one.fluid) + beltBgClass(beltFor(oneRate, one.fluid).mk, one.fluid)
      + '" data-flow="d" style="height:' + barHs[0] + 'px;margin-top:auto" aria-hidden="true">'
      + chevHtmlV(beltFor(oneRate, one.fluid).mk, one.fluid) + '</span></div>';
  }
  var order = inputs.map(function (_, ii) { return ii; });
  if (side < 0) order.reverse();
  var html = '<div class="plug-inputs" style="grid-template-columns:repeat(' + inputs.length
    + ',minmax(0,1fr));height:' + inH + 'px">';
  order.forEach(function (ii) {
    var inp = inputs[ii], rate = rateOf(inp);
    html += '<div class="plug-col">'
      + '<span class="plug-bar' + (inp.fluid ? " pipe" : "") + overClass(rate, inp.fluid) + beltBgClass(beltFor(rate, inp.fluid).mk, inp.fluid)
      + '" data-flow="d" style="height:' + barHs[ii] + 'px" aria-hidden="true">'
      + chevHtmlV(beltFor(rate, inp.fluid).mk, inp.fluid) + '</span></div>';
  });
  return html + '</div>';
}
/* the output bar alone, no heading under the tile: the
   plate footer's 出力 row names the product and its rate,
   for plug-in and manifold lines alike. extra lengthens
   the bar (a plug-row unit whose feed segment sits a
   step below the nearest segment's level) */
function plugOutputHtml(perOut, fluidOut, extra) {
  return '<div class="plug-output"><span class="plug-bar out' + (fluidOut ? " pipe" : "")
    + overClass(perOut, fluidOut) + beltBgClass(beltFor(perOut, fluidOut).mk, fluidOut) + '" data-flow="d" style="height:'
    + (LAY.plugOut + (extra || 0)) + 'px" aria-hidden="true">'
    + chevHtmlV(beltFor(perOut, fluidOut).mk, fluidOut) + '</span></div>';
}
/* a horizontal sample of the exit belt, chevrons pointing
   the way the exit actually flows (toward the gutter).
   It stands in the footer label between the kind word
   and ： (出力 [sample]：…), so no connector butts it
   and its tile anchors to its own left edge (absX 0);
   only the terminal byproduct's sample, butting its
   tag, passes an approximate absolute x */
function exitSampleHtml(rate, fluid, side, absX, flow) {
  var b = beltFor(rate, fluid);
  var phase = "background-position:" + (2 - absX) + "px 50%";
  /* flow overrides the chevron direction: a terminal
     byproduct's sample butts its tag and runs INTO it,
     opposite the way a tapped sample leaves the plate */
  var dir = flow || (side > 0 ? "l" : "r");
  return '<span class="line-sample' + (fluid ? " pipe" : "")
    + overClass(rate, fluid) + beltBgClass(b.mk, fluid)
    + '" data-flow="' + dir + '">'
    + (dir === "l" ? chevHtmlL(b.mk, fluid, phase) : chevHtml(b.mk, fluid, phase)) + '</span>';
}
/* the drop belt from a terminal collection point down into
   the output tag's top edge: one construction for the
   centre collection, each edge-channel collection and the
   generator's power. x is the drop's centre in plate
   model coordinates (null centres it on the plate), y0 /
   y1 its model top and bottom — the bottom overlaps the
   tag's top edge by a few px so the belt visibly enters
   the tag instead of stopping at its border. Absolute
   children sit inside the stage's border, hence the -1 */
function termDropHtml(rate, fluid, x, y0, y1) {
  var b = beltFor(rate, fluid);
  var w = 8;
  return '<span class="term-drop' + (fluid ? " pipe" : "")
    + overClass(rate, fluid) + beltBgClass(b.mk, fluid) + '" data-flow="d" style="'
    + (x == null ? 'left:50%' : 'left:' + (x - 1) + 'px')
    + ';top:' + (y0 - 1) + 'px;width:' + w + 'px;height:'
    + Math.max(0, y1 - y0) + 'px" aria-hidden="true">'
    + chevHtmlV(b.mk, fluid) + '</span>';
}
/* the terminal tag (see .exit-term): one construction for
   every flow that leaves the plan — a plate footer's pure
   exit or untapped byproduct, a spine tail's exit /
   surplus, the generator's power. kind is "final" (the
   target's exit, orange) or "surplus" (leftover and
   byproduct exits, green); the kind word （出力 / 余剰 /
   副産物） is the row's existing label, kept inside the
   tag. sub carries a note where the tag is the only
   label (a spine tail) */
function exitTermHtml(iconId, kindWord, name, rateText, kind, sub) {
  return '<span class="exit-term ' + kind + '"><span class="et-main">'
    + '<span class="et-kind">' + esc(kindWord) + '</span>'
    + iconImg(iconId, name)
    + (name ? '<span class="et-name">' + esc(name) + '</span>' : "")
    + '<span class="et-rate num">' + esc(rateText) + '</span></span>'
    + (sub ? '<span class="et-sub num">' + esc(sub) + '</span>' : "")
    + '</span>';
}
