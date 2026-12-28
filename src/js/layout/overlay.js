/* ---- routing: spines, connectors, markers, labels, all
   from the placed coordinates ---- */
function busOverlayHtml(layout, bus) {
  if (!bus.lanes.length) return "";
  /* per-segment and per-connector rates are not written:
     each lane's head chip carries the flow merged into it
     and the bars' Mk pattern carries the rest. The labels
     return only with the Mk colour scheme reverted off,
     where the plain bars need them (see BELT_STYLE) */
  var showFlowLabs = !BELT_STYLE.enabled;
  var cond = bus.cond || { tier: 9, useTierAlt: true };
  transportCapTier = cond.useTierAlt ? 9 : cond.tier;
  /* each lane's event points and the vertical spans its spine
     really occupies, for the connectors' bridge masks */
  var lanes = layout.orderedLanes || bus.lanes;
  var lanePts = lanes.map(function (L) {
    return L.events.map(function (ev) { return layout.portsByAnchor[ev.anchor]; });
  });
  /* the parallel-line assignment the placement settled
     on: which vertical each junction exchanges with, and
     each vertical's segment flows (see assignLane) */
  var laneGeo = lanes.map(function (L, li) {
    return (layout.laneAssign && layout.laneAssign[li])
      || assignLane(L, lanePts[li]);
  });
  var laneSegs = lanes.map(function (L, li) {
    var cx = layout.laneCx[li];
    if (L.direct) {
      return L.links.map(function (lk) {
        var a = layout.portsByAnchor[lk.from], b = layout.portsByAnchor[lk.to];
        return { x: cx, y0: Math.min(a.y, b.y),
          y1: Math.max(a.y, b.y), flow: lk.rate };
      });
    }
    var segs = [];
    laneGeo[li].verticals.forEach(function (vt) {
      /* the exit / surplus tail below the spine end is a
         belt run too: horizontals crossing it bridge under
         it and labels are charged for covering it, exactly
         like the spine it extends */
      if (!laneGeo[li].tailTop
          && (vt.exit > 1e-9 || vt.surplus > 1e-9)) {
        segs.push({ x: laneVerticalX(cx, L, vt.v),
          y0: laneGeo[li].botY,
          y1: laneGeo[li].botY
            + (vt.exit > 1e-9 && vt.surplus > 1e-9 ? 64 : 40),
          flow: vt.exit + vt.surplus, v: vt.v, tail: true });
      }
      vt.segments.forEach(function (sg) {
        /* a stretch carrying no flow is not drawn (see
           finishDeal), so it neither masks a connector
           as a crossing nor charges a label for
           covering it */
        if (!sg.live) return;
        segs.push({ x: laneVerticalX(cx, L, vt.v),
          y0: sg.y0, y1: sg.y1, flow: sg.flow, v: vt.v });
      });
    });
    return segs;
  });

  /* ---- label placement: head chips and flow labels are
     placed by one coordinate solver, never by eye. Every
     chip / label is a rectangle estimated from its text at
     its font size (the no-DOM-measurement rule the whole
     plan follows; the estimates run slightly wide, so a
     rectangle that clears its neighbours here clears them
     in the render too). Each item offers candidate
     positions around its anchor, cheapest first by score —
     a chip prefers its lane's x and staggers outward
     from its spine end before it shifts sideways, a
     connector label prefers above its connector and
     drops below it before it slides toward
     the lane, a segment label slides along its own segment
     before it flips to the spine's other side — and takes
     the cheapest candidate that overlaps no plate, no
     already-placed chip or label, and no canvas edge.
     Covering a belt run is a soft charge on top of the
     candidate's distance score — an annotation stays as
     near its own line as it can without hiding another
     line under it. Chips are placed first (least room
     beyond their spine end first), then connector and
     exit labels, then segment labels shortest-segment
     first, since a segment label has the whole segment
     to slide along. If every candidate clashes (a gutter
     too crowded for its labels), the least-overlapping
     one wins, distance still counting, instead of an
     arbitrary one. A shifted chip keeps an elbow leader
     to its spine end, so its lane stays readable. ---- */
  var plateRects = layout.placed.map(function (pl) {
    return { x: pl.left, y: pl.top, w: pl.model.width, h: pl.model.height };
  });
  var placedRects = [];
  function overlapArea(a, b, pad) {
    var x = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) + pad;
    var y = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) + pad;
    return x > 0 && y > 0 ? x * y : 0;
  }
  /* every belt run an annotation could hide: spine
     segments, connector horizontals and channel
     verticals, and the plate-edge feed / plug bars.
     Each carries its lane index, so a chip is charged
     for covering other lanes' runs, never its own */
  var lineRects = [];
  lanes.forEach(function (L, li) {
    var cx = layout.laneCx[li];
    laneSegs[li].forEach(function (sg) {
      lineRects.push({ x: sg.x - 6, y: sg.y0, w: 12,
        h: sg.y1 - sg.y0, lane: li, tail: !!sg.tail });
    });
    lanePts[li].forEach(function (pt, ei) {
      var targetX = pt.barX != null ? pt.barX : pt.x;
      var x1 = pt.vx != null ? pt.vx : targetX;
      /* the connector reaches the farthest vertical it
         exchanges with, not just the lane centre */
      var branch = laneGeo[li].branches[L.events[ei].anchor];
      var farX = cx;
      if (branch && branch.parts.length) {
        var xs = branch.parts.map(function (p) {
          return laneVerticalX(cx, L, p.v);
        });
        farX = targetX > cx ? Math.min.apply(null, xs)
          : Math.max.apply(null, xs);
      }
      lineRects.push({ x: Math.min(farX, x1), y: pt.y - 4,
        w: Math.abs(x1 - farX), h: 8, lane: li });
      if (pt.vx != null) {
        lineRects.push({ x: pt.vx - 6,
          y: Math.min(pt.y, pt.portY), w: 12,
          h: Math.abs(pt.portY - pt.y), lane: li });
        lineRects.push({ x: Math.min(pt.vx, targetX),
          y: pt.portY - 4, w: Math.abs(targetX - pt.vx),
          h: 8, lane: li });
      }
    });
  });
  (layout.feedBarsAbs || []).forEach(function (fb) {
    lineRects.push({ x: fb.x - 6, y: fb.y0, w: 12,
      h: fb.y1 - fb.y0, lane: -1 });
    if (fb.dropTree) {
      /* the entry horizontal and each straight drop are
         belt runs an annotation could hide, like the
         edge channel above */
      var farX = fb.x;
      fb.branches.forEach(function (br) {
        if (Math.abs(br.x - fb.x) > Math.abs(farX - fb.x)) farX = br.x;
        if (br.y > fb.entryY + 1e-9) {
          lineRects.push({ x: br.x - 6, y: fb.entryY, w: 12,
            h: br.y - fb.entryY, lane: -1 });
        }
      });
      lineRects.push({ x: Math.min(fb.x, farX), y: fb.entryY - 4,
        w: Math.abs(farX - fb.x), h: 8, lane: -1 });
    }
  });
  layout.plugBarsAbs.forEach(function (pb) {
    lineRects.push({ x: pb.x - 6, y: pb.y0, w: 12,
      h: pb.y1 - pb.y0, lane: -1 });
  });
  (layout.snakeBarsAbs || []).forEach(function (sb2) {
    lineRects.push({ x: sb2.x - 6, y: sb2.y0, w: 12,
      h: sb2.y1 - sb2.y0, lane: -1 });
  });
  /* finer() offers the in-between spots, tried only when no
     regular candidate is clear of plates and labels */
  function pickRect(cands, w, h, softRects, coverWeight, finer) {
    var soft = softRects || [];
    var taken = placedRects, plates = plateRects;
    if (cands.length) {
      var x0 = Infinity, x1 = -Infinity;
      var y0 = Infinity, y1 = -Infinity;
      cands.forEach(function (c) {
        x0 = Math.min(x0, c.x); x1 = Math.max(x1, c.x + w);
        y0 = Math.min(y0, c.y); y1 = Math.max(y1, c.y + h);
      });
      soft = soft.filter(function (r) {
        return r.x < x1 && r.x + r.w > x0
          && r.y < y1 && r.y + r.h > y0;
      });
      /* only what some candidate can touch (the 2px pad
         included) is worth testing against each of them */
      var near = function (r) {
        return r.x < x1 + 2 && r.x + r.w > x0 - 2
          && r.y < y1 + 2 && r.y + r.h > y0 - 2;
      };
      taken = placedRects.filter(near);
      plates = plateRects.filter(near);
    }
    var best = null, bestBad = null;
    cands.sort(function (a, b) { return a.score - b.score; });
    cands.forEach(function (c) {
      /* covering a belt run is charged hard below, so a
         candidate already dearer than the best clear one
         can never win; the least-bad fallback only needs
         the cheapest few hundred either way */
      if (best && c.score >= best.score) return;
      var r = { x: c.x, y: c.y, w: w, h: h }, bad = 0, i;
      for (i = 0; i < taken.length; i++) bad += overlapArea(r, taken[i], 2);
      for (i = 0; i < plates.length; i++) bad += overlapArea(r, plates[i], 2);
      var out = Math.max(0, 2 - r.x) + Math.max(0, r.x + w - (layout.W - 2))
        + Math.max(0, 2 - r.y) + Math.max(0, r.y + h - (layout.H - 2));
      if (out > 0) bad += 500 + out * 60;
      /* the label rect grown by 3px: a run that merely
         touches the label's edge reads as running along
         it, the same defect as passing behind it */
      var grown = { x: r.x - 3, y: r.y - 3, w: w + 6, h: h + 6 };
      var cover = 0;
      for (i = 0; i < soft.length; i++) {
        cover += overlapArea(grown, soft[i], 0);
      }
      /* covering a belt run is a visual defect, not a
         mild preference: a spine hidden behind a label
         emerges above and below it and reads as piercing
         the label, its connection unreadable. The charge
         is set so stepping many rows or far sideways to
         a clear spot always beats covering one run; only
         a gutter with no clear candidate at all falls
         back to the least-covering spot */
      var score = c.score + cover * (coverWeight == null ? 3 : coverWeight);
      if (bad === 0 && (!best || score < best.score)) {
        best = { rect: r, score: score };
      }
      var badScore = bad + score * 0.2;
      if (!bestBad || badScore < bestBad.badScore) {
        bestBad = { rect: r, badScore: badScore };
      }
    });
    if (!best && finer) return pickRect(cands.concat(finer()), w, h, softRects, coverWeight);
    var chosen = (best || bestBad).rect;
    chosen.clear = !!best;
    placedRects.push(chosen);
    return chosen;
  }
  /* a label where only its short form (without the item's
     name or the unit) finds a clear spot takes that form,
     and so does one with no clear spot at all, to hide the
     least */
  function pickForm(full, short, pick) {
    var rect = pick(full);
    if (rect.clear) return { form: full, rect: rect };
    placedRects.pop();
    return { form: short, rect: pick(short) };
  }
  /* a flow label's box: the rate on the main line, and
     under it the 上限超過 warning when the run it names
     exceeds one line's cap — a single machine's own run,
     the one case no line split can fix */
  function labBox(main, sub, cls) {
    return { main: main, sub: sub, cls: cls || "",
      w: Math.max(estTextW(main, 6, 11), sub ? estTextW(sub, 5.4, 10) : 0) + 12,
      h: sub ? 33 : 19 };
  }
  function flowLabBox(rate, fluid, prefix, cls) {
    var over = overCap(rate, fluid);
    return labBox((prefix || "") + fmt(rate) + (over ? "/分" : ""),
      over ? "⚠ 上限超過" : null, cls);
  }
  /* a spine tail's terminal tag as a solver box: the same
     .exit-term the plate footers carry, estimated wide
     like every label here (kind word, icon, name, rate,
     gaps and padding). One tag per line, at that line's
     own rate, so no breakdown rides under it */
  function termLabBox(L, rate, kindWord, kind, noName) {
    var rateText = fmt(rate) + (L.fluid ? " m³/分" : " 個/分");
    var w = 52 + estTextW(kindWord, 6, 11)
      + estTextW(noName ? "" : ITEMS[L.id].ja, 6, 11.5)
      + estTextW(rateText, 6, 11.5);
    return { term: exitTermHtml(L.id, kindWord, noName ? "" : ITEMS[L.id].ja,
        rateText, kind),
      w: w, h: 30 };
  }
  var labHtmls = [];
  function renderLab(box, rect, align) {
    if (box.term) {
      /* the estimated box runs wider than the rendered
         tag, so anchoring by its left edge shifted the
         tag's real centre off the tail it connects to.
         Centre on the box centre, or pin the connecting
         edge to the box edge, so the belt meets the tag
         where the solver put it */
      var style = align === "center"
        ? 'left:' + (rect.x + box.w / 2) + 'px;top:' + rect.y
          + 'px;transform:translateX(-50%)'
        : align === "right"
        ? 'left:' + (rect.x + box.w) + 'px;top:' + rect.y
          + 'px;transform:translateX(-100%)'
        : 'left:' + rect.x + 'px;top:' + rect.y + 'px';
      labHtmls.push(box.term.replace('<span class="exit-term',
        '<span style="' + style + '" class="exit-term'));
      return;
    }
    labHtmls.push('<span class="bus-lab' + box.cls + '" style="left:' + rect.x
      + 'px;top:' + rect.y + 'px">' + box.main
      + (box.sub ? '<span class="bl-sub">' + box.sub + '</span>' : "") + '</span>');
  }

  /* the rate a head chip writes beside its item name: the
     flow merged into the lane at its entry (L.total — the
     extraction / producer / byproduct supply summed; a
     dedicated lane's total is its one link's rate, which
     is what tells same-item dedicated lanes apart) */
  function headRateText(L) {
    return fmt(L.total) + (L.fluid ? " m³/分" : "/分");
  }

  /* lane head chips first. A chip sits beyond the spine
     end nearest where the lane's supply enters (its
     merges): above the top end in the one/two-column
     layout, where the producer always sits above its
     consumers, and in the wide layout below the bottom
     end when the producer is the lower plate — the chip
     and its leader then stay beside the production STEP
     instead of crossing the diagram from the top. The
     exit / surplus tail, when there is one, stays
     between the bottom junction and a bottom chip */
  var headAtBottom = lanes.map(function (L, li) {
    if (!layout.distributed) return false;
    var geo = laneGeo[li];
    return Math.abs(geo.mergeY - geo.botY)
      < Math.abs(geo.mergeY - geo.topY);
  });
  /* a parallel spine's per-line tags: the largest flow
     each vertical carries on any segment, centred on it
     in three staggered rows between the head chip and
     the spine end, so every line's rate reads off the
     drawing and never reads over the cap (a line tapped
     and merged again carries more in total than on any
     one segment). They are placed deterministically and
     registered as occupied, so chips and tail tags step
     around them */
  var headLabHtmls = [];
  lanes.forEach(function (L, li) {
    if (L.direct || L.nLines <= 1) return;
    var cx = layout.laneCx[li], geo = laneGeo[li];
    var bottom = headAtBottom[li];
    /* a spine end near the canvas edge shifts its tag
       rows inward as a block instead of overflowing */
    var labShift = 0;
    if (bottom) {
      labShift = Math.min(0, layout.H - 10 - (geo.botY + 50));
    } else {
      labShift = Math.max(0, 10 - (geo.topY - 50));
    }
    geo.verticals.forEach(function (vt) {
      /* a line that only passes a same-height exchange
         through its junction carries no segment to name */
      if (!vt.used || !vt.maxFlow) return;
      var vx = laneVerticalX(cx, L, vt.v);
      var cy = (bottom
        ? geo.botY + 14 + (vt.v % 3) * 18
        : geo.topY - 14 - (vt.v % 3) * 18) + labShift;
      var text = fmt(vt.maxFlow)
        + (L.fluid ? " m³/分" : "/分");
      /* the tag names its line from beside the spine end,
         stepping sideways / along the stagger rows until
         no belt run passes behind it — the same solver
         every other annotation uses */
      var got = pickForm(text, fmt(vt.maxFlow), function (t) {
        var w = estTextW(t, 5.4, 10) + 10, cands = [];
        [0, 1, 2, 3, 4, 5, 6].forEach(function (row) {
          [0, 14, -14, 28, -28, 44, -44, 64, -64].forEach(function (dx) {
            cands.push({ x: vx + dx - w / 2,
              y: cy - 8 + (bottom ? row * 18 : -row * 18),
              score: row * 18 + Math.abs(dx) * 1.6 });
          });
        });
        return pickRect(cands, w, 16, lineRects, null, function () {
          var more = [], row, dx;
          for (row = -6; row <= 12; row++) {
            for (dx = -160; dx <= 160; dx += 8) {
              more.push({ x: vx + dx - w / 2,
                y: cy - 8 + (bottom ? row * 9 : -row * 9),
                score: Math.abs(row) * 9 + Math.abs(dx) * 1.6 });
            }
          }
          return more;
        });
      });
      headLabHtmls.push('<span class="bus-line-lab" style="left:'
        + (got.rect.x + got.rect.w / 2) + 'px;top:' + got.rect.y + 'px">'
        + esc(got.form) + '</span>');
    });
  });
  var headRects = lanes.map(function () { return null; });
  var headNames = [];
  lanes.map(function (L, li) { return li; })
    .sort(function (a, b) {
      var ea = headAtBottom[a]
        ? layout.H - laneGeo[a].botY : laneGeo[a].topY;
      var eb = headAtBottom[b]
        ? layout.H - laneGeo[b].botY : laneGeo[b].topY;
      return ea - eb || layout.laneCx[a] - layout.laneCx[b];
    })
    .forEach(function (li) {
      var cx = layout.laneCx[li], L = lanes[li];
      var bottom = headAtBottom[li];
      /* a parallel spine's chip clears its per-line tag
         rows: three rows plus the leader, on either end */
      var baseTop = bottom
        ? laneGeo[li].botY
          + (L.nLines > 1 ? 72
            : (!laneGeo[li].tailTop
                && L.exit > 1e-9 && L.surplus > 1e-9 ? 64
              : !laneGeo[li].tailTop
                && (L.exit > 1e-9 || L.surplus > 1e-9) ? 40 : 0)
              + 14) /* leader */
        : laneGeo[li].topY - (L.nLines > 1 ? 96 : 38);
      var dxMax = Math.max(368, L.width / 2 + 280);
      function rowsAt(w, shift) {
        var cands = [], row, d;
        for (row = -24; row <= 24; row++) {
          var dxs = [0];
          for (d = 4; d <= dxMax; d += 4) { dxs.push(d); dxs.push(-d); }
          dxs.forEach(function (dx) {
            /* rows stagger away from the spine end first;
               the inward rows are the fallback for a spine
               end too near the canvas edge to stagger out */
            var dy = row * 27 + shift;
            cands.push({ x: cx + dx - w / 2,
              y: baseTop + (bottom ? dy : -dy),
              score: Math.abs(dy) + (dy < 0 ? 40 : 0)
                + Math.abs(dx) * 1.6 + (dx ? 6 : 0) });
          });
        }
        return cands;
      }
      /* its own spine counts too: the chip belongs
         beyond the spine end, and a spot over the spine
         itself hides the very line it names */
      var got = pickForm(ITEMS[L.id].ja, "", function (name) {
        /* icon + gaps + padding + border, name, rate */
        var w = 45 + estTextW(name, 6, 11) + estTextW(headRateText(L), 6, 11);
        return pickRect(rowsAt(w, 0), w, 24, lineRects, null, function () {
          return [4.5, 9, 13.5, 18, 22.5].reduce(function (all, shift) {
            return all.concat(rowsAt(w, shift));
          }, []);
        });
      });
      headRects[li] = got.rect;
      headNames[li] = got.form;
    });

  var html = "";
  var connLabs = [], segLabs = [], exitLabs = [];
  /* bridge mask for a horizontal run: transparent gaps
     where it crosses a vertical run, so the crossing
     reads as passing under, never as a junction */
  function bridgeMask(x0, x1, cuts) {
    if (!cuts.length) return "";
    cuts.sort(function (a, b2) { return a[0] - b2[0]; });
    /* merge overlapping cuts first: a cut that starts
       inside the previous one still extends past it, and
       dropping it left that tail drawn over the vertical */
    var merged = [];
    cuts.forEach(function (cut) {
      var last = merged[merged.length - 1];
      if (last && cut[0] <= last[1]) last[1] = Math.max(last[1], cut[1]);
      else merged.push([cut[0], cut[1]]);
    });
    var stops = ["#000 0px"], cur = 0;
    merged.forEach(function (cut) {
      if (cut[0] > cur) {
        stops.push("#000 " + cut[0] + "px", "transparent " + cut[0] + "px",
          "transparent " + cut[1] + "px", "#000 " + cut[1] + "px");
        cur = cut[1];
      }
    });
    stops.push("#000 " + (x1 - x0) + "px");
    var grad = "linear-gradient(90deg," + stops.join(",") + ")";
    return ";-webkit-mask-image:" + grad + ";mask-image:" + grad;
  }
  function crossCuts(x0, x1, y) {
    var cuts = [];
    layout.plugBarsAbs.forEach(function (pb) {
      if (pb.x <= x0 + 8 || pb.x >= x1 - 8) return;
      if (y >= pb.y0 - 1 && y <= pb.y1 + 1) cuts.push([pb.x - 7 - x0, pb.x + 7 - x0]);
    });
    (layout.feedBarsAbs || []).forEach(function (fb) {
      if (fb.x > x0 + 8 && fb.x < x1 - 8
          && y >= fb.y0 - 1 && y <= fb.y1 + 1) {
        cuts.push([fb.x - 7 - x0, fb.x + 7 - x0]);
      }
      /* a drop tree's straight drops bridge the horizontals
         they cross the same way its channel would */
      if (fb.dropTree) {
        fb.branches.forEach(function (br) {
          if (br.x <= x0 + 8 || br.x >= x1 - 8) return;
          if (y >= fb.entryY - 1 && y <= br.y + 1) {
            cuts.push([br.x - 7 - x0, br.x + 7 - x0]);
          }
        });
      }
    });
    /* a serial trunk's turn connector bridges the
       horizontals crossing it (a feed stub to a line
       port, a spine connector) the same way */
    (layout.snakeBarsAbs || []).forEach(function (sb2) {
      if (sb2.x > x0 + 8 && sb2.x < x1 - 8
          && y >= sb2.y0 - 1 && y <= sb2.y1 + 1) {
        cuts.push([sb2.x - 7 - x0, sb2.x + 7 - x0]);
      }
    });
    return cuts;
  }
  /* connectors first (under the spines): chevrons in the
     flow's direction along the whole run, bridge-masked
     where a horizontal crosses another lane's vertical, a
     channel vertical, or a vertical of its own lane it
     does not exchange with — a crossing reads as passing
     under, never as a junction. A connector exchanges
     with the verticals its assignment dealt it (see
     assignLane): it is drawn in pieces between those
     verticals, each piece carrying only the flow still to
     exchange beyond it, at its own Mk — the plate-adjacent
     piece carries the branch's whole rate, so a single
     machine over the cap shows framed in red there while
     its verticals stay within the cap. Both ends are
     corner cells, not centre points: at a vertical the
     piece ends flush with its far edge, and at a plug bar
     it likewise spans the bar's full width flush with the
     bar's far edge — so the L is filled whole, with no
     notch or tab. At a manifold bar's end or an exit
     sample it butts the bar's edge exactly, on the same
     canvas tile grid, at the sample's own centre height.
     An outer plate's connector is three runs: the
     corridor horizontal at the junction height, threading
     the inner column's gap, the channel vertical (drawn
     over the horizontals like a spine, its corner cells
     filled whole), and the entry horizontal at the port
     height. The rate labels are collected here and placed
     by the solver above, after the chips */
  lanes.forEach(function (L, li) {
    var cx = layout.laneCx[li];
    var evItems = L.direct
      ? L.links.reduce(function (acc, lk) {
          acc.push({ ev: { kind: "merge", rate: lk.rate },
            port: layout.portsByAnchor[lk.from], label: true,
            branch: null });
          acc.push({ ev: { kind: "tap", rate: lk.first ? lk.demand : lk.rate },
            port: layout.portsByAnchor[lk.to], label: lk.first,
            branch: null });
          return acc;
        }, [])
      : L.events.map(function (ev, i) {
          return { ev: ev, port: lanePts[li][i], label: true,
            branch: laneGeo[li].branches[ev.anchor] };
        });
    evItems.forEach(function (item) {
      var ev = item.ev, port = item.port;
      var targetX = port.barX != null ? port.barX : port.x;
      var side = targetX > cx ? 1 : -1;
      var dir = (ev.kind === "tap" ? 1 : -1) * side;
      /* the verticals this connector exchanges with,
         nearest the plate first, and the flow each piece
         between them carries */
      var parts = item.branch && item.branch.parts.length
        ? item.branch.parts.slice().sort(function (a, b) {
            return -side * (a.v - b.v);
          })
        : [{ v: (L.nLines - 1) / 2, amt: ev.rate }];
      var exchanged = {};
      parts.forEach(function (p) { exchanged[p.v] = true; });
      function hbar(xa, xb, y, rate) {
        var x0 = Math.min(xa, xb), x1 = Math.max(xa, xb);
        if (x1 - x0 < 0.5) return;
        var bb = beltFor(rate, L.fluid);
        var cuts = [];
        lanes.forEach(function (QL, ci) {
          laneSegs[ci].forEach(function (sg) {
            if (sg.x <= x0 + 8 || sg.x >= x1 - 8) return;
            if (ci === li && exchanged[sg.v]) return;
            if (y >= sg.y0 - 1 && y <= sg.y1 + 1) {
              cuts.push([sg.x - 7 - x0, sg.x + 7 - x0]);
            }
          });
        });
        (layout.channelVerticals || []).forEach(function (cv) {
          if (cv.x <= x0 + 8 || cv.x >= x1 - 8) return;
          if (y >= cv.y0 - 1 && y <= cv.y1 + 1) {
            cuts.push([cv.x - 7 - x0, cv.x + 7 - x0]);
          }
        });
        cuts = cuts.concat(crossCuts(x0, x1, y));
        var mask = bridgeMask(x0, x1, cuts);
        var phase = "background-position:" + (2 - x0) + "px 50%";
        html += '<div class="bus-hbar' + (L.fluid ? " pipe" : "")
          + overClass(rate, L.fluid) + beltBgClass(bb.mk, L.fluid)
          + '" data-flow="' + (dir > 0 ? "r" : "l") + '" style="left:' + x0
          + 'px;top:' + y + 'px;width:' + (x1 - x0) + 'px' + mask + '">'
          + (dir > 0 ? chevHtml(bb.mk, L.fluid, phase) : chevHtmlL(bb.mk, L.fluid, phase))
          + '</div>';
      }
      /* the pieces from a starting edge (the plate, or the
         channel vertical) to each exchanged vertical */
      function pieces(startX, y) {
        var rest = ev.rate, prevX = startX;
        parts.forEach(function (p, pi) {
          var vx = laneVerticalX(cx, L, p.v);
          hbar(prevX, vx - side * 4, y, rest);
          rest -= p.amt;
          prevX = vx + side * 4;
        });
      }
      var plateEndX = targetX
        + (port.plug || port.barX != null ? side * 4 : 0);
      if (port.vx == null) {
        pieces(plateEndX, port.y);
      } else {
        pieces(port.vx + side * 4, port.y);
        var b = beltFor(ev.rate, L.fluid);
        var vTop = Math.min(port.y, port.portY) - 4;
        var vH = Math.abs(port.portY - port.y) + 8;
        var vDir = (ev.kind === "tap" ? 1 : -1)
          * (port.portY > port.y ? 1 : -1);
        html += '<span class="bus-vrun" style="left:' + port.vx
          + 'px;top:' + vTop + 'px;width:12px;height:' + vH + 'px">'
          + '<span class="bus-vpart' + (L.fluid ? " pipe" : "")
          + overClass(ev.rate, L.fluid)
          + beltBgClass(b.mk, L.fluid) + '" data-flow="'
          + (vDir > 0 ? "d" : "u")
          + '" style="top:0px;width:8px;height:' + vH + 'px;background:'
          + (BELT_STYLE.enabled
              ? (L.fluid ? PIPE_STYLE.bg[b.mk] : BELT_STYLE.bg[b.mk])
              : (L.fluid ? "var(--fluid)" : "#d7dbe0")) + '">'
          + (vDir > 0 ? chevHtmlV(b.mk, L.fluid, "background-position:50% 2px")
              : chevHtmlU(b.mk, L.fluid, "background-position:50% 2px"))
          + '</span></span>';
        hbar(port.vx - side * 4, plateEndX, port.portY, ev.rate);
      }
      if (showFlowLabs && item.label) connLabs.push({ box: flowLabBox(ev.rate, L.fluid), port: port });
      /* no marker where the connector meets the plate: a
         plug-in turn (and a manifold bar's end) is one belt
         in, one belt out — a plain bend, not a split/merge.
         Markers live on the spine junctions below and on
         the plate-edge feed runs, where the flow really
         divides or joins. */
    });
    if (L.direct) {
      L.links.forEach(function (lk) {
        var a = layout.portsByAnchor[lk.from], b = layout.portsByAnchor[lk.to];
        var top = Math.min(a.y, b.y), hgt = Math.abs(b.y - a.y);
        if (hgt < 1) return;
        var bb = beltFor(lk.rate, L.fluid), up = b.y < a.y;
        var phase = "background-position:50% 2px";
        html += '<span class="bus-vrun" style="left:' + cx + 'px;top:' + top
          + 'px;width:12px;height:' + hgt + 'px">'
          + '<span class="bus-vpart' + (L.fluid ? " pipe" : "")
          + overClass(lk.rate, L.fluid)
          + beltBgClass(bb.mk, L.fluid) + '" data-flow="' + (up ? "u" : "d")
          + '" style="top:0px;width:8px;height:' + hgt + 'px;background:'
          + (BELT_STYLE.enabled
              ? (L.fluid ? PIPE_STYLE.bg[bb.mk] : BELT_STYLE.bg[bb.mk])
              : (L.fluid ? "var(--fluid)" : "#d7dbe0")) + '">'
          + (up ? chevHtmlU(bb.mk, L.fluid, phase) : chevHtmlV(bb.mk, L.fluid, phase))
          + '</span></span>';
        if (showFlowLabs && hgt >= 20) segLabs.push({ box: flowLabBox(lk.rate, L.fluid),
          cx: cx, y0: top, y1: top + hgt, toRight: cx < layout.W / 2 });
      });
    }
  });

  /* plate-edge feed runs: the vertical distribution /
     collection run of a consolidated feed segment, its
     branch stubs into each line's port (bridge-masked
     where a stub crosses another run or a plug bar), and
     its split / merger markers. Segment flows step down
     (input: what is left for the lines below) or up
     (output: what the lines above collected); each part
     rides its own Mk, phase anchored to the run's top.
     A segment whose branches share one height (a plug
     row) has no vertical run: the horizontal itself is
     the manifold, drawn in pieces between the branch
     bars, each piece carrying the flow collected from
     the farther branches (output) or still to distribute
     to them (input) — the farthest run straight toward
     the corner, nearer drops merging / splitting at
     their bars, markers there. No segment label: the
     connector names the segment total and each line's
     own label names its branch, so the run's remainder
     is read off those two */
  (layout.feedBarsAbs || []).forEach(function (bar) {
    var dir = bar.kind === "in" ? bar.side : -bar.side;
    function stubPiece(xa, xb, y, rate) {
      var x0 = Math.min(xa, xb), x1 = Math.max(xa, xb);
      var bb = beltFor(rate, bar.fluid);
      var mask = bridgeMask(x0, x1, crossCuts(x0, x1, y));
      var phase = "background-position:" + (2 - x0) + "px 50%";
      html += '<div class="bus-hbar feed-stub' + (bar.fluid ? " pipe" : "")
        + overClass(rate, bar.fluid) + beltBgClass(bb.mk, bar.fluid)
        + '" data-flow="' + (dir > 0 ? "r" : "l") + '" style="left:' + x0
        + 'px;top:' + y + 'px;width:' + (x1 - x0) + 'px' + mask + '">'
        + (dir > 0 ? chevHtml(bb.mk, bar.fluid, phase)
          : chevHtmlL(bb.mk, bar.fluid, phase))
        + '</div>';
    }
    if (bar.y1 - bar.y0 <= 1e-9 || bar.dropTree) {
      /* a drop tree distributes along its entry horizontal
         exactly as a flat segment distributes along its one
         level: pieces between the branch xs, each carrying
         what the farther branches still need. The connector
         itself ends at the nearest drop (bar.x), carrying
         the segment total, so no piece runs past it */
      var farFirst = bar.branches.slice().sort(function (a, b) {
        return Math.abs(b.x - bar.x) - Math.abs(a.x - bar.x);
      });
      var cumRate = 0;
      farFirst.forEach(function (br, i) {
        cumRate += br.rate;
        if (bar.dropTree && i + 1 >= farFirst.length) return;
        var sgn = br.x > bar.x ? 1 : -1;
        var xa = br.x + (i === 0 && br.plug ? sgn * 4 : 0);
        var xb = i + 1 < farFirst.length ? farFirst[i + 1].x
          : bar.x - sgn * 4;
        stubPiece(xa, xb, bar.dropTree ? bar.entryY : br.y, cumRate);
      });
    } else {
      bar.branches.forEach(function (br) {
        var xa, xb;
        if (br.x > bar.x) { xa = bar.x - 4; xb = br.x + (br.plug ? 4 : 0); }
        else { xa = br.x - (br.plug ? 4 : 0); xb = bar.x + 4; }
        stubPiece(xa, xb, br.y, br.rate);
      });
    }
    bar.branches.forEach(function (br) {
      if (br.marker) {
        /* a terminal channel turns down into the output
           tag at its last branch, so its merge triangle
           points down the drop, not out of the plate */
        var cls = br.marker === "merge-exit"
          ? (bar.term ? "merge-v" : bar.side > 0 ? "merge-l" : "merge-r")
          : br.markerFlip && bar.side < 0
            ? (br.marker === "split-r" ? "split-l" : "split-r")
            : br.marker;
        html += '<span class="nd ' + cls + (bar.fluid ? " pipe" : "")
          + '" style="left:' + (br.markerX != null ? br.markerX : bar.x)
          + 'px;top:' + (br.markerY != null ? br.markerY : br.y)
          + 'px" aria-hidden="true"></span>';
      }
      /* the splitter dividing a split line between its
         segments: on the line's own drop for a plug row,
         at the channel junction on its stub for a
         stacked plate (the pool line's stub crosses each
         segment's channel, splitting off one part at
         each junction but the run's end) */
      if (br.splitMark) {
        /* the pool line's flow travels from its drop
           toward the segment channel: tip that way */
        html += '<span class="nd split-'
          + (bar.x > br.x ? "r" : "l")
          + (bar.fluid ? " pipe" : "")
          + '" style="left:' + (br.plug ? br.x : bar.x)
          + 'px;top:' + br.y
          + 'px" aria-hidden="true"></span>';
      }
    });
    if (bar.dropTree) {
      /* each nearer branch drops straight from its splitter
         on the entry horizontal into its plug bar's top
         edge — the corner cell at the top is the horizontal
         bar's own height, the bottom butts the plug bar, so
         the branch is one straight vertical at the port's x
         with no stub and no second corner */
      bar.branches.forEach(function (br) {
        if (br.y <= bar.entryY + 1e-9) return;
        var bb = beltFor(br.rate, bar.fluid);
        var dropH = br.y - bar.entryY;
        html += '<span class="bus-vrun feed-drop" style="left:' + br.x
          + 'px;top:' + (bar.entryY - 4) + 'px;width:12px;height:'
          + dropH + 'px">'
          + '<span class="bus-vpart' + (bar.fluid ? " pipe" : "")
          + overClass(br.rate, bar.fluid)
          + beltBgClass(bb.mk, bar.fluid) + '" data-flow="d"'
          + ' style="top:0px;width:8px;height:' + dropH + 'px;background:'
          + (BELT_STYLE.enabled
              ? (bar.fluid ? PIPE_STYLE.bg[bb.mk] : BELT_STYLE.bg[bb.mk])
              : (bar.fluid ? "var(--fluid)" : "#d7dbe0")) + '">'
          + chevHtmlV(bb.mk, bar.fluid, "background-position:50% 2px")
          + '</span></span>';
      });
    }
    var vTop = bar.y0 - 4;
    var parts = bar.segs.map(function (sg, si) {
      var b = beltFor(Math.abs(sg.flow), bar.fluid);
      var top = sg.y0 - vTop - (si === 0 ? 4 : 0);
      var hgt = (sg.y1 - sg.y0) + (si === 0 ? 4 : 0)
        + (si === bar.segs.length - 1 ? 4 : 0);
      var phase = "background-position:50% " + (2 - top) + "px";
      return '<span class="bus-vpart' + (bar.fluid ? " pipe" : "")
        + overClass(Math.abs(sg.flow), bar.fluid)
        + beltBgClass(b.mk, bar.fluid) + '" data-flow="'
        + (sg.flow < -1e-9 ? "u" : "d") + '" style="top:'
        + top + 'px;width:8px;height:'
        + hgt + 'px;background:'
        + (BELT_STYLE.enabled
            ? (bar.fluid ? PIPE_STYLE.bg[b.mk] : BELT_STYLE.bg[b.mk])
            : (bar.fluid ? "var(--fluid)" : "#d7dbe0")) + '">'
        + (sg.flow < -1e-9 ? chevHtmlU(b.mk, bar.fluid, phase)
          : chevHtmlV(b.mk, bar.fluid, phase)) + '</span>';
    }).join("");
    if (bar.segs.length) {
      html += '<span class="bus-vrun feed-run" style="left:' + bar.x + 'px;top:'
        + vTop + 'px;width:12px;height:' + (bar.y1 - bar.y0 + 8)
        + 'px">' + parts + '</span>';
    }
  });

  /* spines: one vertical element per parallel line, its
     segment parts clipped per Mk / direction, phase
     anchored to the line's top. Every segment flow is
     within the cap by construction (see assignLane); a
     segment over it would draw framed in red. Segment and
     exit labels are collected for the solver, markers
     drawn here */
  lanes.forEach(function (L, li) {
    if (L.direct) return;
    var cx = layout.laneCx[li], geo = laneGeo[li];
    geo.verticals.forEach(function (vt) {
      var vx = laneVerticalX(cx, L, vt.v);
      var segs = vt.segments;
      /* a line that only passes a same-height exchange through
         its junction carries no segment: the connectors meet
         there and already draw the belt whole */
      if (!segs.length) return;
      var top = segs[0].y0, bot = segs[segs.length - 1].y1;
      /* dead stretches (no flow between two junctions)
         are left as a gap in the run: the vertical
         visibly ends where its flow left it and starts
         again at the junction that feeds it next, so
         that junction is a plain bend and the parallel
         verticals beside it stay straight and readable */
      var parts = segs.filter(function (sg) {
        return sg.live;
      }).map(function (sg) {
        var b = beltFor(Math.abs(sg.flow), L.fluid);
        var up = sg.flow < -1e-9;
        var phase = "background-position:50% " + (2 - (sg.y0 - top)) + "px";
        return '<span class="bus-vpart' + (L.fluid ? " pipe" : "")
          + overClass(Math.abs(sg.flow), L.fluid)
          + beltBgClass(b.mk, L.fluid) + '" data-flow="' + (up ? "u" : "d")
          + '" style="top:' + (sg.y0 - top) + 'px;width:8px'
          + ';height:' + (sg.y1 - sg.y0) + 'px;background:'
          + (BELT_STYLE.enabled
              ? (L.fluid ? PIPE_STYLE.bg[b.mk] : BELT_STYLE.bg[b.mk])
              : (L.fluid ? "var(--fluid)" : "#d7dbe0")) + '">'
          + (up ? chevHtmlU(b.mk, L.fluid, phase) : chevHtmlV(b.mk, L.fluid, phase))
          + '</span>';
      }).join("");
      html += '<span class="bus-vrun" style="left:' + vx + 'px;top:' + top
        + 'px;width:12px;height:' + (bot - top) + 'px">' + parts + '</span>';
      segs.forEach(function (sg) {
        if (!showFlowLabs || sg.y1 - sg.y0 < 20 || Math.abs(sg.flow) < 1e-9) return;
        segLabs.push({ box: flowLabBox(Math.abs(sg.flow), L.fluid),
          cx: vx, y0: sg.y0, y1: sg.y1, toRight: cx < layout.W / 2 });
      });
    });
    /* junction markers on each vertical: only where the
       flow really splits or merges, read off the placed
       assignment — the same classification the splitter /
       merger totals count. A one-in-one-out bend gets no
       marker. The merge triangle points along the single
       outgoing branch: down or up the line, or sideways
       into the plate when a tap collects flow from both
       directions. A junction that both splits and merges
       carries both markers, offset either side of it */
    geo.groups.forEach(function (g) {
      g.junctions.forEach(function (j) {
        if (!j.cls) return;
        var vx = laneVerticalX(cx, L, j.v);
        if (j.cls.indexOf("both:") === 0) {
          var bothCls = j.cls.split(":");
          html += '<span class="nd ' + bothCls[1]
            + (L.fluid ? " pipe" : "")
            + '" style="left:' + vx + 'px;top:' + (g.y - 8)
            + 'px" aria-hidden="true"></span>'
            + '<span class="nd ' + bothCls[2]
            + (L.fluid ? " pipe" : "")
            + '" style="left:' + vx + 'px;top:' + (g.y + 8)
            + 'px" aria-hidden="true"></span>';
          return;
        }
        html += '<span class="nd ' + j.cls
          + (L.fluid ? " pipe" : "") + '" style="left:' + vx + 'px;top:'
          + g.y + 'px" aria-hidden="true"></span>';
      });
    });
    /* terminal tags hang off each line's own leftover:
       the exit fills whole lines first, so at most one
       line splits between its exit and surplus tags */
    var botY = geo.botY;
    geo.verticals.forEach(function (vt) {
      var vx = laneVerticalX(cx, L, vt.v);
      if (vt.tailSplit) {
        html += '<span class="nd split-v' + (L.fluid ? " pipe" : "")
          + '" style="left:' + vx + 'px;top:' + (botY + 40)
          + 'px" aria-hidden="true"></span>';
      }
      if (vt.exit > 1e-9) {
        exitLabs.push({ box: termLabBox(L, vt.exit, "出力", "final"),
          short: termLabBox(L, vt.exit, "出力", "final", true),
          cx: vx, cy: geo.tailTop ? geo.tailExitY : botY + 40,
          tailY: geo.tailTop ? geo.tailExitY : botY, lane: li,
          top: !!geo.tailTop,
          rate: vt.exit, fluid: L.fluid, split: !!vt.tailSplit });
      }
      if (vt.surplus > 1e-9) {
        exitLabs.push({ box: termLabBox(L, vt.surplus, "余剰", "surplus"),
          short: termLabBox(L, vt.surplus, "余剰", "surplus", true),
          cx: vx,
          cy: geo.tailTop ? geo.tailSurplusY
            : botY + (vt.exit > 1e-9 ? 64 : 40),
          tailY: geo.tailTop ? geo.tailSurplusY : botY, lane: li,
          top: !!geo.tailTop,
          rate: vt.surplus, fluid: L.fluid, split: false });
      }
    });
  });

  /* head chips with their elbow leaders: vertical at the
     lane from the chip's edge to the spine end it names,
     horizontal at that edge when the chip shifted
     sideways off its lane */
  lanes.forEach(function (L, li) {
    var cx = layout.laneCx[li], hr = headRects[li];
    var chipCx = hr.x + hr.w / 2;
    var bottom = headAtBottom[li];
    var endY = bottom
      ? laneGeo[li].botY
        + (L.nLines > 1 || laneGeo[li].tailTop ? 0
          : L.exit > 1e-9 && L.surplus > 1e-9 ? 64
          : L.exit > 1e-9 || L.surplus > 1e-9 ? 40 : 0)
      : laneGeo[li].topY;
    var edgeY = bottom ? hr.y : hr.y + 24;
    html += '<span class="bus-head-leader" style="left:' + cx + 'px;top:'
      + Math.min(edgeY, endY) + 'px;height:'
      + Math.abs(endY - edgeY) + 'px" aria-hidden="true"></span>';
    if (Math.abs(chipCx - cx) > 1) {
      html += '<span class="bus-head-leader-h" style="left:' + Math.min(cx, chipCx)
        + 'px;top:' + (bottom ? edgeY : edgeY - 1)
        + 'px;width:' + Math.abs(chipCx - cx)
        + 'px" aria-hidden="true"></span>';
    }
    html += '<span class="bus-head" style="left:' + chipCx + 'px;top:'
      + hr.y + 'px">'
      + iconImg(L.id, ITEMS[L.id].ja) + esc(headNames[li])
      + '<span class="bh-rate num">' + headRateText(L) + '</span></span>';
  });
  html += headLabHtmls.join("");

  /* connector labels: above the connector at the plate
     edge by default, below it or slid toward the lane when
     that spot is taken (a head chip above the first
     junction is the usual taker) */
  connLabs.forEach(function (cl) {
    var box = cl.box, port = cl.port;
    var baseX = port.side > 0 ? port.edgeX - 6 - box.w : port.edgeX + 6;
    var baseY = port.portY - 5 - box.h;
    var cands = [];
    [0, box.h + 10, -(box.h + 6), 2 * box.h + 16, -(2 * box.h + 12),
     3 * box.h + 22, -(3 * box.h + 18)].forEach(function (dy) {
      [0, 16, 32, 48, 64, 96].forEach(function (toward) {
        var dx = (port.side > 0 ? -1 : 1) * toward;
        cands.push({ x: baseX + dx, y: baseY + dy,
          score: Math.abs(dy) + toward * 1.2 });
      });
    });
    renderLab(box, pickRect(cands, box.w, box.h, lineRects));
  });
  /* the terminal tag centred on the tail's end — the belt
     runs into the tag — flipping beside the tail or
     stepping along it when that spot is taken (a plate
     edge, the other tail tag, a head chip). Covering its
     own tail is the point, so only other lanes' runs
     charge against it */
  /* how far inside the tag's edge the tail must still enter:
     the drawn tag is narrower than its estimated box */
  var TAG_EDGE = 24;
  exitLabs.forEach(function (el) {
    function pickTag(box) {
    var cands = [];
    /* where the tail splits into output + surplus, the
       output tag steps beside the split point instead of
       covering it (the surplus belt runs on past it), and
       a short belt connects the split into the tag */
    /* the tag centred on the tail's own x, straight
       below it, is the plain reading — the belt runs
       straight down into the plate. Stepping aside to
       dodge the neighbouring spines turns the tail into
       a long elbow that folds back toward the tag, so
       the centred spot wins unless it clashes outright;
       spines behind it break around it (label-gap) and
       read as passing under. Beside spots stay within
       a short elbow of the tail end */
    cands.push({ x: el.cx - box.w / 2, y: el.cy - box.h / 2,
      score: el.split ? 100 : -400 });
    (el.top ? [-22, -44] : [22, 44]).forEach(function (dy) {
      cands.push({ x: el.cx - box.w / 2,
        y: el.cy - box.h / 2 + dy,
        score: (el.split ? 100 : -400) + Math.abs(dy) });
    });
    [0, 1].forEach(function (flip) {
      [64, 96, 128].forEach(function (away) {
        (el.top ? [0, -22, -44, -66] : [0, 22, 44, 66])
        .forEach(function (dy) {
          var x = flip ? el.cx - 9 - away - box.w : el.cx + 9 + away;
          cands.push({ x: x, y: el.cy - box.h / 2 + dy,
            score: 30 + Math.abs(dy) + flip * 25 + away * 1.2 });
        });
      });
    });
    /* its own lane's runs count too — the tail itself
       ends above the tag, so a clear spot never needs to
       hide a parallel vertical or a connector of its
       own lane either */
    /* its own tail is the connection, not a run to
       avoid covering; other lanes' tails still count */
    return pickRect(cands, box.w, box.h,
      lineRects.filter(function (r) {
        return !(r.tail && r.lane === el.lane);
      }), 0.1, function () {
        var more = [], step, dy, slide;
        /* slid sideways with the tail still entering the
           tag's own edge, so it needs no elbow */
        for (slide = 6; slide <= box.w / 2 - TAG_EDGE; slide += 6) {
          [-slide, slide].forEach(function (dx) {
            [0, 22, 44].forEach(function (d) {
              more.push({ x: el.cx - box.w / 2 + dx,
                y: el.cy - box.h / 2 + (el.top ? -d : d),
                score: 20 + slide + d });
            });
          });
        }
        for (step = 1; step <= 40; step++) {
          dy = step * (el.top ? -11 : 11);
          more.push({ x: el.cx - box.w / 2, y: el.cy - box.h / 2 + dy,
            score: 100 + Math.abs(dy) });
          [64, 96, 128, 160, 192, 224].forEach(function (away) {
            more.push({ x: el.cx + 9 + away, y: el.cy - box.h / 2 + dy,
              score: 30 + Math.abs(dy) + away * 1.2 });
            more.push({ x: el.cx - 9 - away - box.w, y: el.cy - box.h / 2 + dy,
              score: 55 + Math.abs(dy) + away * 1.2 });
          });
        }
        return more;
      });
    }
    var got = pickForm(el.box, el.short, pickTag);
    var box = got.form, rect = got.rect;
    var rectCx = rect.x + box.w / 2, rectCy = rect.y + box.h / 2;
    var centred = Math.abs(rectCx - el.cx) <= box.w / 2 - TAG_EDGE;
    renderLab(box, rect,
      centred ? "center" : rectCx > el.cx ? "left" : "right");
    /* the connecting belt itself, always: from the spine
       end straight down into the tag's top centre when
       centred, or down to the tag's centre height and one
       bend into its side when stepped aside. Without it
       the tag floated below the spine end with no visible
       connection — where the flow comes from and which
       edge it enters could not be read */
    var bb = beltFor(el.rate, el.fluid);
    var half = 4;
    var bendY = rectCy;
    var vTop = Math.min(el.tailY, bendY) - half;
    var vH = Math.abs(bendY - el.tailY) + half * 2;
    html += '<span class="bus-vrun" style="left:' + el.cx
      + 'px;top:' + vTop + 'px;width:12px;height:' + vH + 'px">'
      + '<span class="bus-vpart' + (el.fluid ? " pipe" : "")
      + overClass(el.rate, el.fluid)
      + beltBgClass(bb.mk, el.fluid)
      + '" data-flow="' + (el.top ? "u" : "d") + '"'
      + ' style="top:0px;width:8px;height:' + vH
      + 'px;background:'
      + (BELT_STYLE.enabled
          ? (el.fluid ? PIPE_STYLE.bg[bb.mk] : BELT_STYLE.bg[bb.mk])
          : (el.fluid ? "var(--fluid)" : "#d7dbe0")) + '">'
      + (el.top
        ? chevHtmlU(bb.mk, el.fluid, "background-position:50% 2px")
        : chevHtmlV(bb.mk, el.fluid, "background-position:50% 2px"))
      + '</span></span>';
    if (!centred) {
      var edgeX = rectCx > el.cx ? rect.x : rect.x + box.w;
      var dirR = edgeX > el.cx;
      var hx0 = Math.min(el.cx, edgeX) - (dirR ? half : 0);
      var hx1 = Math.max(el.cx, edgeX) + (dirR ? 0 : half);
      var hPhase = "background-position:" + (2 - hx0) + "px 50%";
      /* spines crossing the elbow pass over it: the same
         bridge gap every connector horizontal gets, so
         the bend into the tag is not read as a junction
         with each spine it crosses */
      var ecuts = [];
      laneSegs.forEach(function (segs2) {
        segs2.forEach(function (sg) {
          if (sg.x <= hx0 + 8 || sg.x >= hx1 - 8) return;
          if (rectCy >= sg.y0 - 1 && rectCy <= sg.y1 + 1) {
            ecuts.push([sg.x - 7 - hx0, sg.x + 7 - hx0]);
          }
        });
      });
      html += '<div class="bus-hbar' + (el.fluid ? " pipe" : "")
        + overClass(el.rate, el.fluid) + beltBgClass(bb.mk, el.fluid)
        + '" data-flow="' + (dirR ? "r" : "l") + '" style="left:' + hx0
        + 'px;top:' + rectCy + 'px;width:' + (hx1 - hx0) + 'px'
        + bridgeMask(hx0, hx1, ecuts) + '">'
        + (dirR ? chevHtml(bb.mk, el.fluid, hPhase)
            : chevHtmlL(bb.mk, el.fluid, hPhase)) + '</div>';
    }
  });
  /* segment labels last, shortest segment first: slide
     along the segment, flip side, or step away from the
     lane, in that order of preference; leaving the
     segment's own span costs extra, so a label stays
     beside the flow it names whenever it can */
  segLabs.sort(function (a, b) { return (a.y1 - a.y0) - (b.y1 - b.y0); });
  segLabs.forEach(function (sl) {
    var box = sl.box, mid = (sl.y0 + sl.y1) / 2, cands = [];
    [0, 1].forEach(function (flip) {
      var toRight = flip ? !sl.toRight : sl.toRight;
      [0, 18].forEach(function (away) {
        [0, 18, -18, 36, -36, 54, -54, 72, -72, 96, -96, 120, -120,
         150, -150, 190, -190].forEach(function (dy) {
          var cy = mid + dy;
          var outside = cy < sl.y0 + 6 ? sl.y0 + 6 - cy
            : cy > sl.y1 - 6 ? cy - (sl.y1 - 6) : 0;
          var x = toRight ? sl.cx + 9 + away : sl.cx - 9 - away - box.w;
          cands.push({ x: x, y: cy - box.h / 2,
            score: Math.abs(dy) + flip * 25 + away * 1.2
              + (outside ? 40 + outside * 1.5 : 0) });
        });
      });
    });
    renderLab(box, pickRect(cands, box.w, box.h, lineRects));
  });
  html += labHtmls.join("");
  transportCapTier = 9;
  return html;
}
