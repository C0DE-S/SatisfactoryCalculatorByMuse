/* ================= floor plan: lay out what is left =================
   Puts every machine the imported count still asks for on
   the grid at once, in building order: the machines of one
   item side by side and facing down, with an aisle before
   and between the rows for belts.
   What the user already placed stays where it is and the
   rows start below it. The foundation grows only as far as
   the rows need, then further floors take the rest */
var FP_AISLE = 8;      /* metres between rows */
var FP_GROUP_GAP = 4;  /* metres between groups that share a row */
var FP_MAX_CELLS = 30; /* the size selects' largest value */
var FP_MAX_FLOORS = 10;
/* rows for `want` ([{ t, p, n }]) on one floor from `top`
   metres down; takes from want what it places. Short groups
   share a row, a long one fills rows of its own */
function fpArrangeRows(want, cols, rows, keep, top) {
  var width = cols * 8, depth = rows * 8, put = [];
  var solid = keep.map(function (it) {
    var dm = fpDims(it.t, it.r, it);
    return { l: it.x - 4 * dm.w, r: it.x + 4 * dm.w, t: it.y - 4 * dm.d, b: it.y + 4 * dm.d };
  });
  var y = top, x = 0, tall = 0;
  function newRow() { y += tall ? tall + FP_AISLE : 4; x = 0; tall = 0; }
  for (var k = 0; k < want.length; k++) {
    if (!want[k].n) continue; /* a lower floor has them */
    var m = FP_BY_ID[want[k].t];
    if (x && x + want[k].n * m.mw > width) newRow();
    while (want[k].n > 0 && y + m.md <= depth) {
      if (x + m.mw > width) { newRow(); continue; }
      if (keep.length + put.length >= FP_MAX_ITEMS) return put;
      var hit = solid.find(function (s) {
        return s.l < x + m.mw - 1e-9 && s.r > x + 1e-9 && s.t < y + m.md - 1e-9 && s.b > y + 1e-9;
      });
      if (hit) { x = Math.ceil(hit.r * 2) / 2; continue; }
      put.push({ t: m.id, p: want[k].p, x: x + m.mw / 2, y: y + m.md / 2, r: 0 });
      want[k].n--;
      x += m.mw; tall = Math.max(tall, m.md);
    }
    x += FP_GROUP_GAP;
  }
  return put;
}
function fpArrangeTop(items) {
  var low = 0;
  items.forEach(function (it) {
    if (it.t !== "blocked") low = Math.max(low, it.y + 4 * fpDims(it.t, it.r, it).d);
  });
  return (low ? Math.ceil(low / 4) * 4 : 0) + FP_AISLE;
}
/* { cols, rows, floors: [added items per floor from the
   current one], left }. A chosen size is kept and the rest
   goes up; otherwise the size grows until `floors` hold it */
function fpArrangePlan(want, fixed, floors) {
  var f = balState.floor;
  function copy() { return want.map(function (w) { return { t: w.t, p: w.p, n: w.n }; }); }
  function count(list) { return list.reduce(function (n, w) { return n + w.n; }, 0); }
  function fill(cols, rows, top) {
    var rest = copy(), floors = [];
    for (var i = f.cur; count(rest) && i < top; i++) {
      var items = f.floors[i] ? f.floors[i].items : [];
      floors.push(fpArrangeRows(rest, cols, rows, items, fpArrangeTop(items)));
    }
    return { cols: cols, rows: rows, floors: floors, left: count(rest) };
  }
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
      if (it.p) byItem[it.t + "/" + it.p] = (byItem[it.t + "/" + it.p] || 0) + 1;
      byType[it.t] = (byType[it.t] || 0) + 1;
    });
  });
  if (f.make.length) f.make.forEach(function (m) { byItem[m.t + "/" + m.p] -= m.n; });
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
/* the whole plan again from an empty start; what is not part
   of a plan stays, and a foundation that only grew for the
   rows before goes back to its size */
function fpRearrange(size, floors) {
  var f = balState.floor, was = f.auto, fixed = !!size || !!(was && was.fixed && !floors);
  historyCommitPending();
  f.floors.forEach(function (fl) {
    fl.items = fl.items.filter(function (it) { return !fpOfPlan(it); });
  });
  while (f.floors.length > 1 && !f.floors[f.floors.length - 1].items.length) f.floors.pop();
  f.cur = 0;
  if (size) {
    f.cols = size.cols; f.rows = size.rows;
    fpSanitize();
  } else if (was && was.cols <= f.cols && was.rows <= f.rows && f.floors.every(function (fl) {
    return fl.items.every(function (it) {
      var d = fpDims(it.t, it.r, it);
      return it.x + 4 * d.w <= was.cols * 8 && it.y + 4 * d.d <= was.rows * 8;
    });
  })) { f.cols = was.cols; f.rows = was.rows; }
  f.auto = undefined;
  fpAutoArrange(fixed, floors, !!(size || floors));
}
/* whether the plan's machines all stand as the button put
   them, so that they can be laid out anew without asking */
function fpUntouched() {
  var f = balState.floor;
  return !!f.auto && Object.keys(f.need).length > 0 && f.auto.mark === fpArrangedMark();
}
/* stay: asked for in the settings window, which then stays open */
function fpAutoArrange(fixed, floors, stay) {
  var f = balState.floor, want = fpLeft().filter(function (m) { return FP_BY_ID[m.t]; });
  if (!want.length) return;
  historyCommitPending();
  var fresh = !f.floors.some(function (fl) { return fl.items.some(fpOfPlan); });
  var from = { cols: f.cols, rows: f.rows };
  var got = fpArrangePlan(want, fixed, floors), total = 0, grown = got.cols !== f.cols || got.rows !== f.rows;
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
    + (grown ? "。土台を" + f.cols + "×" + f.rows + "マスに広げています" : "")
    + (got.left ? "。残り" + got.left + "台は入りきりません" : "");
  if (!stay) fpFoldWindowForPick();
  saveState();
  renderFloor();
}
/* from the layout tab: this plan's machines, laid out at once
   on an empty floor plan, or in place of an earlier plan's
   that were laid out the same way and not touched since. One
   arranged by hand is only given the count, and the buttons
   to add to it or start over */
function openFloorWithPlan() {
  var untouched = fpUntouched();
  showToast(""); /* 「配置を生成しました」 is about the tab being left */
  balState.tool = "floor";
  switchTab("tools");
  renderTools();
  fpImport();
  if (!balState.floor.floors.some(function (fl) {
    return fl.items.some(function (it) { return it.t !== "blocked"; });
  })) { fpAutoArrange(); return; }
  var left = fpLeft().length, over = fpSurplus();
  if (!left && !over) return;
  if (untouched) {
    fpRearrange();
    fpNotice = "計画に合わせて" + fpNotice;
    renderFloor();
    return;
  }
  fpNotice = over ? "前に置いた機械が、今の計画より" + over + "台多く残っています"
    : "前に置いた機械が残っています。足りない分は「残り○台を自動で並べる」で足せます";
  renderFloor();
  if (floorWindowFolded()) { floorWinCtrl.setMinimized(false); fpSyncOpen(); fpCoverChanged(); }
}
