/* ---- plate models ---- */
function extractionModel(raws, cond, specMap, ratesMap) {
  /* one group per raw resource, in the production plate's
     own construction: a head line naming the resource and
     the extractor summary, then per external line the
     extractor units in use as machine tiles (one tile per
     node, purity and clock on the tile) over an output
     manifold bar that collects them exactly as a
     production step's bar collects its machines — same
     belt / pipe colour and flow marks, same merge markers
     — and an exit row under the bar with the line's
     sample and rate. The line's port stands at the
     collection bar's end, so the connector to the spine
     joins the bar itself, never a sample stub. A unit's
     output fills the external lines in order, splitting
     across lines where a line's rate cuts through it (a
     splitter's work in game): the tile stands on the
     first line it feeds at its full rate, and every line's
     bar segments sum to that line's exit rate. A line with
     no unit to feed it keeps the warning the aggregated
     card carried.
     Tile rows hold at most six units, further rows
     collecting along one serial trunk that turns at the
     row end, the production trunk's own form. Columns
     are counted within each line, never across lines:
     every line's units start in the first column, so
     parallel lines stack straight down the plate —
     tiles, drops and collection bars vertically
     aligned line under line, the production plate's
     own line construction — instead of staircasing
     right as the unit index grows. The plate is as
     wide as the fullest line row, not as the unit
     count.
     A split remainder is not a unit and takes no column:
     it joins the bar at the next tile's drop (the merge
     marker there), so no drop rises into an empty column
     and no bar segment crosses a blank to reach one. A
     line fed only by a remainder has no tile row at all,
     just its collection track. An overflow remainder
     within the clock-grid tolerance is the units' rounded
     clocks summing a hair past the need, not a flow, and
     becomes no entry at all */
  var groups = [], ports = [], overCount = 0, maxCols = 1;
  raws.forEach(function (rw) {
    var fl = !!ITEMS[rw.id].fluid;
    var lines = (ratesMap && ratesMap[rw.id])
      || extractionLineRates(rw.rate, fl);
    var spec = (specMap && specMap[rw.id])
      || effectiveNodeSpec(rw.id, rw.rate, cond);
    var ext = extractorUnits(rw.id, rw.rate, cond, spec);
    var warn = nodeKind(rw.id) && lines.length > 1
      && ext.units.length < lines.length;
    if (warn) overCount++;
    var lineUnits = lines.map(function () { return []; });
    var fillLi = 0, fillRoom = lines[0] || 0;
    ext.units.forEach(function (u, ui) {
      var remain = u.rate, first = true;
      while (remain > 1e-9 && fillLi < lines.length) {
        if (fillRoom <= 1e-9) {
          fillLi++;
          fillRoom = lines[fillLi] || 0;
          continue;
        }
        var amt = Math.min(remain, fillRoom);
        lineUnits[fillLi].push({ unit: u, unitIdx: ui,
          amount: amt, tile: first });
        first = false;
        remain -= amt;
        fillRoom -= amt;
      }
      if (remain > Math.max(1e-9, rw.rate * 1e-6)
          && lineUnits.length) {
        lineUnits[lineUnits.length - 1].push({ unit: u,
          unitIdx: ui, amount: remain, tile: first });
      }
    });
    lineUnits.forEach(function (us) {
      maxCols = Math.max(maxCols, Math.min(6,
        us.filter(function (e) { return e.tile; }).length));
    });
    groups.push({ rw: rw, fl: fl, lines: lines, ext: ext,
      lineUnits: lineUnits, warn: warn });
  });
  var cols = Math.max(1, maxCols);
  var width = Math.max(LAY.plateW, cols * 116 + 16);
  var groupX = 1 + LAY.padX, groupW = width - 2 - LAY.padX * 2;
  var y = LAY.header;
  groups.forEach(function (grp, grpIdx) {
    grp.top = y;
    y += LAY.extPadY + LAY.extHead + (grp.warn ? 18 : 0);
    grp.lineRows = grp.lineUnits.map(function (us, li) {
      /* rows hold at most six tiles; a split remainder
         stays with the tile it joins, never starting a row
         of its own */
      var chunks = [[]], chunkTiles = 0;
      us.forEach(function (e) {
        if (e.tile && chunkTiles >= 6) {
          chunks.push([]); chunkTiles = 0;
        }
        chunks[chunks.length - 1].push(e);
        if (e.tile) chunkTiles++;
      });
      if (!chunks[0].length) chunks = [];
      var before = 0;
      var total = us.reduce(function (a, e) { return a + e.amount; }, 0);
      var chunkRows = chunks.map(function (chunk, gi) {
        var rates = chunk.map(function (e) { return e.amount; });
        var chunkTotal = rates.reduce(function (a, r) { return a + r; }, 0);
        /* tiles take sequential columns; a remainder shares
           the next tile's column (the previous tile's when
           none follows, column 0 on a tile-less line) and
           draws no drop of its own */
        var tileCol = -1, dropCols = [], hiddenDrops = [];
        chunk.forEach(function (e) {
          if (e.tile) { tileCol++; e.col = tileCol; }
          dropCols.push(e.tile ? tileCol : null);
          hiddenDrops.push(!e.tile);
        });
        var nextCol = null;
        for (var ci = chunk.length - 1; ci >= 0; ci--) {
          if (chunk[ci].tile) nextCol = dropCols[ci];
          else if (dropCols[ci] === null) {
            dropCols[ci] = nextCol !== null ? nextCol
              : tileCol >= 0 ? tileCol : 0;
          }
        }
        var tileCount = tileCol + 1;
        var g = { entries: chunk, rates: rates, g: chunk.length,
          start: 0, cols: cols, dropCols: dropCols,
          hiddenDrops: hiddenDrops,
          outTrunk: { before: before, after: total - before - chunkTotal,
            groupIdx: gi, groups: chunks.length } };
        g.outInfo = segLabelInfo(outputSegs(rates, grp.fl, g, 1,
          groupW, 0, 0, 0), groupW);
        /* a tile-less line is just its collection track:
           no empty machine band above the bar */
        g.h = (tileCount ? LAY.machine : 0) + LAY.track
          + LAY.labelGap + g.outInfo.h;
        g.top = y;
        g.barDy = y + (tileCount ? LAY.machine : 0) + 16;
        y += g.h;
        before += chunkTotal;
        return g;
      });
      var portDy;
      if (chunkRows.length) {
        portDy = chunkRows[chunkRows.length - 1].barDy;
      } else {
        portDy = y + LAY.extExit / 2;
      }
      ports.push({ anchor: "ext:" + grp.rw.id + "#" + li,
        item: grp.rw.id, kind: "merge", dy: portDy,
        dxR: chunkRows.length ? groupX : 13,
        dxL: chunkRows.length ? groupX + groupW : width - 13 });
      /* a unit split across lines stands as a tile on
         the first line it feeds at its full rate, so
         the tiles alone read 240+240 over a 300 line
         and 120 under the next 300 — the split itself
         (the second miner's 240 going 60 + 180) was
         nowhere written. Name each split unit's share
         of this line on the exit row, by tile number,
         so tile rates and line rate reconcile */
      var hasSplit = us.some(function (e) {
        return e.amount < e.unit.rate
          - Math.max(1e-9, e.unit.rate * 1e-4);
      });
      var splitNote = "";
      if (hasSplit) {
        var parts = [];
        us.forEach(function (e) {
          var s = fmt(e.amount);
          if (parts.length && parts[parts.length - 1].s === s) {
            parts[parts.length - 1].n++;
          } else parts.push({ s: s, n: 1 });
        });
        splitNote = parts.map(function (p) {
          return p.n > 1 ? p.s + "×" + p.n : p.s;
        }).join("+");
      }
      y += LAY.extExit + (splitNote ? 16 : 0);
      return { chunks: chunkRows, rate: grp.lines[li],
        splitNote: splitNote };
    });
    y += LAY.extPadY;
    /* the group's 1px bottom border is real height the
       next group's bands sit below; leaving it out of
       the model drifted every later group's port 1px
       further above its collection bar */
    if (grpIdx + 1 < groups.length) y += 1;
    grp.height = y - grp.top;
  });
  return {
    kind: "extraction", step: 0, depth: -1, width: width,
    height: y + 1,
    ports: ports, plugBars: [], overCount: overCount,
    render: function (orient, left, top) {
      var html = '<div class="stage" id="stage-step-0" style="left:' + left + 'px;top:' + top
        + 'px;width:' + width + 'px;height:' + this.height + 'px">'
        + '<div class="stage-head"><span class="step">STEP 0</span>'
        + '<span class="st-name">採掘・抽出</span></div><div>';
      groups.forEach(function (grp) {
        var rw = grp.rw, fl = grp.fl;
        var side = (orient.itemSide && orient.itemSide[rw.id])
          || orient.outSide;
        var exitDir = side > 0 ? -1 : 1;
        html += '<div class="ext-group '
          + (side > 0 ? "side-r" : "side-l") + '">'
          + '<div class="ext-main">'
          + iconImg(rw.id, ITEMS[rw.id].ja)
          + '<span class="en2">' + esc(ITEMS[rw.id].ja) + '</span>'
          + '<span class="em">' + esc(grp.ext.head) + '</span>'
          + '<span class="em2 num">' + grp.ext.supplyHtml + '</span></div>'
          + (grp.warn
              ? '<span class="ext-line short">⚠ ライン数分のノードが必要</span>'
              : "");
        grp.lineRows.forEach(function (lineRow, li) {
          lineRow.chunks.forEach(function (chunk, gi) {
            /* the trunk turns at each row end: the last
               row collects toward the exit edge, the row
               above it the other way, and so on */
            var dir = exitDir
              * ((lineRow.chunks.length - 1 - gi) % 2 ? -1 : 1);
            html += '<div class="dgroup ext-units" style="grid-template-columns:repeat('
              + cols + ',minmax(0,1fr));height:' + chunk.h
              + 'px;margin:0 ' + LAY.padX + 'px">';
            chunk.entries.forEach(function (e) {
              if (e.tile) {
                html += extractorTileHtml(rw.id, e.unit, e.unitIdx,
                  e.col + 1);
              }
            });
            html += outputManifoldHtml(chunk.rates, chunk.rates, fl,
              chunk, dir, groupW, left + groupX, false, 0);
            html += '</div>';
            if (gi + 1 < lineRow.chunks.length) {
              /* the trunk's turn down to the next row, at
                 the edge this row collects toward */
              var next = lineRow.chunks[gi + 1];
              var turnX = dir > 0 ? groupX + groupW : groupX;
              var turnRate = chunk.outTrunk.before
                + chunk.rates.reduce(function (a, r) { return a + r; }, 0);
              var tb = beltFor(turnRate, fl);
              html += '<span class="snake-run' + (fl ? " pipe" : "")
                + overClass(turnRate, fl) + beltBgClass(tb.mk, fl)
                + '" data-flow="d" style="left:' + (turnX - 1)
                + 'px;top:' + (chunk.barDy - 5) + 'px;height:'
                + (next.barDy - chunk.barDy + 8)
                + 'px" aria-hidden="true">'
                + chevHtmlV(tb.mk, fl) + '</span>';
            }
          });
          html += '<div class="foot-row ext-exit '
            + (side > 0 ? "side-r" : "side-l") + '">'
            + '<span class="out-line">出力'
            + exitSampleHtml(lineRow.rate, fl, side, 0)
            + '：' + fmt(lineRow.rate) + ' ' + unit(rw.id)
            + (grp.lines.length > 1
                ? '（' + (li + 1) + '/' + grp.lines.length
                  + 'ライン）'
                : "")
            + '</span></div>'
            + (lineRow.splitNote
                ? '<div class="foot-sub ext-sub">内訳 '
                  + lineRow.splitNote + '</div>'
                : "");
        });
        html += '</div>';
      });
      return html + '</div></div>';
    }
  };
}

function stageModel(row, stepNo, totals, opts) {
  var anchorKey = (opts && opts.anchorKey) || stepNo;
  var iid = row.itemId || row.id;
  var it = ITEMS[iid], mc = MACHINES[row.machine];
  var rBy = row.by || null;
  var fluidOut = !!it.fluid;
  var lcInfo = stageLineCounts(row);
  var n = lcInfo.n, perOut = lcInfo.perOut, inputs = lcInfo.inputs;
  /* one machine's actual output at its clock */
  function tileRate(idx) {
    return lcInfo.outRates[idx] != null ? lcInfo.outRates[idx] : perOut;
  }
  /* one machine's clock, and its tile mark: off 100% the
     tile carries a clock-% badge in its top-right corner
     (blue under, red over, top edge to match); at 100%
     there is no badge and the edge stays orange. The
     badge is the compact form — no parenthetical
     fraction, which the plate heading above carries —
     because the full text would not fit the tile (see
     repeatingClockText) */
  function tileClock(idx) {
    if (row.cp && row.cp.units != null) {
      return idx < row.cp.count - row.cp.hiCount ? row.cp.lo : row.cp.hi;
    }
    return row.cp ? row.cp.each
      : (n > 0 ? row.machines / n : 1);
  }
  function tileClockClass(idx) {
    var c = tileClock(idx);
    return c < 1 - 1e-9 ? " under" : c > 1 + 1e-9 ? " over" : "";
  }
  function tileClockBadge(idx) {
    var cls = tileClockClass(idx);
    return cls ? '<span class="mclock' + cls + ' num">'
      + clockPct(tileClock(idx), true) + '</span>' : "";
  }
  var lineCounts = lcInfo.lineCounts, numLines = lineCounts.length;
  if (numLines > 1) totals.splitLines++;
  /* internal splitter / merger devices: each machine
     past the first on a feed segment needs one (the line
     manifolds plus the plate-edge distribution /
     collection run between the segment's lines), so a
     plate fed as one bundle counts n - 1 however its
     lines split, and one fed per line counts as before.
     Pipe junctions count one per machine drop plus the
     edge run's branch junctions */
  var feed = (opts && opts.feed) || null;
  /* a flow whose total fits one belt / pipe and arrives
     (or leaves) as one external line is ONE serial
     manifold trunk across the whole plate, whatever the
     row fold or the output line split: the heading
     stands once with the total and the trunk snakes
     row to row tapping / collecting in order. A flow
     past the cap, or split into several external lines
     (dedicated links), keeps one trunk per line */
  var serialIn = {};
  inputs.forEach(function (inp) {
    var segs = feed && feed.inputs[inp.id];
    serialIn[inp.id] = inp.total <= topCap(inp.fluid) + 1e-9
      && !!segs && segs.length === 1;
  });
  var serialOut = row.produced <= topCap(fluidOut) + 1e-9
    && (!feed || !feed.output || feed.output.length === 1);
  inputs.forEach(function (inp) {
    var segs = feed && feed.inputs[inp.id];
    var segN = segs ? segs.length : numLines;
    /* a dedicated segment can split a consumer line
       between segments (parts past the line count): each
       extra part is one more distribution branch */
    var inParts = segs ? segParts(segs) : numLines;
    if (inp.fluid) totals.junction += n + (inParts - segN);
    else totals.split += (n - numLines) + (inParts - segN);
  });
  var exitSegs = feed ? feed.output : null;
  var outSegN = exitSegs ? exitSegs.length : numLines;
  /* balanced output segments split a remainder line
     between segments: collecting the parts takes a
     merger per part past each segment's first, and the
     split line itself takes a splitter per segment past
     its first (see segParts) */
  var outParts = exitSegs ? segParts(exitSegs) : numLines;
  if (exitSegs && exitSegs.some(function (sg) { return sg.parts; })) {
    totals.balanced = (totals.balanced || 0) + 1;
  }
  if (fluidOut) {
    totals.junction += n + (outParts - outSegN)
      + (outParts - numLines);
  } else {
    totals.merge += (n - numLines) + (outParts - outSegN);
    totals.split += outParts - numLines;
  }
  /* a byproduct collects along each line and leaves in
     balanced segments like the main output (see
     byproductSegments), so its devices count the same way */
  lcInfo.bys.forEach(function (b) {
    var bSegs = byproductSegments(row, b.id);
    var bParts = segParts(bSegs);
    if (b.fluid) {
      totals.junction += n + (bParts - bSegs.length)
        + (bParts - numLines);
    } else {
      totals.merge += (n - numLines) + (bParts - bSegs.length);
      totals.split += bParts - numLines;
    }
  });
  /* one machine faster than the belt / pipe at its clock:
     no line split can fix its own in / out / byproduct
     run, so the plate heads itself with an 上限超過 tag
     and those runs draw framed in red */
  var plateOver = overCap(perOut, fluidOut)
    || inputs.some(function (inp) { return overCap(inp.per, inp.fluid); })
    || lcInfo.bys.some(function (b) { return overCap(b.per, b.fluid); });
  if (plateOver) totals.over = (totals.over || 0) + 1;
  var fnd = stageFoundations(row.machine, n);
  totals.found += fnd.count;
  totals.machines += n;

  var colsNeeded = 1;
  lineCounts.forEach(function (lc) {
    colsNeeded = Math.max(colsNeeded, lc === 1 ? inputs.length : Math.min(6, lc));
  });
  /* a stage split into single-machine lines only stands
     its machines in one row of plug-in units (see .plug-row)
     as long as the row stays within the widest manifold
     plate's width; past that the lines stack as before.
     The split itself is unchanged — each unit is still its
     own line, fed and drained separately — only the
     arrangement stops reading as a different kind of stage
     from a manifold plate whose machines stand in a row.
     A unit is the tile's width plus its margins (148px
     for the standard 132px tile, one 116px column per
     input past that), so the machines stand at the same
     pitch as a manifold plate's — the input headings are
     one shared band over the row (every unit's heading
     names the same item at the same per-machine rate),
     not a label repeated over each unit forcing the
     units apart. Which stages stand in a row is judged
     at the old, wider unit width, so narrowing the pitch
     never pulls a stage that stacked before into a row */
  var plugUnitW = Math.max(148, inputs.length * 116);
  var plugRow = numLines > 1
    && lineCounts.every(function (lc) { return lc === 1; })
    && numLines * Math.max(232, inputs.length * 116) <= 696;
  /* units side by side have no trunk running through them: their
     shared line is dealt out by a feed run along the horizontal */
  if (plugRow) { serialIn = {}; serialOut = false; }
  /* a flow nothing taps leaves the plan from this plate's
     footer tag (the target's output in orange, an untapped
     leftover in the surplus green), and the belt must
     collect INTO that tag instead of tailing out of a
     plate edge beside it. A one-row plate — a plug row, a
     lone plug-in machine, one manifold group — collects
     toward the plate centre and drops into the centred
     tag; a stacked plate collects along its edge channel
     (the feed-run construction, terminated at the tag)
     because a centre drop would cross the lines below.
     The plug row's collection merges its units into one
     belt, so its mergers count here like a manifold's */
  var outTerm = feed && !feed.output
    ? (row.isTarget ? "final" : "surplus") : null;
  /* a plug row whose total exceeds the cap collects per
     feed segment along the edge channels like a stacked
     plate, each segment dropping into the tag on its own
     line; only a one-segment row collects to the centre,
     so no collection bar ever carries the total */
  var termSegCount = outTerm
    ? balancedBins(lcInfo.lineOut, fluidOut).length : 0;
  var termCenter = !!outTerm
    && ((plugRow && termSegCount === 1)
      || (numLines === 1 && lineCounts[0] <= 6));
  if (outTerm && plugRow && termCenter) {
    if (fluidOut) totals.junction += numLines - 1;
    else totals.merge += numLines - 1;
  }
  var width = plugRow ? numLines * plugUnitW + 18
    : Math.max(LAY.plateW, colsNeeded * 116 + 16);
  /* the group's own box inside the plate: stage border +
     plate padding, plus the split-line frame (1px border +
     6px padding) on each side when lines are split — the
     exact box the ports and plug columns are computed from.
     A plug row has no line frames, so no frame inset */
  var groupX = 1 + LAY.padX + (numLines > 1 && !plugRow ? 7 : 0);
  var groupW = width - 2 - LAY.padX * 2
    - (numLines > 1 && !plugRow ? 14 : 0);

  /* the row groups and their place in each flow's serial
     trunk. A one-machine line stands as a manifold row
     (not a plug-in unit) when a trunk crosses it — a
     pool line whose output splits across the parallel
     lines, or any line of a plate-wide serial trunk —
     so the trunk bar taps it in order like every other
     machine. Trunk assignment is per flow: one trunk
     across all groups for a serial flow, one per line
     otherwise; each group records the rate tapped /
     collected before and after it and whether it heads
     the trunk (the one heading, with the trunk total) */
  var maniConvert = !plugRow && numLines > 1
    && (lcInfo.pool || serialOut
      || inputs.some(function (inp) { return serialIn[inp.id]; }));
  if (plugRow || lineCounts.some(function (c) {
    return c === 1 && !maniConvert;
  })) totals.plug = (totals.plug || 0) + 1;
  var specs = [], trunks = [];
  if (!plugRow) {
    var specStart = 0;
    lineCounts.forEach(function (lineCount, li) {
      var start;
      for (start = specStart; start < specStart + lineCount;) {
        var g = lineCount === 1 ? 1
          : Math.min(6, specStart + lineCount - start);
        specs.push({
          type: lineCount === 1 && !maniConvert ? "plug" : "mani",
          li: li, start: start, g: g, cols: colsNeeded,
          lineStart: specStart, lineCount: lineCount,
          firstInLine: start === specStart,
          lastInLine: start + g >= specStart + lineCount,
          inInfos: [], inTrunk: [], inHead: [], inBarDy: []
        });
        start += g;
      }
      specStart += lineCount;
    });
    var assignTrunks = function (kind, item, slot, fluid, serial, rates) {
      var byKey = {}, order = [];
      specs.forEach(function (grp) {
        if (grp.type !== "mani") return;
        var key = serial ? "all" : "line" + grp.li;
        if (!byKey[key]) { byKey[key] = []; order.push(key); }
        byKey[key].push(grp);
      });
      order.forEach(function (key) {
        var gs = byKey[key], total = 0;
        gs.forEach(function (grp) {
          grp._trunkRate = sumRates(rates, grp.start, grp.start + grp.g);
          total += grp._trunkRate;
        });
        var before = 0;
        gs.forEach(function (grp, gi) {
          var tr = { before: before,
            after: total - before - grp._trunkRate,
            groupIdx: gi, groups: gs.length,
            heading: gi === 0, headRate: total,
            startConn: null, endConn: null };
          if (kind === "in") grp.inTrunk[slot] = tr;
          else grp.outTrunk = tr;
          before += grp._trunkRate;
        });
        trunks.push({ kind: kind, item: item, slot: slot,
          fluid: fluid, groups: gs, rates: rates });
      });
    };
    inputs.forEach(function (inp, slotIdx) {
      assignTrunks("in", inp.id, slotIdx, inp.fluid,
        serialIn[inp.id], inp.rates);
    });
    assignTrunks("out", iid, 0, fluidOut, serialOut,
      lcInfo.outRates);
  }

  /* band stack: group descriptors with their top offsets,
     label-band heights and port anchors */
  var groups = [], ports = [], plugBars = [];
  var inPorts = [], outPorts = [];
  var y = LAY.header + LAY.padY, lineStart = 0;
  /* plug-row geometry: tile tops align across the units.
     The last line's unit sits nearest the gutter in either
     orientation (dxR/dxL mirror the unit order). The
     input headings stand once, in one band at the plate's
     top — the same 54px label band (24px one-row for a
     single input) a lone plug-in line heads itself with,
     naming the per-machine rate every unit shares —
     and below it each (line, input) connector takes its
     own level at one 20px pitch, the farthest line's
     levels highest and, within a line, the farthest input
     highest (the multi-input nesting rule, one level up,
     applied to lines and inputs alike). A far unit's
     connector therefore passes below every heading and
     above every nearer bar, clearing both by the pitch's
     margin, instead of stepping a whole input stack above
     the nearer unit and wrapping around it. The output
     is one item, so its lines do not nest per line:
     lines that collect into one feed segment share one
     level below the tiles, and the farthest machine's
     run extends straight toward the exit corner at that
     level with the nearer drops merging into it, instead
     of dropping a step below the nearer line and rising
     back up at the corner. Only separate feed segments
     step, one pitch each, the nearest segment highest,
     so a farther segment's run passes under the nearer
     bars without joining them. A single-input row
     distributes by the same rule — one level per feed
     segment, farthest segment highest — because one
     item's distribution needs no nesting either; several
     inputs keep the per-(line, input) steps, since
     collapsing them onto shared levels would force one
     input's run through another input's bars. The feed
     partition is the one the bus model reads (an output
     nothing taps falls back to the same cap bundling),
     so the levels and the external lines always agree */
  var plugPitch = 20;
  var plugBodyH = 0, plugInH = 0, plugHeadH = 0;
  if (plugRow) {
    /* a terminal plug row collects per feed segment, one
       level per segment like a tapped row: a one-segment
       row shares the centre collection level, a wider
       total steps its segments toward the edge channels
       instead of merging into one over-cap bar */
    var outSegsLvl = outTerm
      ? balancedBins(lcInfo.lineOut, fluidOut)
      : (feed && feed.output)
        || balancedBins(lcInfo.lineOut, fluidOut);
    var outSegOf = [];
    outSegsLvl.forEach(function (seg, si) {
      /* a split machine's drop ends at the deepest
         segment it feeds (the first in segment order);
         its other segments branch off the drop at their
         own levels on the way down (see addFeedBar) */
      seg.lines.forEach(function (li) {
        if (outSegOf[li] == null) outSegOf[li] = si;
      });
    });
    var inSegOf = null, inSegCount = 0;
    if (inputs.length === 1) {
      var inSegsLvl = (feed && feed.inputs[inputs[0].id])
        || feedBins(inputs[0].lineRates, inputs[0].fluid);
      inSegCount = inSegsLvl.length;
      inSegOf = [];
      inSegsLvl.forEach(function (seg, si) {
        seg.lines.forEach(function (li) { inSegOf[li] = si; });
      });
    }
    var headH = !inputs.length ? 0 : inputs.length === 1 ? 24 : 54;
    plugHeadH = headH;
    var levels = inputs.length === 1 ? inSegCount
      : numLines * inputs.length;
    plugInH = !inputs.length ? 0 : headH + levels * plugPitch + 4;
    var tileTopY = y + plugInH;
    plugBodyH = plugInH + LAY.machine + LAY.plugOut
      + (outSegsLvl.length - 1) * plugPitch;
    lineCounts.forEach(function (_, li) {
      var extraOut = (outSegsLvl.length - 1 - outSegOf[li]) * plugPitch;
      var grp = { type: "plug", li: li, start: li, g: 1,
        lineStart: li, lineCount: 1, top: y, h: plugBodyH,
        inBarHs: [], extraOut: extraOut };
      groups.push(grp);
      inputs.forEach(function (inp, ii) {
        var vcR = ii, vcL = inputs.length - 1 - ii;
        var colR = inputs.length === 1 ? plugUnitW / 2
          : (vcR + 0.5) * plugUnitW / inputs.length;
        var colL = inputs.length === 1 ? plugUnitW / 2
          : (vcL + 0.5) * plugUnitW / inputs.length;
        var dxR = groupX + (numLines - 1 - li) * plugUnitW + colR;
        var dxL = groupX + li * plugUnitW + colL;
        var level = inputs.length === 1 ? inSegOf[li]
          : li * inputs.length + (inputs.length - 1 - ii);
        var dy = y + headH + plugPitch / 2 + level * plugPitch;
        var barTop = dy - connHalfH(inp.per, inp.fluid);
        grp.inBarHs[ii] = tileTopY - barTop;
        var inPort = { anchor: "in:" + anchorKey + ":" + li + ":" + inp.id,
          item: inp.id, kind: "tap", plug: true,
          dy: dy, dxR: dxR, dxL: dxL };
        ports.push(inPort);
        (inPorts[li] = inPorts[li] || {})[inp.id] = inPort;
        plugBars.push({ dxR: dxR, dxL: dxL,
          dy0: barTop, dy1: tileTopY });
      });
      var outPort = { anchor: "out:" + anchorKey + ":" + li,
        item: iid, kind: "merge", plug: true,
        dy: tileTopY + LAY.machine + 26 + extraOut
          - connHalfH(perOut, fluidOut),
        dxR: groupX + (numLines - li - 0.5) * plugUnitW,
        dxL: groupX + (li + 0.5) * plugUnitW };
      ports.push(outPort);
      outPorts[li] = outPort;
      plugBars.push({ out: true, dxR: outPort.dxR, dxL: outPort.dxL,
        dy0: tileTopY + LAY.machine,
        dy1: tileTopY + LAY.machine + 26 + extraOut });
    });
    y += plugBodyH;
  } else {
  specs.forEach(function (grp) {
    if (grp.firstInLine) {
      if (grp.li > 0) y += 10;
      /* the split-line frame's top edge: 1px border + 8px
         padding, exactly as rendered — a port computed 1px
         off its bar is a corner that does not meet */
      if (numLines > 1) y += 9;
    } else {
      y += 8;
    }
    grp.top = y;
    if (grp.type === "plug") {
      grp.h = plugInputsH(inputs) + LAY.machine + LAY.plugOut;
      inputs.forEach(function (inp, ii) {
        var vcR = ii, vcL = inputs.length - 1 - ii;
        var dxR = inputs.length === 1 ? groupX + groupW / 2
          : groupX + (vcR + 0.5) * groupW / inputs.length;
        var dxL = inputs.length === 1 ? groupX + groupW / 2
          : groupX + (vcL + 0.5) * groupW / inputs.length;
        var inPort = { anchor: "in:" + anchorKey + ":" + grp.li + ":" + inp.id, item: inp.id,
          kind: "tap", plug: true, dy: y + plugTapDy(inputs, ii, inp), dxR: dxR, dxL: dxL };
        ports.push(inPort);
        (inPorts[grp.li] = inPorts[grp.li] || {})[inp.id] = inPort;
        plugBars.push({ dxR: dxR, dxL: dxL,
          dy0: y + plugBarTopDy(inputs, ii, inp), dy1: y + plugInputsH(inputs) });
      });
      /* the output connector is centred on the plug bar's
         bottom cell: the bar's bottom edge is the connector's
         bottom edge, one shared corner */
      var outPort = { anchor: "out:" + anchorKey + ":" + grp.li, item: iid, kind: "merge",
        plug: true,
        dy: y + plugInputsH(inputs) + LAY.machine + 26 - connHalfH(perOut, fluidOut),
        dxR: groupX + groupW / 2, dxL: groupX + groupW / 2 };
      ports.push(outPort);
      outPorts[grp.li] = outPort;
      plugBars.push({ dxR: groupX + groupW / 2, dxL: groupX + groupW / 2,
        dy0: y + plugInputsH(inputs) + LAY.machine,
        dy1: y + plugInputsH(inputs) + LAY.machine + 26 });
      y += grp.h;
    } else {
      var gy = 0;
      inputs.forEach(function (inp, slotIdx) {
        var trunk = grp.inTrunk[slotIdx];
        var headH = trunk.heading ? LAY.inLabel : 0;
        grp.inHead[slotIdx] = trunk.heading;
        var m = inputSegs(inp, grp, slotIdx, inputs.length, 1,
          groupW, 0, 0, 0);
        var info = segLabelInfo(m.segs, groupW);
        grp.inInfos.push(info);
        grp.inBarDy[slotIdx] = y + gy + headH + info.h
          + LAY.labelGap + 4;
        if (grp.firstInLine) {
          var maniInPort = { anchor: "in:" + anchorKey + ":" + grp.li + ":" + inp.id, item: inp.id,
            kind: "tap", dy: grp.inBarDy[slotIdx],
            dxR: groupX, dxL: groupX + groupW };
          ports.push(maniInPort);
          (inPorts[grp.li] = inPorts[grp.li] || {})[inp.id] = maniInPort;
        }
        gy += headH + info.h + LAY.labelGap + LAY.track;
      });
      grp.machineTop = gy;
      gy += LAY.machine;
      grp.outBarDy = y + gy + 16;
      grp.outInfo = segLabelInfo(termCenter
        ? terminalOutputSegs(lcInfo.outRates, fluidOut, grp.g, grp.start)
        : outputSegs(lcInfo.outRates, fluidOut, grp, 1, groupW, 0, 0, 0), groupW);
      if (grp.lastInLine) {
        var maniOutPort = { anchor: "out:" + anchorKey + ":" + grp.li, item: iid, kind: "merge",
          dy: grp.outBarDy, dxR: groupX, dxL: groupX + groupW };
        ports.push(maniOutPort);
        outPorts[grp.li] = maniOutPort;
      }
      gy += LAY.track + LAY.labelGap + grp.outInfo.h;
      grp.h = gy;
      y += gy;
    }
    groups.push(grp);
    if (grp.lastInLine && numLines > 1) y += 9;
  });
  }
  /* the serial trunks' turns between row groups: one
     vertical connector at the turn edge per boundary,
     carrying the trunk's remainder (input) or collected
     total (output). Overlapping turns take separate
     channels 14px apart outward from the group edge —
     channel 0 is the edge itself — and the strip past
     the edge is reserved on both plate sides below,
     since the turn side follows the placement */
  var snakeBars = [];
  trunks.forEach(function (tr) {
    for (var gi = 0; gi + 1 < tr.groups.length; gi++) {
      var ga = tr.groups[gi], gb = tr.groups[gi + 1];
      var conn = { kind: tr.kind, item: tr.item, fluid: tr.fluid,
        rate: tr.kind === "in"
          ? ga.inTrunk[tr.slot].after
          : ga.outTrunk.before
            + sumRates(tr.rates, ga.start, ga.start + ga.g),
        y0: tr.kind === "in" ? ga.inBarDy[tr.slot] : ga.outBarDy,
        y1: tr.kind === "in" ? gb.inBarDy[tr.slot] : gb.outBarDy,
        signFactor: tr.kind === "in"
          ? (gi % 2 ? -1 : 1)
          : ((tr.groups.length - 1 - gi) % 2 ? -1 : 1),
        channel: 0 };
      if (tr.kind === "in") {
        ga.inTrunk[tr.slot].endConn = conn;
        gb.inTrunk[tr.slot].startConn = conn;
      } else {
        ga.outTrunk.endConn = conn;
        gb.outTrunk.startConn = conn;
      }
      snakeBars.push(conn);
    }
  });
  var snakeEnds = [];
  snakeBars.slice().sort(function (a, b) {
    return a.y0 - b.y0 || a.y1 - b.y1;
  }).forEach(function (conn) {
    var ch = 0;
    while (ch < snakeEnds.length
        && snakeEnds[ch] > conn.y0 + 1e-9) ch++;
    conn.channel = ch;
    snakeEnds[ch] = conn.y1;
  });
  var snakeStrip = snakeEnds.length
    ? 14 * (snakeEnds.length - 1) : 0;
  y += LAY.padY;
  var byKeys = rBy ? Object.keys(rBy) : [];
  var footerTop = y;
  /* the footer row names only the item and its rate; the
     belt / pipe Mk is read off the line's colour and digit
     pattern (and the legend), never repeated as text. The
     one sub-row left is a centre-collected terminal total
     past one line's cap: its 上限超過 warning (see
     .foot-sub), counted in the footer height and the
     byproduct ports. A byproduct leaves in cap-sized
     segments, one footer row and one port per segment, so
     no row's sample carries its total */
  var exitSub = !!(outTerm && termCenter
    && overCap(row.produced, fluidOut));
  var bySegs = {};
  byKeys.forEach(function (k) {
    bySegs[k] = byproductSegments(row, k);
  });
  var footRowsH = LAY.footRow + (exitSub ? 16 : 0);
  byKeys.forEach(function (k) {
    bySegs[k].forEach(function (seg, si) {
      ports.push({ anchor: "by:" + anchorKey + ":" + k + "#" + si,
        item: k, kind: "merge", by: true,
        /* the byproduct row's sample centre: the footer's
           top border and padding, past the exit row and
           any rows above this one, half this row */
        dy: footerTop + 1 + LAY.footPad / 2 + footRowsH + LAY.footRow / 2,
        dxR: 13, dxL: width - 13 });
      footRowsH += LAY.footRow;
    });
  });
  /* +1 +1: the footer's top border and the stage's bottom
     border (the header band carries the top one) */
  var height = y + 1 + LAY.footPad + footRowsH + 1;

  /* plate-edge feed runs: a feed segment spanning several
     lines arrives (input) or leaves (output) as ONE
     external line at the segment's first / last line
     port and distributes / collects along a vertical run
     in a reserved strip at the plate's gutter edge,
     branching into each line's trunk entry / exit port
     at that port's height — the line's own serial trunk
     carries the flow from there row by row, so no branch
     ever splits a line by row — or, when the segment's
     branches share one height (a plug row), along the
     horizontal run itself, straight to the corner in
     the strip. A plate-wide serial trunk needs no feed
     run at all: its one external line meets the trunk's
     entry / exit port directly. The strip is reserved
     on both edges (the plate's side is chosen at
     placement) and the plate widens by twice it, so the
     machine box keeps its width; overlapping runs take
     separate channels 14px apart, disjoint ones share.
     Branch markers are the real devices: a split where
     the run branches off and continues, a merger where
     a line joins and the run continues or exits, no
     marker at the plain bend that ends the run. The
     external connector ends at the run
     (entryPort.barDxR / barDxL), so the stub from run
     to port carries that line's own rate — or, for a
     balanced segment, the part of the line this segment
     takes; a line split between segments (the pool
     line) takes a splitter marker at every branch
     junction but the run's end (see below) */
  var feedBars = [];
  function addFeedBar(kind, item, fluid, seg, rates, portList, term, force) {
    var branches = (seg.parts || seg.lines.map(function (li) {
      return { line: li, rate: rates[li] };
    })).map(function (part) {
      var port = portList[part.line];
      return { dy: port.dy, dxR: port.dxR, dxL: port.dxL,
        line: part.line,
        plug: !!port.plug, rate: part.rate, marker: null,
        partial: kind === "out"
          && part.rate < rates[part.line] - 1e-9 };
    });
    /* a terminal segment takes a channel even when it is
       a single line, so separate terminal belts (split by
       the belt cap) drop into the tag side by side instead
       of merging into one over-cap vertical; a segment
       with one branch needs no run at all — its bar meets
       the connector at the plate edge directly */
    if (branches.length < 2 && !force) return;
    /* a plug row's output segment runs at ONE level — its
       anchor line's port height, where the external
       connector leaves — and every branch meets it there:
       a split machine's other part branches off its own
       drop bar at this segment's level, instead of riding
       the drop to the deepest level and rising back up
       the plate-edge channel. The drop bar already spans
       every level its line feeds (extraOut reaches the
       deepest), so each branch lands on the bar */
    if (kind === "out" && plugRow) {
      var lvlDy = portList[seg.lines[seg.lines.length - 1]].dy;
      branches.forEach(function (br) { br.dy = lvlDy; });
    }
    /* branch heights need not rise with the line index, so
       the run's segments and markers are read off the
       heights: the flow order runs from the entry branch
       (input: the first line; output: the far end from the
       last line's exit) to the far end, and a segment's
       signed flow is downward positive, as on a spine.
       Branches at ONE height (a plug row's segment: its
       lines share a level) collect / distribute along the
       horizontal itself instead of a vertical run — the
       farthest line's run extends straight toward the
       plate-edge corner and each nearer drop merges into
       it (or splits off it) at its own bar, so the
       markers sit at those bars and there is no vertical
       segment at all. Branch order is line order, farthest
       unit first, in either orientation */
    var byDy = branches.slice().sort(function (a, b) {
      return a.dy - b.dy;
    });
    var entry = kind === "in" ? branches[0]
      : branches[branches.length - 1];
    var entryAtTop = Math.abs(entry.dy - byDy[0].dy) <= 1e-9;
    var flat = Math.abs(byDy[byDy.length - 1].dy - byDy[0].dy) <= 1e-9;
    /* a plug row's multi-input distribution: the units stand
       in one row under the level stack, so a branch can drop
       straight from the entry level into its own plug bar —
       the entry horizontal itself is the manifold, a splitter
       at each nearer unit's port x, one straight drop per
       branch, no edge channel and no down-right-down jog to
       reach a port the horizontal already passes over. The
       geometry is read off the branch coordinates, never
       assumed: every branch is a plug port below the entry
       level, and the entry port is the farthest from either
       plate edge, so each drop x lies between the entry edge
       and the entry port in both orientations. A stacked
       plate fails that test by construction (its branches
       share one x over the tiles below, and a straight drop
       would cross them), so it keeps the edge channel, as
       does a manifold branch whose port is the bar's end */
    var dropTree = kind === "in" && plugRow && !flat && entryAtTop
      && branches.length > 1
      && branches.every(function (br) {
        return br.plug && (br === entry
          ? Math.abs(br.dy - entry.dy) <= 1e-9
          : br.dy > entry.dy + 1e-9
            && br.dxR < entry.dxR - 1e-9
            && br.dxL > entry.dxL + 1e-9);
      });
    if (dropTree) {
      /* one splitter per drop, on the entry horizontal at
         the drop's own x; the entry branch turns down into
         its plug bar at the horizontal's end, a plain bend */
      branches.forEach(function (br) {
        /* flow runs along the entry horizontal toward
           the entry port: the tip points that way
           (dxR orientation; the renderer flips it with
           the plate side) */
        br.marker = br === entry ? null
          : entry.dxR > br.dxR ? "split-r" : "split-l";
        br.markerFlip = true;
        br.markerAtPort = br !== entry;
        br.markerDy = entry.dy;
      });
    } else if (flat) {
      /* markers read in line order — farthest unit first —
         not parts order: an end-split segment lists its
         pool part first already, but the marker belongs
         where each nearer drop joins the run, whichever
         order the parts were built in */
      branches.slice().sort(function (a, b) {
        return a.line - b.line;
      }).forEach(function (br, idx) {
        /* flat input: flow runs along the horizontal
           toward the farthest line (line 0); the tip
           points that way in dxR orientation */
        br.marker = idx === 0 ? null
          : kind === "in"
            ? (branches[0].dxR > br.dxR ? "split-r" : "split-l")
            : "merge-exit";
        br.markerFlip = kind === "in";
        br.markerAtPort = idx > 0;
      });
    } else if (kind === "in") {
      var order = entryAtTop ? byDy : byDy.slice().reverse();
      order.forEach(function (br, idx) {
        /* the run distributes away from the entry end:
           tip along that travel, back toward the IN */
        br.marker = idx < order.length - 1
          ? (entryAtTop ? "split-v" : "split-v-up") : null;
      });
    } else {
      var order2 = entryAtTop ? byDy : byDy.slice().reverse();
      var flowOrder = order2.slice().reverse();
      flowOrder.forEach(function (br, idx) {
        br.marker = idx === 0 ? null
          : idx < flowOrder.length - 1
            ? (entryAtTop ? "merge-v-up" : "merge-v")
            : "merge-exit";
      });
    }
    var segs = [], cum = 0, bi;
    for (bi = 0; !flat && !dropTree && bi < byDy.length - 1; bi++) {
      cum += byDy[bi].rate;
      var flow;
      if (kind === "in" && !entryAtTop) {
        /* input entering at the bottom distributes upward:
           the segment above a branch carries what the
           branches above it still need */
        var above = 0, ai;
        for (ai = bi + 1; ai < byDy.length; ai++) above += byDy[ai].rate;
        flow = -above;
      } else if (kind === "in") {
        flow = seg.rate - cum;
      } else {
        flow = entryAtTop ? -(seg.rate - cum) : cum;
      }
      segs.push({ y0: byDy[bi].dy, y1: byDy[bi + 1].dy, flow: flow });
    }
    feedBars.push({ kind: kind, item: item, fluid: fluid,
      entryPlug: !!entry.plug, term: !!term, rate: seg.rate,
      dropTree: dropTree,
      entryDy: entry.dy,
      branches: branches, segs: segs,
      /* a terminal run continues past its last branch down
         to the footer tag, so its channel is occupied all
         the way to the footer */
      y0: byDy[0].dy,
      y1: term ? footerTop : byDy[byDy.length - 1].dy,
      entryPort: kind === "in" ? portList[seg.lines[0]]
        : portList[seg.lines[seg.lines.length - 1]] });
  }
  inputs.forEach(function (inp) {
    var segs = feed && feed.inputs[inp.id];
    if (!segs || serialIn[inp.id]) return;
    var rates = inp.lineRates;
    var portList = lineCounts.map(function (_, li) { return inPorts[li][inp.id]; });
    segs.forEach(function (seg) {
      addFeedBar("in", inp.id, inp.fluid, seg, rates, portList,
        false, false);
    });
  });
  if (exitSegs && !serialOut) {
    var outRates = lcInfo.lineOut;
    exitSegs.forEach(function (seg) {
      addFeedBar("out", iid, fluidOut, seg, outRates, outPorts,
        false, false);
    });
  }
  /* a terminal plate that does not collect to the centre
     collects along the same edge channels a tapped plate
     would leave by — the same balanced segments of its
     lines — except each channel turns down at the footer
     and drops into the output tag instead of leaving the
     plate. Its devices count like a tapped plate's */
  var termSegs = null;
  if (outTerm && !termCenter) {
    termSegs = balancedBins(lcInfo.lineOut, fluidOut);
    var termParts = segParts(termSegs);
    if (termSegs.some(function (sg) { return sg.parts; })) {
      totals.balanced = (totals.balanced || 0) + 1;
    }
    if (fluidOut) {
      totals.junction += (termParts - termSegs.length)
        + (termParts - numLines);
    } else {
      totals.merge += termParts - termSegs.length;
      totals.split += termParts - numLines;
    }
    /* a plate-wide serial trunk drops into the tag
       straight from its exit port (see the render's
       termHtml fallback), no edge channel */
    if (!serialOut) termSegs.forEach(function (seg) {
      addFeedBar("out", iid, fluidOut, seg, lcInfo.lineOut,
        outPorts, true, termSegs.length > 1);
    });
  }
  var channelEnds = [];
  feedBars.slice().sort(function (a, b) {
    return a.y0 - b.y0 || a.y1 - b.y1;
  }).forEach(function (bar) {
    var ch = 0;
    while (ch < channelEnds.length && channelEnds[ch] >= bar.y0) ch++;
    bar.channel = ch;
    channelEnds[ch] = bar.y1;
  });
  /* a line split between segments (the pool line) takes
     one splitter marker per segment past its first, at
     the junction where that segment's part leaves the
     line's stub / drop: every branch but the run's end
     — the farthest channel from the port on a stacked
     plate, the deepest level on a plug row's drop,
     where the last part turns plainly into its segment.
     Where a branch also merges (a plug row's flat run),
     the merger marker steps toward the channel so the
     two devices read in flow order: split first, then
     merge */
  var partialByLine = {};
  feedBars.forEach(function (bar) {
    if (bar.kind !== "out") return;
    bar.branches.forEach(function (br) {
      if (!br.partial) return;
      (partialByLine[br.line] = partialByLine[br.line] || [])
        .push({ bar: bar, br: br });
    });
  });
  Object.keys(partialByLine).forEach(function (li) {
    var list = partialByLine[li], end = list[0];
    list.forEach(function (e) {
      if (e.br.plug ? e.br.dy > end.br.dy
          : e.bar.channel < end.bar.channel) end = e;
    });
    list.forEach(function (e) {
      if (e === end) return;
      e.br.splitMark = true;
      if (e.br.marker && e.br.markerAtPort) e.br.markerOff = 12;
    });
  });
  var strip = (feedBars.length ? 14 * channelEnds.length : 0)
    + snakeStrip;
  if (strip) {
    width += 2 * strip;
    groupX += strip;
    ports.forEach(function (p) {
      if (!p.by) p.dxR += strip;
      p.dxL += p.by ? 2 * strip : strip;
    });
    plugBars.forEach(function (pb) { pb.dxR += strip; pb.dxL += strip; });
    feedBars.forEach(function (bar) {
      bar.branches.forEach(function (br) { br.dxR += strip; br.dxL += strip; });
      if (bar.dropTree) {
        /* no edge channel: the external connector runs at
           the entry level straight to the nearest drop's x
           (the branch nearest the entry edge in each
           orientation), where the first splitter stands;
           the entry horizontal carries the rest of the way
           in pieces between the drops */
        bar.dxR = Math.min.apply(null, bar.branches.map(function (br) { return br.dxR; }));
        bar.dxL = Math.max.apply(null, bar.branches.map(function (br) { return br.dxL; }));
      } else {
        bar.dxR = 11 + bar.channel * 14;
        bar.dxL = width - (11 + bar.channel * 14);
      }
      bar.entryPort.barDxR = bar.dxR;
      bar.entryPort.barDxL = bar.dxL;
    });
  }
  snakeBars.forEach(function (conn) {
    conn.dxLeft = groupX - 14 * conn.channel;
    conn.dxRight = groupX + groupW + 14 * conn.channel;
  });

  return {
    kind: "stage", step: stepNo, depth: row.depth || 0, width: width,
    height: height, ports: ports, plugBars: plugBars, feedBars: feedBars,
    snakeBars: snakeBars,
    render: function (orient, left, top) {
      /* entry sides: +1 enters / leaves at the left edge,
         -1 at the right. A manifold input enters from its
         own lane's side and the output leaves toward its
         lane's side, so a middle-column plate flows
         through (in at the left, out at the right) instead
         of U-turning back to one gutter; plug-in inputs
         share the one entry side their nesting rule needs.
         In the one/two-column layout every side is the
         plate's single gutter side, as before */
      var inSide = orient.inSide, outSide = orient.outSide;
      function itemDir(id) {
        return (orient.itemSide && orient.itemSide[id]) || inSide;
      }
      var html = '<div class="stage" id="stage-step-' + ((opts && opts.plateId) || stepNo) + '" style="left:' + left
        + 'px;top:' + top + 'px;width:' + width + 'px;height:' + height + 'px">';
      html += '<div class="stage-head"><span class="step">STEP ' + stepNo + '</span>' + iconImg(iid, it.ja)
        + '<span class="st-name">' + esc(it.ja) + '</span>'
        + (row.altId && ALT_BY_ID[row.altId] ? '<span class="alt-tag">' + esc(ALT_BY_ID[row.altId].ja) + '</span>' : '')
        + (row.groupInfo ? '<span class="src-tag">専用ライン → STEP ' + row.groupInfo.consumerStep + '</span>' : '')
        + (plateOver ? '<span class="over-tag">⚠ 上限超過</span>' : '')
        + '</div>';
      html += '<div class="plate"'
        + (strip ? ' style="padding-left:' + (LAY.padX + strip)
          + 'px;padding-right:' + (LAY.padX + strip) + 'px"' : '') + '>';
      /* the serial trunks' turns, under the bars and
         tiles they pass (see .snake-run): the turn side
         follows each trunk's first direction and the
         row parity stageModel recorded */
      snakeBars.forEach(function (conn) {
        var dir = conn.kind === "in"
          ? itemDir(conn.item) * conn.signFactor
          : (-outSide) * conn.signFactor;
        var x = dir > 0 ? conn.dxRight : conn.dxLeft;
        var b = beltFor(conn.rate, conn.fluid);
        html += '<span class="snake-run' + (conn.fluid ? " pipe" : "")
          + overClass(conn.rate, conn.fluid)
          + beltBgClass(b.mk, conn.fluid)
          + '" data-flow="d" style="left:' + (x - 1)
          + 'px;top:' + (conn.y0 - 5) + 'px;height:'
          + (conn.y1 - conn.y0 + 8) + 'px" aria-hidden="true">'
          + chevHtmlV(b.mk, conn.fluid,
              "background-position:50% " + (2 - (top + conn.y0 - 4)) + "px")
          + '</span>';
      });
      if (plugRow) {
        /* units in gutter-distance order: the last line's
           unit nearest the entry edge, the first line's
           farthest, matching the port dxR/dxL mirror.
           The tile numbers nevertheless read in visual
           order, left to right, like every other plate:
           the number is the reader's index into the row,
           while the clock badge and rate stay the unit's
           own (a mirrored row used to read 3, 2, 1) */
        var unitOrder = groups.slice();
        if (inSide > 0) unitOrder.reverse();
        html += plugRowHeadHtml(inputs, inSide, plugHeadH);
        html += '<div class="plug-row" style="grid-template-columns:repeat('
          + numLines + ',minmax(0,1fr));height:'
          + (plugBodyH - plugHeadH) + 'px">';
        unitOrder.forEach(function (grp, vi) {
          html += '<div class="plug-unit">';
          html += plugRowInputsHtml(inputs, inSide, grp.start,
            plugInH - plugHeadH, grp.inBarHs);
          html += '<div class="mbox' + tileClockClass(grp.start)
            + '" style="max-width:'
            + Math.min(plugUnitW - 8, Math.max(132, inputs.length * 116))
            + 'px">'
            + '<span class="mnum num">' + (vi + 1) + '</span>'
            + tileClockBadge(grp.start) + iconImg(iid, it.ja)
            + '<span class="mn">' + esc(mc.ja) + '</span><span class="mi">'
            + fmt(tileRate(grp.start)) + '/分</span></div>';
          /* the output's lines count from the edge it leaves by:
             where that is the far one, the row reads the other
             way round and so do the bars' lengths */
          html += plugOutputHtml(tileRate(grp.start), fluidOut,
            groups[inSide * outSide > 0 ? grp.li : numLines - 1 - grp.li].extraOut);
          html += '</div>';
        });
        html += '</div>';
      }
      var curLine = -1;
      (plugRow ? [] : groups).forEach(function (grp) {
        if (numLines > 1 && grp.li !== curLine) {
          if (curLine >= 0) html += '</div>';
          html += '<div class="dline">';
          curLine = grp.li;
        }
        if (grp.type === "plug") {
          html += '<div class="dgroup" style="grid-template-columns:minmax(0,1fr);height:' + grp.h + 'px;margin-bottom:0">';
          html += plugInputsHtml(inputs, inSide, grp.start);
          /* the machine tile widens with the input count so
             every plug bar lands on its top edge (the outer
             columns of a 2–4 input machine would otherwise
             drop beside the standard 132px box) */
          html += '<div class="mbox' + tileClockClass(grp.start) + '" style="max-width:'
            + Math.min(groupW - 8, Math.max(132, inputs.length * 116)) + 'px">'
            + '<span class="mnum num">' + (grp.start + 1) + '</span>'
            + tileClockBadge(grp.start) + iconImg(iid, it.ja)
            + '<span class="mn">' + esc(mc.ja) + '</span><span class="mi">' + fmt(tileRate(grp.start)) + '/分</span></div>';
          html += plugOutputHtml(tileRate(grp.start), fluidOut);
          html += '</div>';
          return;
        }
        /* the row stands on the plate's column grid
           (grp.cols columns at one pitch), its machines
           offset toward the entry edge, so a folded
           remainder row keeps the full row's pitch and
           sits under the entry-side machines instead of
           stretching across the plate */
        var colOffset = inSide > 0 ? 0 : grp.cols - grp.g;
        /* one slot sign for every input of this group:
           the first input's flow direction (see
           inputSegs) */
        var slotSign = inputs.length
          ? itemDir(inputs[0].id)
            * (grp.inTrunk[0].groupIdx % 2 ? -1 : 1)
          : 1;
        html += '<div class="dgroup" style="grid-template-columns:repeat(' + grp.cols
          + ',minmax(0,1fr));height:' + grp.h + 'px;margin-bottom:'
          + (grp.start + grp.g < grp.lineStart + grp.lineCount ? 8 : 0) + 'px">';
        /* through runs: an upper input's drops continue as ONE
           element from their own track down to the machines'
           top edge, behind the lower bars (their bridge shadow
           cuts the run) and behind the input-label chips */
        inputs.forEach(function (inp, slotIdx) {
          if (slotIdx === inputs.length - 1) return;
          var inDir = itemDir(inp.id)
            * (grp.inTrunk[slotIdx].groupIdx % 2 ? -1 : 1);
          var m = inputSegs(inp, grp, slotIdx, inputs.length,
            inDir, groupW, colOffset, 0, 0, slotSign);
          var bandTop = 0, s2;
          for (s2 = 0; s2 < slotIdx; s2++) {
            bandTop += (grp.inHead[s2] ? LAY.inLabel : 0)
              + grp.inInfos[s2].h + LAY.labelGap + LAY.track;
          }
          var runTop = bandTop
            + (grp.inHead[slotIdx] ? LAY.inLabel : 0)
            + grp.inInfos[slotIdx].h + LAY.labelGap + LAY.track;
          var dropMk = beltFor(inp.per, inp.fluid).mk;
          for (var j = 0; j < grp.g; j++) {
            html += '<span class="mani-thru' + (inp.fluid ? " pipe" : "") + overClass(inp.per, inp.fluid) + beltBgClass(dropMk, inp.fluid)
              + '" data-flow="d" style="left:' + m.dropPct(j) + '%;top:' + runTop
              + 'px;height:' + (grp.machineTop - runTop) + 'px" aria-hidden="true">'
              + chevHtmlV(dropMk, inp.fluid, "background-position:50% -10px") + '</span>';
          }
        });
        inputs.forEach(function (inp, slotIdx) {
          /* one heading per trunk, directly above its
             first row's manifold, naming the trunk's
             total — the plate total for a serial trunk,
             the line total for a parallel one — in the
             plug-in heading's one-row form. Later rows
             of the trunk carry no heading: the trunk
             itself, turning at the row end, is the
             continuation */
          if (grp.inHead[slotIdx]) {
            html += '<div class="in-label" style="grid-column:1/-1"><span class="in-chip">'
              + '<span class="plug-name">' + iconImg(inp.id, ITEMS[inp.id].ja)
              + '<span class="pname">' + esc(ITEMS[inp.id].ja) + '</span></span>'
              + '<span class="plug-rate num">'
              + fmt(grp.inTrunk[slotIdx].headRate)
              + ' <span class="pu">' + unit(inp.id) + '</span></span>'
              + '</span></div>';
          }
          var inDir = itemDir(inp.id)
            * (grp.inTrunk[slotIdx].groupIdx % 2 ? -1 : 1);
          html += inputManifoldHtml(inp, grp, slotIdx, inputs.length, inDir, groupW, left + groupX, colOffset, slotSign);
        });
        for (var i = 0; i < grp.g; i++) {
          html += '<div class="mbox' + tileClockClass(grp.start + i) + '" style="grid-column:'
            + (colOffset + i + 1) + '"><span class="mnum num">' + (grp.start + i + 1) + '</span>'
            + tileClockBadge(grp.start + i)
            + iconImg(iid, it.ja) + '<span class="mn">' + esc(mc.ja) + '</span>'
            + '<span class="mi">' + fmt(tileRate(grp.start + i)) + '/分</span></div>';
        }
        var outDir = (-outSide)
          * ((grp.outTrunk.groups - 1 - grp.outTrunk.groupIdx) % 2
            ? -1 : 1);
        html += outputManifoldHtml(lcInfo.outRates, perOut, fluidOut, grp, outDir, groupW, left + groupX, termCenter, colOffset);
        html += '</div>';
      });
      if (numLines > 1 && !plugRow) html += '</div>';
      html += '</div>'; /* plate */
      /* the exit as it leaves the plate: the sample is the
         heaviest output segment's, inside the label between
         出力 and ：, before the item name and the total
         rate — no Mk text (the sample's colour and digit
         carry it) */
      var outMaxRate = exitSegs
        ? Math.max.apply(null, exitSegs.map(function (sg) { return sg.rate; }))
        : Math.max.apply(null, lcInfo.lineOut.concat(0));
      /* a flow nothing taps leaves the plan from this
         footer, so its row carries the terminal tag
         instead of the plain 出力 text: the target's exit
         in orange, an untapped leftover or byproduct in
         the surplus green. A tapped output keeps the plain
         row — its terminal is the spine tail's tag, where
         the leftover actually leaves. The terminal row has
         no exit sample: the collected belt itself drops
         into the tag (termHtml below), so no belt tails
         out of the plate beside a disconnected tag */
      var tagTopY = footerTop + 1 + LAY.footPad / 2 + 0.5;
      var termHtml = "";
      if (outTerm && termCenter) {
        var grp0 = groups[0];
        var dropTopY = plugRow
          ? grp0.top + plugInH + LAY.machine + LAY.plugOut
          : grp0.type === "plug"
            ? grp0.top + plugInputsH(inputs) + LAY.machine + LAY.plugOut
            : grp0.top + grp0.machineTop + LAY.machine + LAY.track;
        if (plugRow) {
          /* the collection bar under the units: each
             segment carries what the units on its outer
             side have collected, flowing toward the centre
             drop; the outermost drops are plain bends,
             inner drops merge, the centre merges both
             sides down into the tag */
          var centers = unitOrder.map(function (grp, i) {
            return { x: groupX + (i + 0.5) * plugUnitW,
              rate: tileRate(grp.start) };
          });
          var centerX = width / 2, segs2 = [];
          centers.forEach(function (c, i) {
            if (i + 1 >= centers.length) return;
            var d = centers[i + 1], leftRate = 0, rightRate = 0, q;
            for (q = 0; q <= i; q++) leftRate += centers[q].rate;
            for (q = i + 1; q < centers.length; q++) rightRate += centers[q].rate;
            if (d.x <= centerX) {
              segs2.push({ x0: c.x, x1: d.x, rate: leftRate, dir: "r" });
            } else if (c.x >= centerX) {
              segs2.push({ x0: c.x, x1: d.x, rate: rightRate, dir: "l" });
            } else {
              segs2.push({ x0: c.x, x1: centerX, rate: leftRate, dir: "r" });
              segs2.push({ x0: centerX, x1: d.x, rate: rightRate, dir: "l" });
            }
          });
          segs2.forEach(function (sg, i) {
            var bb = beltFor(sg.rate, fluidOut);
            var overL = i === 0 ? 4 : 0;
            var overR = i === segs2.length - 1 ? 4 : 0;
            var phase = "background-position:"
              + (2 - (left + sg.x0 - overL)) + "px 50%";
            termHtml += '<span class="term-bar' + (fluidOut ? " pipe" : "")
              + overClass(sg.rate, fluidOut) + beltBgClass(bb.mk, fluidOut)
              + '" data-flow="' + sg.dir + '" style="left:'
              + (sg.x0 - overL - 1) + 'px;top:'
              + (dropTopY - 8 - 1)
              + 'px;width:' + (sg.x1 - sg.x0 + overL + overR)
              + 'px" aria-hidden="true">'
              + (sg.dir === "l" ? chevHtmlL(bb.mk, fluidOut, phase)
                  : chevHtml(bb.mk, fluidOut, phase)) + '</span>';
          });
          centers.forEach(function (c, i) {
            var cls = null;
            if (Math.abs(c.x - centerX) < 1e-9) cls = "merge merge-v";
            else if (i > 0 && i < centers.length - 1) {
              cls = "merge" + (c.x > centerX ? " merge-l" : "");
            }
            if (cls) {
              termHtml += '<span class="nd term-nd ' + cls
                + (fluidOut ? " pipe" : "") + '" style="left:'
                + (c.x - 1) + 'px;top:' + (dropTopY - 4 - 1)
                + 'px" aria-hidden="true"></span>';
            }
          });
          if (centers.length % 2 === 0) {
            termHtml += '<span class="nd term-nd merge merge-v'
              + (fluidOut ? " pipe" : "") + '" style="left:'
              + (centerX - 1) + 'px;top:' + (dropTopY - 4 - 1)
              + 'px" aria-hidden="true"></span>';
          }
        }
        termHtml += termDropHtml(row.produced, fluidOut, null,
          dropTopY, tagTopY + 4);
      } else if (outTerm) {
        var termBars = feedBars.filter(function (bar) { return bar.term; });
        if (termBars.length) {
          termBars.forEach(function (bar) {
            termHtml += termDropHtml(bar.rate, fluidOut,
              outSide > 0 ? bar.dxR : bar.dxL,
              bar.entryDy + (bar.segs.length ? 4 : -4), tagTopY + 4);
          });
        } else {
          termHtml += termDropHtml(row.produced, fluidOut,
            outSide > 0 ? groupX : groupX + groupW,
            outPorts[outPorts.length - 1].dy - 4, tagTopY + 4);
        }
      }
      var termChan = outTerm && !termCenter
        ? Math.max.apply(null, feedBars.filter(function (bar) {
            return bar.term;
          }).map(function (bar) { return bar.channel + 1; }).concat(1))
        : 1;
      html += '<div class="stage-foot"><div class="foot-row '
        + (outTerm
            ? termCenter ? "term-center"
              : "term-edge term-edge-" + (outSide > 0 ? "l" : "r")
            : (outSide > 0 ? "side-r" : "side-l"))
        + '"'
        + (outTerm && !termCenter
            ? ' style="--term-w:' + (14 * termChan + 16) + 'px"' : "")
        + '>' + (outTerm
          ? exitTermHtml(iid, outTerm === "final" ? "出力" : "余剰",
              it.ja, fmt(row.produced) + ' ' + unit(iid), outTerm)
          : '<span class="out-line">出力'
            + exitSampleHtml(outMaxRate, fluidOut, outSide, 0)
            + '：' + esc(it.ja) + ' ' + fmt(row.produced) + ' ' + unit(iid)
            + '</span>')
        + '</div>'
        + (exitSub ? '<div class="foot-sub"><span class="over-tag">⚠ 上限超過</span></div>' : "");
      byKeys.forEach(function (k) {
        var bf = !!ITEMS[k].fluid;
        var bySide = itemDir(k);
        var byTerm = feed && feed.byTapped && !feed.byTapped[k]
          ? (isTargetDemand(k) ? "final" : "surplus") : null;
        /* one row per cap-sized segment: the sample and
           the rate are that line's own, never the total */
        bySegs[k].forEach(function (seg, si) {
          var br = seg.rate;
          html += '<div class="foot-row ' + (bySide > 0 ? "side-r" : "side-l")
            + (byTerm ? " term-by" : "") + '">'
            + (byTerm
              ? exitTermHtml(k, byTerm === "final" ? "出力" : "副産物",
                  ITEMS[k].ja, fmt(br) + ' ' + unit(k), byTerm)
                /* the byproduct belt butts the tag's side
                   and runs into it, centred as one unit —
                   the same destination reading as the main
                   output */
                + exitSampleHtml(br, bf, bySide, left + width / 2,
                    bySide > 0 ? "r" : "l")
              : '<span class="out-line">副産物'
                + exitSampleHtml(br, bf, bySide, 0)
                + '：' + esc(ITEMS[k].ja)
                + ' ' + fmt(br) + ' ' + unit(k)
                + (bySegs[k].length > 1
                    ? '（' + (si + 1) + '/' + bySegs[k].length + 'ライン）'
                    : "")
                + '</span>')
            + '</div>';
        });
      });
      html += '</div>' + termHtml + '</div>';
      return html;
    }
  };
}
