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
   current one], left } */
function fpArrangePlan(want) {
  var f = balState.floor;
  function copy() { return want.map(function (w) { return { t: w.t, p: w.p, n: w.n }; }); }
  function count(list) { return list.reduce(function (n, w) { return n + w.n; }, 0); }
  function fill(cols, rows, more) {
    var rest = copy(), floors = [];
    for (var i = f.cur; count(rest) && i < (more ? FP_MAX_FLOORS : f.cur + 1); i++) {
      var items = f.floors[i] ? f.floors[i].items : [];
      floors.push(fpArrangeRows(rest, cols, rows, items, fpArrangeTop(items)));
    }
    return { cols: cols, rows: rows, floors: floors, left: count(rest) };
  }
  /* the size as it is, then the smallest larger one of a
     screen's shape */
  var cols = f.cols, rows = f.rows, got = fill(cols, rows, false);
  while (got.left && (cols < FP_MAX_CELLS || rows < FP_MAX_CELLS)) {
    if (rows >= FP_MAX_CELLS || (cols < FP_MAX_CELLS && cols * 3 <= rows * 4)) cols++;
    else rows++;
    got = fill(cols, rows, false);
  }
  return got.left ? fill(cols, rows, true) : got;
}
function fpAutoArrange() {
  var f = balState.floor, want = fpLeft().filter(function (m) { return FP_BY_ID[m.t]; });
  if (!want.length) return;
  historyCommitPending();
  var got = fpArrangePlan(want), total = 0, grown = got.cols !== f.cols || got.rows !== f.rows;
  f.cols = got.cols; f.rows = got.rows;
  got.floors.forEach(function (items, i) {
    if (!f.floors[f.cur + i]) f.floors.push({ items: [] });
    f.floors[f.cur + i].items = f.floors[f.cur + i].items.concat(items);
    total += items.length;
  });
  fpPick = null; fpPasteGroup = null; fpClearSel();
  fpNotice = total + "台を並べました"
    + (got.floors.length > 1 ? "（" + (f.cur + 1) + "〜" + (f.cur + got.floors.length) + "F）" : "")
    + (grown ? "。土台を" + f.cols + "×" + f.rows + "マスに広げています" : "")
    + (got.left ? "。残り" + got.left + "台は入りきりません" : "");
  fpFoldWindowForPick();
  saveState();
  renderFloor();
}
/* from the layout tab: this plan's machines, laid out at once
   on an empty floor plan; one with machines is only given
   the count, and the button to add them */
function openFloorWithPlan() {
  balState.tool = "floor";
  switchTab("tools");
  renderTools();
  fpImport();
  if (!balState.floor.floors.some(function (fl) {
    return fl.items.some(function (it) { return it.t !== "blocked"; });
  })) { fpAutoArrange(); return; }
  if (!fpLeft().length) return;
  fpNotice = "前に置いた機械が残っています。足りない分は「残り○台を自動で並べる」で足せます";
  renderFloor();
  if (floorWindowFolded()) { floorWinCtrl.setMinimized(false); fpSyncOpen(); fpCoverChanged(); }
}
