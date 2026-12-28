/* the serial trunks' turn connectors in canvas
   coordinates, for the overlay's bridge masks and label
   avoidance: the turn side follows the placed plate's
   orientation exactly as the plate render draws it */
function snakeBarsAbsOf(placed) {
  var out = [];
  placed.forEach(function (pl) {
    (pl.model.snakeBars || []).forEach(function (conn) {
      var dir = conn.kind === "in"
        ? ((pl.orient.itemSide && pl.orient.itemSide[conn.item])
            || pl.orient.inSide) * conn.signFactor
        : (-pl.orient.outSide) * conn.signFactor;
      out.push({
        x: pl.left + (dir > 0 ? conn.dxRight : conn.dxLeft),
        y0: pl.top + conn.y0, y1: pl.top + conn.y1
      });
    });
  });
  return out;
}
/* ---- placement: schedule the plate models into the
   columns around the spine gutter and score the column-set
   candidates against the display width (see the
   coordinate-layout note above) ---- */
function layoutPlan(models, bus, availW) {
  var padTop = bus.lanes.length ? bus.padTop : 0;
  /* anchors that really connect to a spine or a dedicated
     lane; a plate's other ports (a feed bundle's non-entry
     lines, a surplus-only item) draw no connector */
  var isEvent = {};
  bus.lanes.forEach(function (L) {
    L.events.forEach(function (ev) { isEvent[ev.anchor] = true; });
  });
  /* anchor bookkeeping the wide (3+ column) placement
     reads: which plate and port an event anchor belongs
     to, and which lane carries it */
  var anchorModel = {}, anchorPort = {}, anchorLane = {}, anchorEv = {};
  models.forEach(function (model, idx) {
    model.ports.forEach(function (port) {
      anchorModel[port.anchor] = idx;
      anchorPort[port.anchor] = port;
    });
  });
  bus.lanes.forEach(function (L, li) {
    L.events.forEach(function (ev) {
      anchorLane[ev.anchor] = li;
      anchorEv[ev.anchor] = ev;
    });
  });
  /* co-junction candidates, by the second event's anchor:
     consecutive events on one spine that may sit at one
     junction height instead of a forced event separation
     apart — the separation is what drew a small jog (two
     corners and a stub of spine) between a producer's
     merge and the next consumer's tap when the plates
     faced each other across the gutter. Tap after tap
     needs supply from one direction only (one splitter,
     see the coordinate-layout note). Merge into tap and
     tap into merge share when the spine flow runs downward
     through the pair (no upward segment): the branches
     that meet are then exactly the ones the two separate
     junctions counted, so the device totals stand — the
     plainest case, one producer draining straight into
     one consumer, becomes one straight horizontal line
     with no device at all. Whether the pair really shares
     is decided at placement, where the columns are known;
     dedicated lines never take part */
  /* candidate pricing shared by every placement rule
     below: one splitter / merger / pipeline junction a
     plate's position creates or saves, and the pair of
     corners a bent connector adds. The corner pair is
     priced one device above the plain corner charge, so
     a bent share (one device fewer, two corners more)
     keeps exactly the threshold it had when the bend
     alone was charged, while a plate shifted level with
     the junction it shares — one device fewer and no
     corners at all — wins on both counts */
  var DEVICE_W = 30, CORNER_W = DEVICE_W + 40;
  var coPrev = {};
  bus.lanes.forEach(function (L) {
    if (L.direct) return;
    L.events.forEach(function (ev, i) {
      if (i === 0) return;
      var prev = L.events[i - 1];
      if (prev.kind === "tap" && ev.kind === "tap") {
        var inN = (prev.before > 1e-9 ? 1 : 0)
          + (ev.after < -1e-9 ? 1 : 0);
        if (inN === 1) coPrev[ev.anchor] = prev.anchor;
      } else if (prev.kind === "merge" && ev.kind === "tap") {
        if (prev.before >= -1e-9 && ev.after >= -1e-9) {
          coPrev[ev.anchor] = prev.anchor;
        }
      } else if (prev.kind === "tap" && ev.kind === "merge") {
        if (prev.after > 1e-9 && ev.after > 1e-9) {
          coPrev[ev.anchor] = prev.anchor;
        }
      }
    });
  });

  /* where a plate's place in the STEP sequence points it:
     the rank whose share of the sequence (by plate
     height) the plate's midpoint falls in, centred on the
     rank — the first plates point at the leftmost column,
     the last at the rightmost */
  var seqTotal = models.reduce(function (s, m) {
    return s + m.height + LAY.gap;
  }, 0);
  var seqMid = [];
  models.reduce(function (s, m) {
    seqMid.push(seqTotal > 0
      ? (s + m.height / 2) / seqTotal : 0);
    return s + m.height + LAY.gap;
  }, 0);
  function schedule(colSet, opts) {
    opts = opts || {};
    /* only connected ports constrain a plate's place: a
       feed bundle's branch ports and a surplus-only output
       draw no spine junction, so their heights must not
       push the next plate down — that is what kept a
       consumer's tap a jog below its producer's merge.
       The wider candidates constrain by junction height,
       which is what lets an outer plate sit high while its
       events land low */
    var wide = colSet.length > 2;
    var rankOf = {};
    colSet.forEach(function (c, i) { rankOf[c] = i; });
    /* the STEP-order guide: a plate pays orderWeight per
       column rank it sits away from where its place in
       the sequence points (see seqMid). Zero is the plain
       greedy fill; a forced chunk assignment needs no
       guide, its columns are already the sequence cut
       into contiguous runs */
    var maxRankPlaced = -1;
    function orderCost(idx, c) {
      var cost = 0;
      if (opts.orderWeight) {
        var ideal = seqMid[idx] * colSet.length - 0.5;
        cost += opts.orderWeight * Math.abs(rankOf[c] - ideal);
      }
      /* going back to a column left of one the sequence
         has already reached is what makes the reading
         order zigzag, so it pays per column stepped back */
      if (opts.backWeight && maxRankPlaced > rankOf[c]) {
        cost += opts.backWeight * (maxRankPlaced - rankOf[c]);
      }
      return cost;
    }
    var colBottom = {}, colW = {}, colCount = {};
    colSet.forEach(function (c) {
      colBottom[c] = padTop; colW[c] = 0; colCount[c] = 0;
    });
    /* the latest junction height per LANE, not per item:
       event order and separation bind only the events
       that share one spine, while a dedicated line is its
       own lane and its junctions owe no separation to
       another dedicated line (or the shared spine) of
       the same item. Keying by item forced a plate one
       event separation below a same-item plate across
       the gutter even when the two outputs rode separate
       lanes — exactly the offset that kept its input a
       jog below the tap it could have shared, costing a
       splitter and the corners around it */
    var lastY = {};
    function laneLast(port) {
      return lastY[anchorLane[port.anchor]];
    }
    var placedPort = {};
    /* corridors reserved on each side by outer connectors,
       and the inner plates' spans they thread between */
    var corridors = { "-1": [], "1": [] };
    var innerSpans = { "-1": [], "1": [] };
    function eventPorts(model) {
      return model.ports.filter(function (p) { return isEvent[p.anchor]; });
    }
    function coversCorridor(side, top, height) {
      return corridors[side].some(function (jy) {
        return jy > top - 7 && jy < top + height + 7;
      });
    }
    function pushPastCorridors(side, top, height) {
      var moved = true;
      while (moved) {
        moved = false;
        corridors[side].forEach(function (jy) {
          if (jy > top - 7 && jy < top + height + 7) {
            top = jy + 8; moved = true;
          }
        });
      }
      return top;
    }
    /* one outer connector's junction height: in a gap of
       the inner column (or in space reserved below it), at
       least eventSep below the item's previous junction,
       one pitch clear of the side's other corridors, and
       as near the port height as those allow. The nearest
       feasible height is always at a forbidden interval's
       edge, so those edges are the candidates */
    function chooseCorridor(side, portY, minY, taken) {
      var spans = innerSpans[side];
      var reserved = corridors[side].concat(taken);
      function feasible(jy) {
        if (jy < minY) return false;
        var i;
        for (i = 0; i < spans.length; i++) {
          if (jy > spans[i][0] - 7 && jy < spans[i][1] + 7) return false;
        }
        for (i = 0; i < reserved.length; i++) {
          if (Math.abs(jy - reserved[i]) < 14) return false;
        }
        return true;
      }
      var cands = [Math.max(portY, minY), minY];
      var floor = minY;
      spans.forEach(function (sp) {
        cands.push(sp[0] - 7, sp[1] + 7);
        floor = Math.max(floor, sp[1] + 7);
      });
      reserved.forEach(function (r) {
        cands.push(r - 14, r + 14);
        floor = Math.max(floor, r + 14);
      });
      cands.push(floor);
      var innerBottom = colBottom[side] - LAY.gap;
      var best = null;
      cands.forEach(function (jy) {
        /* a corridor in space the inner column has not
           reached yet reserves a future gap there, so an
           existing gap wins unless it is much farther */
        var cost = Math.abs(jy - portY)
          + (jy > innerBottom + 7 ? 36 : 0);
        if ((!best || cost < best.cost
            || (cost === best.cost && jy < best.jy))
            && feasible(jy)) {
          best = { jy: jy, cost: cost };
        }
      });
      return best.jy;
    }
    function tryInner(model, c, idx) {
      var side = c > 0 ? 1 : -1;
      var ports = eventPorts(model);
      /* a tap that may share the previous tap's splitter
         (see the bent share below): consecutive taps on
         opposite sides of one spine, both classified as
         splits — the spine's continuation plus the two
         branches are exactly one splitter's three outputs,
         and the flow through the junction is the same
         whether the branches leave at one height or two,
         as long as each branch stays within its belt's
         cap (the tap rates already do, being feed
         bundles) and no other event of the spine sits
         between them (coPrev is consecutive, and the
         previous tap must still be the spine's latest) */
      function sharePrev(port) {
        var prevAnchor = coPrev[port.anchor];
        if (!prevAnchor) return null;
        var ev = anchorEv[port.anchor];
        var prevEv = anchorEv[prevAnchor];
        if (!ev || !prevEv || ev.kind !== "tap"
            || prevEv.kind !== "tap"
            || ev.junction !== "split"
            || prevEv.junction !== "split") return null;
        var prev = placedPort[prevAnchor];
        if (!prev || prev.col !== -c) return null;
        if (laneLast(port) == null
            || Math.abs(laneLast(port) - prev.y) > 1e-9) {
          return null;
        }
        return prev;
      }
      var constraintTop = padTop, freeTop = padTop;
      ports.forEach(function (port) {
        if (laneLast(port) != null) {
          constraintTop = Math.max(constraintTop,
            laneLast(port) + LAY.eventSep - port.dy);
          if (!sharePrev(port)) {
            freeTop = Math.max(freeTop,
              laneLast(port) + LAY.eventSep - port.dy);
          }
        }
      });
      /* the plate's vertical position is chosen from
         candidates, priced alike: where its bottom lands,
         the junction devices its ports create (a shared
         tap pair is one splitter, so the second tap's
         device comes off), and the corners a bent
         connector adds. Raising or dropping the whole
         plate so a port sits level with the junction it
         shares therefore wins whenever it saves the
         device without buying corners — the plate moves,
         never a jog beside it */
      function scoreCand(top, shares) {
        var cost = top + model.height
          + Math.max(0, model.width - colW[c]) * 0.5
          + (colSet.length > 1
              && ((model.depth % 2 === 0) !== (side > 0))
                ? 24 : 0)
          + orderCost(idx, c);
        ports.forEach(function (port) {
          var ev = anchorEv[port.anchor];
          if (ev && ev.junction) cost += DEVICE_W;
          if (shares[port.anchor] == null) return;
          var prevEv = coPrev[port.anchor]
            && anchorEv[coPrev[port.anchor]];
          if (ev && prevEv && ev.junction === "split"
              && prevEv.junction === "split") {
            cost -= DEVICE_W;
          }
          var travel = Math.abs(top + port.dy
            - shares[port.anchor]);
          if (travel > 0.5) {
            cost += CORNER_W + travel * 0.35;
          }
        });
        /* raising into the gap above the plate squeezes
           the plates together; priced so only a real
           device / corner saving buys it */
        if (top < colBottom[c]) {
          cost += (colBottom[c] - top) * 3;
        }
        return cost;
      }
      var cands = [];
      /* straight in at its own junctions, every port
         keeping its lane's event separation */
      var straightTop = Math.max(colBottom[c], constraintTop);
      if (wide) {
        straightTop = pushPastCorridors(side, straightTop,
          model.height);
      }
      cands.push({ top: straightTop, shares: {} });
      /* level with a junction it may share: the plate's
         top is the junction height minus this port's dy,
         so the port itself sits at the junction. Only
         when the column is free there (the gap above the
         plate may be borrowed, keeping a few pixels
         between plates), the previous event is still
         that lane's latest, and every other port keeps
         its own lane's separation (another port may
         share its junction the same way, at the same
         top; a port on a dedicated lane owes separation
         only to that lane's own events) */
      ports.forEach(function (port) {
        var prev = coPrev[port.anchor]
          && placedPort[coPrev[port.anchor]];
        if (!prev || prev.col !== -c) return;
        if (laneLast(port) == null
            || Math.abs(laneLast(port) - prev.y) > 1e-9) return;
        var alignTop = prev.y - port.dy;
        var minTop = Math.max(padTop,
          colBottom[c] - LAY.gap + 6);
        if (alignTop < minTop) return;
        if (wide && coversCorridor(side, alignTop,
            model.height)) return;
        var ok = ports.every(function (q) {
          if (laneLast(q) == null) return true;
          if (alignTop + q.dy
              >= laneLast(q) + LAY.eventSep - 1e-9) {
            return true;
          }
          var qp = coPrev[q.anchor]
            && placedPort[coPrev[q.anchor]];
          return !!qp && qp.col === -c
            && Math.abs(laneLast(q) - qp.y) <= 1e-9
            && Math.abs(alignTop + q.dy - qp.y) <= 1e-9;
        });
        if (!ok) return;
        var sharesA = {};
        ports.forEach(function (q) {
          var qp = coPrev[q.anchor]
            && placedPort[coPrev[q.anchor]];
          if (qp && qp.col === -c
              && laneLast(q) != null
              && Math.abs(laneLast(q) - qp.y) <= 1e-9
              && Math.abs(alignTop + q.dy - qp.y) <= 1e-9) {
            sharesA[q.anchor] = qp.y;
          }
        });
        cands.push({ top: alignTop, shares: sharesA });
      });
      /* sharing from a bend: when the plate cannot move
         to the branch height (its column is taken there,
         or another port would lose its separation), the
         two taps may still share one splitter if the
         port lands within two event separations of the
         branch — the junction stays at the branch height
         and this connector bends through the gutter to
         its port. The plate is placed without the shared
         tap's separation constraint, since its junction
         is the branch itself; a port landing farther
         above the branch than the bound is pushed back
         to the plain separation, where it shares from
         one separation below instead. Priced by
         scoreCand, the bend's corners outweigh the
         splitter saved unless running straight in would
         push the plate down by more than that, so a
         small jog beside the plate never beats the
         straight run */
      var bentTop = Math.max(colBottom[c], freeTop);
      var bentShares = {};
      for (var iter = 0; iter < 4; iter++) {
        bentShares = {};
        var raise = bentTop;
        ports.forEach(function (port) {
          var prev = sharePrev(port);
          if (!prev) return;
          if (Math.abs(bentTop + port.dy - prev.y)
              <= LAY.eventSep * 2) {
            bentShares[port.anchor] = prev.y;
          } else if (bentTop + port.dy
              < prev.y + LAY.eventSep) {
            raise = Math.max(raise,
              prev.y + LAY.eventSep - port.dy);
          }
        });
        if (raise <= bentTop) break;
        bentTop = raise;
      }
      if (wide) {
        bentTop = pushPastCorridors(side, bentTop,
          model.height);
        bentShares = {};
        ports.forEach(function (port) {
          var prev = sharePrev(port);
          if (prev && Math.abs(bentTop + port.dy - prev.y)
              <= LAY.eventSep * 2) {
            bentShares[port.anchor] = prev.y;
          }
        });
      }
      if (Object.keys(bentShares).length) {
        cands.push({ top: bentTop, shares: bentShares });
      }
      var bestCand = null;
      cands.forEach(function (cand) {
        cand.cost = scoreCand(cand.top, cand.shares);
        if (!bestCand || cand.cost < bestCand.cost) {
          bestCand = cand;
        }
      });
      var top = bestCand.top, shares = bestCand.shares;
      var jys = {};
      eventPorts(model).forEach(function (port) {
        jys[port.anchor] = shares[port.anchor] != null
          ? shares[port.anchor] : top + port.dy;
      });
      return { col: c, side: side, top: top,
        cost: bestCand.cost, jys: jys };
    }
    function tryOuter(model, c, idx) {
      var side = c > 0 ? 1 : -1;
      var ports = eventPorts(model);
      /* the plate either stacks at its column's bottom and
         its connectors travel vertically to their junction
         heights, or drops so its ports meet the earliest
         heights their events allow; the cheaper wins */
      var tops = [colBottom[c]];
      var needTop = -Infinity;
      ports.forEach(function (port) {
        if (laneLast(port) != null) {
          needTop = Math.max(needTop,
            laneLast(port) + LAY.eventSep - port.dy);
        }
      });
      if (needTop > tops[0]) tops.push(needTop);
      var best = null;
      tops.forEach(function (top) {
        var taken = [], jys = {}, travel = 0;
        ports.forEach(function (port) {
          var portY = top + port.dy;
          var minY = laneLast(port) != null
            ? laneLast(port) + LAY.eventSep : 24;
          var jy = chooseCorridor(side, portY,
            Math.max(24, minY), taken);
          taken.push(jy);
          jys[port.anchor] = jy;
          travel += Math.abs(jy - portY);
        });
        /* the outer column is overflow, not a first
           choice: its connectors bend through the channel,
           so it carries a flat penalty and only wins once
           the inner columns are deep enough */
        /* the same device term the inner candidates
           carry, so the columns compare alike and only
           a shared junction's saving tells them apart */
        var devN = 0;
        ports.forEach(function (port) {
          var ev = anchorEv[port.anchor];
          if (ev && ev.junction) devN++;
        });
        var cost = top + model.height
          + Math.max(0, model.width - colW[c]) * 0.5
          + ((model.depth % 2 === 0) !== (side > 0) ? 24 : 0)
          + travel * 0.35 + 160 + devN * DEVICE_W
          + orderCost(idx, c);
        if (!best || cost < best.cost) {
          best = { col: c, side: side, top: top, cost: cost, jys: jys };
        }
      });
      return best;
    }
    var placed = models.map(function (model, idx) {
      var best = null;
      var cols = opts.assign ? [opts.assign[idx]] : colSet;
      cols.forEach(function (c) {
        var cand = Math.abs(c) === 1
          ? tryInner(model, c, idx) : tryOuter(model, c, idx);
        if (!best || cand.cost < best.cost) best = cand;
      });
      colBottom[best.col] = best.top + model.height + LAY.gap;
      colW[best.col] = Math.max(colW[best.col], model.width);
      colCount[best.col]++;
      maxRankPlaced = Math.max(maxRankPlaced, rankOf[best.col]);
      if (wide) {
        if (Math.abs(best.col) === 1) {
          innerSpans[best.side].push(
            [best.top, best.top + model.height]);
        } else {
          Object.keys(best.jys).forEach(function (a) {
            corridors[best.side].push(best.jys[a]);
          });
        }
        eventPorts(model).forEach(function (port) {
          var jy = best.jys[port.anchor];
          placedPort[port.anchor] = { y: jy, side: best.side, col: best.col };
          var lk = anchorLane[port.anchor];
          if (lastY[lk] == null || jy > lastY[lk]) {
            lastY[lk] = jy;
          }
        });
      } else {
        eventPorts(model).forEach(function (port) {
          /* the junction height, which a shared splitter
             keeps at the branch height while the port sits
             a bend away from it */
          var y = best.jys[port.anchor] != null
            ? best.jys[port.anchor] : best.top + port.dy;
          placedPort[port.anchor] = { y: y, side: best.side, col: best.col };
          var lk2 = anchorLane[port.anchor];
          if (lastY[lk2] == null || y > lastY[lk2]) {
            lastY[lk2] = y;
          }
        });
      }
      return { model: model, side: best.side, col: best.col,
        top: best.top, jys: best.jys };
    });
    if (opts.probe) return { placed: placed };
    /* end at the bottom-right: when the last plate sits
       in the rightmost outer column and that column ends
       above the diagram's bottom, settle the whole column
       down until its bottom meets the diagram's. Only the
       plates move — every junction height on the spines
       stays where event order put it, and the channel
       verticals simply lengthen or shorten — so nothing
       about the routing rules changes. The shift is
       trimmed a few pixels when it would lay an entry
       horizontal exactly over another connector's
       corridor horizontal in the channel */
    if (wide && placed.length) {
      var lastPl = placed[placed.length - 1];
      if (Math.abs(lastPl.col) === 2
          && rankOf[lastPl.col] === colSet.length - 1) {
        var hEst = padTop;
        colSet.forEach(function (c) {
          hEst = Math.max(hEst, colBottom[c] - LAY.gap);
        });
        placed.forEach(function (pl) {
          Object.keys(pl.jys).forEach(function (a) {
            hEst = Math.max(hEst, pl.jys[a] + 8);
          });
        });
        var slack = hEst - (colBottom[lastPl.col] - LAY.gap);
        if (slack > 20) {
          var sideJys = [], shiftPorts = [];
          placed.forEach(function (pl) {
            if (pl.side !== lastPl.side) return;
            eventPorts(pl.model).forEach(function (port) {
              sideJys.push({ anchor: port.anchor,
                jy: pl.jys[port.anchor] });
              if (pl.col === lastPl.col) {
                shiftPorts.push({ anchor: port.anchor,
                  y: pl.top + port.dy });
              }
            });
          });
          function minClear(shift) {
            var m = Infinity;
            shiftPorts.forEach(function (sp) {
              sideJys.forEach(function (sj) {
                if (sj.anchor === sp.anchor) return;
                m = Math.min(m,
                  Math.abs(sp.y + shift - sj.jy));
              });
            });
            return m;
          }
          var chosen = 0, fallback = 0, fallbackClear = -1;
          for (var sh = slack;
               sh >= Math.max(0, slack - 160); sh -= 4) {
            var clear = minClear(sh);
            if (clear >= 7) { chosen = sh; break; }
            if (clear > fallbackClear) {
              fallbackClear = clear; fallback = sh;
            }
            if (sh === 0) break;
          }
          if (!chosen && fallbackClear >= 4) chosen = fallback;
          if (chosen > 0) {
            placed.forEach(function (pl) {
              if (pl.col === lastPl.col) pl.top += chosen;
            });
            colBottom[lastPl.col] += chosen;
          }
        }
      }
    }
    /* channel verticals: runs that overlap in height take
       separate lanes across the channel (interval
       colouring), so no two verticals share an x; the
       channel widens with the lane count and always keeps
       room for the connector labels beside the plate */
    var vLane = {}, channelW = { "-1": 0, "1": 0 };
    [-1, 1].forEach(function (side) {
      var outer = side * 2;
      if (colSet.indexOf(outer) < 0 || !colCount[outer]) return;
      var runs = [];
      placed.forEach(function (pl) {
        if (pl.col !== outer) return;
        eventPorts(pl.model).forEach(function (port) {
          var jy = pl.jys[port.anchor], portY = pl.top + port.dy;
          if (Math.abs(jy - portY) > 0.5) {
            runs.push({ anchor: port.anchor,
              y0: Math.min(jy, portY), y1: Math.max(jy, portY) });
          }
        });
      });
      runs.sort(function (a, b) { return a.y0 - b.y0 || a.y1 - b.y1; });
      var laneEnds = [];
      runs.forEach(function (run) {
        var lane = 0;
        while (lane < laneEnds.length && laneEnds[lane] > run.y0 - 8) lane++;
        laneEnds[lane] = run.y1;
        vLane[run.anchor] = lane;
      });
      channelW[side] = Math.max(88, 32 + laneEnds.length * 14);
    });
    /* the same interval colouring for an inner plate's
       bent connector (a shared splitter whose port sits a
       bend from the branch): its vertical runs in a zone
       between the plate column and the spine lanes, the
       gutter widening by that zone on the side that
       needs it */
    var vLaneInner = {}, innerZoneW = { "-1": 0, "1": 0 };
    [-1, 1].forEach(function (side) {
      var runs = [];
      placed.forEach(function (pl) {
        if (pl.col !== side) return;
        eventPorts(pl.model).forEach(function (port) {
          var jy = pl.jys[port.anchor], portY = pl.top + port.dy;
          if (Math.abs(jy - portY) > 0.5) {
            runs.push({ anchor: port.anchor,
              y0: Math.min(jy, portY), y1: Math.max(jy, portY) });
          }
        });
      });
      if (!runs.length) return;
      runs.sort(function (a, b) { return a.y0 - b.y0 || a.y1 - b.y1; });
      var laneEnds = [];
      runs.forEach(function (run) {
        var lane = 0;
        while (lane < laneEnds.length && laneEnds[lane] > run.y0 - 8) lane++;
        laneEnds[lane] = run.y1;
        vLaneInner[run.anchor] = lane;
      });
      innerZoneW[side] = 14 + laneEnds.length * 14;
    });
    var done = finalize(colSet, placed, colW, colCount,
      channelW, vLane, colBottom, vLaneInner, innerZoneW);
    done.redo = function () { return schedule(colSet, opts); };
    return done;
  }

  /* the parallel-line assignment of every lane at this
     placement, and the device correction against the bus
     model's STEP-order count: the placed geometry is what
     gets drawn, so its splitter / merger / junction count
     is the total, in either layout. Direct lanes assign
     too (one vertical) for their head placement, but
     their consumer mergers were counted across lanes in
     the bus model and stay counted there */
  /* dealing a parallel spine's flow to its lines is the
     dearest step by far and moves a candidate's height by a
     tag at most: candidates compete on the first deal, and
     only the placement that is drawn gets the full search */
  var fullDeal = false;
  function assignAllLanes(portsByAnchor) {
    var byBus = bus.lanes.map(function (L) {
      return (fullDeal ? assignLane : laneEnds)(L, L.events.map(function (ev) {
        return portsByAnchor[ev.anchor];
      }));
    });
    if (!fullDeal) return { byBus: byBus, coSaved: null };
    var coSaved = { split: 0, merge: 0, junction: 0 };
    bus.lanes.forEach(function (L, li) {
      if (L.direct) return;
      var base = { split: 0, merge: 0, junction: 0 };
      L.events.forEach(function (ev) {
        if (!ev.junction) return;
        if (L.fluid) base.junction++;
        else base[ev.junction]++;
      });
      if (L.tailSplit) {
        if (L.fluid) base.junction++;
        else base.split++;
      }
      var geo = byBus[li].devices;
      coSaved.split += base.split - geo.split;
      coSaved.merge += base.merge - geo.merge;
      coSaved.junction += base.junction - geo.junction;
    });
    return { byBus: byBus, coSaved: coSaved };
  }
  /* the height a lane needs below its bottom junction:
     its per-line exit / surplus tags (40px below, the
     surplus 24px under a same-line exit), and in the wide
     layout a bottom head chip with its per-line tags when
     the supply enters nearer the bottom end */
  function laneBottomReserve(L, assign, wide) {
    var tail = 0;
    if (!assign.tailTop) assign.verticals.forEach(function (vt) {
      if (vt.exit > 1e-9) tail = Math.max(tail, 40 + 16);
      if (vt.surplus > 1e-9) {
        tail = Math.max(tail,
          (vt.exit > 1e-9 ? 64 : 40) + 16);
      }
    });
    var reserve = assign.botY + tail + 2;
    if (wide && Math.abs(assign.mergeY - assign.botY)
        < Math.abs(assign.mergeY - assign.topY)) {
      reserve = Math.max(reserve, assign.botY
        + (L.nLines > 1 ? 110
          : (!assign.tailTop && L.exit > 1e-9 && L.surplus > 1e-9 ? 64
            : !assign.tailTop
              && (L.exit > 1e-9 || L.surplus > 1e-9) ? 40 : 0) + 42));
    }
    return reserve;
  }

  /* the parallel belts or pipes one connector is drawn as */
  function evLines(L, ev) {
    return Math.max(1, Math.min(L.nLines,
      Math.ceil(ev.rate / L.cap - 1e-9)));
  }
  /* the crossings a placement draws between its lanes: every
     connector run over another lane's spine or over a
     channel vertical, counted per parallel line. Each one is
     a bridge to build and a break in the line to follow, so
     a candidate pays CROSS_W pixels of height for it */
  var CROSS_W = 12;
  function countCrossings(portsByAnchor, cxOf) {
    var spans = [], runs = [], cross = 0;
    bus.lanes.forEach(function (L, li) {
      var y0 = Infinity, y1 = -Infinity;
      L.events.forEach(function (ev) {
        var port = portsByAnchor[ev.anchor];
        if (!port) return;
        var n = evLines(L, ev);
        var end = port.barX != null ? port.barX : port.x;
        y0 = Math.min(y0, port.y); y1 = Math.max(y1, port.y);
        runs.push({ li: li, n: n, y: port.y, a: cxOf[li],
          b: port.vx != null ? port.vx : end });
        if (port.vx != null) {
          runs.push({ li: li, n: n, y: port.portY, a: port.vx, b: end });
          spans.push({ li: li, n: n, x: port.vx,
            y0: Math.min(port.y, port.portY),
            y1: Math.max(port.y, port.portY) });
        }
      });
      spans.push({ li: li, n: L.nLines, x: cxOf[li], y0: y0, y1: y1 });
    });
    runs.forEach(function (r) {
      var lo = Math.min(r.a, r.b) + 1, hi = Math.max(r.a, r.b) - 1;
      for (var i = 0; i < spans.length; i++) {
        var sp = spans[i];
        if (sp.li !== r.li && sp.x > lo && sp.x < hi
            && r.y > sp.y0 + 1 && r.y < sp.y1 - 1) cross += r.n * sp.n;
      }
    });
    return cross;
  }

  /* lane order inside one gutter / gap, crossing-first:
     a connector crosses every lane between its own lane
     and its plate whose vertical span covers its junction
     height, so the cost of an order is a sum over lane
     pairs of what their relative order makes cross.
     Starting from the caller's barycentre order, the best
     insertion move (one lane lifted to another slot,
     adjacent swaps included) is applied while any move
     strictly cuts that cost — a lane whose connectors
     all leave on one side ends up on that side of the
     lanes it would otherwise cross, and the barycentre
     order stands wherever it already crosses least.
     geom[li] is a lane's span and its connectors
     ({dir, y, n}: dir is the side the connector leaves
     toward), n the parallel lines either is drawn with; sameHeightW additionally charges a connector
     crossing another lane exactly at that lane's junction
     height, where it would run into the junction marker
     and overlap an opposite connector collinearly —
     worse than a plain crossing, which the bridge mask
     separates */
  function orderLanesNoCross(order, geom, sameHeightW) {
    var n = order.length;
    if (n < 2) return order.slice();
    var pair = {};
    order.forEach(function (a) {
      pair[a] = {};
      order.forEach(function (b) {
        if (a === b) { pair[a][b] = 0; return; }
        /* the crossings with a standing left of b: b's
           leftward connectors over a's span, and a's
           rightward connectors over b's */
        var cost = 0;
        geom[b].conns.forEach(function (c) {
          if (c.dir >= 0) return;
          if (c.y > geom[a].y0 + 1 && c.y < geom[a].y1 - 1) {
            cost += c.n * geom[a].n;
          }
          if (sameHeightW && geom[a].conns.some(function (qc) {
            return Math.abs(qc.y - c.y) <= 0.5;
          })) cost += sameHeightW;
        });
        geom[a].conns.forEach(function (c) {
          if (c.dir <= 0) return;
          if (c.y > geom[b].y0 + 1 && c.y < geom[b].y1 - 1) {
            cost += c.n * geom[b].n;
          }
          if (sameHeightW && geom[b].conns.some(function (qc) {
            return Math.abs(qc.y - c.y) <= 0.5;
          })) cost += sameHeightW;
        });
        pair[a][b] = cost;
      });
    });
    /* gain[a * n + b]: what standing a left of b costs over the
       other way round, by place in the given order */
    var gain = new Float64Array(n * n), cur = [], i, j;
    for (i = 0; i < n; i++) {
      cur.push(i);
      for (j = 0; j < n; j++) {
        gain[i * n + j] = pair[order[i]][order[j]] - pair[order[j]][order[i]];
      }
    }
    var guard = 0;
    while (guard++ < 200 + n * 4) {
      var bestDelta = 0, from = -1, to = -1;
      for (i = 0; i < n; i++) {
        /* each slot farther out adds one lane passed */
        var row = cur[i] * n, delta = 0;
        for (j = i - 1; j >= 0; j--) {
          delta += gain[row + cur[j]];
          if (delta < bestDelta) { bestDelta = delta; from = i; to = j; }
        }
        delta = 0;
        for (j = i + 1; j < n; j++) {
          delta -= gain[row + cur[j]];
          if (delta < bestDelta) { bestDelta = delta; from = i; to = j; }
        }
      }
      if (from < 0) break;
      var moved = cur.splice(from, 1)[0];
      cur.splice(to, 0, moved);
    }
    return cur.map(function (at) { return order[at]; });
  }

  /* the left-top to right-bottom reading charge, shared
     by every placement candidate: a spine standing in
     the diagram's left edge with every plate to its
     right is a backbone every flow returns to, however
     short the resulting stack is, so each connector
     that runs to or from such a spine pays for its
     horizontal travel plus a flat per-event charge —
     priced well above the height a one-column stack
     saves, so the order violation is settled before
     height, connector length or crossings are compared.
     A step to a column farther right whose plate centre
     nevertheless moves left pays the same way. Spines
     in a column gap (the two-column gutter, or a wide
     layout's distributed gaps) stand clear of the left
     strip and pay nothing, however the flow crosses
     them: leftward into a central gap is toward the
     next column, not back to the left edge */
  function flowMetrics(placed, ranks, portsByAnchor,
      orderedLanes, laneCx, W) {
    /* a backbone spine stands left of every plate; a
       spine in the first column gap of a wide layout
       also sits in the diagram's left fifth, but plates
       stand left of it and flows cross it toward the
       next column, so it is not a backbone */
    var minLeft = Math.min.apply(null, placed.map(
      function (pl) { return pl.left; }));
    var backboneDist = 0, backboneEvents = 0;
    var leftReturnDist = 0, leftwardDist = 0;
    orderedLanes.forEach(function (L, li) {
      var laneX = laneCx[li];
      L.events.forEach(function (ev) {
        var port = portsByAnchor[ev.anchor];
        if (!port) return;
        var targetX = port.barX != null ? port.barX : port.x;
        var horiz = Math.abs(targetX - laneX);
        /* flow direction along the connector: a merge
           runs plate -> spine, a tap spine -> plate */
        var leftward = ev.kind === "merge"
          ? Math.max(0, targetX - laneX)
          : Math.max(0, laneX - targetX);
        leftwardDist += leftward;
        if (laneX < minLeft - 4 && targetX > laneX) {
          backboneEvents++;
          backboneDist += horiz;
          leftReturnDist += leftward;
        }
      });
    });
    var cxBack = 0, i;
    for (i = 1; i < placed.length; i++) {
      if (ranks[i] <= ranks[i - 1]) continue;
      var cxPrev = placed[i - 1].left
        + placed[i - 1].model.width / 2;
      var cx = placed[i].left + placed[i].model.width / 2;
      cxBack += Math.max(0, cxPrev - cx);
    }
    return {
      backboneDist: Math.round(backboneDist),
      backboneEvents: backboneEvents,
      leftReturnDist: Math.round(leftReturnDist),
      leftwardDist: Math.round(leftwardDist),
      cxBack: Math.round(cxBack),
      penalty: backboneDist * 0.3 + backboneEvents * 40
        + cxBack * 1.5
    };
  }

  function finalize(colSet, placed, colW, colCount,
      channelW, vLane, colBottom, vLaneInner, innerZoneW) {
    /* column x positions from the left: outer column,
       channel, inner column, gutter, inner, channel,
       outer — absent columns and their channels take no
       width. Plates align toward the gutter inside their
       column, so a narrow plate's gutter edge stays flush
       with its column's */
    var colX = {}, x = 0, gutterX = 0;
    colSet.forEach(function (c) {
      if (c === 1) {
        gutterX = x;
        x += innerZoneW[-1] + bus.gutterW + innerZoneW[1];
      }
      colX[c] = x;
      x += colW[c];
      if (c === -2) x += channelW[-1];
      if (c === 1 && colSet.indexOf(2) >= 0) x += channelW[1];
    });
    var W = x;
    var H = padTop;
    colSet.forEach(function (c) {
      H = Math.max(H, colBottom[c] - LAY.gap);
    });
    var portsByAnchor = {}, plugBarsAbs = [], feedBarsAbs = [];
    var channelVerticals = [];
    placed.forEach(function (pl) {
      pl.orient = { inSide: pl.side, outSide: pl.side, itemSide: {} };
      pl.left = pl.side > 0 ? colX[pl.col]
        : colX[pl.col] + colW[pl.col] - pl.model.width;
      pl.model.ports.forEach(function (port) {
        var jy = pl.jys[port.anchor] != null
          ? pl.jys[port.anchor] : pl.top + port.dy;
        var vx = null;
        if (Math.abs(pl.col) === 2 && vLane[port.anchor] != null) {
          vx = pl.side > 0
            ? colX[1] + colW[1] + 18 + vLane[port.anchor] * 14
            : colX[-1] - 18 - vLane[port.anchor] * 14;
        } else if (Math.abs(pl.col) === 1
            && vLaneInner[port.anchor] != null) {
          vx = pl.side > 0
            ? gutterX + innerZoneW[-1] + bus.gutterW + 14
              + vLaneInner[port.anchor] * 14
            : gutterX + innerZoneW[-1] - 14
              - vLaneInner[port.anchor] * 14;
        }
        if (vx != null) {
          channelVerticals.push({ x: vx,
            y0: Math.min(jy, pl.top + port.dy),
            y1: Math.max(jy, pl.top + port.dy) });
        }
        portsByAnchor[port.anchor] = {
          x: pl.left + (pl.side > 0 ? port.dxR : port.dxL),
          /* y is the junction height on the spine; portY is
             where the connector meets the plate. They are
             one height for an inner plate and differ by the
             channel vertical's travel for an outer one */
          y: jy, portY: pl.top + port.dy, vx: vx,
          edgeX: pl.left + (pl.side > 0 ? 0 : pl.model.width),
          side: pl.side, col: pl.col, kind: port.kind,
          direct: Math.abs(pl.col) === 1 && vx == null,
          plug: !!port.plug,
          /* a feed segment's external connector ends at
             the plate-edge run, not the line port */
          barX: port.barDxR != null
            ? pl.left + (pl.side > 0 ? port.barDxR : port.barDxL) : null
        };
        if (jy + 8 > H) H = jy + 8;
      });
      pl.model.plugBars.forEach(function (pb) {
        plugBarsAbs.push({
          x: pl.left + (pl.side > 0 ? pb.dxR : pb.dxL),
          y0: pl.top + pb.dy0, y1: pl.top + pb.dy1
        });
      });
      (pl.model.feedBars || []).forEach(function (bar) {
        feedBarsAbs.push({
          kind: bar.kind, item: bar.item, fluid: bar.fluid, side: pl.side, term: bar.term,
          dropTree: !!bar.dropTree, entryY: pl.top + bar.entryDy,
          x: pl.left + (pl.side > 0 ? bar.dxR : bar.dxL),
          y0: pl.top + bar.y0, y1: pl.top + bar.y1,
          branches: bar.branches.map(function (br) {
            var bx = pl.left + (pl.side > 0 ? br.dxR : br.dxL);
            var barX = pl.left + (pl.side > 0 ? bar.dxR : bar.dxL);
            return { x: bx,
              y: pl.top + br.dy, plug: br.plug, rate: br.rate,
              marker: br.marker, splitMark: !!br.splitMark,
              markerFlip: !!br.markerFlip,
              markerY: br.markerDy != null ? pl.top + br.markerDy : null,
              markerX: br.markerAtPort
                ? bx + (br.markerOff
                    ? Math.sign(barX - bx) * br.markerOff : 0)
                : null };
          }),
          segs: bar.segs.map(function (sg) {
            return { y0: pl.top + sg.y0, y1: pl.top + sg.y1, flow: sg.flow };
          })
        });
      });
    });
    /* lane order: barycentre first (a spine whose events
       sit mostly in the left columns takes a left lane,
       mostly right a right lane), then the crossing-first
       insertion pass (see orderLanesNoCross), charging a
       same-height crossing triple */
    var orderedLanes = bus.lanes.slice().sort(function (a, b) {
      function bary(L) {
        var sum = 0;
        L.events.forEach(function (ev) {
          var port = portsByAnchor[ev.anchor];
          if (port) sum += port.side;
        });
        return sum / Math.max(1, L.events.length);
      }
      return bary(a) - bary(b) || a.firstStep - b.firstStep
        || b.total - a.total;
    });
    var laneGeom = bus.lanes.map(function (L) {
      var ys = [], conns = [];
      L.events.forEach(function (ev) {
        var port = portsByAnchor[ev.anchor];
        if (!port) return;
        ys.push(port.y);
        conns.push({ dir: port.side, y: port.y, n: evLines(L, ev) });
      });
      return { n: L.nLines, y0: ys.length ? Math.min.apply(null, ys) : 0,
        y1: ys.length ? Math.max.apply(null, ys) : 0, conns: conns };
    });
    var laneOrder = orderLanesNoCross(
      orderedLanes.map(function (L) {
        return bus.lanes.indexOf(L);
      }), laneGeom, 3);
    orderedLanes = laneOrder.map(function (li) { return bus.lanes[li]; });
    /* lane centres accumulate each lane's own width: a
       parallel spine takes the room its verticals stand
       in, a single spine the packed lane pitch */
    var laneCx = [], laneEdge = gutterX + innerZoneW[-1];
    orderedLanes.forEach(function (L) {
      laneCx.push(laneEdge + L.width / 2);
      laneEdge += L.width;
    });
    var assigned = assignAllLanes(portsByAnchor);
    var laneAssign = laneOrder.map(function (li) {
      return assigned.byBus[li];
    });
    var connLen = 0, travelLen = 0, bentN = 0;
    orderedLanes.forEach(function (L, li) {
      L.events.forEach(function (ev) {
        var port = portsByAnchor[ev.anchor];
        if (!port) return;
        connLen += Math.abs(port.x - laneCx[li])
          + Math.abs(port.portY - port.y);
        travelLen += Math.abs(port.portY - port.y);
        if (Math.abs(port.portY - port.y) > 0.5) bentN++;
      });
      /* the per-line terminal tags' room below the lane's
         bottom junction */
      var reserve = laneBottomReserve(L, laneAssign[li], false);
      if (reserve > H) H = reserve;
    });
    /* the natural size score, kept for reporting; the
       candidates themselves compete in display pixels
       (below), because a wider, shorter column layout
       can occupy less of the phone screen than the
       one-column stack it replaces even though its
       natural size score is worse — judging that pair
       in natural pixels is what collapsed the rotor
       plan onto a left-edge backbone. A bent
       connector (junction height off the port height:
       two extra corners and a channel vertical) pays a
       flat corner charge on top of its travel, in every
       layout, so a candidate never wins by trading a
       straight run for a small jog */
    var crossN = countCrossings(portsByAnchor,
      bus.lanes.map(function (_, li) {
        return laneCx[laneOrder.indexOf(li)];
      }));
    var score = H + 0.45 * W + 0.02 * connLen + bentN * 40
      + (colSet.length === 2 && W > 1700 ? (W - 1700) * 0.5 : 0);
    /* every candidate is judged in display pixels:
       the height the fitted diagram occupies on
       screen, plus a charge for shrinking below natural
       size (a tenth of scale costs three tenths of the
       display width in height), plus its channel travel.
       Connector length is not charged again here — a
       wider diagram's connectors are longer by
       construction, and the shrink charge already prices
       the width */
    var fit = availW ? availW / W : 1;
    /* at phone width shrinking below natural size is
       priced hard (the fitted text is already small);
       on a wide display spending the width on another
       column is the point, so the same shrink costs a
       third as much and three columns can win */
    var shrinkW = availW >= 900 ? 1 : 3;
    var displayScore = H * fit
      + shrinkW * (availW || 0) * Math.max(0, 1 - fit)
      + 0.02 * travelLen * fit
      + 0.04 * connLen * fit
      + bentN * 40 * fit
      + crossN * CROSS_W * fit;
    /* the STEP-order charge, in natural pixels (the
       display form is the same charge at the fitted
       scale): the share of plate pairs whose column order
       runs against STEP order, priced at 3.2 diagram
       widths for a fully reversed reading, plus a charge
       for the first plate not starting in the leftmost
       column or the last not ending in the rightmost
       (0.35 widths each, scaled by how many columns it
       misses by), plus the last plate's bottom falling
       short of the diagram's bottom and the first plate
       starting below the top. A contiguous chunk
       assignment pays none of the pair charge; the plain
       greedy zigzag pays for every pair it crosses, so
       it only wins when ordering the STEPs would stretch
       the diagram by more than the charge */
    var ranks = placed.map(function (pl) {
      return colSet.indexOf(pl.col);
    });
    var invPairs = 0, allPairs = 0, pi, pj;
    for (pi = 0; pi < ranks.length; pi++) {
      for (pj = pi + 1; pj < ranks.length; pj++) {
        allPairs++;
        if (ranks[pi] > ranks[pj]) invPairs++;
      }
    }
    var invRate = allPairs ? invPairs / allPairs : 0;
    var rankSpan = Math.max(1, colSet.length - 1);
    var firstPl = placed[0], lastPlaced = placed[placed.length - 1];
    var lastBottomGap = Math.max(0,
      H - (lastPlaced.top + lastPlaced.model.height));
    var firstTopGap = Math.max(0, firstPl.top - padTop);
    var orderPenalty = W * (3.2 * invRate
        + 0.35 * (ranks[0] / rankSpan
          + (colSet.length - 1 - ranks[ranks.length - 1])
            / rankSpan))
      + 0.35 * (lastBottomGap + firstTopGap);
    var flow = flowMetrics(placed, ranks, portsByAnchor,
      orderedLanes, laneCx, W);
    orderPenalty += flow.penalty;
    /* device totals follow the placed assignment (see
       assignAllLanes): a shared junction is one device,
       and a parallel spine's junctions count per line.
       The caller takes this correction off the totals */
    var coSaved = assigned.coSaved;
    return { cols: colSet.length, distributed: false,
      /* the assignment is part of the key: a width change
         can pick a different assignment inside the same
         column set, and the re-layout check must see it */
      key: colSet.join(",") + "|" + placed.map(function (pl) {
        return pl.col;
      }).join(","),
      placed: placed, W: W, H: H, gutterX: gutterX,
      laneCx: laneCx, orderedLanes: orderedLanes,
      laneAssign: laneAssign,
      portsByAnchor: portsByAnchor,
      plugBarsAbs: plugBarsAbs, feedBarsAbs: feedBarsAbs,
      snakeBarsAbs: snakeBarsAbsOf(placed),
      channelVerticals: channelVerticals,
      score: score, displayScore: displayScore,
      orderPenalty: orderPenalty,
      combined: score + orderPenalty,
      combinedDisplay: displayScore + orderPenalty * fit,
      connLen: Math.round(connLen),
      travelLen: Math.round(travelLen), bentN: bentN,
      crossN: crossN,
      invPairs: invPairs, allPairs: allPairs,
      flow: flow,
      lastBottomGap: lastBottomGap,
      coSaved: coSaved, colCount: colCount };
  }

  /* ---- wide placement (3+ columns): the spines leave
     the one central gutter and each lane takes the gap
     between two columns nearest its own events, so a
     flow produced and consumed on the right side of the
     diagram never travels back left to a central gutter
     and out again. Columns are ranks 0..k-1 left to
     right; gap g (1..k-1) is the strip between rank
     g-1 and rank g, holding that gap's lanes plus the
     channel verticals of connectors entering the plates
     either side of it. A plate's entry side is +1 when
     the connector enters at its left edge, -1 at its
     right: a manifold input enters from its lane's side
     and the output leaves toward its lane's side (a
     middle plate flows through, left in and right out),
     plug-in inputs share one entry side, and a connector
     whose lane sits in a farther gap threads a corridor
     through the intervening columns' gaps and runs
     vertically in the plate's entry gap — the outer
     connector of the two-column layout, generalised to
     either direction and any number of columns crossed.
     Corridor pitch, bridge masks and the shared-junction
     rule carry over; the gutter is distributed, and a
     junction is no longer forced below the item's
     previous STEP event: columns restart at the top, so
     a producer low in one column feeds a consumer high
     in the next, and forcing STEP order down the spine
     bent that connector down past the producer and back
     up its channel — a small wasteful jog at the spine.
     Instead a connector whose lane sits in the plate's
     entry gap runs straight in at its port height, the
     spine segment between two junctions carries the net
     supply from above (upward when the producer sits
     below its consumer; see assignLane), and only a
     connector crossing columns bends through a corridor
     near its port height. The same distributed placement
     also stands as a two-column candidate at phone
     width, where the central-gutter placement's event
     order serialises the right column below the left
     column's producers (or zigzags the STEP order to
     avoid that): one gap, every spine in it, columns
     reading top-left to bottom-right ---- */
  function laneSideOf(gap, rank) { return gap <= rank ? 1 : -1; }
  function entryGapOf(side, rank) { return side > 0 ? rank : rank + 1; }
  function crossedCols(gap, entryGap) {
    var cols = [], r;
    for (r = Math.min(gap, entryGap);
         r < Math.max(gap, entryGap); r++) cols.push(r);
    return cols;
  }
  function portEntrySide(model, orient, port) {
    if (port.plug) {
      return port.kind === "tap" ? orient.inSide : orient.outSide;
    }
    if (model.kind === "stage" && port.kind === "merge"
        && !port.by) return orient.outSide;
    return orient.itemSide[port.item] || orient.inSide;
  }
  /* each lane to the gap its events cross fewest columns
     to reach; a plug-in port's entry side is the plate's
     shared one, so a lane on the plate's far side pays
     the wrap around the plate as well as the crossing.
     Lanes are placed in bus order with a small congestion
     charge per lane already in a gap, so the gaps share
     the label room instead of one strip taking every
     spine its events merely tolerate */
  function assignLanes(colSet, ranks, orients) {
    var k = colSet.length, laneGap = [], gapCount = {};
    var order = bus.lanes.map(function (_, li) { return li; })
      .sort(function (a, b) {
        return bus.lanes[a].firstStep - bus.lanes[b].firstStep
          || bus.lanes[b].total - bus.lanes[a].total;
      });
    order.forEach(function (li) {
      var L = bus.lanes[li], best = null;
      var firstRank = L.events.length
        ? ranks[anchorModel[L.events[0].anchor]] : 0;
      var pref = Math.max(1, Math.min(k - 1, firstRank + 1));
      for (var g = 1; g < k; g++) {
        var cost = (gapCount[g] || 0) * 0.06
          + Math.abs(g - pref) * 0.01;
        L.events.forEach(function (ev) {
          var idx = anchorModel[ev.anchor], rank = ranks[idx];
          var port = anchorPort[ev.anchor];
          var dist = Math.abs(g - 0.5 - rank) * 0.06;
          if (orients && port && port.plug) {
            var side = port.kind === "tap"
              ? orients[idx].inSide : orients[idx].outSide;
            var e = entryGapOf(side, rank);
            var wrap = (g <= rank) !== (e <= rank);
            cost += crossedCols(g, e).length * 2
              + (wrap ? 1.4 : 0) + dist;
          } else {
            var e2 = g <= rank ? rank : rank + 1;
            cost += Math.abs(g - e2) * 2 + dist;
          }
        });
        if (!best || cost < best.cost) best = { g: g, cost: cost };
      }
      laneGap[li] = best.g;
      gapCount[best.g] = (gapCount[best.g] || 0) + 1;
    });
    return laneGap;
  }
  /* a plate's entry sides from where its lanes landed:
     the plug-in side is the majority of its inputs (edge
     columns have only the inward gap), the output side
     is its output lane's side, and every manifold item
     keeps its own lane's side */
  function computeOrients(colSet, ranks, laneGap) {
    var k = colSet.length;
    return models.map(function (model, idx) {
      var rank = ranks[idx], itemSide = {}, inVotes = 0;
      var outSide = null;
      model.ports.forEach(function (port) {
        if (!isEvent[port.anchor]) return;
        var side = laneSideOf(laneGap[anchorLane[port.anchor]],
          rank);
        itemSide[port.item] = side;
        if (port.kind === "tap") {
          inVotes += side * (port.plug ? 2 : 0.5);
        } else if (model.kind === "stage" && !port.by) {
          outSide = side;
        }
      });
      var inSide = rank === 0 ? -1
        : rank === k - 1 ? 1
        : inVotes > 0 ? 1 : inVotes < 0 ? -1
        : outSide ? -outSide : 1;
      if (outSide == null) {
        outSide = rank === 0 ? -1 : rank === k - 1 ? 1 : inSide;
      }
      if (model.kind !== "stage") {
        if (model.kind === "gen") outSide = inSide;
        else inSide = outSide;
      }
      return { inSide: inSide, outSide: outSide,
        itemSide: itemSide };
    });
  }
  function scheduleWide(colSet, ranks, gaps) {
    var k = colSet.length;
    var laneGap = gaps || assignLanes(colSet, ranks, null);
    var orients = computeOrients(colSet, ranks, laneGap);
    if (!gaps) {
      laneGap = assignLanes(colSet, ranks, orients);
      orients = computeOrients(colSet, ranks, laneGap);
    }
    var colBottom = [], colW = [], colCount = [], colSpans = [];
    var r;
    for (r = 0; r < k; r++) {
      colBottom[r] = padTop; colW[r] = 0; colCount[r] = 0;
      colSpans[r] = [];
    }
    var placedPort = {}, corridors = [];
    /* the same junctions by lane, in placing order */
    var laneJunctions = bus.lanes.map(function () { return []; });
    function coversCorridor(rank, top, height) {
      return corridors.some(function (c) {
        return c.cols.indexOf(rank) >= 0
          && c.jy > top - 7 && c.jy < top + height + 7;
      });
    }
    function pushPastCorridors(rank, top, height) {
      var moved = true;
      while (moved) {
        moved = false;
        corridors.forEach(function (c) {
          if (c.cols.indexOf(rank) >= 0
              && c.jy > top - 7 && c.jy < top + height + 7) {
            top = c.jy + 8; moved = true;
          }
        });
      }
      return top;
    }
    /* one corridor's junction height, as chooseCorridor
       above but threading every crossed column's gaps at
       once (the plate's own column included when a
       plug-in connector wraps around it) */
    function chooseCorridorWide(cols, gaps, portY, minY,
        ownSpan, taken) {
      var spans = [];
      cols.forEach(function (c) {
        colSpans[c].forEach(function (sp) { spans.push(sp); });
      });
      if (ownSpan) spans.push(ownSpan);
      var reserved = corridors.concat(taken)
        .filter(function (c) {
          return c.cols.some(function (x) {
              return cols.indexOf(x) >= 0;
            })
            || (c.gaps && c.gaps.some(function (x) {
              return gaps.indexOf(x) >= 0;
            }));
        }).map(function (c) { return c.jy; });
      function feasible(jy) {
        if (jy < minY) return false;
        var i;
        for (i = 0; i < spans.length; i++) {
          if (jy > spans[i][0] - 7 && jy < spans[i][1] + 7) {
            return false;
          }
        }
        for (i = 0; i < reserved.length; i++) {
          if (Math.abs(jy - reserved[i]) < 14) return false;
        }
        return true;
      }
      var cands = [Math.max(portY, minY), minY], floor = minY;
      spans.forEach(function (sp) {
        cands.push(sp[0] - 7, sp[1] + 7);
        floor = Math.max(floor, sp[1] + 7);
      });
      reserved.forEach(function (jy) {
        cands.push(jy - 14, jy + 14);
        floor = Math.max(floor, jy + 14);
      });
      cands.push(floor);
      var innerBottom = padTop;
      cols.forEach(function (c) {
        innerBottom = Math.max(innerBottom,
          colBottom[c] - LAY.gap);
      });
      var best = null;
      cands.forEach(function (jy) {
        var cost = Math.abs(jy - portY)
          + (jy > innerBottom + 7 ? 36 : 0);
        if ((!best || cost < best.cost
            || (cost === best.cost && jy < best.jy))
            && feasible(jy)) {
          best = { jy: jy, cost: cost };
        }
      });
      return best.jy;
    }
    var prevTop = null;
    var placed = models.map(function (model, idx) {
      var rank = ranks[idx], orient = orients[idx];
      var eports = model.ports
        .filter(function (p) { return isEvent[p.anchor]; })
        .map(function (port) {
          var li = anchorLane[port.anchor];
          var gap = laneGap[li];
          var side = portEntrySide(model, orient, port);
          var entryGap = entryGapOf(side, rank);
          return { port: port, lane: li, gap: gap, side: side,
            entryGap: entryGap, adjacent: gap === entryGap,
            crossed: crossedCols(gap, entryGap) };
        })
        .sort(function (a, b) {
          return (anchorEv[a.port.anchor].sub || 0)
            - (anchorEv[b.port.anchor].sub || 0);
        });
      /* the plate stacks at its column's bottom; its
         connectors run straight in at their port heights
         (or bend through a corridor near them), wherever
         the item's other junctions already sit */
      var tops = [{ top: colBottom[rank], aligned: false }];
      /* a port that would land almost level with an
         existing junction of its own lane — close enough
         for the two horizontals and their markers to
         collide, not level enough to be one junction —
         may instead drop the plate so the port meets
         that junction exactly (one shared junction, the
         plate moves, never the port), or drop it one
         event separation clear below the junction and
         run straight in at its own junction. Both drops
         are priced against the bent connector they avoid
         below, corner charge included, so a small jog
         beside the plate never beats the straight run */
      eports.forEach(function (ep) {
        if (!ep.adjacent) return;
        laneJunctions[ep.lane].forEach(function (prev) {
          var portY = colBottom[rank] + ep.port.dy;
          if (Math.abs(portY - prev.y) < 0.5
              || Math.abs(portY - prev.y) >= LAY.eventSep) {
            return;
          }
          var alignTop = prev.y - ep.port.dy;
          /* the gap above the plate may be borrowed to
             raise it level with the junction, keeping a
             few pixels between plates, as in the narrow
             placement */
          if (alignTop >= Math.max(padTop,
                colBottom[rank] - LAY.gap + 6)
              && !coversCorridor(rank, alignTop,
                model.height)) {
            tops.push({ top: alignTop, aligned: true });
          }
          if (Math.abs(portY - prev.y) < 14) {
            var clearTop = prev.y + LAY.eventSep
              - ep.port.dy;
            if (clearTop > colBottom[rank]) {
              tops.push({ top: clearTop, aligned: false });
            }
          }
        });
      });
      var best = null;
      tops.forEach(function (cand) {
        var top = cand.aligned ? cand.top
          : pushPastCorridors(rank, cand.top, model.height);
        var jys = {}, taken = [];
        var travel = 0, crossN = 0, bentN = 0, sharedN = 0;
        var directSet = {};
        eports.forEach(function (ep) {
          var portY = top + ep.port.dy, jy;
          if (ep.adjacent) {
            /* straight in at the port height, unless an
               existing junction of the same lane sits
               almost level with it (see the aligned tops
               above): then the junction steps one event
               separation clear of it and the connector
               bends through the entry gap, rather than
               two horizontals merging into one smudge */
            var near = null;
            laneJunctions[ep.lane].forEach(function (prev) {
              var d = Math.abs(portY - prev.y);
              if (d > 0.5 && d < 14
                  && (!near || d < near.d)) {
                near = { y: prev.y, d: d };
              }
            });
            /* consecutive taps on opposite sides of the
               spine, both splits, landing almost level
               share one splitter (the central layout's
               rule, corner charge included): the junction
               stays at the previous branch's height and
               this connector bends through the entry gap
               to its port, instead of two markers merging
               into one smudge. Farther apart than the
               markers need, the tap takes its own junction
               and runs straight in — the bend's two
               corners cost more than the splitter saved */
            var shareY = null;
            var prevAnchor = coPrev[ep.port.anchor];
            if (prevAnchor && placedPort[prevAnchor]) {
              var ev = anchorEv[ep.port.anchor];
              var prevEv = anchorEv[prevAnchor];
              var prevP = placedPort[prevAnchor];
              if (ev && prevEv && ev.kind === "tap"
                  && prevEv.kind === "tap"
                  && ev.junction === "split"
                  && prevEv.junction === "split"
                  && prevP.lane === ep.lane
                  && prevP.side === -ep.side
                  && Math.abs(portY - prevP.y) > 0.5
                  && Math.abs(portY - prevP.y) < 14) {
                shareY = prevP.y;
              }
            }
            if (shareY != null) {
              jy = shareY;
              travel += Math.abs(jy - portY);
              bentN++;
            } else if (near) {
              jy = near.y + (portY > near.y
                ? LAY.eventSep : -LAY.eventSep);
              travel += Math.abs(jy - portY);
              bentN++;
            } else {
              jy = portY;
              directSet[ep.port.anchor] = true;
              /* level with the previous tap on the
                 opposite side: one splitter serves both,
                 which the candidate price credits (a bent
                 share above keeps its old price, corners
                 included, so only the straight share
                 gains) */
              var sp = coPrev[ep.port.anchor]
                && placedPort[coPrev[ep.port.anchor]];
              var sev = anchorEv[ep.port.anchor];
              var spev = coPrev[ep.port.anchor]
                && anchorEv[coPrev[ep.port.anchor]];
              if (sp && sev && spev
                  && sev.junction === "split"
                  && spev.junction === "split"
                  && sp.side === -ep.side
                  && Math.abs(sp.y - jy) <= 0.5) sharedN++;
            }
            taken.push({ jy: jy, cols: [], gaps: [ep.gap] });
          } else {
            var gaps = [];
            for (var gg = Math.min(ep.gap, ep.entryGap);
                 gg <= Math.max(ep.gap, ep.entryGap); gg++) {
              gaps.push(gg);
            }
            jy = chooseCorridorWide(ep.crossed, gaps, portY,
              24,
              ep.crossed.indexOf(rank) >= 0
                ? [top, top + model.height] : null,
              taken);
            taken.push({ jy: jy, cols: ep.crossed, gaps: gaps });
            travel += Math.abs(jy - portY);
            crossN += ep.crossed.length;
            bentN++;
          }
          jys[ep.port.anchor] = jy;
        });
        /* a bent connector pays for its two extra corners
           here as well as in the candidate score, so
           dropping the plate to meet a junction straight
           wins over a small jog beside it */
        var cost = top + model.height
          + Math.max(0, model.width - colW[rank]) * 0.5
          + travel * 0.35 + crossN * 70 + bentN * 64
          - sharedN * DEVICE_W
          + (top < colBottom[rank]
              ? (colBottom[rank] - top) * 3 : 0)
          + (prevTop != null
            ? Math.max(0, prevTop - top) * 0.15 : 0);
        if (!best || cost < best.cost) {
          best = { top: top, jys: jys, taken: taken,
            directSet: directSet, cost: cost };
        }
      });
      colBottom[rank] = best.top + model.height + LAY.gap;
      colW[rank] = Math.max(colW[rank], model.width);
      colCount[rank]++;
      colSpans[rank].push([best.top, best.top + model.height]);
      best.taken.forEach(function (c) { corridors.push(c); });
      prevTop = best.top;
      eports.forEach(function (ep) {
        var jy = best.jys[ep.port.anchor];
        placedPort[ep.port.anchor] = { y: jy, side: ep.side,
          gap: ep.gap, lane: ep.lane,
          direct: !!best.directSet[ep.port.anchor],
          rank: rank };
        laneJunctions[ep.lane].push(placedPort[ep.port.anchor]);
      });
      return { model: model, side: orient.inSide,
        col: colSet[rank], rank: rank, top: best.top,
        jys: best.jys, orient: orient, eports: eports };
    });
    /* end at the bottom-right, as the outer column does
       above: settle the last column down to the diagram's
       bottom. A junction in the plate's own entry gap
       moves with its plate, so its connector stays one
       straight horizontal; only a corridor junction,
       which threads other columns' plate gaps, keeps the
       height it was chosen at */
    if (placed.length && ranks[ranks.length - 1] === k - 1) {
      var hEst = padTop;
      colBottom.forEach(function (b) {
        hEst = Math.max(hEst, b - LAY.gap);
      });
      placed.forEach(function (pl) {
        Object.keys(pl.jys).forEach(function (a) {
          hEst = Math.max(hEst, pl.jys[a] + 8);
        });
      });
      var slack = hEst - (colBottom[k - 1] - LAY.gap);
      if (slack > 20) {
        var shiftPorts = [], otherJys = [];
        placed.forEach(function (pl) {
          pl.eports.forEach(function (ep) {
            if (pl.rank === k - 1) {
              shiftPorts.push({ anchor: ep.port.anchor,
                y: pl.top + ep.port.dy });
            } else if (ep.entryGap === k - 1
                || ep.gap === k - 1) {
              otherJys.push(pl.jys[ep.port.anchor]);
            }
          });
        });
        otherJys.sort(function (a, b) { return a - b; });
        function minClear(shift) {
          var m = Infinity;
          shiftPorts.forEach(function (sp) {
            /* the nearest height stands beside the port's place
               in the sorted list */
            var y = sp.y + shift, lo = 0, hi = otherJys.length;
            while (lo < hi) {
              var mid = (lo + hi) >> 1;
              if (otherJys[mid] < y) lo = mid + 1; else hi = mid;
            }
            if (lo < otherJys.length) m = Math.min(m, otherJys[lo] - y);
            if (lo > 0) m = Math.min(m, y - otherJys[lo - 1]);
          });
          return m;
        }
        var chosen = 0, fallback = 0, fallbackClear = -1, sh;
        for (sh = slack; sh >= Math.max(0, slack - 160); sh -= 4) {
          var clear = minClear(sh);
          if (clear >= 7) { chosen = sh; break; }
          if (clear > fallbackClear) {
            fallbackClear = clear; fallback = sh;
          }
          if (sh === 0) break;
        }
        if (!chosen && fallbackClear >= 4) chosen = fallback;
        if (chosen > 0) {
          placed.forEach(function (pl) {
            if (pl.rank === k - 1) pl.top += chosen;
          });
          colBottom[k - 1] += chosen;
          var moved = [];
          placed.forEach(function (pl) {
            if (pl.rank !== k - 1) return;
            pl.eports.forEach(function (ep) {
              if (!ep.adjacent) return;
              pl.jys[ep.port.anchor] = pl.top + ep.port.dy;
              moved.push({ pl: pl, ep: ep });
            });
          });
          moved.forEach(function (mv) {
            var jy = mv.pl.jys[mv.ep.port.anchor], near = null;
            /* a shared splitter keeps its junction at the
               partner branch's height through the shift
               only while the port stays almost level with
               it; farther apart the tap takes its own
               junction and runs straight in, as at
               placement */
            var partner = coPrev[mv.ep.port.anchor] || null;
            if (!partner) {
              Object.keys(coPrev).forEach(function (a) {
                if (coPrev[a] === mv.ep.port.anchor) partner = a;
              });
            }
            if (partner) {
              var partnerJy = null;
              placed.forEach(function (pl) {
                if (pl.jys[partner] != null) {
                  partnerJy = pl.jys[partner];
                }
              });
              var evA = anchorEv[mv.ep.port.anchor];
              var evB = anchorEv[partner];
              if (partnerJy != null && evA && evB
                  && evA.kind === "tap" && evB.kind === "tap"
                  && evA.junction === "split"
                  && evB.junction === "split"
                  && Math.abs(jy - partnerJy) < 14) {
                mv.pl.jys[mv.ep.port.anchor] = partnerJy;
                return;
              }
            }
            placed.forEach(function (pl) {
              pl.eports.forEach(function (ep) {
                if (ep.lane !== mv.ep.lane
                    || ep.port.anchor === mv.ep.port.anchor) {
                  return;
                }
                var d = Math.abs(jy - pl.jys[ep.port.anchor]);
                if (d > 0.5 && d < 14
                    && (!near || d < near.d)) {
                  near = { y: pl.jys[ep.port.anchor], d: d };
                }
              });
            });
            if (near) {
              mv.pl.jys[mv.ep.port.anchor] = near.y
                + (jy > near.y ? LAY.eventSep : -LAY.eventSep);
            }
          });
        }
      }
    }
    var colCountByCol = {};
    colSet.forEach(function (c, i) { colCountByCol[c] = colCount[i]; });
    var done = finalizeWide(colSet, placed, colW, colCountByCol,
      colBottom, laneGap);
    done.wide = { colSet: colSet, ranks: ranks, gaps: laneGap };
    done.redo = function () {
      return scheduleWide(colSet, ranks, laneGap);
    };
    return done;
  }
  function finalizeWide(colSet, placed, colW, colCount,
      colBottom, laneGap) {
    var k = colSet.length;
    /* lane order inside each gap: lanes whose events sit
       mostly in the column left of the gap take its left
       lanes, then the crossing-first insertion pass (see
       orderLanesNoCross) */
    var lanesByGap = {}, g;
    for (g = 1; g < k; g++) lanesByGap[g] = [];
    bus.lanes.forEach(function (L, li) {
      lanesByGap[laneGap[li]].push(li);
    });
    var epByAnchorAll = {};
    placed.forEach(function (pl) {
      pl.eports.forEach(function (ep) {
        epByAnchorAll[ep.port.anchor] = ep;
      });
    });
    var laneGeom = bus.lanes.map(function (L, li) {
      var ys = [], conns = [];
      L.events.forEach(function (ev) {
        var idx = anchorModel[ev.anchor];
        var pl = placed[idx];
        var ep = epByAnchorAll[ev.anchor];
        var jy = pl.jys[ev.anchor];
        ys.push(jy);
        conns.push({ y: jy, n: evLines(L, ev),
          dir: ep.entryGap > laneGap[li] ? 1
            : ep.entryGap < laneGap[li] ? -1
            : ep.side > 0 ? 1 : -1 });
      });
      return { n: L.nLines,
        y0: ys.length ? Math.min.apply(null, ys) : 0,
        y1: ys.length ? Math.max.apply(null, ys) : 0,
        conns: conns };
    });
    var lanePos = {};
    for (g = 1; g < k; g++) {
      var order = lanesByGap[g].slice().sort(function (a, b) {
        function bary(li) {
          var sum = 0;
          bus.lanes[li].events.forEach(function (ev) {
            sum += placed[anchorModel[ev.anchor]].rank
              - (g - 0.5);
          });
          return sum / Math.max(1, bus.lanes[li].events.length);
        }
        return bary(a) - bary(b)
          || bus.lanes[a].firstStep - bus.lanes[b].firstStep
          || bus.lanes[b].total - bus.lanes[a].total;
      });
      order = orderLanesNoCross(order, laneGeom, 0);
      lanesByGap[g] = order;
      order.forEach(function (li, i) { lanePos[li] = i; });
    }
    /* channel verticals per entry gap and side, interval
       coloured so no two share an x; each gap strip is
       [verticals entering the left plate | lanes |
       verticals entering the right plate] */
    var vLane = {}, vCount = {};
    var runGroups = {};
    placed.forEach(function (pl) {
      pl.eports.forEach(function (ep) {
        var jy = pl.jys[ep.port.anchor];
        var portY = pl.top + ep.port.dy;
        if (ep.adjacent && Math.abs(jy - portY) <= 0.5) return;
        var key = ep.entryGap + ":" + ep.side;
        (runGroups[key] = runGroups[key] || []).push({
          anchor: ep.port.anchor,
          y0: Math.min(jy, portY), y1: Math.max(jy, portY)
        });
      });
    });
    Object.keys(runGroups).forEach(function (key) {
      var runs = runGroups[key].sort(function (a, b) {
        return a.y0 - b.y0 || a.y1 - b.y1;
      });
      var laneEnds = [];
      runs.forEach(function (run) {
        var lane = 0;
        while (lane < laneEnds.length
            && laneEnds[lane] > run.y0 - 8) lane++;
        laneEnds[lane] = run.y1;
        vLane[run.anchor] = lane;
      });
      vCount[key] = laneEnds.length;
    });
    var gapW = {}, gapX = {}, leftZone = {}, rightZone = {};
    for (g = 1; g < k; g++) {
      var lc = vCount[g + ":-1"] || 0;
      var rc = vCount[g + ":1"] || 0;
      leftZone[g] = lc ? 14 + lc * 14 : 8;
      rightZone[g] = rc ? 14 + rc * 14 : 8;
      var lanesW = lanesByGap[g].length
        ? lanesByGap[g].reduce(function (s, li) {
            return s + bus.lanes[li].width;
          }, 0) + 8 : 8;
      gapW[g] = Math.max(60, leftZone[g] + lanesW + rightZone[g]);
    }
    var colX = [], x = 0, rank;
    for (rank = 0; rank < k; rank++) {
      colX[rank] = x;
      x += colW[rank];
      if (rank < k - 1) {
        gapX[rank + 1] = x;
        x += gapW[rank + 1];
      }
    }
    var W = x, H = padTop;
    colBottom.forEach(function (b) {
      H = Math.max(H, b - LAY.gap);
    });
    var cxByLane = bus.lanes.map(function (L, li) {
      var gg = laneGap[li], off = 0;
      lanesByGap[gg].forEach(function (qi) {
        if (lanePos[qi] < lanePos[li]) off += bus.lanes[qi].width;
      });
      return gapX[gg] + leftZone[gg] + 4 + off + L.width / 2;
    });
    var orderedIdx = bus.lanes.map(function (_, li) { return li; })
      .sort(function (a, b) {
        return laneGap[a] - laneGap[b] || lanePos[a] - lanePos[b];
      });
    var orderedLanes = orderedIdx.map(function (li) {
      return bus.lanes[li];
    });
    var laneCx = orderedIdx.map(function (li) {
      return cxByLane[li];
    });
    var portsByAnchor = {}, plugBarsAbs = [], feedBarsAbs = [];
    var channelVerticals = [];
    placed.forEach(function (pl) {
      /* a plate hugs the gap its connectors use: all
         connectors on one side align that edge flush
         with the column's, so the runs to the spines
         stay short; a through plate (connectors both
         sides) centres in its column */
      var useLeft = pl.eports.some(function (ep) {
        return ep.side > 0;
      });
      var useRight = pl.eports.some(function (ep) {
        return ep.side < 0;
      });
      pl.left = colX[pl.rank] + (useLeft && !useRight ? 0
        : useRight && !useLeft
          ? colW[pl.rank] - pl.model.width
          : (colW[pl.rank] - pl.model.width) / 2);
      var epByAnchor = {};
      pl.eports.forEach(function (ep) {
        epByAnchor[ep.port.anchor] = ep;
      });
      pl.model.ports.forEach(function (port) {
        var ep = epByAnchor[port.anchor];
        var side = ep ? ep.side
          : portEntrySide(pl.model, pl.orient, port);
        var jy = ep ? pl.jys[port.anchor] : pl.top + port.dy;
        var portY = pl.top + port.dy;
        var vx = null;
        if (ep && vLane[port.anchor] != null) {
          vx = side > 0
            ? gapX[ep.entryGap] + gapW[ep.entryGap]
              - rightZone[ep.entryGap] + 14
              + vLane[port.anchor] * 14
            : gapX[ep.entryGap] + 14 + vLane[port.anchor] * 14;
          channelVerticals.push({ x: vx,
            y0: Math.min(jy, portY),
            y1: Math.max(jy, portY) });
        }
        portsByAnchor[port.anchor] = {
          x: pl.left + (side > 0 ? port.dxR : port.dxL),
          y: jy, portY: portY, vx: vx,
          edgeX: pl.left + (side > 0 ? 0 : pl.model.width),
          side: side, col: pl.col, kind: port.kind,
          direct: !!(ep && ep.adjacent
            && Math.abs(jy - portY) <= 0.5),
          plug: !!port.plug,
          barX: port.barDxR != null
            ? pl.left + (side > 0 ? port.barDxR : port.barDxL)
            : null
        };
        if (jy + 8 > H) H = jy + 8;
      });
      pl.model.plugBars.forEach(function (pb) {
        plugBarsAbs.push({
          x: pl.left + (pl.orient.inSide > 0 ? pb.dxR : pb.dxL),
          y0: pl.top + pb.dy0, y1: pl.top + pb.dy1
        });
      });
      (pl.model.feedBars || []).forEach(function (bar) {
        var barSide = bar.kind === "in"
          ? (bar.entryPlug ? pl.orient.inSide
            : pl.orient.itemSide[bar.item] || pl.orient.inSide)
          : pl.orient.outSide;
        feedBarsAbs.push({
          kind: bar.kind, item: bar.item, fluid: bar.fluid,
          side: barSide, term: bar.term,
          dropTree: !!bar.dropTree, entryY: pl.top + bar.entryDy,
          x: pl.left + (barSide > 0 ? bar.dxR : bar.dxL),
          y0: pl.top + bar.y0, y1: pl.top + bar.y1,
          branches: bar.branches.map(function (br) {
            var bx = pl.left + (barSide > 0 ? br.dxR : br.dxL);
            var barX = pl.left + (barSide > 0 ? bar.dxR : bar.dxL);
            return {
              x: bx,
              y: pl.top + br.dy, plug: br.plug, rate: br.rate,
              marker: br.marker, splitMark: !!br.splitMark,
              markerFlip: !!br.markerFlip,
              markerY: br.markerDy != null ? pl.top + br.markerDy : null,
              markerX: br.markerAtPort
                ? bx + (br.markerOff
                    ? Math.sign(barX - bx) * br.markerOff : 0)
                : null
            };
          }),
          segs: bar.segs.map(function (sg) {
            return { y0: pl.top + sg.y0, y1: pl.top + sg.y1,
              flow: sg.flow };
          })
        });
      });
    });
    var connLen = 0, travelLen = 0, bentN = 0;
    bus.lanes.forEach(function (L, li) {
      L.events.forEach(function (ev) {
        var port = portsByAnchor[ev.anchor];
        if (!port) return;
        var targetX = port.barX != null ? port.barX : port.x;
        connLen += (port.vx != null
            ? Math.abs(port.vx - cxByLane[li])
              + Math.abs(targetX - port.vx)
            : Math.abs(targetX - cxByLane[li]))
          + Math.abs(port.portY - port.y);
        travelLen += Math.abs(port.portY - port.y);
        if (Math.abs(port.portY - port.y) > 0.5) bentN++;
      });
    });
    /* the exit / surplus tags leave each line's bottom
       end, and a lane whose supply enters nearer that end
       carries its head chip and per-line tags below it
       (see busOverlayHtml): reserve both in the height */
    var assignedWide = assignAllLanes(portsByAnchor);
    bus.lanes.forEach(function (L, li) {
      var reserve = laneBottomReserve(L,
        assignedWide.byBus[li], true);
      if (reserve > H) H = reserve;
    });
    /* size score plus the same flat corner charge per
       bent connector as the central-gutter layout */
    var crossN = countCrossings(portsByAnchor, cxByLane);
    var score = H + 0.45 * W + 0.02 * connLen + bentN * 40;
    var fit = availW ? availW / W : 1;
    /* at phone width shrinking below natural size is
       priced hard (the fitted text is already small);
       on a wide display spending the width on another
       column is the point, so the same shrink costs a
       third as much and three columns can win */
    var shrinkW = availW >= 900 ? 1 : 3;
    var displayScore = H * fit
      + shrinkW * (availW || 0) * Math.max(0, 1 - fit)
      + 0.02 * travelLen * fit
      + 0.04 * connLen * fit
      + bentN * 40 * fit
      + crossN * CROSS_W * fit;
    var ranks = placed.map(function (pl) { return pl.rank; });
    var invPairs = 0, allPairs = 0, pi, pj;
    for (pi = 0; pi < ranks.length; pi++) {
      for (pj = pi + 1; pj < ranks.length; pj++) {
        allPairs++;
        if (ranks[pi] > ranks[pj]) invPairs++;
      }
    }
    var invRate = allPairs ? invPairs / allPairs : 0;
    var rankSpan = Math.max(1, k - 1);
    var firstPl = placed[0];
    var lastPlaced = placed[placed.length - 1];
    var lastBottomGap = Math.max(0,
      H - (lastPlaced.top + lastPlaced.model.height));
    var firstTopGap = Math.max(0, firstPl.top - padTop);
    var orderPenalty = W * (3.2 * invRate
        + 0.35 * (ranks[0] / rankSpan
          + (k - 1 - ranks[ranks.length - 1]) / rankSpan))
      + 0.35 * (lastBottomGap + firstTopGap);
    var flow = flowMetrics(placed, ranks, portsByAnchor,
      orderedLanes, laneCx, W);
    orderPenalty += flow.penalty;
    /* device totals follow the placed assignment (see
       assignAllLanes): the bus model counted junctions in
       STEP order, the wide spine meets them in height
       order across its parallel lines. coSaved is the
       difference (negative when the geometry needs a
       device the STEP-order count did not) */
    var coSaved = assignedWide.coSaved;
    return { cols: k, distributed: true,
      key: colSet.join(",") + "|" + placed.map(function (pl) {
        return pl.col;
      }).join(",") + "|" + laneGap.join(","),
      placed: placed, W: W, H: H,
      gutterX: gapX[1] || 0,
      laneCx: laneCx, orderedLanes: orderedLanes,
      laneAssign: orderedIdx.map(function (li) {
        return assignedWide.byBus[li];
      }),
      laneGap: orderedIdx.map(function (li) {
        return laneGap[li];
      }),
      portsByAnchor: portsByAnchor,
      plugBarsAbs: plugBarsAbs, feedBarsAbs: feedBarsAbs,
      snakeBarsAbs: snakeBarsAbsOf(placed),
      channelVerticals: channelVerticals,
      score: score, displayScore: displayScore,
      orderPenalty: orderPenalty,
      combined: score + orderPenalty,
      combinedDisplay: displayScore + orderPenalty * fit,
      connLen: Math.round(connLen),
      travelLen: Math.round(travelLen), bentN: bentN,
      crossN: crossN,
      invPairs: invPairs, allPairs: allPairs,
      flow: flow,
      lastBottomGap: lastBottomGap,
      coSaved: coSaved, colCount: colCount };
  }

  /* the chunk assignment for a column set: cut the STEP
     sequence into one contiguous run per column, the cut
     points chosen so the tallest run (by plate height)
     is as short as possible, ties toward the more even
     runs. Reading the columns left to right then reads
     the STEPs in order, first plate top-left, last plate
     in the rightmost column */
  function chunkAssign(colSet, outerWeight) {
    var n = models.length, k = colSet.length;
    if (n < k) return null;
    /* an outer column runs in parallel with the rest —
       its plates can sit high while their junctions land
       low — where an inner chunk serialises behind the
       merges of the chunks before it, so a partition that
       loads the outer columns heavier (outerWeight > 1)
       can end shorter than the height-balanced one */
    var weightOf = colSet.map(function (c) {
      return Math.abs(c) === 2 ? (outerWeight || 1) : 1;
    });
    var prefix = [0];
    models.forEach(function (m) {
      prefix.push(prefix[prefix.length - 1]
        + m.height + LAY.gap);
    });
    var memo = {};
    function solve(i, g) {
      if (g === k) return i === n
        ? { max: 0, sq: 0, cuts: [] } : null;
      if (n - i < k - g) return null;
      var key = i + ":" + g;
      if (memo[key]) return memo[key];
      var best = null;
      for (var j = i + 1; j <= n - (k - g - 1); j++) {
        var rest = solve(j, g + 1);
        if (!rest) continue;
        var run = (prefix[j] - prefix[i]) / weightOf[g];
        var cand = { max: Math.max(run, rest.max),
          sq: run * run + rest.sq, cuts: [j].concat(rest.cuts) };
        if (!best || cand.max < best.max
            || (cand.max === best.max && cand.sq < best.sq)) {
          best = cand;
        }
      }
      memo[key] = best;
      return best;
    }
    var solved = solve(0, 0);
    if (!solved) return null;
    var assign = [], start = 0;
    solved.cuts.forEach(function (end, g) {
      for (var i = start; i < end; i++) assign[i] = colSet[g];
      start = end;
    });
    return assign;
  }
  /* every column set is scheduled several ways — the
     plain greedy fill, the STEP-order-guided fill, and
     the chunk assignments — and the set's candidate is
     whichever scores best in display pixels with the
     STEP-order and left-backbone charges included, the
     same measure the sets then compete on */
  function bestOfSet(colSet) {
    var variants;
    if (colSet.length > 2) {
      /* wide sets place by rank with the lanes spread
         over the column gaps (scheduleWide): chunk cuts
         at a few balances, plus the column assignments
         the guided greedy fills propose, re-placed under
         the distributed gutters */
      var rankOfCol = {};
      colSet.forEach(function (c, i) { rankOfCol[c] = i; });
      function ranksOf(assign) {
        return assign.map(function (c) { return rankOfCol[c]; });
      }
      variants = [];
      var seenRanks = {};
      function addWide(ranks) {
        var key = ranks.join(",");
        if (seenRanks[key]) return;
        seenRanks[key] = true;
        variants.push(scheduleWide(colSet, ranks));
      }
      /* a chunk assignment needs at least one plate per
         column; a small plan on a wide display has fewer
         plates than the widest set has columns */
      [chunkAssign(colSet), chunkAssign(colSet, 2),
       chunkAssign(colSet, 0.6)].forEach(function (assign) {
        if (assign) addWide(ranksOf(assign));
      });
      [{}, { orderWeight: 140 }, { orderWeight: 420 },
       { orderWeight: 420, backWeight: 700 }].forEach(
        function (opts) {
          var probe = schedule(colSet,
            Object.assign({ probe: true }, opts));
          addWide(probe.placed.map(function (pl) {
            return rankOfCol[pl.col];
          }));
        });
    } else if (colSet.length === 1) {
      variants = [schedule(colSet)];
    } else {
      /* two columns, both ways: the central gutter
         (event order down each spine, the right column
         cascading below the left) and the distributed
         gap (scheduleWide with one gap, columns
         restarting at the top). The distributed cuts
         are every contiguous STEP cut on a small plan;
         on a large one the cuts whose estimated fitted
         size is smallest, plus the height-balanced cut,
         so a wide plate's column is priced into the cut
         instead of balancing heights alone */
      variants = [schedule(colSet),
        schedule(colSet, { orderWeight: 140 }),
        schedule(colSet, { orderWeight: 420 }),
        schedule(colSet, { orderWeight: 420, backWeight: 700 }),
        schedule(colSet, { assign: chunkAssign(colSet) })];
      var seenRanks2 = {};
      function addWide2(ranks) {
        var key = ranks.join(",");
        if (seenRanks2[key]) return;
        seenRanks2[key] = true;
        variants.push(scheduleWide(colSet, ranks));
      }
      var n2 = models.length, cuts = [], ci;
      if (n2 <= 12) {
        for (ci = 1; ci < n2; ci++) cuts.push(ci);
      } else {
        var preH = [0], preW = [0], sufH = [], sufW = [];
        models.forEach(function (m, i) {
          preH.push(preH[i] + m.height + LAY.gap);
          preW.push(Math.max(preW[i], m.width));
        });
        sufH[n2] = 0; sufW[n2] = 0;
        for (ci = n2 - 1; ci >= 0; ci--) {
          sufH[ci] = sufH[ci + 1] + models[ci].height
            + LAY.gap;
          sufW[ci] = Math.max(sufW[ci + 1],
            models[ci].width);
        }
        var est = [];
        for (ci = 1; ci < n2; ci++) {
          var estW = preW[ci] + bus.gutterW + sufW[ci];
          var estH = Math.max(preH[ci], sufH[ci]);
          var estFit = availW ? availW / estW : 1;
          est.push({ cut: ci,
            value: estH * estFit
              + (availW >= 900 ? 1 : 3) * (availW || 0)
                * Math.max(0, 1 - estFit) });
        }
        est.sort(function (a, b) {
          return a.value - b.value || a.cut - b.cut;
        });
        cuts = est.slice(0, 6).map(function (e) {
          return e.cut;
        });
        var chunk2 = chunkAssign(colSet);
        if (chunk2) {
          var chunkCut = chunk2.indexOf(colSet[1]);
          if (chunkCut > 0) cuts.push(chunkCut);
        }
      }
      cuts.forEach(function (cut) {
        addWide2(models.map(function (_, i) {
          return i < cut ? 0 : 1;
        }));
      });
      [{ orderWeight: 420 },
       { orderWeight: 420, backWeight: 700 }].forEach(
        function (opts) {
          var probe = schedule(colSet,
            Object.assign({ probe: true }, opts));
          addWide2(probe.placed.map(function (pl) {
            return pl.col < 0 ? 0 : 1;
          }));
        });
    }
    var best = null;
    /* a candidate that leaves a column empty is not
       really that column set, however well it scores */
    var full = variants.filter(function (cand) {
      return colSet.every(function (c) {
        return cand.colCount[c] > 0;
      });
    });
    if (full.length) variants = full;
    var wideBest = null;
    variants.forEach(function (cand) {
      var value = cand.combinedDisplay;
      if (!best || value < best.value) {
        best = { cand: cand, value: value };
      }
      if (cand.wide && (!wideBest
          || value < wideBest.combinedDisplay)) wideBest = cand;
    });
    if (wideBest && usable(wideBest, colSet)) seeds.push(wideBest);
    return best.cand;
  }
  /* the distributed placements worth refining, one per set */
  var seeds = [];
  function usable(cand, set) {
    return set.every(function (c) { return cand.colCount[c] > 0; })
      && (set.length < 3 || cand.W <= availW / 0.35);
  }
  /* the variants above are starting points: from there one
     plate (or two neighbours) moves to the next column, or
     one lane to another gap, while the score drops. The
     number of tries is fixed by the plan's size, never by
     the clock, so the same plan always draws the same */
  function refine(cand) {
    var set = cand.wide.colSet, k = set.length;
    var left = Math.max(40, Math.min(100,
      Math.round(6000 / Math.max(1, bus.lanes.length))));
    var seen = {};
    function attempt(ranks, gaps) {
      var key = ranks.join(",") + "|" + (gaps || []).join(",");
      if (left <= 0 || seen[key]) return false;
      seen[key] = true; left--;
      var next = scheduleWide(set, ranks, gaps);
      if (!usable(next, set)
          || !(next.combinedDisplay < cand.combinedDisplay - 1e-6)) return false;
      cand = next;
      return true;
    }
    for (var moved = true; moved && left > 0;) {
      moved = false;
      for (var size = 1; size <= 2; size++) {
        for (var i = 0; i + size <= models.length; i++) {
          [-1, 1].forEach(function (step) {
            var ranks = cand.wide.ranks.slice();
            for (var j = i; j < i + size; j++) {
              ranks[j] += step;
              if (ranks[j] < 0 || ranks[j] >= k) return;
            }
            if (attempt(ranks, null)) moved = true;
          });
        }
      }
      if (k > 2) bus.lanes.forEach(function (L, li) {
        for (var g = 1; g < k; g++) {
          if (g === cand.wide.gaps[li]) continue;
          var gaps = cand.wide.gaps.slice();
          gaps[li] = g;
          if (attempt(cand.wide.ranks, gaps)) moved = true;
        }
      });
    }
    return cand;
  }
  var one = bestOfSet([1]);
  if (models.length < 2) { fullDeal = true; return one.redo(); }
  var two = bestOfSet([-1, 1]);
  var best = two.combinedDisplay < one.combinedDisplay
    ? two : one;
  /* three columns enter once the display area is wide
     enough to spend on them, four once it is wider still;
     below that the one/two-column choice stands. A wide
     candidate must really use every column, keep the
     fitted scale above an overview floor, and beat the
     one/two-column winner in display pixels, STEP-order
     charge included on both sides */
  var sets = [];
  if (availW >= 900) sets.push([-1, 1, 2], [-2, -1, 1]);
  if (availW >= 1150) sets.push([-2, -1, 1, 2]);
  sets.forEach(function (set) {
    var cand = bestOfSet(set);
    var used = set.every(function (c) {
      return cand.colCount[c] > 0;
    });
    if (!used || cand.W > availW / 0.35) return;
    if (cand.combinedDisplay < best.combinedDisplay) best = cand;
  });
  seeds.sort(function (a, b) {
    return a.combinedDisplay - b.combinedDisplay;
  });
  /* the runner-up only where it starts close enough to win */
  seeds.slice(0, 2).forEach(function (seed) {
    if (seed.combinedDisplay > seeds[0].combinedDisplay * 1.05) return;
    var cand = refine(seed);
    if (cand.combinedDisplay < best.combinedDisplay) best = cand;
  });
  fullDeal = true;
  return best.redo();
}
