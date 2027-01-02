/* ================= floor plan: lay out what is left =================
   Puts every machine the imported count still asks for on
   the grid at once, in building order: the machines of one
   item side by side and facing down, with an aisle before
   and between the rows for belts.
   What the user already placed stays where it is and the
   rows fill the room around it. The foundation keeps its size
   and further floors take the rest; only one nobody has used
   yet is fitted to the plan */
var FP_AISLE = 8;      /* metres between rows */
var FP_GROUP_GAP = 4;  /* metres between groups that share a row */
var FP_MAX_CELLS = 30; /* the size selects' largest value */
var FP_MAX_FLOORS = 10;
var FP_MORE_ROWS = 6;  /* deeper by this, if it shortens the belts */
/* rows for `want` ([{ t, p, n }]) on one floor; takes from want
   what it places. Short groups share a row unless one asks for
   its own (row), a long one fills several. What stands there
   keeps an aisle, and each row runs on beside it */
function fpArrangeRows(want, cols, rows, keep) {
  var width = cols * 8, depth = rows * 8, put = [];
  var solid = keep.map(function (it) {
    var dm = fpDims(it.t, it.r, it);
    var by = it.t === "blocked" ? 0 : FP_AISLE, beside = by ? FP_GROUP_GAP : 0;
    return { l: it.x - 4 * dm.w - beside, r: it.x + 4 * dm.w + beside, t: it.y - 4 * dm.d - by, b: it.y + 4 * dm.d + by };
  });
  var y = FP_AISLE, x = 0, tall = 0;
  function newRow() { y += tall ? tall + FP_AISLE : 4; x = 0; tall = 0; }
  /* how many of m, up to n, stand side by side in this row, at
     the first place from x on that holds at least `least` */
  function room(m, n, least) {
    var at = x, k = 0;
    while (k < n && at + (k + 1) * m.mw <= width) {
      var l = at + k * m.mw, hit = solid.find(function (s) {
        return s.l < l + m.mw - 1e-9 && s.r > l + 1e-9 && s.t < y + m.md - 1e-9 && s.b > y + 1e-9;
      });
      if (!hit) { k++; continue; }
      if (k >= least) break;
      at = Math.ceil(hit.r * 2) / 2; k = 0;
    }
    return k >= least ? { x: at, n: k } : null;
  }
  for (var k = 0; k < want.length; k++) {
    if (!want[k].n) continue; /* a lower floor has them */
    var m = FP_BY_ID[want[k].t];
    /* where a row has no place for them all, no scraps of a few */
    var few = Math.min(4, Math.floor(width / m.mw));
    if (!few) continue;
    if (tall && (want[k].row || !room(m, want[k].n, want[k].n))) newRow();
    while (want[k].n > 0 && y + m.md <= depth) {
      var n = want[k].n, spot = room(m, n, n) || room(m, n, Math.min(few, n));
      if (!spot) { newRow(); continue; }
      for (var i = 0; i < spot.n; i++) {
        if (keep.length + put.length >= FP_MAX_ITEMS) return put;
        put.push(Object.assign(fpOfRow(want[k]), { x: spot.x + (i + 0.5) * m.mw, y: y + m.md / 2, r: 0 }));
        want[k].n--;
      }
      x = spot.x + spot.n * m.mw; tall = Math.max(tall, m.md);
    }
    x += FP_GROUP_GAP;
  }
  return put;
}
/* { cols, rows, floors: [added items per floor from the
   current one], left }. A chosen size is kept and the rest
   goes up; otherwise the size grows until `floors` hold it,
   and a few rows more where those save a good part of the
   belts */
function fpArrangePlan(want, fixed, floors) {
  var f = balState.floor, got = fpArrangeFit(want, fixed, floors);
  function shorter(rows) {
    return fpArrangeShorter(want, rows === got.rows ? got : null, function (list) {
      return fpArrangeFill(list, got.cols, rows, f.cur + got.floors.length);
    });
  }
  var best = shorter(got.rows);
  if (fixed || floors || got.left || got.rows >= FP_MAX_CELLS || !best.cost) return best.got;
  var deep = shorter(Math.min(FP_MAX_CELLS, got.rows + FP_MORE_ROWS));
  if (!(deep.cost < best.cost * 0.9)) return best.got;
  var low = 0;
  deep.got.floors.forEach(function (items) {
    items.forEach(function (it) { low = Math.max(low, it.y + FP_BY_ID[it.t].md / 2); });
  });
  deep.got.rows = Math.max(got.rows, Math.ceil(low / 8 - 1e-6));
  return deep.got;
}
function fpArrangeFill(want, cols, rows, top) {
  var f = balState.floor, floors = [];
  var rest = want.map(function (w) { return { t: w.t, p: w.p, a: w.a, n: w.n, row: w.row }; });
  function left() { return rest.reduce(function (n, w) { return n + w.n; }, 0); }
  for (var i = f.cur; left() && i < top; i++) {
    var items = f.floors[i] ? f.floors[i].items : [];
    floors.push(fpArrangeRows(rest, cols, rows, items));
  }
  return { cols: cols, rows: rows, floors: floors, left: left() };
}
/* how far belts have to run in a layout: along the grid from
   the front of the machines that make an item to the back of
   those that use it, and round them when that lies behind; and
   from the project parts to a space elevator that stands there */
function fpArrangeBelts(got, links, goals) {
  var at = Object.create(null);
  got.floors.forEach(function (items, level) {
    items.forEach(function (it) {
      var k = fpKey(it), g = at[k] || (at[k] = { n: 0, x: 0, y: 0, z: 0, d: FP_BY_ID[it.t].md / 2 });
      g.n++; g.x += it.x; g.y += it.y; g.z += level;
    });
  });
  return links.reduce(function (sum, l) {
    var a = at[l[0]], b = at[l[1]];
    if (!a || !b) return sum;
    var down = (b.y / b.n - b.d) - (a.y / a.n + a.d), up = Math.abs(a.z / a.n - b.z / b.n);
    return sum + Math.abs(a.x / a.n - b.x / b.n) + 60 * up
      + (up ? Math.abs(down) : down < 0 ? -2 * down : down);
  }, 0) + (goals || []).reduce(function (sum, g) {
    var a = at[g.row];
    return a ? sum + Math.abs(a.x / a.n - g.x) + Math.abs(a.y / a.n - g.y) + 60 * Math.abs(a.z / a.n - g.z) : sum;
  }, 0);
}
/* each row whose item goes up the space elevator, with where that
   stands: { row, x, y, z }, z counted from the current floor */
function fpArrangeGoals(want) {
  var f = balState.floor, lift = null;
  f.floors.forEach(function (fl, i) {
    fl.items.forEach(function (it) {
      if (it.t === "space_elevator" && !lift) lift = { x: it.x, y: it.y, z: i - f.cur };
    });
  });
  return !lift ? [] : want.filter(function (w) { return PROJECT_PARTS.indexOf(w.p) !== -1; })
    .map(function (w) { return Object.assign({ row: fpKey(w) }, lift); });
}
/* the same rows with the groups in a better order: from the
   plan's own order and from chain after chain, groups move
   one at a time, or start a row of their own in front of
   what feeds them, as long as the belts get shorter. Bounded by
   a count, not by time: the same plan always looks the same */
function fpArrangeShorter(want, got, fill) {
  var make = balState.floor.make, name = fpKey, goals = fpArrangeGoals(want);
  var here = Object.create(null), links = [];
  want.forEach(function (w) { here[name(w)] = w; });
  make.forEach(function (a) {
    make.forEach(function (b) {
      if (a !== b && a.o && b.i && here[name(a)] && here[name(b)]
        && Object.keys(a.o).some(function (id) { return b.i[id] > 0; })) links.push([name(a), name(b)]);
    });
  });
  if (!got) got = fill(want);
  if (!links.length && !goals.length) return { got: got, cost: 0 };
  var tries = Math.min(8000, Math.floor(1e6 / want.reduce(function (n, w) { return n + w.n; }, 0)));
  /* a floor more is worth no shorter belts */
  function costOf(g) { return fpArrangeBelts(g, links, goals) + 1e5 * Math.max(0, g.floors.length - 1); }
  function score(list) {
    tries--;
    var g = fill(list);
    return { list: list, got: g, cost: costOf(g) + 1e6 * Math.max(0, g.left - got.left) };
  }
  /* what an item needs, directly before it */
  var chain = [], seen = Object.create(null);
  function visit(k) {
    if (seen[k]) return;
    seen[k] = true;
    links.forEach(function (l) { if (l[1] === k) visit(l[0]); });
    chain.push(here[k]);
  }
  want.slice().reverse().forEach(function (w) { visit(name(w)); });
  var starts = [{ list: want, got: got, cost: costOf(got) }];
  function climb(from) {
    for (var better = true; better && tries > 0;) {
      better = false;
      for (var i = 0; i < want.length && tries > 0; i++) {
        var own = from.list.map(function (w, k) { return k === i ? Object.assign({}, w, { row: !w.row }) : w; });
        var split = score(own);
        if (split.cost < from.cost - 0.5) { from = split; better = true; }
        for (var j = 0; j < want.length && tries > 0; j++) {
          if (i === j) continue;
          var list = from.list.slice();
          list.splice(j, 0, list.splice(i, 1)[0]);
          var next = score(list);
          if (next.cost < from.cost - 0.5) { from = next; better = true; }
        }
      }
    }
    return from;
  }
  [chain, chain.map(function (w) { return Object.assign({}, w, { row: true }); })].forEach(function (list) {
    starts.push(score(list));
  });
  /* each start ends in an order of its own: the best of them */
  return starts.sort(function (a, b) { return a.cost - b.cost; }).map(climb)
    .reduce(function (a, b) { return b.cost < a.cost ? b : a; });
}
/* short groups that share a row move apart where it has room to
   spare, so that the name over each can be read. `put` is what
   fpArrangeRows gave for one floor, `keep` what stood there */
function fpArrangeSpread(put, cols, keep) {
  var rows = Object.create(null);
  var solid = keep.map(function (it) {
    var dm = fpDims(it.t, it.r, it);
    var by = it.t === "blocked" ? 0 : FP_AISLE, beside = by ? FP_GROUP_GAP : 0;
    return { l: it.x - 4 * dm.w - beside, t: it.y - 4 * dm.d - by, b: it.y + 4 * dm.d + by };
  });
  fpRuns(put).forEach(function (run) {
    /* as far as it may go: the edge or what stands there */
    run.end = solid.reduce(function (x, s) {
      return s.l >= run.r - 1e-9 && s.t < run.b && s.b > run.t ? Math.min(x, s.l) : x;
    }, cols * 8);
    (rows[run.t] = rows[run.t] || []).push(run);
  });
  Object.keys(rows).forEach(function (t) {
    var row = rows[t].sort(function (a, b) { return a.l - b.l; });
    for (var i = 0; i < row.length;) {
      var part = [], from = i, x = row[i].l;
      while (i < row.length && row[i].end === row[from].end) part.push(row[i++]);
      /* the place a name takes beyond its machines: some 4 m a
         letter, its icon and count. All get the same share of it */
      var more = part.map(function (run) {
        return Math.max(0, 8 + 4 * fpRunName(run).length + (run.n > 1 ? 10 : 0) - (run.r - run.l) - FP_GROUP_GAP);
      });
      var spare = part.reduce(function (n, run) { return n - (run.r - run.l); }, part[0].end - x - FP_GROUP_GAP * (part.length - 1));
      var share = Math.min(1, spare / more.reduce(function (n, m) { return n + m; }, 1e-9));
      part.forEach(function (run, k) {
        run.on.forEach(function (j) { put[j].x += x - run.l; });
        x += run.r - run.l + FP_GROUP_GAP + Math.floor(Math.max(0, share) * more[k] * 2) / 2;
      });
    }
  });
  return put;
}
function fpArrangeFit(want, fixed, floors) {
  var f = balState.floor, fill = function (cols, rows, top) { return fpArrangeFill(want, cols, rows, top); };
  /* the size as it is, then the smallest larger one of a
     screen's shape */
  if (fixed) return fill(f.cols, f.rows, FP_MAX_FLOORS);
  var top = f.cur + (floors || 1);
  var cols = f.cols, rows = f.rows, got = fill(cols, rows, top);
  while (got.left && (cols < FP_MAX_CELLS || rows < FP_MAX_CELLS)) {
    if (rows >= FP_MAX_CELLS || (cols < FP_MAX_CELLS && cols * 3 <= rows * 4)) cols++;
    else rows++;
    got = fill(cols, rows, top);
  }
  return got.left ? fill(cols, rows, FP_MAX_FLOORS) : got;
}
/* a row of n machines behind the selected ones, so what it makes
   runs straight down into them: the free place that is nearest,
   with everything moved down where the plan has no room above.
   false when the selected ones face another way or it is full */
function fpAddBehind(row, n) {
  var f = balState.floor, items = fpItems(), m = FP_BY_ID[row[0]], w = n * m.mw;
  var solid = items.map(function (it) {
    var dm = fpDims(it.t, it.r, it);
    return { l: it.x - 4 * dm.w, r: it.x + 4 * dm.w, t: it.y - 4 * dm.d, b: it.y + 4 * dm.d };
  });
  if (!fpSelList.length || fpSelList.some(function (i) { return items[i].r > 1; })) return false;
  var on = fpSelList.map(function (i) { return solid[i]; });
  function edge(list, k, pick) { return pick.apply(null, list.map(function (b) { return b[k]; })); }
  var low = edge(on, "t", Math.min) - FP_AISLE - m.md, high = Math.min(low, edge(solid, "t", Math.min) - FP_AISLE - m.md);
  var mid = Math.round((edge(on, "l", Math.min) + edge(on, "r", Math.max) - w) / 2);
  function nearest(cols, from, to) {
    var best = null, step = to < from ? -2 : 2;
    for (var y = from; step < 0 ? y >= to : y <= to; y += step) {
      var far = Math.abs(y - low);
      if (best && far >= best.cost) break;
      for (var x = 0; x + w <= cols * 8; x++) {
        var cost = far + Math.abs(x - mid);
        if (best && cost >= best.cost) continue;
        if (!solid.some(function (s) {
          return s.l < x + w + FP_GROUP_GAP && s.r > x - FP_GROUP_GAP && s.t < y + m.md + FP_AISLE && s.b > y - FP_AISLE;
        })) best = { x: x, y: y, cost: cost };
      }
    }
    return best;
  }
  function downFor(at) { return Math.max(0, Math.ceil((4 - at.y) / 8) * 8); }
  var cols = Math.max(f.cols, Math.ceil(w / 8));
  if (cols > FP_MAX_CELLS) return false;
  var best = nearest(cols, low, high);
  /* as deep as it gets: behind but to the side, or else about
     level with them, on a wider plan */
  if (!best || f.rows + downFor(best) / 8 > FP_MAX_CELLS) {
    var top = 4 - (FP_MAX_CELLS - f.rows) * 8;
    best = low >= top && nearest(FP_MAX_CELLS, low, Math.max(high, top))
      || nearest(FP_MAX_CELLS, Math.max(low, top), Math.min(Math.max(low, top) + 40, f.rows * 8 - m.md));
    if (!best) return false;
    cols = Math.max(cols, Math.ceil((best.x + w) / 8));
  }
  var down = downFor(best);
  f.cols = cols; f.rows += down / 8;
  if (down) f.floors.forEach(function (fl) { fl.items.forEach(function (it) { it.y += down; }); });
  for (var i = 0; i < n; i++)
    items.push({ t: m.id, p: row[1], a: row[2] || undefined, x: best.x + (i + 0.5) * m.mw, y: best.y + down + m.md / 2, r: 0 });
  return true;
}
/* the machines a hand-drawn plan is short of: on at the end of
   the row that makes the item already, or in a row of their own
   behind those that need them, or below everything. What was
   selected stays selected */
function fpAddMakers(row, n) {
  if (!fpHasRoom(n)) return;
  historyCommitPending();
  var had = fpItems().slice();
  n -= fpAddRow(row, n);
  fpNotice = ITEMS[row[1]].ja + "の" + FP_BY_ID[row[0]].ja + "を" + n + "台足しました";
  saveState();
  renderFloor();
  fpShowSel(fpItems().filter(function (it) { return had.indexOf(it) < 0; }));
}
/* everything the selected machines need, back to the raw
   materials: each missing row goes behind all that use it, so
   an item is counted and placed only after its last user */
function fpAddChain() {
  var chosen = fpSelList.map(function (i) { return fpItems()[i]; }), sum = 0, order = [], seen = Object.create(null);
  function inputsOf(id) {
    var make = fpMakeByHand(), made = make.filter(function (m) { return m.p === id; }), more = fpMoreOf(id, make);
    var ins = Object.assign.apply(null, [{}].concat(made.length ? made.map(function (m) { return m.i; }) : more ? (fpRecipeOf(more) || {}).in : {}));
    return Object.keys(ins).filter(function (k) { return !ITEMS[k].raw; });
  }
  (function visit(id) {
    seen[id] = true;
    inputsOf(id).forEach(function (k) { if (!seen[k]) visit(k); });
    order.unshift(id);
  })(chosen[0].p);
  historyCommitPending();
  /* recipes can feed each other in a ring, which a second and
     third round fill up */
  for (var round = 0, before = -1; round < 3 && before !== sum; round++) {
    before = sum;
    order.forEach(function (id) {
      var lack = fpLack(id, fpMakeByHand());
      if (!lack || fpItems().length + lack.n > FP_MAX_ITEMS) return;
      fpSelList = [];
      fpItems().forEach(function (it, i) {
        var r = fpRecipeOf(it);
        if (r && r.in[id]) fpSelList.push(i);
      });
      sum += lack.n - fpAddRow([lack.t.id, id, lack.a], lack.n);
    });
  }
  fpSelList = chosen.map(function (it) { return fpItems().indexOf(it); }).filter(function (i) { return i !== -1; });
  fpNotice = "足りない機械を" + sum + "台足しました";
  /* on a phone the selected machines' card would lie over the
     ones that just came */
  if (sum && matchMedia("(max-width: 1023px)").matches && !order.some(function (id) { return fpLack(id, fpMakeByHand()); })) fpClearSel();
  saveState();
  renderFloor();
}
/* the whole plan turned clockwise by quarter turns, so that a
   row can be added as if the machines it is for faced down */
function fpTurnPlan(quarters) {
  var f = balState.floor;
  for (var q = 0; q < quarters; q++) {
    var deep = f.rows * 8;
    f.floors.forEach(function (fl) {
      fl.items.forEach(function (it) {
        var x = it.x;
        it.x = deep - it.y; it.y = x; it.r = (it.r + 2) % 8;
      });
    });
    f.rows = f.cols; f.cols = deep / 8;
  }
}
/* puts n machines on the grid, returns how many found no place */
function fpAddRow(row, n) {
  var first = fpItems()[fpSelList[0]], turned = first ? Math.floor(first.r / 2) : 0;
  fpTurnPlan((4 - turned) % 4);
  var left = fpAddRowDown(row, n);
  fpTurnPlan(turned);
  return left;
}
function fpAddRowDown(row, n) {
  var f = balState.floor, items = fpItems(), m = FP_BY_ID[row[0]], left = n;
  fpRuns(items).filter(function (r) { return r.it.t === row[0] && r.it.p === row[1] && (r.it.a || "") === (row[2] || "") && r.it.r % 4 === 0; /* those side by side */ }).forEach(function (r) {
    for (var x = r.r + m.mw / 2; left > 0 && fpFits(row[0], x, r.it.y, r.it.r); x += m.mw, left--)
      items.push({ t: row[0], p: row[1], a: row[2] || undefined, x: x, y: r.it.y, r: r.it.r });
  });
  if (left && fpAddBehind(row, left)) left = 0;
  if (left) {
    var got = fpArrangePlan([{ t: row[0], p: row[1], a: row[2], n: left }]);
    f.cols = got.cols; f.rows = got.rows;
    got.floors.forEach(function (more, i) {
      if (!f.floors[f.cur + i]) f.floors.push({ items: [] });
      f.floors[f.cur + i].items = f.floors[f.cur + i].items.concat(more);
    });
    left = got.left;
  }
  return left;
}
/* machines that belong to a plan: placed for an item, or of
   a type the count asks for (not a container or the MAM) */
function fpOfPlan(it) {
  return !!it.p || Object.prototype.hasOwnProperty.call(balState.floor.need, it.t);
}
/* how many of them the count does not ask for */
function fpSurplus() {
  var f = balState.floor, byItem = Object.create(null), byType = Object.create(null);
  if (!Object.keys(f.need).length) return 0;
  f.floors.forEach(function (fl) {
    fl.items.filter(fpOfPlan).forEach(function (it) {
      var row = it.p && f.make.find(function (m) { return fpInRow(it, m); }), key = row ? fpRowKey(row) : fpKey(it);
      if (it.p) byItem[key] = (byItem[key] || 0) + 1;
      byType[it.t] = (byType[it.t] || 0) + 1;
    });
  });
  if (f.make.length) f.make.forEach(function (m) { byItem[fpRowKey(m)] -= m.n; });
  else byItem = Object.create(null);
  Object.keys(f.need).forEach(function (t) { byType[t] -= f.need[t]; });
  return Math.max.apply(null, [byItem, byType].map(function (by) {
    return Object.keys(by).reduce(function (n, k) { return n + (by[k] > 0 ? by[k] : 0); }, 0);
  }));
}
/* where the plan's machines stand, as one short text. Kept
   when the button laid them all out: while it still fits,
   nobody has moved any of them */
function fpArrangedMark() {
  var a = 5381, b = 52711, n = 0;
  balState.floor.floors.forEach(function (fl, i) {
    fl.items.filter(fpOfPlan).forEach(function (it) {
      var s = [i, it.t, it.p, it.x, it.y, it.r].join();
      for (var k = 0; k < s.length; k++) {
        a = (a * 33 + s.charCodeAt(k)) >>> 0;
        b = (b * 31 + s.charCodeAt(k)) >>> 0;
      }
      n++;
    });
  });
  return n + "-" + a.toString(36) + "-" + b.toString(36);
}
/* a foundation as it comes, with nothing on it: nobody chose its
   size, so it takes that of the first factory put on it. Any
   other keeps the size it has */
function fpBlank() {
  var f = balState.floor, base = balNormalize(null).floor;
  return f.cols === base.cols && f.rows === base.rows && f.floors.every(function (fl) { return !fl.items.length; });
}
/* the whole plan again from an empty start; what is not part
   of a plan stays, and so does the size, unless the first
   factory on a blank foundation set it */
function fpRearrange(size, floors) {
  var f = balState.floor, was = f.auto;
  historyCommitPending();
  f.floors.forEach(function (fl) {
    fl.items = fl.items.filter(function (it) { return !fpOfPlan(it); });
  });
  while (f.floors.length > 1 && !f.floors[f.floors.length - 1].items.length) f.floors.pop();
  f.cur = 0;
  if (size) {
    f.cols = size.cols; f.rows = size.rows;
    fpSanitize();
  } else if (was && (floors || !was.fixed) && f.floors.every(function (fl) { return !fl.items.length; })) {
    f.cols = was.cols; f.rows = was.rows;
  }
  f.auto = undefined;
  fpAutoArrange(!!size, floors, !!(size || floors));
}
/* whether the plan's machines all stand as the button put
   them, so that they can be laid out anew without asking */
function fpUntouched() {
  var f = balState.floor;
  return !!f.auto && Object.keys(f.need).length > 0 && f.auto.mark === fpArrangedMark()
    && !f.floors.some(function (fl) { return fl.items.some(function (it) { return it.b; }); });
}
function fpLeftOver(n) {
  var f = balState.floor;
  return !n ? "" : "。残り" + n + "台は" + (f.cols * f.rows < FP_MAX_CELLS * FP_MAX_CELLS ? "、土台を大きくすると入ります" : "入りきりません");
}
/* stay: asked for in the settings window, which then stays open */
function fpAutoArrange(fixed, floors, stay) {
  var f = balState.floor, want = fpLeft().filter(function (m) { return FP_BY_ID[m.t]; });
  if (!want.length) return;
  historyCommitPending();
  var fresh = !f.floors.some(function (fl) { return fl.items.some(fpOfPlan); });
  var from = { cols: f.cols, rows: f.rows };
  if (!floors && !fpBlank()) fixed = true;
  var got = fpArrangePlan(want, fixed, floors);
  got.floors.forEach(function (items, i) {
    fpArrangeSpread(items, got.cols, f.floors[f.cur + i] ? f.floors[f.cur + i].items : []);
  });
  var total = 0, grown = got.cols !== f.cols || got.rows !== f.rows;
  f.cols = got.cols; f.rows = got.rows;
  got.floors.forEach(function (items, i) {
    if (!f.floors[f.cur + i]) f.floors.push({ items: [] });
    f.floors[f.cur + i].items = f.floors[f.cur + i].items.concat(items);
    total += items.length;
  });
  f.auto = fresh ? { mark: fpArrangedMark(), cols: from.cols, rows: from.rows, fixed: !!fixed } : undefined;
  fpPick = null; fpPasteGroup = null; fpClearSel();
  fpNotice = total + "台を並べました"
    + (got.floors.length > 1 ? "（" + (f.cur + 1) + "〜" + (f.cur + got.floors.length) + "F）" : "")
    + (floors ? "。土台は" + (floors > 1 ? "1階あたり" : "") + f.cols + "×" + f.rows + "マスです"
      : grown ? "。土台を" + f.cols + "×" + f.rows + "マスに広げています" : "")
    + fpLeftOver(got.left);
  while (floors > f.floors.length) f.floors.push({ items: [] });
  if (!stay) fpFoldWindowForPick();
  saveState();
  renderFloor();
}
/* so many of one machine from another tool, in rows clear of what
   stands there. They are of no plan: laying one out again leaves
   them where they are */
function fpAddRows(t, n, storage) {
  var f = balState.floor, all = n + (storage || 0);
  balState.tool = "floor";
  switchTab("tools");
  renderTools();
  historyCommitPending();
  var got = fpArrangePlan([{ t: t, n: n }].concat(storage ? { t: "power_storage", n: storage } : []), !fpBlank()), grown = got.cols !== f.cols || got.rows !== f.rows, sel = [];
  f.cols = got.cols; f.rows = got.rows;
  got.floors.forEach(function (items, i) {
    if (!f.floors[f.cur + i]) f.floors.push({ items: [] });
    var fl = f.floors[f.cur + i];
    if (!i) sel = items.map(function (it, k) { return fl.items.length + k; });
    fl.items = fl.items.concat(items);
  });
  fpPick = null; fpPasteGroup = null; fpSetSel(sel);
  fpNotice = got.left === all ? FP_BY_ID[t].ja + "を並べる空きがありません"
    : FP_BY_ID[t].ja + (storage ? "と蓄電装置、合わせて" : "") + (all - got.left) + "台を並べました"
    + (got.floors.length > 1 ? "（" + (f.cur + 1) + "〜" + (f.cur + got.floors.length) + "F）" : "")
    + (grown ? "。土台を" + f.cols + "×" + f.rows + "マスに広げています" : "")
    + fpLeftOver(got.left);
  fpFoldWindowForPick();
  saveState();
  renderFloor();
}
/* from the layout tab: this plan's machines, laid out at once
   on an empty floor plan, or in place of an earlier plan's
   that were laid out the same way and not touched since. One
   arranged by hand is only given the count, and the buttons
   to add to it or start over */
function openFloorWithPlan(ofCalc) {
  var untouched = fpUntouched();
  showToast(""); /* 「配置を生成しました」 is about the tab being left */
  balState.tool = "floor";
  switchTab("tools");
  renderTools();
  /* the list and its machines are one press, so one step to undo:
     nothing is saved between them */
  historyCommitPending();
  /* a factory arranged by hand and now another product: the box
     over the grid asks whether it goes in its place or beside it */
  if (!untouched && !fpNoMachines() && fpOtherProduct() && !fpCalcMoved()) {
    balState.floor.goal = "-"; /* also after ×, now that it is asked for again */
    fpNotice = "";
    saveState(); renderFloor();
    return;
  }
  fpTakePlan(ofCalc === true);
  var left = fpLeft().length, over = fpSurplus();
  if (left && fpNoMachines()) { fpAutoArrange(); return; }
  if ((left || over) && untouched) {
    fpRearrange();
    fpNotice = "計画に合わせて" + fpNotice;
    renderFloor();
    return;
  }
  saveState();
  if (!left && !over) { renderFloor(); return; }
  fpNotice = over ? "前に置いた機械が、今の計画より" + over + "台多く残っています"
    : "前に置いた機械が残っています。足りない分は「残り○台を自動で並べる」で足せます";
  renderFloor();
  if (floorWindowFolded()) { floorWinCtrl.setMinimized(false); fpSyncOpen(); fpCoverChanged(); }
}
