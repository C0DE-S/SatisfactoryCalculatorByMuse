/* ================= tools tab: floor plan =================
   A foundation-grid sketch pad, independent of the calc /
   layout data like the other two tools. One cell is one
   foundation (8m square); a machine is drawn at its
   real footprint in metres (mw x md, not rounded up to
   whole cells), so a constructor is 8m x 10m on the
   grid, a smelter 5m x 10m, and so on
   (w = width across the front, d = depth front-to-back;
   r counts quarter turns clockwise from front-down).
   Placement is tap-to-place from the palette (the pick
   stays, so a row of the same machine is one tap each; it
   ends with 完了, Esc, or the last machine an
   imported count asks for), or drag from the palette. Tap a
   placed machine to
   select it and tap a cell to move it, or drag it. Overlap
   and out-of-bounds placements are refused with a red
   flash of the refused rectangle. State rides in
   balState.floor, so saveState persists it and the undo
   history (which snapshots the whole tools object) covers
   it like every other tools setting */
var FP_MACHINES = [
  { id: "smelter",     ja: "製錬炉",           mw: 5,  md: 10, io: { ib: 1, ob: 1 }, g: "錬", c: "#e07a3f" },
  { id: "constructor", ja: "製作機",           mw: 8,  md: 10, io: { ib: 1, ob: 1 }, g: "作", c: "#d9b23c" },
  { id: "foundry",     ja: "鋳造炉",           mw: 10, md: 10, io: { ib: 2, ob: 1 }, g: "鋳", c: "#c75b39" },
  { id: "assembler",   ja: "組立機",           mw: 9,  md: 16, io: { ib: 2, ob: 1 }, g: "組", c: "#7fae4c" },
  { id: "manufacturer",ja: "製造機",           mw: 18, md: 20, io: { ib: 4, ob: 1 }, g: "製", c: "#4c9a8a" },
  { id: "refinery",    ja: "精製機",           mw: 10, md: 22, io: { ib: 1, ip: 1, ob: 1, op: 1 }, g: "精", c: "#4c86c7" },
  { id: "blender",     ja: "混合機",           mw: 18, md: 16, io: { ib: 2, ip: 2, ob: 1, op: 1 }, g: "混", c: "#7a6fd0" },
  { id: "packager",    ja: "充填機",           mw: 8,  md: 8, io: { front: true, ib: 1, ob: 1, pipe: 1 }, g: "充", c: "#c76fae" },
  { id: "converter",   ja: "変換機",           mw: 16, md: 16, io: { ib: 2, ob: 1, op: 1 }, g: "変", c: "#a05fd0" },
  { id: "accelerator", ja: "粒子加速器",       mw: 24, md: 38, io: { ib: 2, ip: 1, ob: 1 }, g: "粒", c: "#5fb0d0" },
  { id: "quantum",     ja: "量子エンコーダー", mw: 22, md: 50, io: { ib: 3, ip: 1, ob: 1, op: 1 }, g: "量", c: "#8a5fd0" },
  /* sizes and costs: satisfactory.wiki.gg, one page per generator */
  { id: "biomass_burner", ja: "バイオマス・バーナー", mw: 8, md: 8, io: { ib: 1 }, g: "草", c: "#86a35a" },
  { id: "coal_generator", ja: "石炭発電機",    mw: 10, md: 26, io: { ib: 1, ip: 1 }, g: "石", c: "#8f8577" },
  { id: "fuel_generator", ja: "燃料式発電機",  mw: 20, md: 20, io: { ip: 1 }, g: "燃", c: "#c98a4a" },
  { id: "geothermal_generator", ja: "地熱発電機", mw: 19, md: 20, io: {}, g: "地", c: "#b5574a" },
  { id: "alien_power_augmenter", ja: "異星の増幅装置", mw: 28, md: 28, io: { ib: 1 }, g: "増", c: "#c05f9a" },
  { id: "nuclear_power_plant", ja: "原子力発電所", mw: 36, md: 43, io: { ib: 1, ip: 1, ob: 1 }, g: "原", c: "#a8c74c" },
  /* space elevator: 50m wide (the long edge is the
     front) x 47m deep, three belt inputs on the rear
     half of each side edge — measured in game by the
     user 2026-12-25, superseding the 48x54 of the
     building databases */
  { id: "space_elevator", ja: "軌道エレベーター", mw: 50, md: 47, io: { sides: true, ib: 3 }, g: "軌", c: "#d05f6f" },
  { id: "storage",     ja: "貯蔵コンテナ",     mw: 5,  md: 11, io: { ib: 1, ob: 1 }, g: "貯", c: "#9a8a6f" },
  { id: "industrial_storage", ja: "産業用貯蔵コンテナ", mw: 5, md: 11, io: { ib: 2, ob: 2 }, g: "産", c: "#b08a4f" },
  /* sizes: satisfactory.wiki.gg; Japanese names: satisfactory-calculator.com/ja */
  { id: "fluid_buffer", ja: "液体タンク",       mw: 6,  md: 6, io: { ip: 1, op: 1 }, g: "液", c: "#5a8fb8" },
  { id: "industrial_fluid_buffer", ja: "産業用液体タンク", mw: 14, md: 14, io: { ip: 1, op: 1 }, g: "槽", c: "#4a78a8" },
  { id: "power_storage", ja: "蓄電装置",       mw: 6,  md: 6, io: {}, g: "蓄", c: "#c9b04a" },
  { id: "mam",         ja: "MAM",              mw: 5,  md: 9, io: {}, g: "M", c: "#6f9ab0" },
  { id: "hub",         ja: "HUB",              mw: 14, md: 26, io: {}, g: "H", c: "#b06f6f" },
  { id: "equipment_workshop", ja: "装備作業場", mw: 10, md: 7, io: {}, g: "装", c: "#8ab06f" },
  { id: "awesome_sink", ja: "AWESOMEシンク",   mw: 16, md: 13, io: { front: true, ib: 1 }, g: "吸", c: "#d08a3f" },
  { id: "awesome_shop", ja: "AWESOMEショップ", mw: 4,  md: 6, io: {}, g: "店", c: "#3fb08a" }
];
var FP_BY_ID = {};
FP_MACHINES.forEach(function (m) {
  /* w/d are the footprint in cell units (metres / 8),
     fractional on purpose: the drawn rectangle, the
     overlap test and the out-of-bounds test all use the
     real size, never a rounded-up cell count. Saved
     centres are in metres, so layouts placed under the
     old rounded-up sizes keep their position and
     orientation and only shrink to the real rectangle;
     shrinking cannot create a new overlap. */
  m.w = m.mw / 8;
  m.d = m.md / 8;
  FP_BY_ID[m.id] = m;
});
/* what the space elevator takes */
var PROJECT_PARTS = ["smart_plating", "versatile_framework", "automated_wiring", "modular_engine", "adaptive_control_unit",
  "assembly_director_system", "magnetic_field_generator", "nuclear_pasta", "thermal_propulsion_rocket",
  "biochemical_sculptor", "ballistic_warp_drive", "ai_expansion_server"];
var fpPick = null;   /* palette machine id armed for placement */
var fpPickMake = "";  /* the item it was chosen by, or "" */
var fpPickAlt = "";   /* that item's recipe, "" for the standard one */
var fpPickCopied = false; /* a pasted machine makes what the copied one did */
function fpArm(t, make, alt, copied) {
  fpPick = t; fpPickMake = make || ""; fpPickAlt = alt || ""; fpPickCopied = !!copied;
}
var fpPlacedNow = []; /* the machines placed since it was armed */
var fpBlockW = 8, fpBlockH = 8; /* no-place area size (m) */
/* the machine record for an item: a no-place area is a
   pseudo-machine whose size rides on the item itself
   (w/h in metres), so every common path — overlap,
   drag, rotate, copy, save — treats it alike */
function fpMach(t, it) {
  if (t === "blocked") {
    var mw = (it && it.w) || fpBlockW, md = (it && it.h) || fpBlockH;
    return { id: "blocked", ja: "配置不可エリア", g: "×",
      c: "#e5534b", io: {}, mw: mw, md: md, w: mw / 8, d: md / 8 };
  }
  return FP_BY_ID[t];
}
var fpNotice = "";   /* one-line notice (machines dropped etc.) */
var fpRot = 0;       /* orientation for the next placement */
var fpSelList = [];  /* selected placed machine indices (this floor) */
var fpMultiMode = false; /* tap toggles selection, empty drag bands */
var fpClip = null;   /* copied / cut machines {items:[{t,r,dx,dy}]} */
var fpPasteGroup = null; /* armed multi paste (clip items) or null */
var fpGhostCell = null; /* grid cell the hover ghost is drawn at, or null */
var fpDropDrag = null; /* ends a drag without landing it (initFloor) */
var fpPutFree = null; /* one machine placed without a pointer; set by initFloor */
var fpJustPlaced = null; /* box of the machine placed last: no ghost over it */
var fpViewCtrl = null; /* grid viewport (setupDiagramView) */
var fpViewKey = "";    /* cols x rows the view last fitted */
var fpViewW = 0;       /* viewport width last measured */
/* r counts 45-degree steps clockwise from front-down.
   An item's x/y is its centre in metres (eighths of a
   cell), so diagonal
   orientations keep the same centre. fpDims is the
   axis-aligned bounding box of the rotated rectangle. */
function fpDims(t, r, it) {
  var m = fpMach(t, it), a = r * Math.PI / 4;
  var c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
  return { w: m.w * c + m.d * s, d: m.w * s + m.d * c };
}
function fpPoly(t, cx2, cy2, r, it) {
  var m = fpMach(t, it), a = r * Math.PI / 4;
  var c = Math.cos(a), s = Math.sin(a), cx = cx2 / 8, cy = cy2 / 8;
  return [[-m.w / 2, -m.d / 2], [m.w / 2, -m.d / 2],
          [m.w / 2, m.d / 2], [-m.w / 2, m.d / 2]].map(function (p) {
    return [cx + p[0] * c - p[1] * s, cy + p[0] * s + p[1] * c];
  });
}
function fpOverlap(pa, pb, ra, rb) {
  var axes = [ra, ra + 2, rb, rb + 2].map(function (r) {
    var a = r * Math.PI / 4; return [Math.cos(a), Math.sin(a)];
  });
  return axes.every(function (ax) {
    var proj = function (poly) {
      var vs = poly.map(function (p) { return p[0] * ax[0] + p[1] * ax[1]; });
      return [Math.min.apply(null, vs), Math.max.apply(null, vs)];
    };
    var A = proj(pa), B = proj(pb);
    return Math.min(A[1], B[1]) - Math.max(A[0], B[0]) > 1e-9;
  });
}
function fpFitsItems(items, t, x, y, r, skip, src) {
  var f = balState.floor, poly = fpPoly(t, x, y, r, src);
  for (var i = 0; i < poly.length; i++) {
    if (poly[i][0] < -1e-9 || poly[i][1] < -1e-9
        || poly[i][0] > f.cols + 1e-9 || poly[i][1] > f.rows + 1e-9) return false;
  }
  var own = fpMach(t, src), reach = 4 * (own.w + own.d);
  for (var j = 0; j < items.length; j++) {
    if (j === skip || (Array.isArray(skip) && skip.indexOf(j) !== -1)) continue;
    var it = items[j], m = fpMach(it.t, it), far = reach + 4 * (m.w + m.d);
    /* too far apart to touch whichever way they are turned */
    if (Math.abs(it.x - x) > far || Math.abs(it.y - y) > far) continue;
    if (fpOverlap(poly, fpPoly(it.t, it.x, it.y, it.r, it), r, it.r)) return false;
  }
  return true;
}
function fpItems() {
  var f = balState.floor;
  if (!f.floors[f.cur]) f.cur = 0;
  return f.floors[f.cur].items;
}
function fpPlacedCounts() {
  var counts = Object.create(null);
  balState.floor.floors.forEach(function (fl) {
    fl.items.forEach(function (it) { counts[it.t] = (counts[it.t] || 0) + 1; });
  });
  return counts;
}
/* a machine's row in the plan: its type, its item and, where the
   plan says so (not in older saves), its recipe */
function fpKey(m) { return m.t + "/" + m.p + (m.a ? "/" + m.a : ""); }
/* a row that holds every recipe of its item */
function fpRowKey(m) { return m.a === undefined ? m.t + "/" + m.p + "/*" : fpKey(m); }
/* a machine for a row */
function fpOfRow(m) { return m.a ? { t: m.t, p: m.p, a: m.a } : { t: m.t, p: m.p }; }
function fpInRow(it, m) {
  return m.t === it.t && m.p === it.p && (m.a === undefined || m.a === (it.a || ""));
}
/* what is still to place, in building order: { t, p, a, n }.
   A placed machine counts for the item it carries; one
   without an item, or beyond what its item needs, for
   whatever its type still lacks. One of another factory
   counts for nothing here */
function fpLeft() {
  var f = balState.floor, have = Object.create(null), spare = fpPlacedCounts();
  f.floors.forEach(function (fl) {
    fl.items.forEach(function (it) {
      if (it.p) have[fpKey(it)] = (have[fpKey(it)] || 0) + 1;
    });
  });
  var list = f.make.filter(function (m) { return Object.prototype.hasOwnProperty.call(f.need, m.t); });
  if (!list.length) {
    list = Object.keys(f.need).map(function (t) { return { t: t, n: f.need[t] }; });
  }
  Object.keys(have).forEach(function (k) {
    var at = k.split("/");
    if (list[0] && list[0].p && !list.some(function (m) { return m.t === at[0] && m.p === at[1]; })) spare[at[0]] -= have[k];
  });
  list = list.map(function (m) {
    var used = Math.min(m.n, (m.p && have[fpKey(m)]) || 0);
    spare[m.t] = (spare[m.t] || 0) - used;
    return { t: m.t, p: m.p, a: m.a, n: m.n - used };
  });
  list.forEach(function (m) {
    var used = Math.min(m.n, spare[m.t] || 0);
    m.n -= used; spare[m.t] -= used;
  });
  return list.filter(function (m) { return m.n > 0; });
}
function fpRemaining(t, left) {
  return (left || fpLeft()).reduce(function (n, m) { return m.t === t ? n + m.n : n; }, 0);
}
/* the next machine of a type, with the item and the recipe it is for */
function fpNext(t) {
  var copied = fpPick === t && fpPickCopied;
  if (fpPickMake && fpPick === t && (copied || fpByHand())) return fpOfRow({ t: t, p: fpPickMake, a: copied && fpPickAlt });
  var next = fpLeft().find(function (m) { return m.t === t; });
  return next ? fpOfRow(next) : { t: t };
}
/* what to choose in the machine: its recipe's name, which is the
   item's own for the standard one */
function fpMadeName(it) {
  return it.a && ALT_BY_ID[it.a] ? ALT_BY_ID[it.a].ja : ITEMS[it.p].ja;
}
/* 製作機（鉄板） */
function fpNameOf(it) {
  return fpMach(it.t, it).ja + (it.p ? "（" + fpMadeName(it) + "）" : "");
}
/* read the machine counts of the generated layout — the
   same count the layout tab builds (dedicated-line groups
   included, as in planTotals) — as the needed counts.
   Counted under the layout snapshot's own conditions and
   pins (alt map / transport / node / clock), swapped in
   exactly as the startup restore does: counting under the
   current conditions instead recounts a different plan
   whenever the acquired alts or settings have moved since
   generation (the smelter read 7 against the layout's 2).
   With no generated layout yet, the current conditions
   are counted, as before. In building order: { t: machine,
   p: item, n: count, c: clock, 0 when it is not one figure } */
function planMachineList(ofCalc) {
  var snap = ofCalc ? null : layoutSnapshot, keep = null;
  if (snap) {
    keep = { target: state.target, rate: state.rate, rateText: state.rateText,
      targets: JSON.parse(JSON.stringify(state.targets)), mode: state.mode,
      ocCap: state.ocCap, flowUnit: state.flowUnit, tier: state.tier,
      useTierAlt: state.useTierAlt,
      useUnresearchedAlt: state.useUnresearchedAlt,
      nodeMaximize: state.nodeMaximize,
      useUnacquiredAlt: state.useUnacquiredAlt };
    state.target = snap.target; state.rate = snap.rate;
    state.rateText = snap.rateText || null;
    state.targets = normTargets(snap.targets)
      || [{ id: state.target, rate: state.rate, rateText: state.rateText }];
    syncTargetMirror();
    state.mode = snap.mode || "target";
    state.ocCap = snap.ocCap || 1;
    state.flowUnit = FLOW_UNIT;
    if (typeof snap.tier === "number") state.tier = snap.tier;
    state.useTierAlt = snap.useTierAlt === true;
    state.useUnresearchedAlt = snap.useUnresearchedAlt === true;
    state.nodeMaximize = snap.nodeMaximize === true;
    state.useUnacquiredAlt = !!snap.useUnacquiredAlt;
    if (snap.altMap) {
      var pin = ovrFromAltMap(snap.altMap);
      layoutOvrPin = pin;
    }
    layoutTransportPin = transportCondFrom(snap);
    layoutNodePin = snap.nodeSpec ? normNodeSpec(snap.nodeSpec) : {};
    layoutNodeEditedPin = snap.nodeSpecEdited ? normNodeSpec(snap.nodeSpecEdited) : {};
    layoutClockPin = clockPinForMarker(snap.clockGrid);
    layoutCapPin = [1, 1.5, 2, 2.5].indexOf(snap.clockCap) !== -1
      ? snap.clockCap : null;
    layoutLegacyTargetPin = snap.targetCap !== true;
    layoutLegacyWastePin = snap.byproducts !== true;
    pinAllocation(snap);
    planCache = { key: "", plan: null };
  }
  var plan = computePlan();
  var cond = Object.assign({},
    layoutTransportPin || { tier: state.tier, useTierAlt: state.useTierAlt },
    { orderManifold: true, capBin: displayCapBinGrouping() });
  var units = planUnits(plan, cond);
  var groups = planGroups(plan, units, cond).map;
  if (snap) {
    layoutLegacyTargetPin = false;
    layoutLegacyWastePin = false;
    clearAllocationPin();
    layoutOvrPin = null;
    layoutTransportPin = null;
    layoutNodePin = null;
    layoutNodeEditedPin = null;
    layoutClockPin = null;
    layoutCapPin = null;
    state.target = keep.target; state.rate = keep.rate;
    state.rateText = keep.rateText; state.targets = keep.targets;
    syncTargetMirror();
    state.mode = keep.mode; state.ocCap = keep.ocCap;
    state.flowUnit = keep.flowUnit; state.tier = keep.tier;
    state.useTierAlt = keep.useTierAlt;
    state.useUnresearchedAlt = keep.useUnresearchedAlt;
    state.nodeMaximize = keep.nodeMaximize;
    state.useUnacquiredAlt = keep.useUnacquiredAlt;
    /* the snapshot's plan must not stay cached for the
       calc tab's own conditions */
    planCache = { key: "", plan: null };
  }
  var make = [];
  function addFlow(to, per, times) {
    Object.keys(per || {}).forEach(function (id) { to[id] = (to[id] || 0) + per[id] * times; });
  }
  units.forEach(function (u) {
    var item = u.itemId || u.id;
    var made = standInRecipe(u) || item; /* what its recipe is called in the game */
    var alt = u.altId && ALT_BY_ID[u.altId] && ALT_BY_ID[u.altId].out === made ? u.altId : "";
    var g = groups[item], own = g && g.producer === u;
    var n = own ? g.groups.reduce(function (sum, gr) { return sum + gr.count; }, 0) : u.count;
    if (!(n > 0)) return;
    var same = make.find(function (m) { return m.t === u.machine && m.p === made && m.a === alt; });
    /* lines at their own clocks: no one figure */
    if (same) { same.n += n; same.c = 0; }
    else make.push(same = { t: u.machine, p: made, a: alt, n: n, c: own ? 0 : u.clock, i: {}, o: {} });
    addFlow(same.i, u.inputs, u.machines);
    addFlow(same.o, u.by, u.machines);
    same.o[item] = (same.o[item] || 0) + u.produced;
  });
  return make;
}
/* MW of a machine placed by hand, running at 100% */
function fpMachineMw(it) {
  var rec = fpRecipeOf(it), m = MACHINES[fpMaker(it.t)];
  return it.t === "awesome_sink" ? 30 : rec && rec.mw != null ? rec.mw : m ? m.mw : 0;
}
/* MW a generator gives at 100%; the geothermal one's goes up
   and down with its geyser, so it has no figure here */
function fpGenMw(t) {
  var key = Object.keys(GEN_FLOOR).find(function (k) { return GEN_FLOOR[k] === t; });
  return key ? GENERATORS[key].mw : 0;
}
/* the parts it takes to build everything on the grid, or the
   machines selected on it (what to carry for the next row), and
   for a plan made by hand the power it runs on */
function fpSyncCost() {
  var chosen = fpSelList.map(function (i) { return fpItems()[i]; }).filter(function (it) {
    return it && !it.b && BUILD_COSTS[fpMaker(it.t)];
  });
  var counts = Object.create(null), other = {}, mw = 0, gives = 0, left = 0, built = 0, aug = 0, geo = 0, any = false;
  balState.floor.floors.forEach(function (fl) {
    fl.items.forEach(function (it) {
      var key = fpMaker(it.t);
      if (it.t === "blocked") return;
      mw += fpMachineMw(it);
      gives += fpGenMw(it.t);
      if (it.t === "alien_power_augmenter") aug++;
      if (it.t === "geothermal_generator") geo++;
      if (!BUILD_COSTS[key]) { other[FP_BY_ID[it.t].ja] = true; return; }
      any = true;
      if (it.b) { built++; return; }
      left++;
      if (chosen.length && chosen.indexOf(it) < 0) return;
      counts[key] = (counts[key] || 0) + 1;
    });
  });
  aug = augmenterPlan({ plain: aug });
  gives = (gives + aug.mw) * aug.boost;
  other = Object.keys(other);
  document.getElementById("fp-cost").hidden = !any;
  document.getElementById("fp-cost-left").textContent = chosen.length ? "（選んだ" + chosen.length + "台）" : !built ? "" : left ? "（残り" + left + "台）" : "（建て終わりました）";
  if (!fpByHand()) mw = 0; /* the calculation has the power of its own factory */
  document.getElementById("fp-cost-name").textContent = mw ? "建てるのに必要な素材・電力" : "建てるのに必要な素材";
  document.getElementById("fp-cost-body").innerHTML = (mw ? '<div class="fp-power"><span>全部を100%で動かす電力 <strong class="num">' + fmtMw(mw)
    + '</strong> MW' + (gives || geo ? '<br>置いてある発電機 ' + (gives ? '<strong class="num">' + fmtMw(gives) + "</strong> MW" : "")
      /* what it gives depends on its geyser, which the plan does not know */
      + (gives && geo ? " ＋ " : "") + (geo ? "地熱" + geo + "台" : "") : "") + '</span><button type="button" class="bal-zbtn" id="fp-to-gen" data-mw="' + mw + '">発電機の台数を見る</button></div>' : "") + '<div class="raw-grid">' + costCells(buildParts(counts))
    + '</div><p class="prog-hint">' + (chosen.length ? "選んだ機械を" : built ? "「建てた」に印のない機械を" : balState.floor.floors.length > 1 ? "全部の階の機械を" : "置いてある機械を")
    + "建てる分です。ベルト、パイプ、土台" + (other.length ? "、" + other.join("、") : "") + "は含みません。</p>"
    + (chosen.length ? '<div class="fp-actions"><button type="button" class="bal-zbtn" id="fp-cost-all">全部の機械の分を見る</button></div>' : "");
}
/* what a plan is for: the targets, the mode, the clock limit
   and the nodes. The rest (tier, acquired recipes) moves on as
   the game is played, and the layout stays what it is */
function fpGoalOf(cond) {
  var key = JSON.parse(conditionsKey(cond)), text = JSON.stringify([key[0], key[1], key[2], key[9]]), h = 5381;
  for (var i = 0; i < text.length; i++) h = (h * 33 ^ text.charCodeAt(i)) >>> 0;
  return h.toString(36);
}
function fpCalcMoved() {
  return !!layoutSnapshot && fpGoalOf(snapshotConditions(layoutSnapshot)) !== fpGoalOf(currentConditions());
}
/* over the grid while it shows machines of an earlier
   calculation: one press for today's */
function fpSyncStale() {
  var box = document.getElementById("fp-stale"), f = balState.floor;
  if (!box) return;
  box.hidden = !f.goal || fpByHand() || f.goal === fpGoalOf(currentConditions());
  if (box.hidden) return;
  document.getElementById("fp-stale-text").textContent = "今の計算：" + calcBarTitle(computePlan());
  /* another product can stand beside this one; another number of
     the same is this factory again */
  document.getElementById("fp-stale-add").hidden = !fpOtherProduct();
}
function fpOtherProduct() {
  var make = balState.floor.make;
  return make.length > 0 && state.targets.some(function (t) {
    return !make.some(function (m) { return m.p === t.id; });
  });
}
/* today's calculation on top of the one the machines are for:
   what both make is counted once for both */
function fpTakePlanToo() {
  var f = balState.floor, need = f.need, make = f.make;
  fpTakePlan(true, true);
  if (!f.make.length) { f.need = need; f.make = make; return false; }
  make.forEach(function (m) { m.a = m.a || ""; });
  Object.keys(need).forEach(function (t) { f.need[t] = (f.need[t] || 0) + need[t]; });
  var more = f.make;
  f.make = make.map(function (m) {
    var k = more.findIndex(function (o) { return fpKey(o) === fpKey(m); });
    if (k < 0) return m;
    var o = more.splice(k, 1)[0], both = Object.assign({}, m, { n: m.n + o.n });
    /* one clock for the row, in the game's steps of 0.0001% */
    both.c = m.c && o.c ? Math.ceil((m.c * m.n + o.c * o.n) / both.n * 1e6 - 1e-3) / 1e6 : 0;
    ["i", "o"].forEach(function (side) {
      if (!m[side] || !o[side]) { delete both[side]; return; }
      both[side] = Object.assign({}, m[side]);
      Object.keys(o[side]).forEach(function (id) { both[side][id] = (both[side][id] || 0) + o[side][id]; });
    });
    return both;
  }).concat(more);
  return true;
}
function fpImport(ofCalc) {
  fpTakePlan(ofCalc);
  saveState();
  renderFloor();
}
function fpTakePlan(ofCalc, too) {
  var snap = ofCalc ? null : layoutSnapshot, need = Object.create(null);
  var idMap = Object.create(null);
  idMap.particle_accelerator = "accelerator";
  idMap.quantum_encoder = "quantum";
  var make = planMachineList(ofCalc);
  make.forEach(function (m) {
    m.t = idMap[m.t] || m.t;
    need[m.t] = (need[m.t] || 0) + m.n;
  });
  make = make.filter(function (m) { return FP_BY_ID[m.t]; });
  Object.keys(need).forEach(function (t) { if (!FP_BY_ID[t]) delete need[t]; });
  /* beside another factory the machines are still that one's */
  if (!too) fpNameRecipes(make);
  balState.floor.need = need;
  balState.floor.make = make;
  balState.floor.goal = fpGoalOf(snap ? snapshotConditions(snap) : currentConditions());
  var needSum = Object.keys(need).reduce(function (n, k) { return n + need[k]; }, 0);
  fpNotice = !needSum ? "読み込める機械がありません。計算タブで目標を設定してください"
    : needSum + "台を読み込みました（" + (snap ? "配置タブの図" : "計算タブの条件") + "）";
}
/* machines placed for a plan from before it kept the recipes
   apart get theirs now, the first ones the first row's */
function fpNameRecipes(make) {
  var f = balState.floor;
  if (!f.make.length || f.make.some(function (m) { return m.a !== undefined; })) return;
  make.forEach(function (row) {
    var n = row.n;
    f.floors.forEach(function (fl) {
      fl.items.forEach(function (it) {
        if (!n || it.t !== row.t || it.p !== row.p || it.a !== undefined) return;
        it.a = row.a; n--;
      });
    });
  });
  f.floors.forEach(function (fl) { fl.items.forEach(function (it) { if (!it.a) delete it.a; }); });
}
/* the machine's box in grid percent: the footprint edges
   land exactly on the grid lines they occupy (no inset),
   so what is drawn is the rectangle the overlap test
   uses, at every zoom */
function fpBoxStyle(m, cx, cy, r) {
  var f = balState.floor;
  return "left:" + ((cx / 8 - m.w / 2) / f.cols * 100) + "%;"
    + "top:" + ((cy / 8 - m.d / 2) / f.rows * 100) + "%;"
    + "width:" + (m.w / f.cols * 100) + "%;"
    + "height:" + (m.d / f.rows * 100) + "%;"
    + "transform:rotate(" + (r * 45) + "deg)";
}
/* which way the front edge faces, for the label */
function fpFrontDir(r) {
  return ["下", "左下", "左", "左上", "上", "右上", "右", "右下"][r % 8];
}
/* front-edge colour class from the front ports */
function fpFrontClass(m) {
  var io = m.io || {};
  var fin = io.front ? (io.ib || 0) : 0;
  var fout = io.front ? (io.ob || 0) : ((io.ob || 0) + (io.op || 0));
  if (fin && fout) return "front-both";
  if (fout) return "front-out";
  if (fin) return "front-in";
  return "";
}
function fpFits(t, x, y, r, skip, src) {
  return fpFitsItems(fpItems(), t, x, y, r, skip, src);
}
function fpSelText() {
  var names = fpSelList.map(function (i) { return fpNameOf(fpItems()[i]); });
  return (names.every(function (n) { return n === names[0]; }) ? names[0] : "") + names.length + "台";
}
/* the machines a press on a machine or on a caption means */
function fpPressed(el) {
  return (el.dataset.fpRun || el.dataset.fpI).split(",").map(Number);
}
function fpSelHas(i) { return fpSelList.indexOf(i) !== -1; }
function fpSetSel(list) {
  var seen = {}, out = [];
  list.forEach(function (i) {
    if (i >= 0 && !seen[i]) { seen[i] = 1; out.push(i); }
  });
  fpSelList = out.sort(function (a, b) { return a - b; });
}
function fpClearSel() { fpSelList = []; }
function fpSelOne() { return fpSelList.length === 1 ? fpSelList[0] : -1; }
/* a whole proposed set (move / copy / paste / rotate of a
   multi-selection) fits only if every machine is in bounds
   and clear of the unselected machines and of each other —
   all-or-nothing, never a partial landing */
function fpPolyBox(poly) {
  var xs = poly.map(function (p) { return p[0]; });
  var ys = poly.map(function (p) { return p[1]; });
  return { l: Math.min.apply(null, xs), r: Math.max.apply(null, xs),
           t: Math.min.apply(null, ys), b: Math.max.apply(null, ys) };
}
/* whether none of these overlaps another */
function fpApart(list) {
  var polys = list.map(function (p) { return fpPoly(p.t, p.x, p.y, p.r, p); }), boxes = polys.map(fpPolyBox);
  return polys.every(function (a, i) {
    for (var k = 0; k < i; k++) {
      if (boxes[i].l < boxes[k].r && boxes[i].r > boxes[k].l && boxes[i].t < boxes[k].b && boxes[i].b > boxes[k].t
        && fpOverlap(a, polys[k], list[i].r, list[k].r)) return false;
    }
    return true;
  });
}
function fpGroupFits(proposed, skipList) {
  /* the same test fpFitsItems makes per machine (in
     bounds, and no overlap with anything but the skipped
     selection itself), with the base polygons and their
     bounding boxes computed once: the bounding-box
     separation check only skips the exact SAT test for
     pairs that cannot overlap, so the verdict is
     unchanged — it is what lets Ctrl+D search the whole
     grid for a fitting spot */
  var f = balState.floor;
  var placed = fpItems().filter(function (it, i) {
    return !skipList || skipList.indexOf(i) === -1;
  }).map(function (it) {
    var poly = fpPoly(it.t, it.x, it.y, it.r, it);
    return { r: it.r, poly: poly, box: fpPolyBox(poly) };
  });
  for (var k = 0; k < proposed.length; k++) {
    var p = proposed[k];
    var poly = fpPoly(p.t, p.x, p.y, p.r, p);
    for (var i = 0; i < poly.length; i++) {
      if (poly[i][0] < -1e-9 || poly[i][1] < -1e-9
          || poly[i][0] > f.cols + 1e-9
          || poly[i][1] > f.rows + 1e-9) return false;
    }
    var box = fpPolyBox(poly);
    for (var j = 0; j < placed.length; j++) {
      var q = placed[j];
      if (box.r <= q.box.l + 1e-9 || q.box.r <= box.l + 1e-9
          || box.b <= q.box.t + 1e-9 || q.box.b <= box.t + 1e-9)
        continue;
      if (fpOverlap(poly, q.poly, p.r, q.r)) return false;
    }
    placed.push({ r: p.r, poly: poly, box: box });
  }
  return true;
}
/* rotate a proposed set around ONE centre: the centre of
   the whole set's bounding box (every machine's rotated
   footprint), not each machine's own centre — a range
   selection turns as one rigid group, orientations
   following. New centres snap to the 0.5m grid, the same
   snap every placement uses. A single machine's group
   centre is its own centre, so it turns in place */
function fpGroupRotateProposed(entries, dir) {
  var loX = Infinity, hiX = -Infinity, loY = Infinity, hiY = -Infinity;
  entries.forEach(function (e) {
    var box = fpPolyBox(fpPoly(e.t, e.x, e.y, e.r, e));
    loX = Math.min(loX, 8 * box.l); hiX = Math.max(hiX, 8 * box.r);
    loY = Math.min(loY, 8 * box.t); hiY = Math.max(hiY, 8 * box.b);
  });
  var cx = (loX + hiX) / 2, cy = (loY + hiY) / 2;
  var a = dir * Math.PI / 4, c = Math.cos(a), s = Math.sin(a);
  return entries.map(function (e) {
    var dx = e.x - cx, dy = e.y - cy;
    return { t: e.t, w: e.w, h: e.h, r: (e.r + dir + 8) % 8,
      x: Math.round((cx + dx * c - dy * s) * 2) / 2,
      y: Math.round((cy + dx * s + dy * c) * 2) / 2 };
  });
}
/* clamp a group translation delta (metres, 0.5 grid) so
   every machine's bounding box stays on the grid */
function fpClampDelta(entries, dx, dy) {
  var f = balState.floor;
  var loX = -Infinity, hiX = Infinity, loY = -Infinity, hiY = Infinity;
  entries.forEach(function (e) {
    var dm = fpDims(e.t, e.r, e);
    loX = Math.max(loX, 4 * dm.w - e.x);
    hiX = Math.min(hiX, 8 * f.cols - 4 * dm.w - e.x);
    loY = Math.max(loY, 4 * dm.d - e.y);
    hiY = Math.min(hiY, 8 * f.rows - 4 * dm.d - e.y);
  });
  /* snap the clamped delta to the 0.5m grid inward:
     rounding to nearest could step back outside the
     bounds the clamp just enforced (a rotated machine's
     half-extent is not a 0.5 multiple), refusing a drop
     that overlaps nothing */
  function snapIn(v, lo, hi) {
    var c = Math.min(Math.max(v, lo), hi);
    var r = Math.round(c * 2) / 2;
    if (r > hi) r = Math.floor(hi * 2) / 2;
    if (r < lo) r = Math.ceil(lo * 2) / 2;
    return (r >= lo - 1e-9 && r <= hi + 1e-9) ? r : c;
  }
  return { x: snapIn(dx, loX, hiX), y: snapIn(dy, loY, hiY) };
}
/* a set dropped on other machines trades places with them:
   { own, idx, other }, the new centres of both, or null where
   no exchange fits. Rows side by side count as one; `own` is
   where the set stands now, `at` where it is held */
function fpSwapPlan(sel, own, at, point) {
  var items = fpItems(), hit = Object.create(null);
  var under = items.findIndex(function (it, i) {
    var d = fpDims(it.t, it.r, it);
    return sel.indexOf(i) === -1 && Math.abs(it.x - point.x) <= 4 * d.w && Math.abs(it.y - point.y) <= 4 * d.d;
  });
  if (under < 0) return null; /* only grazing them: a near miss, not an exchange */
  items.forEach(function (it, i) {
    if (i === under || sel.indexOf(i) === -1 && at.some(function (p) {
      return !fpFitsItems([it], p.t, p.x, p.y, p.r, -1, p);
    })) hit[i] = true;
  });
  fpRuns(items).forEach(function (run) {
    if (run.on.some(function (i) { return hit[i]; }))
      run.on.forEach(function (i) { if (sel.indexOf(i) === -1) hit[i] = true; });
  });
  var idx = Object.keys(hit).map(Number), rest = sel.concat(idx);
  if (idx.some(function (i) { return items[i].t === "blocked"; })) return null;
  var theirs = idx.map(function (i) { return items[i]; });
  function box(list) {
    var b = { l: Infinity, t: Infinity, r: -Infinity, b: -Infinity };
    list.forEach(function (p) {
      var d = fpDims(p.t, p.r, p);
      b.l = Math.min(b.l, p.x - 4 * d.w); b.r = Math.max(b.r, p.x + 4 * d.w);
      b.t = Math.min(b.t, p.y - 4 * d.d); b.b = Math.max(b.b, p.y + 4 * d.d);
    });
    return b;
  }
  function shifted(list, dx, dy) {
    return list.map(function (p) { return Object.assign({}, p, { x: Math.round((p.x + dx) * 2) / 2, y: Math.round((p.y + dy) * 2) / 2 }); });
  }
  var a = box(own), b = box(theirs);
  /* corner for corner, or in the other order over the same
     stretch when one of them is longer or deeper */
  var beside = a.t < b.b - 1e-9 && b.t < a.b - 1e-9, first = beside ? a.l < b.l : a.t < b.t;
  var tries = beside
    ? [first ? [b.r - a.r, b.t - a.t, a.l - b.l, a.t - b.t] : [b.l - a.l, b.t - a.t, a.r - b.r, a.t - b.t]]
    : [[b.l - a.l, b.t - a.t, a.l - b.l, a.t - b.t],
      first ? [b.l - a.l, b.b - a.b, a.l - b.l, a.t - b.t] : [b.l - a.l, b.t - a.t, a.l - b.l, a.b - b.b]];
  for (var k = 0; k < tries.length; k++) {
    var mine = shifted(own, tries[k][0], tries[k][1]), other = shifted(theirs, tries[k][2], tries[k][3]);
    if (fpGroupFits(mine, rest) && fpGroupFits(other, rest) && other.every(function (p) {
      return fpFitsItems(mine, p.t, p.x, p.y, p.r, -1, p);
    })) return { own: mine, idx: idx, other: other };
  }
  return null;
}
/* drop unknown / out-of-bounds / overlapping items from a
   loaded save, keeping the first of any overlapping set */
function fpSanitize() {
  var f = balState.floor;
  if (!f.snap1m) {
    f.floors.forEach(function (fl) {
      fl.items.forEach(function (it) {
        var m = FP_BY_ID[it.t];
        if (!m) return;
        if (f.rot45) {
          /* centre half-cells -> centre metres */
          it.x *= 4; it.y *= 4;
        } else {
          /* pre-45-degree saves: r counted quarter turns and
             x/y was the top-left cell */
          var dm = (it.r % 2 === 0) ? { w: m.w, d: m.d } : { w: m.d, d: m.w };
          it.x = 8 * it.x + 4 * dm.w;
          it.y = 8 * it.y + 4 * dm.d;
          it.r = (it.r % 4) * 2;
        }
      });
    });
    f.rot45 = true;
    f.snap1m = true;
  }
  f.floors.forEach(function (fl) {
  var kept = [];
  fl.items.forEach(function (it) {
    if (!fpMach(it.t, it)) return;
    if (fpFitsItems(kept, it.t, it.x, it.y, it.r, -1, it)) kept.push(it);
  });
  fl.items = kept;
  });
  if (f.cur >= f.floors.length) f.cur = f.floors.length - 1;
  fpSelList = fpSelList.filter(function (i) { return i < fpItems().length; });
}
/* a passing word in the status line; the next render puts
   the standing text back */
function fpSay(msg) {
  var lab = document.getElementById("fp-sel-lab");
  if (lab) lab.textContent = lab.title = msg;
}
/* more than a save keeps would be gone after a reload */
function fpHasRoom(n) {
  if (fpItems().length + n <= FP_MAX_ITEMS) return true;
  fpSay("1つの階に置けるのは" + FP_MAX_ITEMS + "個までです");
  return false;
}
function fpFlash(t, cx2, cy2, r, it) {
  var grid = document.getElementById("fp-grid");
  if (!grid) return;
  var el = document.createElement("div");
  el.className = "fp-flash";
  /* the refused footprint itself, rotated — not its
     axis-aligned bounding box */
  el.setAttribute("style", fpBoxStyle(fpMach(t, it), cx2, cy2, r));
  grid.appendChild(el);
  var f = balState.floor, dm = fpDims(t, r, it);
  fpSay(dm.w > f.cols + 1e-9 || dm.d > f.rows + 1e-9
    ? fpMach(t, it).ja + "は土台（" + f.cols * 8 + "×" + f.rows * 8 + "m）に収まりません。横・縦のマス数を増やしてください"
    : "ほかの機械と重なるか、土台からはみ出すため置けません");
  setTimeout(function () { el.remove(); }, 350);
}
/* entrance / exit marks by position: one mark per port,
   spread evenly along the edge the port sits on. The
   triangle points the way the goods flow — into the
   machine at an entrance, out of it at an exit — and its
   colour is the game's own port colour (input orange,
   output green); the outline is
   square for a belt port, round for a pipe. front=true
   machines (packager belt ports, sink) take their input
   on the front edge; the packager's pipe port sits on
   the back and serves both directions, drawn with both
   triangles. sides=true (space elevator) takes ib belt
   inputs on the rear half of each side edge */
function fpPorts(m) {
  var io = m.io || {}, out = [];
  /* span: how much of the edge they spread over */
  function edge(name, span, belt, pipe, dir, both) {
    var kinds = [], i;
    for (i = 0; i < (belt || 0); i++) kinds.push(["belt", dir]);
    for (i = 0; i < (pipe || 0); i++) kinds.push(["pipe", dir]);
    kinds = kinds.concat(both || []);
    kinds.forEach(function (k, n) {
      out.push({ kind: k[0], dir: k[1], edge: name, at: (n + 1) / (kinds.length + 1) * span });
    });
  }
  if (io.sides) {
    edge("left", 0.5, io.ib, 0, "in");
    edge("right", 0.5, io.ib, 0, "in");
  } else if (io.front) {
    var exits = [];
    for (var i = 0; i < (io.ob || 0); i++) exits.push(["belt", "out"]);
    edge("front", 1, io.ib, 0, "in", exits);
    if (io.pipe) edge("back", 1, 0, 0, "", [["pipe", "both"]]);
  } else {
    edge("back", 1, io.ib, io.ip, "in");
    edge("front", 1, io.ob, io.op, "out");
  }
  return out;
}
function fpPortMarks(m) {
  /* the triangle points the way the goods flow */
  var pts = {
    down: "6,9.4 2.6,3.8 9.4,3.8",
    up: "6,2.6 2.6,8.2 9.4,8.2",
    right: "9.4,6 3.8,2.6 3.8,9.4",
    left: "2.6,6 8.2,2.6 8.2,9.4"
  };
  return fpPorts(m).map(function (p) {
    var col = p.dir === "in" ? "var(--orange)" : p.dir === "out" ? "var(--good)" : "var(--fluid)";
    var flow = { back: ["down", "up"], front: ["up", "down"], left: ["right", "left"], right: ["left", "right"] }[p.edge][p.dir === "in" ? 0 : 1];
    var tri = p.dir === "both"
      ? '<polygon points="6,1.8 3.4,5.4 8.6,5.4" fill="' + col + '"/>'
        + '<polygon points="6,10.2 3.4,6.6 8.6,6.6" fill="' + col + '"/>'
      : '<polygon points="' + pts[flow] + '" fill="' + col + '"/>';
    var outline = p.kind === "pipe"
      ? '<circle cx="6" cy="6" r="5" fill="rgba(16,17,20,.55)" stroke="' + col + '" stroke-width="1.6"/>'
      : '<rect x="1" y="1" width="10" height="10" fill="rgba(16,17,20,.55)" stroke="' + col + '" stroke-width="1.6"/>';
    return '<span class="fp-portmark ' + p.edge + " " + p.dir + " " + p.kind + '" style="'
      + (p.edge === "left" || p.edge === "right" ? "top:" : "left:") + p.at * 100 + '%" aria-hidden="true">'
      + '<svg viewBox="0 0 12 12">' + outline + tri + "</svg></span>";
  }).join("");
}
/* snap a centre (in metres, fractional) to the 0.5m grid
   and clamp it so the machine's rectangle stays on the
   grid (a centre tapped near an edge still places,
   shifted back inside), then refuse overlaps. This is
   the one path every placement-like operation goes
   through — tap placement, tap-move, the drag preview
   and the hover ghost — so the 50cm snap is uniform.
   Rotation never moves the centre. Centres saved on
   the old 1m grid are already on the 0.5m grid. */
function fpClampCenter(t, cx8, cy8, r, it) {
  var f = balState.floor, dm = fpDims(t, r, it);
  var lo = function (half) { return Math.ceil(half * 2) / 2; };
  var hi = function (span, half) {
    return Math.max(lo(half), Math.floor((span - half) * 2) / 2);
  };
  return {
    x: Math.min(Math.max(lo(4 * dm.w), Math.round(cx8 * 2) / 2),
                hi(8 * f.cols, 4 * dm.w)),
    y: Math.min(Math.max(lo(4 * dm.d), Math.round(cy8 * 2) / 2),
                hi(8 * f.rows, 4 * dm.d))
  };
}
/* pull a moved set onto the lines a builder would line it
   up with: an edge of a neighbour (on this floor or the
   one below) or a foundation line within
   14 screen pixels (2m at most). Zooming in reaches the
   0.5m steps between them, and so do the arrow keys. A
   pull that would overlap is passed over for the next */
function fpSnapDelta(entries, skip) {
  var none = { x: 0, y: 0 }, floor = balState.floor, grid = document.getElementById("fp-grid");
  if (!grid || entries.some(function (e) { return e.r % 2; })) return none;
  var reach = Math.min(2, 112 * balState.floor.cols / grid.getBoundingClientRect().width);
  var box = { l: Infinity, r: -Infinity, t: Infinity, b: -Infinity };
  function metres(e) {
    var dm = fpDims(e.t, e.r, e);
    return { l: e.x - 4 * dm.w, r: e.x + 4 * dm.w, t: e.y - 4 * dm.d, b: e.y + 4 * dm.d };
  }
  entries.forEach(function (e) {
    var m = metres(e);
    box.l = Math.min(box.l, m.l); box.r = Math.max(box.r, m.r);
    box.t = Math.min(box.t, m.t); box.b = Math.max(box.b, m.b);
  });
  var near = fpItems().filter(function (it, i) {
    return !(it.r % 2) && skip.indexOf(i) === -1;
  }).concat(floor.cur > 0 ? floor.floors[floor.cur - 1].items.filter(function (it) {
    return !(it.r % 2);
  }) : []).map(metres).filter(function (m) {
    return m.l < box.r + 8 && m.r > box.l - 8 && m.t < box.b + 8 && m.b > box.t - 8;
  });
  function pulls(lo, hi) {
    var found = [];
    function add(d, cost) {
      if (Math.abs(d) <= reach + 1e-9) found.push({ d: Math.round(d * 2) / 2, cost: Math.abs(d) + cost });
    }
    [box[lo], box[hi]].forEach(function (edge) {
      add(Math.round(edge / 8) * 8 - edge, 0.3);
      near.forEach(function (m) { add(m[lo] - edge, 0); add(m[hi] - edge, 0); });
    });
    found.sort(function (a, b) { return a.cost - b.cost; });
    return found.filter(function (p, i) {
      return found.findIndex(function (q) { return q.d === p.d; }) === i;
    }).slice(0, 4).concat({ d: 0, cost: 100 });
  }
  var all = [];
  pulls("l", "r").forEach(function (px) {
    pulls("t", "b").forEach(function (py) {
      all.push({ x: px.d, y: py.d, cost: px.cost + py.cost });
    });
  });
  all.sort(function (a, b) { return a.cost - b.cost; });
  return all.find(function (d) {
    return fpGroupFits(entries.map(function (e) {
      return { t: e.t, r: e.r, w: e.w, h: e.h, x: e.x + d.x, y: e.y + d.y };
    }), skip);
  }) || none;
}
/* where a machine lands when its centre is put at a cell */
function fpLanding(t, cell, r, it, skip) {
  var pos = fpClampCenter(t, 8 * cell.x, 8 * cell.y, r, it);
  var d = fpSnapDelta([{ t: t, r: r, x: pos.x, y: pos.y,
    w: it && it.w, h: it && it.h }], skip || []);
  return { x: pos.x + d.x, y: pos.y + d.y };
}
/* name or glyph, by measurement: the name stays
   horizontal (counter-rotated) inside the rotated
   footprint, so its measured box fits only if both
   projections of that box fit the footprint's width and
   depth. Layout pixels are the right unit — the zoom
   transform scales name and machine together */
var fpZoom = 1, fpZoomTimer = 0;
/* names, port marks and edges keep their size on screen
   (--fp-z in the stylesheet), so zooming in makes room for
   names instead of blowing the marks up */
var FP_IDLE = ["機械をドラッグで移動、上の名前をドラッグで列ごと移動", "図の移動：ホイール、またはスペースを押しながらドラッグ"];
function fpIdleHint() { return FP_IDLE[fpZoom > 1.01 ? 1 : 0]; }
function fpZoomed(scale, tx, left, width) {
  var sized = width !== fpGridW;
  fpGridW = width;
  fpViewL = (left - tx) / scale;
  var same = scale === fpZoom;
  fpZoom = scale;
  fpPinCaptions();
  if (same && !sized) return;
  document.getElementById("fp-grid").style.setProperty("--fp-z", scale);
  /* the machines have another size, not just another scale */
  if (sized) fpFitAll();
  if (same) return;
  clearTimeout(fpZoomTimer);
  fpZoomTimer = setTimeout(function () {
    fpFitAll();
    var lab = document.getElementById("fp-sel-lab");
    /* zooming in is past what the last notice was about */
    var idle = !fpNarrow() && !fpSelList.length && !fpPick && !fpPasteGroup && fpItems().length;
    if (idle && fpZoom > 1.01 && lab.textContent === fpNotice) fpNotice = "";
    if (idle && !fpNotice) lab.textContent = lab.title = fpIdleHint();
  }, 80);
}
/* the name of a row that runs off the left of the view stays at
   the view's edge, for as long as some of its machines show */
var fpViewL = 0, fpGridW = 0, fpCaps = [];
function fpReadCaptions() {
  fpCaps = Array.prototype.map.call(document.querySelectorAll("#fp-grid .fp-cap"), function (el) {
    var ends = el.getAttribute("data-fp-ends").split(",").map(Number);
    return { el: el, l: ends[0], r: ends[1], end: ends[2], at: 0 };
  });
  fpPinCaptions();
}
function fpPinCaptions() {
  /* metres to the grid's own px, which change with the room the
     window beside it leaves */
  var px = fpGridW / 8 / balState.floor.cols;
  if (!px) return;
  fpCaps.forEach(function (c) {
    var at = Math.max(0, Math.min(fpViewL - c.l * px, (c.r - c.l) * px - 20 / fpZoom));
    if (at === c.at && (!at || px === c.px)) return;
    c.at = at; c.px = px;
    c.el.style.maxWidth = (c.end - c.l) * px - at + "px";
    c.el.style.transform = "translate(" + at + "px, -100%)";
  });
}
/* all at once: every name shown, then every size read, then
   the verdicts written, so the page lays out once however
   many machines there are */
/* an item's picture as a class: hundreds of machines share one
   rule instead of each carrying the picture in its markup */
var fpIconRules = null, fpIconSeen = {};
function fpItemIcon(id) {
  if (!fpIconRules) fpIconRules = document.head.appendChild(document.createElement("style"));
  if (!fpIconSeen[id]) {
    fpIconSeen[id] = true;
    fpIconRules.sheet.insertRule(".fp-img-" + id + ' { background-image: url("' + (ICON_DATA[id] || "data:,") + '"); }');
  }
  return '<span class="fp-img fp-img-' + id + '"></span>';
}
var FP_ICON_PX = 22; /* the icon's row over a name, as in the CSS */
function fpFitLabels(els) {
  els = Array.prototype.filter.call(els, function (el) { return el.querySelector(".fp-name"); });
  els.forEach(function (el) { el.classList.remove("glyph", "tiny", "noicon"); });
  els.map(function (el) {
    var name = el.querySelector(".fp-name"), nw = name.offsetWidth, nh = name.offsetHeight;
    if (!nw || !el.clientWidth) return "";
    var a = Number(el.getAttribute("data-r") || 0) * Math.PI / 4;
    var c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
    /* the port marks keep a row at the front and the back */
    var ports = el.querySelector(".fp-portmark") ? 26 : 4;
    function fits(h) {
      return nw * c + h * s <= el.clientWidth - 4 / fpZoom && nw * s + h * c <= el.clientHeight - ports / fpZoom;
    }
    if (fits(nh)) return "";
    /* the name without the item's icon over it */
    if (name.querySelector(".fp-img") && fits(nh - FP_ICON_PX / fpZoom)) return "noicon";
    return el.clientHeight * fpZoom < 36 ? "glyph tiny" : "glyph";
  }).forEach(function (look, i) { if (look) els[i].className += " " + look; });
}
function fpFitAll() { fpFitLabels(document.querySelectorAll("#fp-grid .fp-mach")); }
/* machines of one kind, for one item if any, side by side:
   one above the other where they face sideways */
function fpRuns(items) {
  var runs = [];
  items.map(function (it, i) {
    var dm = fpDims(it.t, it.r, it);
    return { it: it, i: i, l: it.x - 4 * dm.w, r: it.x + 4 * dm.w, t: it.y - 4 * dm.d, b: it.y + 4 * dm.d };
  }).filter(function (b) { return b.it.t !== "blocked"; }).sort(function (a, b) {
    return a.t - b.t || a.l - b.l;
  }).forEach(function (b) {
    var run = runs.find(function (o) {
      return o.it.t === b.it.t && o.it.p === b.it.p && (o.it.a || "") === (b.it.a || "") && o.it.r === b.it.r
        && (b.it.r % 4 === 2 ? o.l === b.l && Math.abs(o.b - b.t) < 0.6 : o.t === b.t && Math.abs(o.r - b.l) < 0.6);
    });
    if (run) { run.r = b.r; run.b = b.b; run.n++; run.on.push(b.i); }
    else runs.push({ it: b.it, l: b.l, r: b.r, t: b.t, b: b.b, n: 1, on: [b.i] });
  });
  return runs;
}
function fpRunName(run) { return run.it.p ? fpMadeName(run.it) : fpMach(run.it.t).ja; }
/* what a run makes, over its first machine: item, count and clock */
function fpCaptions(items) {
  var f = balState.floor, runs = fpRuns(items);
  return runs.map(function (run) {
    /* one machine says its own name */
    if (run.n === 1 && !run.it.p) return "";
    /* room up to the next caption on the same line */
    var end = runs.reduce(function (x, o) {
      return o.l > run.l && Math.abs(o.t - run.t) < 4 ? Math.min(x, o.l) : x;
    }, 8 * f.cols);
    var made = f.make.find(function (m) { return fpInRow(run.it, m); });
    return '<div class="fp-cap" data-fp-run="' + run.on.join(",") + '" data-fp-ends="' + run.l + "," + run.r + "," + end + '" title="押すと列ごと選択、ドラッグで列ごと移動" style="left:' + run.l / f.cols / 8 * 100 + "%;top:" + run.t / f.rows / 8 * 100
      + "%;max-width:" + (end - run.l) / f.cols / 8 * 100 + '%"><span class="fp-cap-n">' + (run.it.p ? iconImg(run.it.p, "") : "") + "<span>" + esc(fpRunName(run)) + "</span>"
      + (run.n > 1 ? "<b> ×" + run.n + "</b>" : "") + "</span>" + (made && made.c ? "<span> " + fmt(made.c * 100) + "%</span>" : "") + "</div>";
  }).join("");
}
/* what the selected machines take in and give out, when they
   all make one item: { made, share, from, to }, the last two
   { item: [machines' items] } */
/* a plan drawn by hand has no calculated one to take its items
   from: each machine is told what it makes, and runs the
   standard recipe at 100% */
function fpMaker(t) { return t === "accelerator" ? "particle_accelerator" : t === "quantum" ? "quantum_encoder" : t; }
function fpByHand() { return !Object.keys(balState.floor.need).length; }
/* a machine's recipe: { m, in, out, by }. it.a names another one
   than the item's standard recipe */
function fpRecipeOf(it) {
  var alt = it.a && ALT_BY_ID[it.a];
  if (alt && alt.out === it.p) return { m: alt.m, mw: alt.mw, in: alt.in, out: alt.outRate, by: alt.by };
  return it.p && ITEMS[it.p].recipe || null;
}
/* [{ p, a, ja }] of a machine: the standard recipes, then the
   other ones the player has */
function fpCanMake(t) {
  var m = fpMaker(t);
  return Object.keys(ITEMS).filter(function (id) { return !ITEMS[id].raw && ITEMS[id].recipe && ITEMS[id].recipe.m === m; })
    .sort(function (a, b) { return (RECIPE_TIER[a] || 1) - (RECIPE_TIER[b] || 1); })
    .map(function (id) { return { p: id, a: "", ja: ITEMS[id].ja }; })
    .concat(ALT_RECIPES.filter(function (r) { return r.m === m && altOwned(r.id) && !ITEMS[r.out].raw; })
      .map(function (r) { return { p: r.out, a: r.id, ja: r.ja + (r.ja.indexOf(ITEMS[r.out].ja) === -1 ? "（" + ITEMS[r.out].ja + "）" : "") }; }));
}
/* what machines make: { t, p, n, c, i, o } for each item */
function fpMakeOf(items, list) {
  items.forEach(function (it) {
    var r = fpRecipeOf(it);
    if (!r || r.m !== fpMaker(it.t)) return;
    var same = list.find(function (m) { return m.t === it.t && m.p === it.p; });
    if (!same) list.push(same = { t: it.t, p: it.p, n: 0, c: 1, i: {}, o: {} });
    same.n++;
    Object.keys(r.in).forEach(function (id) { same.i[id] = (same.i[id] || 0) + r.in[id]; });
    Object.keys(r.by || {}).forEach(function (id) { same.o[id] = (same.o[id] || 0) + r.by[id]; });
    same.o[it.p] = (same.o[it.p] || 0) + r.out;
  });
  return list;
}
function fpMakeByHand() {
  return balState.floor.floors.reduce(function (list, fl) { return fpMakeOf(fl.items, list); }, []);
}
/* { p, a } as more of an item is to be made here: by what makes it
   already, or else its standard recipe. Fuel opened from canisters
   is not packed again to fill them: another recipe, or null */
function fpMoreOf(id, make) {
  var like = null;
  balState.floor.floors.forEach(function (fl) { like = like || fl.items.find(function (it) { return it.p === id; }); });
  if (like || !ITEMS[id].recipe) return like;
  function round(rec) { return make.some(function (m) { return m.i[id] > 0 && rec.in[m.p]; }); }
  if (!round(ITEMS[id].recipe)) return { p: id };
  var other = ALT_RECIPES.find(function (o) { return o.out === id && altOwned(o.id) && !round(o); });
  return other ? { p: id, a: other.id } : null;
}
/* how many more machines an item needs for all that use it here:
   { t: machine, p: item, a: recipe, n }. More of what makes it
   already, or else its standard recipe */
function fpLack(id, make) {
  if (ITEMS[id].raw) return null;
  var lack = make.reduce(function (n, m) { return n + (m.i[id] || 0) - (m.o[id] || 0); }, 0);
  if (!(lack > 1e-6)) return null;
  var like = fpMoreOf(id, make), r = like && fpRecipeOf(like);
  var t = r && FP_MACHINES.find(function (m) { return fpMaker(m.id) === r.m; });
  return t ? { t: t, p: id, a: like && like.a || "", n: Math.ceil(lack / r.out - 1e-6) } : null;
}
function fpShortOf(id, make) {
  var lack = fpLack(id, make);
  return lack ? '<button type="button" class="fp-short" data-fp-more="' + lack.n + '" data-fp-row="' + lack.t.id + "/" + id + "/" + lack.a + '">'
    + lack.t.ja + "を" + lack.n + "台足す</button>" : "";
}
/* one press for the whole chain, when the missing machines need
   more machines themselves */
function fpShortAllHtml(flow) {
  return fpByHand() && Object.keys(flow.made.i).some(function (id) {
    var lack = fpLack(id, flow.make);
    return lack && Object.keys(fpRecipeOf(lack).in).some(function (k) { return !ITEMS[k].raw; });
  }) ? '<button type="button" class="fp-short all" data-fp-all>原料からの機械を全部足す</button>' : "";
}
/* who knows what to make but not in which machine picks the
   item, and gets the machine with its recipe set */
function fpSyncPickItem() {
  var sel = document.getElementById("fp-pick-item");
  if (!sel) return;
  sel.closest("label").hidden = !fpByHand();
  if (!sel.options.length) {
    var tiers = {};
    FP_MACHINES.forEach(function (m) {
      fpCanMake(m.id).forEach(function (c) {
        if (c.a) return;
        var tier = RECIPE_TIER[c.p] || 1;
        (tiers[tier] = tiers[tier] || []).push('<option value="' + c.p + "/" + m.id + '">' + esc(c.ja) + "（" + m.ja + "）</option>");
      });
    });
    sel.innerHTML = '<option value="">選ぶと機械が決まります</option>' + Object.keys(tiers).map(function (n) {
      return '<optgroup label="ティア' + n + '">' + tiers[n].join("") + "</optgroup>";
    }).join("");
  }
  sel.value = fpPick && fpPickMake ? fpPickMake + "/" + fpPick : "";
}
/* the choice of what the selected machines make, while there is
   no calculated plan that says so */
function fpMakePickHtml() {
  var items = fpItems(), first = items[fpSelList[0]];
  if (!first || !fpByHand() || !fpSelList.every(function (i) { return items[i].t === first.t; })) return "";
  var list = fpCanMake(first.t);
  if (!list.length) return "";
  var same = fpSelList.every(function (i) { return items[i].p === first.p && (items[i].a || "") === (first.a || ""); });
  /* given up since, but still what this machine makes */
  if (first.a && !list.some(function (m) { return m.a === first.a; })) list.push({ p: first.p, a: first.a, ja: ALT_BY_ID[first.a].ja });
  function options(alt) {
    return list.filter(function (m) { return !!m.a === alt; }).map(function (m) {
      return '<option value="' + m.p + "/" + m.a + '"' + (same && first.p === m.p && (first.a || "") === m.a ? " selected" : "") + ">" + esc(m.ja) + "</option>";
    }).join("");
  }
  var alts = options(true);
  return '<label class="fp-make">作るもの<select class="bal-select" id="fp-make"><option value="">未定</option>'
    + options(false) + (alts ? '<optgroup label="ほかのレシピ">' + alts + "</optgroup>" : "") + "</select></label>";
}
function fpFlow() {
  var items = fpItems(), first = items[fpSelList[0]];
  if (!first || !first.p || !fpSelList.every(function (i) {
    return items[i].t === first.t && items[i].p === first.p;
  })) return null;
  var make = fpByHand() ? fpMakeByHand() : balState.floor.make;
  var made = make.find(function (m) { return fpInRow(first, m); });
  if (made && !fpSelList.every(function (i) { return fpInRow(items[i], made); })) return null;
  if (!made || !made.o) return null;
  var row = made;
  /* by hand each machine has its own recipe */
  if (fpByHand()) made = fpMakeOf(fpSelList.map(function (i) { return items[i]; }), [])[0];
  function ends(ids, side) {
    var out = {};
    Object.keys(ids).forEach(function (id) {
      out[id] = make.filter(function (m) { return m !== row && m[side] && m[side][id] > 0; });
    });
    return out;
  }
  return { made: made, make: make, n: fpSelList.length, share: Math.min(1, fpSelList.length / made.n),
    from: ends(made.i, "o"), to: ends(made.o, "i") };
}
/* the floors a row stands on, when it is not on this one */
function fpElsewhere(m) {
  var f = balState.floor, on = [];
  f.floors.forEach(function (fl, i) {
    if (fl.items.some(function (it) { return fpInRow(it, m); })) on.push(i);
  });
  return on.indexOf(f.cur) !== -1 ? "" : on.map(function (i) {
    return '<button type="button" data-fp-goto="' + i + '" data-fp-row="' + fpRowKey(m) + '">' + (i + 1) + "F</button>";
  }).join("・");
}
/* where it comes from or goes: a phone leaves it to the lines
   and frames in the plan, unless it is on another floor */
function fpFlowPlace(text) {
  return text ? '<span class="fp-end' + (text.indexOf("<button") === -1 ? " seen" : "") + '"> ・ ' + text + "</span>" : "";
}
function fpFlowHtml(flow) {
  /* an item that other rows use and that is wanted for itself too */
  function spareHtml(id) {
    var n = flow.make.reduce(function (sum, m) { return sum + ((m.o || {})[id] || 0) - ((m.i || {})[id] || 0); }, 0);
    return n > 0.005 ? " ・ 完成品は全部で <strong>" + fmt(n) + "</strong> " + unit(id) : "";
  }
  function lines(ids, ends, word, none) {
    return Object.keys(ids).map(function (id) {
      var rate = ids[id] * flow.share, fluid = !!ITEMS[id].fluid;
      return "<li><b>" + word + "</b>" + iconImg(id, "") + "<span>" + esc(ITEMS[id].ja) + " <span class=\"fp-rate\"><strong>" + fmt(rate) + "</strong> " + unit(id) + "</span>"
        + "<small>" + beltToLay(rate, fluid, state.useTierAlt ? 9 : state.tier) + fpFlowPlace(!ends[id].length ? none
          /* 「銅板は銅板から」 says nothing */
          : ends[id].map(function (m) {
            return [ends[id].length === 1 && m.p === id ? "" : esc(fpMadeName(m)), fpElsewhere(m)].filter(Boolean).join(" ");
          }).filter(Boolean).join("、").replace(/[^]$/, word === "入" ? "$&から" : "$&へ"))
        + (word === "出" && ends[id].length && !fpByHand() ? spareHtml(id) : "") + "</small></span>" + (word === "入" && fpByHand() ? fpShortOf(id, flow.make) : "") + "</li>";
    }).join("");
  }
  return "<ul class=\"in\">"
    + lines(flow.made.i, flow.from, "入", fpByHand() ? "" : "採掘・抽出から") + '</ul><ul class="out">'
    + lines(flow.made.o, flow.to, "出", "完成品・余り") + "</ul>" + fpShortAllHtml(flow);
}
/* what is selected, with a box to tick once it stands in the
   game: ticked machines step back and leave the parts list */
function fpFlowHead(flow) {
  var on = fpSelList.map(function (i) { return fpItems()[i]; }).filter(function (it) { return it.t !== "blocked"; });
  if (!on.length) return "";
  var one = on.every(function (it) { return it.t === on[0].t; });
  return '<div class="fp-flow-head"><p>' + (flow ? esc(fpMadeName(on.every(function (it) { return it.a === on[0].a; }) ? on[0] : flow.made)) + "の" : "") + (one ? fpMach(on[0].t).ja + " " : "機械") + '<span class="fp-nb">' + on.length + "台"
    + (flow && flow.made.c ? " ・ " + fmt(flow.made.c * 100) + "%" : "")
    + (one && fpGenMw(on[0].t) ? " ・ " + fmtMw(fpGenMw(on[0].t) * on.length) + " MW" : "")
    + (one && on[0].t === "alien_power_augmenter" ? " ・ " + fmtMw(augmenterPlan({ plain: on.length }).mw) + " MWと、発電量の合計を" + fmt((augmenterPlan({ plain: on.length }).boost - 1) * 100) + "%追加" : "") + '</span></p><label class="fp-built"><input type="checkbox" id="fp-built"'
    + (on.every(function (it) { return it.b; }) ? " checked" : "") + ">建てた</label></div>";
}
/* what the selected generators burn at 100%: water, and one of
   the fuels the current tier can make */
function fpBurnHtml() {
  var on = fpSelList.map(function (i) { return fpItems()[i]; });
  if (!on.length || !fpGenMw(on[0].t) || on.some(function (it) { return it.t !== on[0].t; })) return "";
  var key = Object.keys(GEN_FLOOR).find(function (k) { return GEN_FLOOR[k] === on[0].t; }), g = GENERATORS[key];
  var tier = state.useTierAlt ? 9 : state.tier;
  var fuels = POWER_FUELS.filter(function (f) { return f.gen === key; });
  var now = fuels.filter(function (f) { return f.tier <= tier; });
  function line(word, id, rate) {
    return "<li>" + word + iconImg(id, "") + "<span>" + esc(ITEMS[id].ja) + ' <span class="fp-rate"><strong>' + fmt(rate) + "</strong> " + unit(id) + "</span></span></li>";
  }
  return '<ul class="in">' + (g.water ? line("<b>入</b>", "water", g.water * on.length) : "")
    + (now.length ? now : fuels.slice(0, 1)).map(function (f, i) {
      return line(i ? '<i class="fp-or">又は</i>' : "<b>入</b>", f.id, fuelRateFor(f, g.mw * on.length));
    }).join("") + "</ul>";
}
/* the rows a selection belongs with stand out in the
   colours of their ports */
function fpFlowMarks(flow) {
  var marks = {};
  if (flow) [["to", " flow-to"], ["from", " flow-from"]].forEach(function (side) {
    Object.keys(flow[side[0]]).forEach(function (id) {
      flow[side[0]][id].forEach(function (m) { marks[fpRowKey(m)] = side[1]; });
    });
  });
  return marks;
}
/* ... and a line runs from the outputs of one run to the inputs
   of the next: every run is tied to its nearest counterpart */
function fpFlowLines(flow) {
  if (!flow) return "";
  var f = balState.floor, items = fpItems(), runs = fpRuns(items);
  function port(run, side) {
    var it = run.it, m = fpMach(it.t, it), a = it.r * Math.PI / 4, out = side === "o";
    /* the front is the bottom edge at rotation 0, and gives out
       unless its ports say otherwise */
    var dir = (fpFrontClass(m) === "front-in") === out ? -1 : 1;
    var dx = -Math.sin(a) * dir, dy = Math.cos(a) * dir;
    return { x: (run.l + run.r) / 2 + dx * 4 * m.d, y: (run.t + run.b) / 2 + dy * 4 * m.d, dx: dx, dy: dy };
  }
  function near(a, list) {
    return list.reduce(function (best, b) {
      var d = Math.hypot(a.x - b.x, a.y - b.y);
      return !best || d < best.d ? { d: d, b: b } : best;
    }, null).b;
  }
  function path(a, b, cls) {
    var pull = Math.min(24, Math.max(5, Math.hypot(a.x - b.x, a.y - b.y) / 2));
    return '<path class="' + cls + '" d="M' + [a.x, a.y].map(fpR2).join(" ") + "C"
      + [a.x + a.dx * pull, a.y + a.dy * pull, b.x + b.dx * pull, b.y + b.dy * pull, b.x, b.y].map(fpR2).join(" ") + '"/>';
  }
  var mine = runs.filter(function (run) { return run.on.some(fpSelHas); }), out = {};
  [["from", "o", "i"], ["to", "i", "o"]].forEach(function (side) {
    var own = mine.map(function (run) { return port(run, side[2]); });
    Object.keys(flow[side[0]]).forEach(function (id) {
      flow[side[0]][id].forEach(function (m) {
        var theirs = runs.filter(function (run) { return fpInRow(run.it, m); })
          .map(function (run) { return port(run, side[1]); });
        if (!theirs.length) return;
        function tie(a, b) { out[side[0] === "from" ? path(b, a, "from") : path(a, b, "to")] = true; }
        own.forEach(function (a) { tie(a, near(a, theirs)); });
        theirs.forEach(function (b) { tie(near(b, own), b); });
      });
    });
  });
  return '<svg class="fp-lines" aria-hidden="true" viewBox="0 0 ' + 8 * f.cols + " " + 8 * f.rows + '" preserveAspectRatio="none">'
    + Object.keys(out).join("") + "</svg>";
}
function fpR2(v) { return Math.round(v * 100) / 100; }
/* done placing: what was just placed by hand is selected, so
   the choice of what it makes is right there */
function fpEndPlacing() {
  var items = fpItems(), now = fpPlacedNow;
  fpPick = null; fpPasteGroup = null; fpNotice = "";
  fpClearSel();
  if (fpByHand()) fpSelList = now.map(function (it) { return items.indexOf(it); }).filter(function (i) { return i !== -1; });
  renderFloor();
  fpClearOfFlow();
}
/* a phone's plan is too small to share: what the selection makes
   stands below it, or beside it when the phone is on its side */
function fpDocks() {
  return window.matchMedia("(max-width: 560px), (max-width: 1023px) and (max-height: 500px)").matches;
}
function fpDockFlow() {
  var el = document.getElementById("fp-flow"), wrap = document.getElementById("fp-grid-wrap"), dock = fpDocks();
  if (!el) return;
  var card = wrap.parentNode, home = dock ? card : wrap;
  if (el.parentNode !== home) home.insertBefore(el, dock ? wrap.nextSibling : document.getElementById("fp-start"));
  el.classList.toggle("docked", dock);
  /* the floor buttons stay on the plan's own corner */
  card.style.setProperty("--fp-dock", (dock ? el.offsetHeight : 0) + "px");
}
/* what the selection makes, in the corner that hides the least
   of what it speaks of: once the view has its size */
function fpPlaceFlow() {
  var el = document.getElementById("fp-flow");
  if (!el || el.hidden) { if (fpViewCtrl) fpViewCtrl.shift(0); return; }
  if (el.matches(".docked")) return;
  var boxes = Array.prototype.map.call(document.querySelectorAll("#fp-grid .fp-mach"), function (m) {
    return { at: m.getBoundingClientRect(), w: m.matches(".sel") ? 100 : m.matches(".flow-from, .flow-to") ? 4 : 1 };
  }), best = Infinity, corner = "";
  /* never under the settings window, which floats on a PC */
  if (!floorWindowFolded()) boxes.push({ at: document.getElementById("floor-window").getBoundingClientRect(), w: 1e6 });
  ["", "left", "up", "up left"].forEach(function (c) {
    el.className = "fp-flow " + c;
    var b = el.getBoundingClientRect(), hides = boxes.reduce(function (n, m) {
      /* by how much of the machine is covered */
      var w = Math.min(m.at.right, b.right) - Math.max(m.at.left, b.left), h = Math.min(m.at.bottom, b.bottom) - Math.max(m.at.top, b.top);
      return w > 0 && h > 0 ? n + m.w * w * h / (m.at.width * m.at.height) : n;
    }, 0);
    if (hides < best) { best = hides; corner = c; }
  });
  el.className = "fp-flow " + corner;
}
/* how far what lies over the plan, on a small screen, reaches in
   from the edge it stands at: the rows under it can be dragged
   clear. That is the description of the selection, or on a phone
   the floor buttons */
function fpFlowOver() {
  var el = document.getElementById("fp-flow"), over = { top: 0, bottom: 0 };
  if (!fpNarrow() || !el) return over;
  var v = document.getElementById("fp-grid-wrap").getBoundingClientRect();
  if (fpDocks()) {
    over.bottom = Math.max(0, v.bottom - document.getElementById("fp-floors").getBoundingClientRect().top);
    return over;
  }
  if (el.hidden) return over;
  var b = el.getBoundingClientRect();
  if (el.matches(".up")) over.top = Math.max(0, b.bottom - v.top);
  else over.bottom = Math.max(0, v.bottom - b.top);
  return over;
}
/* a tapped row and the rows it belongs with come out from under
   that description, where they fit beside it */
function fpClearOfFlow() {
  if (!fpViewCtrl) return;
  if (fpDocks()) { fpClearOfButtons(); fpScrollToFlow(); return; }
  var over = fpFlowOver();
  if (!(over.top || over.bottom)) return;
  var v = document.getElementById("fp-grid-wrap").getBoundingClientRect(), top = Infinity, bottom = -Infinity;
  document.querySelectorAll("#fp-grid .sel, #fp-grid .flow-from, #fp-grid .flow-to").forEach(function (m) {
    var b = m.getBoundingClientRect();
    top = Math.min(top, b.top); bottom = Math.max(bottom, b.bottom);
  });
  /* with room for the names over the first row */
  var from = v.top + over.top + 20, to = v.bottom - over.bottom - 6;
  if (bottom - top > to - from) return;
  if (over.bottom && bottom > to) fpViewCtrl.shift(to - bottom);
  else if (over.top && top < from) fpViewCtrl.shift(from - top);
}
/* the same for the floor buttons: with the rows it belongs with
   if the plan has the height, else the tapped row alone */
function fpClearOfButtons() {
  var v = document.getElementById("fp-grid-wrap").getBoundingClientRect();
  var b = document.querySelector(".fp-float").getBoundingClientRect();
  var all = "#fp-grid .sel, #fp-grid .flow-from, #fp-grid .flow-to";
  /* with room for the names over the first row, or without */
  [[all, 20], [all, 0], ["#fp-grid .sel", 20]].some(function (way) {
    var top = Infinity, up = 0;
    document.querySelectorAll(way[0]).forEach(function (m) {
      var at = m.getBoundingClientRect();
      top = Math.min(top, at.top);
      if (at.right > b.left && at.left < b.right && at.top < v.bottom) up = Math.max(up, at.bottom + way[1] / 4 - b.top);
    });
    if (up && top - way[1] - up < v.top) return false;
    if (up) fpViewCtrl.shift(-up);
    return true;
  });
}
/* the page follows when the description lands below the screen,
   as long as the tapped row stays in sight */
function fpScrollToFlow() {
  var el = document.getElementById("fp-flow"), sel = document.querySelector("#fp-grid .sel");
  if (el.hidden || !sel) return;
  var by = Math.min(el.getBoundingClientRect().bottom + 8 - window.innerHeight,
    sel.getBoundingClientRect().top - 24 - document.querySelector(".tabbar").getBoundingClientRect().bottom);
  if (by > 0) window.scrollBy({ top: by,
    behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}
function renderFloor() {
  var grid = document.getElementById("fp-grid");
  if (!grid) return;
  if (fpDropDrag) fpDropDrag(); /* it holds elements and positions from before */
  /* a chip chosen by keyboard is rebuilt below: keep the focus on it */
  var focused = document.activeElement, focusSel = "";
  if (focused && focused.matches("[data-fp-pick], [data-fp-floor]") && focused.matches(":focus-visible"))
    focusSel = focused.dataset.fpPick ? '[data-fp-pick="' + focused.dataset.fpPick + '"]'
      : '[data-fp-floor="' + focused.dataset.fpFloor + '"]';
  if (!fpPick) fpPlacedNow = [];
  fpSyncStale();
  fpGhostCell = null; /* the rebuild below wipes the ghost DOM */
  var ctxEl = document.getElementById("fp-ctx");
  if (ctxEl) ctxEl.hidden = true;
  fpSanitize();
  var f = balState.floor;
  var colsEl = document.getElementById("fp-cols");
  var rowsEl = document.getElementById("fp-rows");
  if (colsEl) colsEl.value = String(f.cols);
  if (rowsEl) rowsEl.value = String(f.rows);
  var fcEl = document.getElementById("fp-floorcount");
  if (fcEl) fcEl.value = String(f.floors.length);
  var floorsEl = document.getElementById("fp-floors");
  if (floorsEl) {
    floorsEl.innerHTML = f.floors.map(function (fl, i) {
      return '<button class="alt-filter" type="button" data-fp-floor="' + i
        + '" aria-pressed="' + (i === f.cur ? "true" : "false") + '">'
        + (i + 1) + "F</button>";
    }).join("") + (f.floors.length < FP_MAX_FLOORS
      ? '<button class="alt-filter fp-add-floor" type="button" title="階を1つ増やす">＋階</button>' : "");
    var here = floorsEl.children[f.cur];
    floorsEl.scrollLeft = here.offsetLeft - (floorsEl.clientWidth - here.offsetWidth) / 2;
    var add = floorsEl.querySelector(".fp-add-floor");
    if (add) add.addEventListener("click", function () {
      historyCommitPending();
      f.floors.push({ items: [] });
      f.cur = f.floors.length - 1;
      fpClearSel(); fpPasteGroup = null; fpNotice = "";
      saveState(); renderFloor();
    });
    floorsEl.querySelectorAll("[data-fp-floor]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        balState.floor.cur = Number(btn.getAttribute("data-fp-floor"));
        fpClearSel(); fpPasteGroup = null;
        saveState(); renderFloor();
      });
    });
  }
  var placed = fpPlacedCounts(), lacking = fpLeft();
  var hasNeed = Object.keys(f.need).length > 0;
  var needClear = document.getElementById("fp-need-clear");
  if (needClear) needClear.hidden = !hasNeed;
  var left = lacking.reduce(function (n, m) { return n + m.n; }, 0);
  var auto = document.getElementById("fp-auto");
  if (auto) {
    /* before the first machine: the whole calculated factory,
       around the no-place areas drawn so far. An untouched plan
       offers it over the grid */
    var none = !hasNeed && fpNoMachines() && (fpStarted || f.floors.some(function (fl) { return fl.items.length; }));
    auto.hidden = !left && !none;
    auto.textContent = none ? "計算した工場を並べる" : "残り" + left + "台を自動で並べる";
  }
  var over = fpSurplus(), again = document.getElementById("fp-again");
  if (again) again.hidden = !over;
  fpSyncPickItem();
  /* palette */
  var pal = document.getElementById("fp-palette");
  if (pal) {
    var isNeeded = function (m) { return Object.prototype.hasOwnProperty.call(f.need, m.id); };
    /* what the imported count asks for comes first */
    pal.innerHTML = FP_MACHINES.filter(isNeeded).concat(FP_MACHINES.filter(function (m) {
      return !isNeeded(m);
    })).map(function (m) {
      var remain = hasNeed && Object.prototype.hasOwnProperty.call(f.need, m.id) ? fpRemaining(m.id, lacking) : null;
      return '<button class="alt-filter' + (remain === 0 ? " done" : "")
        + '" type="button" data-fp-pick="' + m.id
        + '" aria-pressed="' + (fpPick === m.id ? "true" : "false") + '">'
        + '<span class="fp-dot" style="background:' + m.c + '">'
        + m.g + "</span>"
        + '<span class="fp-pal-name">' + m.ja + '</span><span class="fp-pal-sub"><span class="fp-dim">' + m.mw + "×" + m.md + "m</span>"
        + (remain !== null
          ? '<span class="fp-remain">' + (placed[m.id] > f.need[m.id] ? (placed[m.id] - f.need[m.id]) + "台多い"
            : "残り" + remain) + "</span>" : "")
        + "</span></button>";
    }).join("");
    pal.querySelectorAll("[data-fp-pick]").forEach(function (btn) {
      btn.addEventListener("click", function (ev) {
        var id = btn.getAttribute("data-fp-pick");
        /* chosen by key: there is no pointer to place it with */
        if (!ev.detail) { fpPutFree(id); return; }
        fpArm(fpPick === id ? null : id);
        fpClearSel(); fpPasteGroup = null; fpNotice = "";
        if (fpPick) fpFoldWindowForPick();
        renderFloor();
      });
    });
  }
  if (focusSel && document.querySelector(focusSel)) document.querySelector(focusSel).focus({ preventScroll: true });
  /* grid + machines (the viewport controller owns the
     canvas width and transform; see initFloor) */
  grid.style.aspectRatio = f.cols + " / " + f.rows;
  /* two background layers: the 80m (10 foundations)
     tile on top of the 8m foundation tile */
  grid.style.backgroundSize =
    "calc(1000% / " + f.cols + ") calc(1000% / " + f.rows + "), "
    + "calc(100% / " + f.cols + ") calc(100% / " + f.rows + ")";
  var under = f.cur > 0 ? f.floors[f.cur - 1].items : [];
  var same = document.getElementById("fp-same");
  if (same) same.hidden = !under.length || fpItems().length > 0 || !!fpPick || !!fpPasteGroup;
  var flow = fpFlow(), marks = fpFlowMarks(flow), flowEl = document.getElementById("fp-flow");
  if (flowEl) {
    var panel = fpMakePickHtml() + fpFlowHead(flow) + (flow ? fpFlowHtml(flow) : fpBurnHtml());
    flowEl.hidden = !panel;
    flowEl.innerHTML = panel;
    fpDockFlow();
  }
  grid.innerHTML = under.map(function (it) {
    var m = fpMach(it.t, it);
    return '<div class="fp-under" aria-hidden="true" style="--fp-c:' + m.c + ";"
      + fpBoxStyle(m, it.x, it.y, it.r) + '"></div>';
  }).join("") + fpItems().map(function (it, i) {
    var m = fpMach(it.t, it), icon = it.p ? fpItemIcon(it.p) : "";
    return '<div class="fp-mach' + (it.t === "blocked" ? " blocked" : "")
      + (it.b ? " built" : "")
      + (fpSelHas(i) ? " sel" : marks[fpKey(it)] || marks[it.t + "/" + it.p + "/*"] || "")
      + " " + fpFrontClass(m)
      + '" data-fp-i="' + i + '" data-r="' + it.r
      + '" data-cx="' + it.x + '" data-cy="' + it.y + '" role="button"'
      + ' aria-label="' + esc(fpNameOf(it)) + '" title="' + esc(fpNameOf(it)) + '" style="--fp-c:'
      + m.c + ";"
      + fpBoxStyle(m, it.x, it.y, it.r) + '">'
      + fpPortMarks(m) + (it.b ? '<span class="fp-tick" aria-label="建てた">✓</span>' : "")
      + '<span class="fp-name" style="transform:rotate('
      + (-it.r * 45) + 'deg)">' + icon + m.ja + "</span>"
      + '<span class="fp-glyph" style="transform:rotate('
      + (-it.r * 45) + 'deg)">' + (icon || m.g) + "</span></div>";
  }).join("") + fpCaptions(fpItems()) + fpFlowLines(flow);
  fpFitAll();
  fpReadCaptions();
  /* selection label + action buttons */
  var lab = document.getElementById("fp-sel-lab");
  if (lab) {
    var one = fpSelOne();
    lab.textContent = fpNotice
      || (fpSelList.length > 1
        ? fpSelText() + "を選択中"
        : (one >= 0 && fpItems()[one]
        /* a phone's line is short, and the panel names the machine */
        ? (fpNarrow() ? "空きをタップすると、そこへ移動（正面：" : fpNameOf(fpItems()[one]) + "を選択中（正面：")
          + fpFrontDir(fpItems()[one].r) + "）"
        : (fpPasteGroup ? fpPasteGroup.length + "台を置く位置を" + (fpNarrow() ? "タップ" : "クリック")
        : fpPick === "blocked" ? "機械を置けない範囲を、" + (fpNarrow() ? "なぞって囲む" : "ドラッグで囲む。クリックなら" + fpBlockW + "×" + fpBlockH + "m")
        : (fpPick ? (fpNarrow() ? "タップした所に" + fpNameOf(fpNext(fpPick)) + "を置く（正面：" + fpFrontDir(fpRot) + "）"
          : fpNameOf(fpNext(fpPick)) + "を置く位置をクリック（正面：" + fpFrontDir(fpRot) + "）。ドラッグで何台も並べられます")
        : fpNarrow() ? (fpItems().length ? "機械か上の名前をなぞると移動／空き：図を移動"
          : floorWindowFolded() ? "「機械・設定を開く」で機械を選び、図をタップ" : "機械を選び、図をタップして置きます")
        : fpItems().length ? fpIdleHint()
        : "左の一覧から機械を選んで図をクリックするか、図へドラッグして置きます"))));
    lab.title = lab.textContent;
  }
  var del = document.getElementById("fp-delete");
  if (del) del.disabled = !fpSelList.length;
  var dup = document.getElementById("fp-dup"), done = document.getElementById("fp-done");
  var armed = !!(fpPick || fpPasteGroup);
  if (dup) dup.disabled = !fpSelList.length;
  if (del && dup && done) { del.hidden = dup.hidden = armed; done.hidden = !armed; }
  ["fp-rotate-left", "fp-rotate-right"].forEach(function (id) {
    var btn = document.getElementById(id);
    if (btn) btn.disabled = !armed && !fpSelList.length;
  });
  var multiBtn = document.getElementById("fp-multi");
  if (multiBtn) multiBtn.setAttribute("aria-pressed",
    fpMultiMode ? "true" : "false");
  /* in multi mode an empty drag is a rubber band, not a
     page scroll, even at the fitted scale */
  grid.style.touchAction = fpMultiMode ? "none" : "";
  grid.classList.toggle("armed", armed);
  var blockBtn = document.getElementById("fp-block-pick");
  if (blockBtn) blockBtn.setAttribute("aria-pressed",
    fpPick === "blocked" ? "true" : "false");
  var clr = document.getElementById("fp-clear");
  if (clr) clr.disabled = !fpItems().length;
  /* stats */
  var st = document.getElementById("fp-stats");
  if (st) {
    var counts = placed;
    var total = 0;
    Object.keys(counts).forEach(function (k) {
      if (k !== "blocked") total += counts[k];
    });
    var floorMach = fpItems().filter(function (it) {
      return it.t !== "blocked";
    }).length;
    var parts = FP_MACHINES.filter(function (m) { return counts[m.id] || Object.prototype.hasOwnProperty.call(f.need, m.id); })
      .map(function (m) {
        return m.ja + " <b>" + (counts[m.id] || 0) + "</b>台"
          + (fpRemaining(m.id, lacking) > 0 && Object.prototype.hasOwnProperty.call(f.need, m.id)
            ? "（残り" + fpRemaining(m.id, lacking) + "）" : "");
      });
    st.innerHTML = "土台 <b>" + f.cols + "×" + f.rows + " = "
      + (f.cols * f.rows) + "</b>枚"
      + (f.floors.length > 1 ? " × <b>" + f.floors.length + "</b>階" : "")
      + " ・ 機械 <b>" + total + "</b>台" + (f.floors.length > 1 ? "（この階 " + floorMach + "台）" : "")
      + (left ? " ・ 残り <b>" + left + "</b>台" : "")
      + (over ? " ・ 計画より <b>" + over + "</b>台多い" : "")
      + (parts.length ? "<br>" + parts.join(" ・ ") : "");
  }
  fpSyncCost();
  fpSyncView();
  fpPlaceFlow();
  fpSyncStart();
  fpSyncSaveName();
}
/* no factory yet: only what makes nothing, such as the space
   elevator, stores or generators */
function fpNoMachines() {
  return !balState.floor.floors.some(function (fl) {
    return fl.items.some(function (it) { return !!it.p || it.t !== "blocked" && fpCanMake(it.t).length > 0; });
  });
}
/* the two ways to begin, in the middle of a plan with nothing
   on it yet, until one is taken */
var fpStarted = false;
function fpSyncStart() {
  var box = document.getElementById("fp-start"), grid = document.getElementById("fp-grid");
  if (!box) return;
  box.hidden = fpStarted || !!fpPick || !!fpPasteGroup || Object.keys(balState.floor.need).length > 0
    || balState.floor.floors.some(function (fl) { return fl.items.length > 0; });
  if (box.hidden) return;
  var g = grid.getBoundingClientRect(), card = box.parentNode.getBoundingClientRect();
  box.style.left = (g.left + g.width / 2 - card.left) + "px";
  box.style.top = (g.top + g.height / 2 - card.top) + "px";
}
/* keep the viewport fitted to the current rectangle: a size
   change refits the whole grid, a width change (rotation,
   resize) remeasures around the reader's zoom, and the
   first show initialises a controller that waited hidden */
function fpSyncView() {
  var wrap = document.getElementById("fp-grid-wrap");
  if (!wrap || !fpViewCtrl) return;
  var f = balState.floor, key = f.cols + "x" + f.rows;
  if (!wrap.clientWidth) { fpViewKey = key; return; }
  if (!fpViewCtrl.ready()) {
    fpViewCtrl.init();
    fpViewKey = key; fpViewW = wrap.clientWidth;
  } else if (key !== fpViewKey) {
    fpViewKey = key; fpViewW = wrap.clientWidth;
    fpViewCtrl.refit();
  } else if (wrap.clientWidth !== fpViewW) {
    fpViewW = wrap.clientWidth;
    fpViewCtrl.remeasure();
  }
}
/* a zoomed view goes to where the selection was put, if that is
   out of it */
function fpShowSel(items) {
  items = items || fpSelList.map(function (i) { return fpItems()[i]; });
  if (!fpViewCtrl || !items.length) return;
  var f = balState.floor, box = [Infinity, Infinity, -Infinity, -Infinity];
  items.forEach(function (it) {
    var d = fpDims(it.t, it.r, it);
    box = [Math.min(box[0], it.x / 8 - d.w / 2), Math.min(box[1], it.y / 8 - d.d / 2),
      Math.max(box[2], it.x / 8 + d.w / 2), Math.max(box[3], it.y / 8 + d.d / 2)];
  });
  fpViewCtrl.reveal(box[0] / f.cols, box[1] / f.rows, box[2] / f.cols, box[3] / f.rows);
  fpPlaceFlow();
}
/* the window folded, moved or resized: the grid takes the
   room that is left, and names are measured again */
function fpCoverChanged() {
  if (!fpViewCtrl) return;
  fpDockFlow();
  fpViewCtrl.coverChanged();
  fpPlaceFlow();
  if (fpDocks()) fpClearOfButtons();
  fpFitAll();
  fpSyncStart();
}
function fpCellAt(ev) {
  var grid = document.getElementById("fp-grid");
  var rect = grid.getBoundingClientRect();
  var f = balState.floor;
  return {
    x: (ev.clientX - rect.left) / rect.width * f.cols,
    y: (ev.clientY - rect.top) / rect.height * f.rows,
    rect: rect
  };
}
function initFloor() {
  var grid = document.getElementById("fp-grid");
  if (!grid) return;
  var colsEl = document.getElementById("fp-cols");
  var rowsEl = document.getElementById("fp-rows");
  var s = "", i;
  for (i = 2; i <= 30; i++) s += '<option value="' + i + '">' + i + " マス</option>";
  if (colsEl) colsEl.innerHTML = s;
  if (rowsEl) rowsEl.innerHTML = s;
  function sizeChanged() {
    var before = 0;
    historyCommitPending();
    if (fpUntouched()) {
      fpRearrange({ cols: Number(colsEl.value), rows: Number(rowsEl.value) });
      return;
    }
    balState.floor.floors.forEach(function (fl) { before += fl.items.length; });
    balState.floor.cols = Number(colsEl.value);
    balState.floor.rows = Number(rowsEl.value);
    fpClearSel(); fpPasteGroup = null;
    fpSanitize(); /* machines pushed off the grid drop out */
    var after = 0;
    balState.floor.floors.forEach(function (fl) { after += fl.items.length; });
    fpNotice = after < before
      ? "はみ出した機械" + (before - after) + "台を消しました（「戻す」で戻せます）"
      : "";
    saveState();
    renderFloor();
  }
  if (colsEl) colsEl.addEventListener("change", sizeChanged);
  if (rowsEl) rowsEl.addEventListener("change", sizeChanged);
  var fcEl = document.getElementById("fp-floorcount");
  if (fcEl) {
    var fs = "";
    for (i = 1; i <= 10; i++) fs += '<option value="' + i + '">' + i + " 階</option>";
    fcEl.innerHTML = fs;
    fcEl.addEventListener("change", function () {
      var n = Number(fcEl.value), f = balState.floor;
      var dropped = 0, i2;
      historyCommitPending();
      for (i2 = n; i2 < f.floors.length; i2++) dropped += f.floors[i2].items.length;
      /* a plan nobody has touched is spread over that many
         floors, each as small as it can be; 「＋階」 adds an
         empty one */
      if ((dropped || n > f.floors.length) && fpUntouched()) {
        fpRearrange(null, n);
        return;
      }
      fpNotice = dropped
        ? "減らした階の機械" + dropped + "台を消しました（「戻す」で戻せます）" : "";
      while (f.floors.length < n) f.floors.push({ items: [] });
      f.floors.length = n;
      if (f.cur >= n) f.cur = n - 1;
      fpClearSel(); fpPasteGroup = null;
      saveState(); renderFloor();
    });
  }
  /* the grid viewport, in the layout plan's manner: fitted
     whole at first (the canvas's natural width is the
     viewport width, so fit is scale 1), − / ＋ stepping
     1.3x to at most 3x, ctrl+wheel zooming around the
     cursor, pinch around its centre, drag to pan. A press
     on a placed machine is that machine's drag, not a pan;
     a second finger turns it into a pinch and cancels the
     machine drag. Nothing is persisted */
  function viewRoom() {
    var win = document.getElementById("floor-window"), wrap = document.getElementById("fp-grid-wrap");
    var room = { left: 0, right: 0, top: 0 };
    if (fpNarrow() || floorWindowFolded()) return room;
    /* the grid keeps to the wider side of the window */
    var w = win.getBoundingClientRect(), v = wrap.getBoundingClientRect();
    if (w.left - v.left < v.right - w.right) room.left = Math.max(0, Math.round(w.right - v.left)) + 8;
    else room.right = Math.max(0, Math.round(v.right - w.left)) + 8;
    return room;
  }
  function viewHeight() {
    return fpNarrow() ? document.getElementById("fp-grid-wrap").clientHeight : Math.max(340, window.innerHeight - 339);
  }
  var fpDragRef = { cancel: null };
  /* the hand tool: with a mouse or pen the grid pans only
     while space is held (grab anywhere, machines included);
     without space an empty drag is a range selection and a
     machine drag moves the machine. Touch keeps its
     one-finger pan and pinch — a phone has no space key */
  var fpSpaceDown = false;
  function fpSpacePan(e) {
    return e.pointerType === "touch" || fpSpaceDown || e.button === 1;
  }
  /* the middle button pans too, without the browser's own
     scrolling from it */
  document.getElementById("fp-grid-wrap").addEventListener("mousedown", function (ev) {
    if (ev.button === 1) ev.preventDefault();
  });
  document.addEventListener("keydown", function (ev) {
    if ((ev.key !== " " && ev.code !== "Space") || openModal()) return;
    if (currentTab !== "tools" || balState.tool !== "floor") return;
    var t = ev.target;
    /* a button just pressed (+) keeps the focus: with the pointer
       over the grid the key is for the grid, not that button */
    if (t && t.tagName === "BUTTON" && document.getElementById("fp-grid-wrap").matches(":hover")) t.blur();
    else if (t && (t.isContentEditable || t.tagName === "TEXTAREA"
        || t.tagName === "SELECT" || t.tagName === "BUTTON"
        || t.tagName === "INPUT")) return;
    ev.preventDefault(); /* no page scroll while panning */
    if (ev.repeat) return;
    fpSpaceDown = true;
    document.getElementById("fp-grid-wrap").classList.add("space-pan");
  });
  document.addEventListener("keyup", function (ev) {
    if (ev.key !== " " && ev.code !== "Space") return;
    fpSpaceDown = false;
    var w = document.getElementById("fp-grid-wrap");
    if (w) w.classList.remove("space-pan");
  });
  window.addEventListener("blur", function () {
    fpSpaceDown = false;
    var w = document.getElementById("fp-grid-wrap");
    if (w) w.classList.remove("space-pan");
  });
  fpViewCtrl = setupDiagramView(
    document.getElementById("fp-grid-wrap"), grid,
    document.getElementById("fp-zin"),
    document.getElementById("fp-zout"),
    document.getElementById("fp-zfit"),
    null,
    { /* scale 1 is the whole grid in the part of the view the
         window leaves free, so names keep their size there */
      natWidth: function (viewW) {
        var room = viewRoom(), f = balState.floor;
        return Math.max(120, Math.floor(Math.min(viewW - room.left - room.right,
          viewHeight() * f.cols / f.rows)));
      },
      wholeHome: true,
      /* a phone's view is taller than the grid: the room goes
         below, where what is selected gets described */
      homeTop: function () { return fpNarrow() ? 8 : Infinity; },
      /* ... and beside it on a phone on its side */
      homeLeft: function () { return fpDocks() && window.innerWidth > 560; },
      onView: fpZoomed,
      /* a phone's grid has its height from the stylesheet */
      fitHeight: function () { return fpNarrow() ? 0 : viewHeight(); },
      /* close enough to work on one foundation at 30 x 30 */
      minMaxScale: function (natW) { return 72 * balState.floor.cols / natW; },
      mapOnly: true,
      edgeRoom: function () { return fpNarrow() ? 40 : null; },
      over: fpFlowOver,
      inset: viewRoom,
      panGate: fpSpacePan,
      wheelPans: function () { return true; },
      interactive: function (e) {
        if (!e.target.closest) return false;
        /* space held: grab anywhere and pan, machines
           included — nothing here is interactive then */
        if (e.pointerType !== "touch" && (fpSpaceDown || e.button === 1)) return false;
        if (e.target.closest("[data-fp-i], [data-fp-run]")) return true;
        if (fpPick === "blocked") return !!e.target.closest("#fp-grid");
        /* an empty-grid drag without space is a rubber-band
           range selection (mouse/pen always; touch only in
           multi mode, its plain drag stays the pan) */
        return (e.pointerType !== "touch" || fpMultiMode || e.shiftKey)
          && !!e.target.closest("#fp-grid");
      },
      onPinchStart: function () { if (fpDragRef.cancel) fpDragRef.cancel(); },
      suppressClickAfterDrag: true });
  document.getElementById("fp-import").addEventListener("click", function () { fpImport(fpCalcMoved()); });
  document.getElementById("fp-block-pick").addEventListener("click", function () {
    var bw = Number(document.getElementById("fp-block-w").value);
    var bh = Number(document.getElementById("fp-block-h").value);
    fpBlockW = isFinite(bw) ? Math.min(240, Math.max(0.5, Math.round(bw * 2) / 2)) : 8;
    fpBlockH = isFinite(bh) ? Math.min(240, Math.max(0.5, Math.round(bh * 2) / 2)) : 8;
    document.getElementById("fp-block-w").value = fpBlockW;
    document.getElementById("fp-block-h").value = fpBlockH;
    fpArm(fpPick === "blocked" ? null : "blocked");
    fpClearSel(); fpPasteGroup = null; fpNotice = "";
    if (fpPick) fpFoldWindowForPick();
    renderFloor();
  });
  document.getElementById("fp-need-clear").addEventListener("click", function () {
    balState.floor.need = {};
    saveState(); renderFloor();
  });
  /* rotate in 45-degree steps, either direction; the
     centre point never moves — a turn that would push the
     machine off the grid or into a neighbour at the same
     centre is refused, not shifted to fit */
  var turnedFrom = null;
  function fpRotate(dir) {
    if (drag && drag.moved) {
      /* ghost state: the drag's landing ghost (and its
         preview) turns, not the placed machines — their
         orientation only changes when the drop lands, and
         a refused or cancelled drag keeps the old one */
      /* the whole ghost turns around the selection's one
         centre; the grab offset follows the grabbed
         machine's new centre so the next pointer move does
         not snap it back to the cursor */
      var cur = drag.entries.map(function (e) {
        if (e.r0 === undefined) e.r0 = e.r;
        return { t: e.t, w: e.w, h: e.h, r: e.r0,
          x: e.ox + drag.delta.x, y: e.oy + drag.delta.y };
      });
      drag.turns = ((drag.turns || 0) + dir) % 8;
      var turned = fpGroupRotateProposed(cur, drag.turns);
      drag.entries.forEach(function (e, k) {
        e.r = turned[k].r;
        e.gx = turned[k].x - e.ox - drag.delta.x;
        e.gy = turned[k].y - e.oy - drag.delta.y;
      });
      var gcell = fpCellAt({ clientX: drag.lastX, clientY: drag.lastY });
      var grabbed2 = drag.entries.filter(function (e) {
        return e.idx === drag.idx;
      })[0];
      drag.grabX = 8 * gcell.x
        - (grabbed2.ox + (grabbed2.gx || 0) + drag.delta.x);
      drag.grabY = 8 * gcell.y
        - (grabbed2.oy + (grabbed2.gy || 0) + drag.delta.y);
      updateDrag(drag.lastX, drag.lastY, drag.copy, drag.shift);
    } else if (fpPasteGroup) {
      /* ghost state: the whole paste ghost turns around
         its centre — each machine and its offset alike —
         and is redrawn where it stands */
      var cell = fpGhostCell;
      var a = dir * Math.PI / 4, c = Math.cos(a), s = Math.sin(a);
      var turn = function () {
        fpPasteGroup.forEach(function (p) {
          var dx = p.dx * c - p.dy * s, dy = p.dx * s + p.dy * c;
          p.dx = dx; p.dy = dy;
          p.r = (p.r + dir + 8) % 8;
        });
      };
      turn();
      /* machines side by side can touch too closely on a diagonal:
         on to the next right angle, as for placed ones */
      if (!fpApart(fpPasteEntries())) turn();
      renderFloor();
      if (cell) fpHoverGhost(cell);
    } else if (fpPick) {
      /* ghost state: the armed placement ghost turns and
         is redrawn where it stands, even if a placed
         machine also happens to be selected */
      var cell2 = fpGhostCell;
      fpRot = (fpRot + dir + 8) % 8;
      renderFloor();
      if (cell2) fpHoverGhost(cell2);
    } else if (fpSelList.length) {
      /* the selection turns as one group around its whole
         bounding box's centre (a single machine: its own
         centre); the turn lands only if the whole set
         still fits — overlap or off-grid refuses it whole */
      var chosen = fpSelList.map(function (i) {
        var it = fpItems()[i];
        return { t: it.t, x: it.x, y: it.y, r: it.r, w: it.w, h: it.h };
      });
      /* each turn starts from where the first one did: rounding
         on a diagonal would leave the gaps of a row uneven */
      var from = turnedFrom && JSON.stringify(turnedFrom.to) === JSON.stringify(chosen)
        ? turnedFrom : { at: chosen, turns: 0 };
      var turns = (from.turns + dir) % 8;
      var proposed = fpGroupRotateProposed(from.at, turns);
      /* a diagonal needs the most room: between neighbours the
         turn goes on to the next right angle */
      if (chosen.every(function (e) { return e.r % 2 === 0; }) && !fpGroupFits(proposed, fpSelList)) {
        var further = (turns + dir) % 8;
        var quarter = fpGroupRotateProposed(from.at, further);
        if (fpGroupFits(quarter, fpSelList)) { proposed = quarter; turns = further; }
        else {
          /* no room to turn here: turn it in the nearest space
             that takes it, with a belt's room at its front and
             back if there is any */
          var moved = fpFreeSpot(quarter, false, fpSelList, 4)
            || fpFreeSpot(quarter, false, fpSelList);
          if (moved) proposed = moved;
        }
      }
      if (fpGroupFits(proposed, fpSelList)) {
        fpSelList.forEach(function (idx, k) {
          fpItems()[idx].x = proposed[k].x;
          fpItems()[idx].y = proposed[k].y;
          fpItems()[idx].r = proposed[k].r;
        });
        turnedFrom = moved ? null : { at: from.at, turns: turns, to: proposed.map(function (e) {
          return { t: e.t, x: e.x, y: e.y, r: e.r, w: e.w, h: e.h };
        }) };
        saveState(); renderFloor();
        if (moved) { fpShowSel(); fpSay("ここでは回せないので、近くの空きへ移して回しました"); }
      } else {
        proposed.forEach(function (p) { fpFlash(p.t, p.x, p.y, p.r, p); });
        fpSay("回せる空きがありません。機械か土台を動かしてください");
      }
    } else {
      fpRot = (fpRot + dir + 8) % 8;
      renderFloor();
    }
  }
  document.getElementById("fp-rotate-left").addEventListener("click", function () { fpRotate(-1); });
  document.getElementById("fp-rotate-right").addEventListener("click", function () { fpRotate(1); });
  function fpDeleteSel() {
    if (!fpSelList.length) return;
    historyCommitPending(); /* its own undo step, however quick */
    fpSelList.slice().sort(function (a, b) { return b - a; })
      .forEach(function (i) { fpItems().splice(i, 1); });
    fpClearSel();
    saveState(); renderFloor();
  }
  /* nudge the whole selection by (dx, dy) metres (arrow
     keys); all-or-nothing like every group operation */
  function fpNudge(dx, dy) {
    if (!fpSelList.length) return;
    var proposed = fpSelList.map(function (i) {
      var it = fpItems()[i];
      return { t: it.t, x: it.x + dx, y: it.y + dy, r: it.r, w: it.w, h: it.h };
    });
    if (fpGroupFits(proposed, fpSelList)) {
      fpSelList.forEach(function (idx, k) {
        fpItems()[idx].x = proposed[k].x;
        fpItems()[idx].y = proposed[k].y;
      });
      saveState(); renderFloor();
    } else {
      proposed.forEach(function (p) { fpFlash(p.t, p.x, p.y, p.r, p); });
    }
  }
  /* Ctrl+D: duplicate the selection beside itself (first
     of right / down / left / up, touching it, that
     fits); when all four sides are blocked, the nearest
     fitting offset on the 0.5m grid anywhere on the
     foundations, so a copy is refused only when no
     non-overlapping in-bounds spot exists at all. The
     copies become the selection */
  function fpDuplicateSel() {
    var f = balState.floor;
    if (!fpSelList.length) return false;
    if (!fpHasRoom(fpSelList.length)) return true;
    var was = f.cols + "×" + f.rows;
    var proposed = fpSpotOrGrow(fpSelList.map(function (i) { return fpItems()[i]; }), true);
    if (!proposed) {
      fpSelList.forEach(function (i) { var it = fpItems()[i]; fpFlash(it.t, it.x, it.y, it.r, it); });
      fpSay("空いている場所がないため複製できません");
      return true;
    }
    fpPutSelected(proposed);
    if (was !== f.cols + "×" + f.rows) fpNotice = "土台を" + f.cols + "×" + f.rows + "マスに広げて複製しました";
    saveState(); renderFloor(); fpShowSel();
    return true;
  }
  function fpPutSelected(list) {
    var base = fpItems().length;
    list.forEach(function (p) { fpItems().push(p); });
    fpSetSel(list.map(function (p, k) { return base + k; }));
    fpPick = null; fpPasteGroup = null;
  }
  /* the selection to the floor above or below, a new one if
     there is none: the same place, or the nearest free one */
  function fpMoveFloor(step) {
    var f = balState.floor, from = f.cur, to = from + step;
    if (!fpSelList.length || to < 0 || to >= FP_MAX_FLOORS) return;
    historyCommitPending();
    var src = fpSelList.map(function (i) { return fpItems()[i]; });
    var added = to === f.floors.length;
    if (added) f.floors.push({ items: [] });
    f.cur = to;
    var landed = fpItems().length + src.length <= FP_MAX_ITEMS && fpFreeSpot(src, false);
    if (!landed) {
      f.cur = from;
      if (added) f.floors.pop();
      fpSay((to + 1) + "Fに空いている場所がないため移せません");
      return;
    }
    f.floors[from].items = f.floors[from].items.filter(function (it) { return src.indexOf(it) < 0; });
    fpPutSelected(landed);
    fpNotice = src.length + "個を" + (to + 1) + "Fへ移しました";
    saveState(); renderFloor(); fpShowSel();
  }
  /* onto the free ground nearest the middle, selected, so
     that the arrow keys take it from there */
  fpPutFree = function (t) {
    var f = balState.floor;
    if (!fpHasRoom(1)) return;
    var spot = fpSpotOrGrow([Object.assign(fpNext(t), { x: 4 * f.cols, y: 4 * f.rows, r: fpRot })], false);
    if (!spot) { fpSay("空いている場所がないため置けません"); return; }
    historyCommitPending();
    fpPutSelected(spot);
    fpNotice = fpNameOf(spot[0]) + "を置きました。矢印キーで動かし、Q・Eで回します";
    saveState(); renderFloor(); fpShowSel();
  };
  /* the same on a larger foundation where this one is full: a
     strip that surely holds them on the side where it is smaller,
     cut back to what they took */
  function fpSpotOrGrow(src, beside) {
    var spot = fpFreeSpot(src, beside);
    if (spot) return spot;
    var f = balState.floor, was = { cols: f.cols, rows: f.rows };
    function edge(list, axis, side) {
      return list.reduce(function (m, it) {
        var dm = fpDims(it.t, it.r, it), half = 4 * (axis === "x" ? dm.w : dm.d);
        return side > 0 ? Math.max(m, it[axis] + half) : Math.min(m, it[axis] - half);
      }, side > 0 ? 0 : Infinity);
    }
    function more(axis) { return Math.ceil((edge(src, axis, 1) - edge(src, axis, -1)) / 8 - 1e-6) + 2; }
    var ways = [{ key: "rows", axis: "y", n: more("y"), across: f.cols },
      { key: "cols", axis: "x", n: more("x"), across: f.rows }];
    ways.sort(function (a, b) { return a.n * a.across - b.n * b.across; });
    ways.some(function (w) {
      f[w.key] = Math.min(FP_MAX_CELLS, was[w.key] + w.n);
      spot = f[w.key] > was[w.key] && fpFreeSpot(src, beside);
      f[w.key] = spot ? Math.max(was[w.key], Math.ceil(edge(spot, w.axis, 1) / 8 - 1e-6)) : was[w.key];
      return spot;
    });
    return spot || null;
  }
  /* where copies of these fit on the current floor, nearest
     first; null when nowhere */
  function fpFreeSpot(src, beside, except, aisle) {
    var f = balState.floor;
    var minX = Infinity, maxX = -Infinity;
    var minY = Infinity, maxY = -Infinity;
    src.forEach(function (it) {
      var dm = fpDims(it.t, it.r, it);
      minX = Math.min(minX, it.x - 4 * dm.w);
      maxX = Math.max(maxX, it.x + 4 * dm.w);
      minY = Math.min(minY, it.y - 4 * dm.d);
      maxY = Math.max(maxY, it.y + 4 * dm.d);
    });
    /* flush beside it, or past what stands there, so pressing
       again builds a row, also from its middle */
    var spanX = Math.ceil((maxX - minX) * 2 - 1e-6) / 2, spanY = Math.ceil((maxY - minY) * 2 - 1e-6) / 2;
    /* machines facing sideways stand beside each other one below
       the other: for them the two directions trade places */
    var side = src.every(function (it) { return it.r % 4 === 2; });
    var wide = side ? spanY : spanX, deep = side ? spanX : spanY;
    var room = side ? 8 * f.rows - maxY : 8 * f.cols - maxX;
    function off(along, away) { return side ? [away, along] : [along, away]; }
    /* several rows keep an aisle to the next copy, for the names
       and belts between them, and a gap beside it */
    var tallest = src.reduce(function (m, it) {
      var dm = fpDims(it.t, it.r, it);
      return Math.max(m, 8 * (side ? dm.w : dm.d));
    }, 0);
    if (deep > tallest + 1) {
      deep = Math.ceil((deep + 8) / 8) * 8;
      wide = Math.ceil((wide + 4) / 8) * 8;
    }
    var offs = beside ? [off(0, deep), off(-wide, 0), off(0, -deep)] : [[0, 0]];
    if (beside) for (var k = Math.max(1, Math.floor(room / wide)); k > 0; k--) offs.unshift(off(k * wide, 0));
    var rest = [];
    for (var dx = Math.ceil(-minX * 2) / 2;
         dx <= Math.floor((8 * f.cols - maxX) * 2) / 2; dx += 0.5)
      for (var dy = Math.ceil(-minY * 2) / 2;
           dy <= Math.floor((8 * f.rows - maxY) * 2) / 2; dy += 0.5) {
        if ((!dx && !dy)
            || offs.some(function (o) { return o[0] === dx && o[1] === dy; }))
          continue;
        rest.push([dx, dy]);
      }
    rest.sort(function (a, b) {
      return (a[0] * a[0] + a[1] * a[1]) - (b[0] * b[0] + b[1] * b[1])
        || a[1] - b[1] || a[0] - b[0];
    });
    offs = offs.concat(rest);
    for (var o = 0; o < offs.length; o++) {
      var proposed = src.map(function (it) {
        return { t: it.t, p: it.p, a: it.a, x: it.x + offs[o][0],
                 y: it.y + offs[o][1], r: it.r, w: it.w, h: it.h };
      });
      if ((aisle ? [0, aisle, -aisle] : [0]).every(function (by) {
        var shift = off(0, by);
        return fpGroupFits(proposed.map(function (p) {
          return Object.assign({}, p, { x: p.x + shift[0], y: p.y + shift[1] });
        }), except || []);
      })) return proposed;
    }
    return null;
  }
  document.getElementById("fp-delete").addEventListener("click", fpDeleteSel);
  document.getElementById("fp-dup").addEventListener("click", function () { historyCommitPending(); fpDuplicateSel(); });
  document.getElementById("fp-auto").addEventListener("click", function () {
    if (Object.keys(balState.floor.need).length || !fpNoMachines()) fpAutoArrange();
    else { fpPick = null; openFloorWithPlan(fpCalcMoved()); }
  });
  document.getElementById("fp-again").addEventListener("click", function () {
    fpRearrange();
    fpNotice += "（「戻す」で前の配置に戻せます）";
    renderFloor();
  });
  document.getElementById("fp-start-plan").addEventListener("click", function () { openFloorWithPlan(fpCalcMoved()); });
  document.getElementById("fp-stale-go").addEventListener("click", function () {
    fpPick = null; fpPasteGroup = null; fpClearSel();
    fpTakePlan(true);
    fpRearrange();
    fpNotice += "（「戻す」で前の配置に戻せます）";
    renderFloor();
  });
  document.getElementById("fp-stale-add").addEventListener("click", function (ev) {
    ev.stopPropagation(); /* a click beside the machines clears the line that says what was done */
    fpPick = null; fpPasteGroup = null; fpClearSel();
    historyCommitPending();
    if (fpTakePlanToo()) fpAutoArrange();
    else renderFloor();
  });
  document.getElementById("fp-stale-x").addEventListener("click", function () {
    /* shown again when the calculation changes once more */
    balState.floor.goal = fpGoalOf(currentConditions());
    saveState(); renderFloor();
  });
  document.getElementById("fp-start-hand").addEventListener("click", function (ev) {
    fpStarted = true;
    fpNotice = "";
    var folded = floorWindowFolded();
    if (folded) floorWinCtrl.setMinimized(false); /* first: the line says what to do with it open */
    renderFloor();
    if (folded) { fpSyncOpen(); fpCoverChanged(); }
    if (!ev.detail) document.querySelector("[data-fp-pick]").focus();
  });
  document.getElementById("fp-same").addEventListener("click", function () {
    var f = balState.floor;
    historyCommitPending();
    f.floors[f.cur].items = JSON.parse(JSON.stringify(f.floors[f.cur - 1].items));
    fpItems().forEach(function (it) { delete it.b; });
    fpNotice = f.cur + "Fと同じ" + fpItems().length + "個を置きました";
    saveState(); renderFloor();
  });
  document.getElementById("fp-done").addEventListener("click", fpEndPlacing);
  document.getElementById("fp-undo").addEventListener("click", function () { historyStep(true, true); });
  document.getElementById("fp-redo").addEventListener("click", function () { historyStep(false, true); });
  document.getElementById("fp-multi").addEventListener("click", function () {
    fpMultiMode = !fpMultiMode;
    fpNotice = fpMultiMode
      ? "複数選択：タップで追加・解除、空きドラッグで範囲選択" : "";
    if (fpMultiMode) fpFoldWindowForPick();
    renderFloor();
  });
  /* keyboard shortcuts for the floor plan, in the same
     manner as the buttons: Ctrl+C copies the selected
     machine, Ctrl+X cuts it (it leaves the grid, so the
     imported remaining count comes back), and Ctrl+V
     arms a paste of the same machine in the same
     orientation — placement then follows the palette
     manner exactly (ghost, tap to place, finishing
     disarms, refusal keeps the wait, and the remaining
     count drops as the pasted machine lands). Q / E
     rotate left / right (the selected machine, or the
     armed orientation, as the rotate buttons do) and
     Delete / Backspace deletes the selection. Undo /
     redo (Ctrl+Z / Ctrl+Y) already cover every floor
     edit through the tools snapshot. The keys only act
     while the floor plan is showing, and never inside a
     text field or select, where the standard editing
     keys win */
  function fpCopySel(cut) {
    if (!fpSelList.length) return false;
    var src = fpSelList.map(function (i) { return fpItems()[i]; });
    var cx = 0, cy = 0;
    src.forEach(function (it) { cx += it.x; cy += it.y; });
    cx = Math.round(cx / src.length * 2) / 2; cy = Math.round(cy / src.length * 2) / 2;
    fpClip = { items: src.map(function (it) {
      return { t: it.t, p: it.p, a: it.a, r: it.r, dx: it.x - cx, dy: it.y - cy, w: it.w, h: it.h };
    }) };
    if (cut) {
      historyCommitPending();
      fpSelList.slice().sort(function (a, b) { return b - a; })
        .forEach(function (i) { fpItems().splice(i, 1); });
      fpClearSel();
      saveState();
    }
    fpNotice = src.length + (cut ? "台を切り取りました" : "台をコピーしました") + "。Ctrl+Vで貼り付けます";
    renderFloor();
    return true;
  }
  function fpPaste() {
    if (!fpClip || !fpClip.items.length) return false;
    fpClearSel(); fpNotice = "";
    if (fpClip.items.length === 1) {
      /* a single paste keeps the palette manner exactly */
      fpArm(fpClip.items[0].t, fpClip.items[0].p, fpClip.items[0].a, true);
      fpRot = fpClip.items[0].r;
      if (fpPick === "blocked") {
        fpBlockW = fpClip.items[0].w || 8;
        fpBlockH = fpClip.items[0].h || 8;
      }
      fpPasteGroup = null;
    } else {
      fpPick = null;
      fpPasteGroup = fpClip.items.map(function (p) {
        return { t: p.t, p: p.p, a: p.a, r: p.r, dx: p.dx, dy: p.dy, w: p.w, h: p.h };
      });
    }
    renderFloor();
    return true;
  }
  document.addEventListener("keydown", function (ev) {
    if (currentTab !== "tools" || balState.tool !== "floor") return;
    if (ev.isComposing || ev.defaultPrevented || openModal()) return;
    var t = ev.target;
    if (t && (t.isContentEditable || t.tagName === "TEXTAREA"
        || t.tagName === "SELECT"
        || (t.tagName === "INPUT"
            && ["text", "search", "number", "password", "email",
                "url", "tel"].indexOf((t.type || "text").toLowerCase()) !== -1)))
      return;
    var key = (ev.key || "").toLowerCase();
    if (ev.ctrlKey || ev.metaKey) {
      if (ev.altKey) return;
      if (key === "c" && fpCopySel(false)) ev.preventDefault();
      else if (key === "x" && fpCopySel(true)) ev.preventDefault();
      else if (key === "v" && fpPaste()) ev.preventDefault();
      else if (key === "a" && fpItems().length) {
        ev.preventDefault();
        fpPick = null; fpPasteGroup = null;
        fpSetSel(fpItems().map(function (it, i) { return i; }));
        renderFloor();
      }
      else if (key === "d" && fpDuplicateSel()) ev.preventDefault();
      return;
    }
    if (key === "escape" && fpPick && !drag) {
      ev.preventDefault();
      fpEndPlacing();
      return;
    }
    if (key === "escape") {
      if (drag || fpSelList.length || fpPick || fpPasteGroup || fpMultiMode) {
        ev.preventDefault();
        fpClearSel(); fpPick = null; fpPasteGroup = null;
        fpMultiMode = false; fpNotice = "";
        renderFloor();
      }
      return;
    }
    if (key.indexOf("arrow") === 0 && fpSelList.length) {
      ev.preventDefault();
      var step = ev.shiftKey ? 2 : 0.5;
      fpNudge(key === "arrowleft" ? -step : key === "arrowright" ? step : 0,
              key === "arrowup" ? -step : key === "arrowdown" ? step : 0);
      return;
    }
    if (ev.altKey) return;
    if (key === "q" && (fpSelList.length || fpPick || fpPasteGroup
        || (drag && drag.moved))) {
      ev.preventDefault(); fpRotate(-1);
    } else if (key === "e" && (fpSelList.length || fpPick || fpPasteGroup
        || (drag && drag.moved))) {
      ev.preventDefault(); fpRotate(1);
    } else if ((key === "delete" || key === "backspace") && fpSelList.length) {
      ev.preventDefault(); fpDeleteSel();
    }
  });
  /* the placed machine's own menu: right-click on a
     computer, long-press on a phone. Opening it selects
     that machine, so the three actions land on it; it
     closes on an outside tap/click, Esc, scroll or resize,
     and is clamped inside the viewport */
  var fpCtx = document.getElementById("fp-ctx");
  function fpCtxHide() { if (fpCtx) fpCtx.hidden = true; }
  function fpCtxOpen(idx, x, y) {
    if (!fpCtx || !fpItems()[idx]) return;
    /* opening the menu on a member of a multi-selection
       keeps the set, so the actions land on all of it */
    if (!fpSelHas(idx)) fpSetSel([idx]);
    fpPick = null; fpPasteGroup = null; fpNotice = "";
    renderFloor(); /* selects it; also hides any old menu */
    fpCtx.querySelector('[data-fp-ctx="up"]').hidden = balState.floor.cur >= FP_MAX_FLOORS - 1;
    fpCtx.querySelector('[data-fp-ctx="down"]').hidden = balState.floor.cur === 0;
    fpCtx.hidden = false;
    var w = fpCtx.offsetWidth, h = fpCtx.offsetHeight;
    fpCtx.style.left = Math.max(8, Math.min(x, window.innerWidth - w - 8)) + "px";
    fpCtx.style.top = Math.max(8, Math.min(y, window.innerHeight - h - 8)) + "px";
  }
  if (fpCtx) {
    fpCtx.querySelectorAll("[data-fp-ctx]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var act = btn.getAttribute("data-fp-ctx");
        fpCtxHide();
        if (act === "left") fpRotate(-1);
        else if (act === "right") fpRotate(1);
        else if (act === "dup") fpDuplicateSel();
        else if (act === "up") fpMoveFloor(1);
        else if (act === "down") fpMoveFloor(-1);
        else if (act === "delete") fpDeleteSel();
      });
    });
    document.addEventListener("pointerdown", function (ev) {
      if (fpCtx.hidden || fpCtx.contains(ev.target)) return;
      fpCtxHide();
      /* the tap that dismisses the menu does not also
         place / move / select underneath it */
      if (ev.button === 0) {
        grid.dataset.fpSuppressClick = "1";
        setTimeout(function () { delete grid.dataset.fpSuppressClick; }, 400);
      }
    }, true);
    document.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape") fpCtxHide();
    });
    window.addEventListener("resize", fpCtxHide);
    window.addEventListener("scroll", fpCtxHide, true);
    grid.addEventListener("contextmenu", function (ev) {
      var el = ev.target.closest ? ev.target.closest("[data-fp-i], [data-fp-run]") : null;
      if (!el) return;
      ev.preventDefault();
      /* ctrl+click is add-select, not the menu (macOS
         reports it as a context menu) */
      if (ev.ctrlKey) return;
      var pressed = fpPressed(el);
      if (!pressed.every(fpSelHas)) fpSetSel(pressed);
      fpCtxOpen(pressed[0], ev.clientX, ev.clientY);
    });
  }
  document.getElementById("fp-clear").addEventListener("click", function () {
    if (!fpItems().length) return;
    historyCommitPending();
    fpNotice = "この階に置いた" + fpItems().length + "個を消しました（「戻す」で戻せます）";
    balState.floor.floors[balState.floor.cur].items = [];
    fpClearSel(); fpPasteGroup = null;
    saveState(); renderFloor();
  });
  /* drag placed machines: the whole selection when the
     grabbed machine belongs to it, else that machine alone.
     Selecting alone shows no ghost (Excel's shape manner);
     the landing ghost appears once the drag moves. Ctrl
     held during the drag duplicates instead of moving and
     Shift held locks the move to the larger of the
     horizontal / vertical travel — pressing or releasing
     either mid-drag switches, as in Excel. A press that
     does not move is a tap (click below). An empty-grid
     drag without space is a rubber-band range selection;
     panning is space+drag (touch: plain drag) */
  var drag = null;
  var band = null;
  var row = null; /* the armed machine dragged out into a row */
  /* side by side from where the press began to the pointer, up
     to the first that does not fit or the count still to place */
  function rowPlan(cell) {
    var t = fpPick, dm = fpDims(t, fpRot), at = fpLanding(t, row.cell, fpRot);
    var dx = 8 * cell.x - at.x, dy = 8 * cell.y - at.y, along = Math.abs(dx) >= Math.abs(dy);
    /* on the 0.5m grid a save keeps: a diagonal machine is no whole
       number of steps wide, and rounded later the row would overlap */
    var size = Math.ceil(16 * (along ? dm.w : dm.d) - 1e-6) / 2, way = along ? dx : dy;
    var n = Math.floor((Math.abs(way) + size / 2) / size) + 1, left = fpRemaining(t), list = [];
    n = Math.min(n, left || n, FP_MAX_ITEMS - fpItems().length);
    for (var k = 0; k < n; k++) {
      var p = { t: t, r: fpRot, x: at.x + (along ? k * size * Math.sign(way) : 0), y: at.y + (along ? 0 : k * size * Math.sign(way)) };
      if (!fpFits(t, p.x, p.y, fpRot, -1)) break;
      list.push(p);
    }
    return list;
  }
  /* the no-place area is drawn: from the press to the pointer,
     on the foundations' edges where they are near */
  function areaPlan(cell) {
    var f = balState.floor;
    function span(a, b, cells) {
      var ends = [a, b].map(function (v) {
        var m = Math.min(8 * cells, Math.max(0, 8 * v)), edge = 8 * Math.round(m / 8);
        return Math.abs(m - edge) <= 1.5 ? edge : Math.round(m);
      }).sort(function (p, q) { return p - q; });
      return { at: (ends[0] + ends[1]) / 2, size: ends[1] - ends[0] };
    }
    var x = span(row.cell.x, cell.x, f.cols), y = span(row.cell.y, cell.y, f.rows);
    return x.size && y.size ? [{ t: "blocked", r: 0, x: x.at, y: y.at, w: x.size, h: y.size }] : [];
  }
  var lp = null; /* pending / fired long-press on a machine */
  function lpCancel() {
    if (lp && lp.timer) clearTimeout(lp.timer);
    lp = null;
  }
  function dragCleanup(d) {
    grid.classList.remove("moving");
    fpGhostHide();
    d.entries.forEach(function (e) {
      e.el.classList.remove("drag");
      e.el.classList.remove("bad");
      e.el.style.transform = "";
    });
    if (d.clones) d.clones.forEach(function (c) { c.remove(); });
    d.clones = null;
  }
  /* the button is still down: its click, whenever it comes,
     must not land */
  var dropped = false;
  fpDropDrag = function () {
    row = null;
    if (!drag && !band) return;
    if (drag) dragCleanup(drag);
    if (band) band.el.remove();
    drag = null; band = null;
    dropped = true;
    grid.dataset.fpSuppressClick = "1";
  };
  ["pointerup", "pointercancel"].forEach(function (type) {
    window.addEventListener(type, function () {
      if (!dropped) return;
      dropped = false;
      setTimeout(function () { delete grid.dataset.fpSuppressClick; }, 50);
    });
  });
  fpDragRef.cancel = function () {
    lpCancel();
    if (row) fpGhostHide();
    row = null;
    if (band) { band.el.remove(); band = null; }
    if (!drag) return;
    dragCleanup(drag);
    drag = null;
    renderFloor(); /* restore preview-mutated labels */
    grid.dataset.fpSuppressClick = "1";
    setTimeout(function () { delete grid.dataset.fpSuppressClick; }, 400);
  };
  grid.addEventListener("pointerdown", function (ev) {
    /* space held with a mouse/pen: the press grabs the
       view and pans (setupDiagramView), even on a machine;
       it must not start a machine drag or a band, and the
       click after it must not select or place */
    if (ev.pointerType !== "touch" && fpSpaceDown) {
      grid.dataset.fpSuppressClick = "1";
      setTimeout(function () { delete grid.dataset.fpSuppressClick; }, 600);
      return;
    }
    var el = ev.target.closest ? ev.target.closest("[data-fp-i], [data-fp-run]") : null;
    if (!el) {
      if ((ev.pointerType !== "touch" || fpMultiMode || ev.shiftKey || fpPick === "blocked")
          && ev.button === 0
          && fpPick && !fpMultiMode) {
        row = { cell: fpCellAt(ev), sx: ev.clientX, sy: ev.clientY, id: ev.pointerId, list: null };
      } else if ((ev.pointerType !== "touch" || fpMultiMode || ev.shiftKey)
          && ev.button === 0
          && !fpPick && !fpPasteGroup) {
        var bcell = fpCellAt(ev);
        var bel = document.createElement("div");
        bel.className = "fp-band";
        grid.appendChild(bel);
        band = { add: !!(fpMultiMode || ev.shiftKey || ev.ctrlKey || ev.metaKey),
          sx: ev.clientX, sy: ev.clientY,
          x0: 8 * bcell.x, y0: 8 * bcell.y,
          x1: 8 * bcell.x, y1: 8 * bcell.y,
          el: bel, moved: false, id: ev.pointerId };
      }
      return;
    }
    if (ev.button !== 0) return; /* the right button opens the menu */
    /* a caption stands for all the machines under it */
    var pressed = fpPressed(el), idx = pressed[0];
    var it = fpItems()[idx];
    if (!it) return;
    var cell = fpCellAt(ev);
    var members = pressed.every(fpSelHas) && fpSelList.length > 1
      ? fpSelList.slice() : pressed;
    drag = { idx: idx, sx: ev.clientX, sy: ev.clientY,
      grabX: 8 * cell.x - it.x, grabY: 8 * cell.y - it.y,
      delta: { x: 0, y: 0 }, moved: false, copy: false, axis: null,
      lastX: ev.clientX, lastY: ev.clientY,
      clones: null, bad: false,
      entries: members.map(function (i) {
        var mi = fpItems()[i];
        return { idx: i, t: mi.t, p: mi.p, a: mi.a, r: mi.r, ox: mi.x, oy: mi.y, w: mi.w, h: mi.h,
          el: grid.querySelector('[data-fp-i="' + i + '"]') };
      }) };
    /* a phone long-press on the machine opens its menu:
       hold still for 500ms and the press becomes the menu
       (the drag is dropped, never started); moving first
       cancels the long-press and the drag wins */
    lpCancel();
    if (ev.pointerType === "touch" || ev.pointerType === "pen") {
      lp = { id: ev.pointerId, idx: idx, x: ev.clientX, y: ev.clientY,
        fired: false, timer: setTimeout(function () {
          if (!lp) return;
          lp.fired = true;
          drag = null; /* the menu, not a drag */
          grid.dataset.fpSuppressClick = "1";
          if (!pressed.every(fpSelHas)) fpSetSel(pressed);
          fpCtxOpen(lp.idx, lp.x, lp.y);
        }, 500) };
    }
  });
  function bandDraw() {
    var f = balState.floor;
    var x0 = Math.min(band.x0, band.x1), x1 = Math.max(band.x0, band.x1);
    var y0 = Math.min(band.y0, band.y1), y1 = Math.max(band.y0, band.y1);
    band.el.style.left = (x0 / (8 * f.cols) * 100) + "%";
    band.el.style.top = (y0 / (8 * f.rows) * 100) + "%";
    band.el.style.width = ((x1 - x0) / (8 * f.cols) * 100) + "%";
    band.el.style.height = ((y1 - y0) / (8 * f.rows) * 100) + "%";
  }
  window.addEventListener("pointermove", function (ev) {
    if (lp && !lp.fired && ev.pointerId === lp.id
        && Math.abs(ev.clientX - lp.x) + Math.abs(ev.clientY - lp.y) > 10) {
      lpCancel(); /* moved: it is a drag, not a long-press */
    }
    if (row && ev.pointerId === row.id) {
      if (!row.list && Math.abs(ev.clientX - row.sx) + Math.abs(ev.clientY - row.sy) <= 6) return;
      if (fpPick === "blocked") {
        row.list = areaPlan(fpCellAt(ev));
        var area = row.list[0];
        fpGhostShow(row.list, !!area && !fpGroupFits(row.list, []));
        fpSay(area ? area.w + "×" + area.h + "mを配置不可にします" : "");
        return;
      }
      row.list = rowPlan(fpCellAt(ev));
      fpGhostShow(row.list, false);
      fpSay(fpMach(fpPick).ja + "を" + row.list.length + "台並べます");
      return;
    }
    if (band && ev.pointerId === band.id) {
      if (Math.abs(ev.clientX - band.sx)
          + Math.abs(ev.clientY - band.sy) > 6) band.moved = true;
      var bcell = fpCellAt(ev);
      band.x1 = 8 * bcell.x; band.y1 = 8 * bcell.y;
      bandDraw();
      return;
    }
    if (!drag) return;
    updateDrag(ev.clientX, ev.clientY,
               !!(ev.ctrlKey || ev.metaKey), !!ev.shiftKey);
  });
  /* pressing or releasing Ctrl / Shift mid-drag switches
     copy / straight-line at once, at the same pointer
     position — the same timing for both */
  ["keydown", "keyup"].forEach(function (type) {
    document.addEventListener(type, function (ev) {
      if (!drag || !drag.moved) return;
      if (["Control", "Shift", "Meta"].indexOf(ev.key) === -1) return;
      updateDrag(drag.lastX, drag.lastY,
                 !!(ev.ctrlKey || ev.metaKey), !!ev.shiftKey);
    });
  });
  function updateDrag(clientX, clientY, ctrl, shift) {
    var dx = clientX - drag.sx, dy = clientY - drag.sy;
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 6) return;
    drag.moved = true;
    grid.classList.add("moving"); /* captions wait for the drop */
    drag.lastX = clientX; drag.lastY = clientY;
    drag.shift = shift;
    var it = fpItems()[drag.idx];
    if (!it) return;
    /* Ctrl during the drag duplicates; the preview swaps
       between clones (originals stay put) and the
       originals themselves as Ctrl goes down and up */
    var wantCopy = ctrl;
    if (wantCopy !== drag.copy) {
      drag.copy = wantCopy;
      if (wantCopy) {
        drag.entries.forEach(function (e) {
          e.el.classList.remove("drag", "bad");
          e.el.style.transform = "";
        });
        drag.clones = drag.entries.map(function (e) {
          var c = e.el.cloneNode(true);
          c.removeAttribute("data-fp-i");
          c.style.pointerEvents = "none";
          grid.appendChild(c);
          return c;
        });
      } else if (drag.clones) {
        drag.clones.forEach(function (c) { c.remove(); });
        drag.clones = null;
      }
    }
    /* the preview itself snaps: the grabbed centre rides
       the 0.5m grid (grab offset kept), the whole set
       follows by that delta, clamped so every machine
       stays on the grid */
    var cell = fpCellAt({ clientX: clientX, clientY: clientY });
    var grabbed = drag.entries.filter(function (e) {
      return e.idx === drag.idx;
    })[0];
    /* clamp with the proposal's orientation: Q/E during
       the drag turns the ghost, so the placed machine's
       own r no longer describes the preview */
    var snapped = fpClampCenter(it.t, 8 * cell.x - drag.grabX,
                                8 * cell.y - drag.grabY, grabbed.r, it);
    var entryDims = drag.entries.map(function (e) {
      return { t: e.t, r: e.r, x: e.ox + (e.gx || 0),
               y: e.oy + (e.gy || 0), w: e.w, h: e.h };
    });
    drag.delta = fpClampDelta(entryDims,
      snapped.x - (grabbed.ox + (grabbed.gx || 0)),
      snapped.y - (grabbed.oy + (grabbed.gy || 0)));
    /* Shift: straight-line move along whichever of the
       horizontal / vertical travel is larger, fixed for
       as long as Shift stays down */
    if (shift) {
      if (!drag.axis)
        drag.axis = Math.abs(dx) >= Math.abs(dy) ? "x" : "y";
      if (drag.axis === "x") drag.delta.y = 0;
      else drag.delta.x = 0;
      drag.delta = fpClampDelta(entryDims, drag.delta.x, drag.delta.y);
    } else {
      drag.axis = null;
    }
    var proposed = drag.entries.map(function (e) {
      return { t: e.t, r: e.r, w: e.w, h: e.h,
               x: e.ox + (e.gx || 0) + drag.delta.x,
               y: e.oy + (e.gy || 0) + drag.delta.y };
    });
    if (!shift) {
      var pull = fpSnapDelta(proposed, drag.copy ? [] : drag.entries.map(function (e) { return e.idx; }));
      drag.delta.x += pull.x; drag.delta.y += pull.y;
      proposed.forEach(function (p) { p.x += pull.x; p.y += pull.y; });
    }
    drag.bad = !fpGroupFits(proposed,
      drag.copy ? [] : drag.entries.map(function (e) { return e.idx; }));
    drag.swap = drag.bad && !drag.copy ? fpSwapPlan(drag.entries.map(function (e) { return e.idx; }),
      drag.entries.map(function (e) { return Object.assign({}, fpItems()[e.idx], { r: e.r }); }),
      proposed, { x: 8 * cell.x, y: 8 * cell.y }) : null;
    if (drag.swap) drag.bad = false;
    fpSay(drag.swap ? "離すと場所を入れ替えます" : drag.bad ? "ここには置けません" : "離すとここに置きます");
    var f = balState.floor;
    var pxPerM = grid.clientWidth / (f.cols * 8), turned = [];
    drag.entries.forEach(function (e, k) {
      var target = drag.copy ? drag.clones[k] : e.el;
      target.classList.add("drag");
      target.classList.toggle("bad", drag.bad);
      target.style.transform = "translate("
        + ((e.gx || 0) + drag.delta.x) * pxPerM + "px,"
        + ((e.gy || 0) + drag.delta.y) * pxPerM + "px) rotate(" + (e.r * 45) + "deg)";
      /* the name/glyph counter-rotation and the glyph
         fit follow the proposal's orientation, so a
         Q/E turn mid-drag reads correctly at once */
      if (target.getAttribute("data-r") === String(e.r)) return;
      turned.push(target);
      target.setAttribute("data-r", e.r);
      target.querySelectorAll(".fp-name, .fp-glyph").forEach(function (n) {
        n.style.transform = "rotate(" + (-e.r * 45) + "deg)";
      });
    });
    fpFitLabels(turned);
    /* the landing ghost: only while dragging, never for
       a mere selection */
    fpGhostShow(drag.swap ? drag.swap.own.concat(drag.swap.other) : proposed, drag.bad);
  }
  window.addEventListener("pointerup", function (ev) {
    if (lp && ev.pointerId === lp.id) {
      var fired = lp.fired;
      lpCancel();
      if (fired) {
        /* swallow the click that follows the long-press;
           a deliberate tap after that still lands */
        setTimeout(function () { delete grid.dataset.fpSuppressClick; }, 400);
        return;
      }
    }
    if (row && ev.pointerId === row.id) {
      var put = row.list;
      row = null;
      if (!put) return; /* a click: it places one */
      fpGhostHide();
      grid.dataset.fpSuppressClick = "1";
      setTimeout(function () { delete grid.dataset.fpSuppressClick; }, 50);
      if (put.length && put[0].t === "blocked" && !fpGroupFits(put, [])) {
        fpFlash("blocked", put[0].x, put[0].y, 0, put[0]);
        fpSay("機械のある所は配置不可にできません");
      } else if (put.length && fpHasRoom(put.length)) placeRow(put);
      return;
    }
    if (band && ev.pointerId === band.id) {
      var b = band;
      band = null;
      b.el.remove();
      if (b.moved) {
        /* machines whose bounding box meets the band join
           the selection (multi mode / shift both add) */
        var x0 = Math.min(b.x0, b.x1), x1 = Math.max(b.x0, b.x1);
        var y0 = Math.min(b.y0, b.y1), y1 = Math.max(b.y0, b.y1);
        var hit = [];
        fpItems().forEach(function (it, i) {
          var dm = fpDims(it.t, it.r, it);
          if (it.x + 4 * dm.w >= x0 && it.x - 4 * dm.w <= x1
              && it.y + 4 * dm.d >= y0 && it.y - 4 * dm.d <= y1)
            hit.push(i);
        });
        /* a plain band replaces the selection (Excel);
           shift / multi mode adds to it */
        fpSetSel((b.add ? fpSelList : []).concat(hit));
        fpPick = null; fpPasteGroup = null; fpNotice = "";
        renderFloor();
        grid.dataset.fpSuppressClick = "1";
        setTimeout(function () { delete grid.dataset.fpSuppressClick; }, 50);
      }
      return;
    }
    if (!drag) return;
    var d = drag;
    drag = null;
    if (!d.moved) return; /* tap: click selects */
    dragCleanup(d);
    fpNotice = "";
    var proposed = d.entries.map(function (e) {
      return { t: e.t, p: e.p, a: e.a, r: e.r, w: e.w, h: e.h,
               x: e.ox + (e.gx || 0) + d.delta.x,
               y: e.oy + (e.gy || 0) + d.delta.y };
    });
    if (!d.bad && d.copy && !fpHasRoom(proposed.length)) {
      renderFloor(); fpHasRoom(proposed.length); /* nothing lands; the line says why */
    } else if (!d.bad) {
      historyCommitPending();
      if (d.copy) {
        var base = fpItems().length;
        proposed.forEach(function (p) { fpItems().push(p); });
        /* several copies stay selected for the next move;
           a single copy disarms like a fresh placement */
        if (proposed.length > 1)
          fpSetSel(proposed.map(function (p, k) { return base + k; }));
        else fpClearSel();
      } else {
        if (d.swap) {
          proposed = d.swap.own;
          d.swap.idx.forEach(function (i, k) {
            fpItems()[i].x = d.swap.other[k].x;
            fpItems()[i].y = d.swap.other[k].y;
          });
        }
        d.entries.forEach(function (e, k) {
          fpItems()[e.idx].x = proposed[k].x;
          fpItems()[e.idx].y = proposed[k].y;
          fpItems()[e.idx].r = proposed[k].r;
        });
        /* a group move keeps its selection; a single move
           disarms, as before (no lingering ghost) */
        if (d.swap) fpNotice = "場所を入れ替えました";
        if (d.entries.length === 1) fpClearSel();
        else fpSetSel(d.entries.map(function (e) { return e.idx; }));
      }
      fpPick = null; fpPasteGroup = null;
      saveState(); renderFloor();
    } else {
      /* refused: the selection stays so it can be retried */
      fpSetSel(d.entries.map(function (e) { return e.idx; }));
      fpPick = null; fpPasteGroup = null;
      renderFloor();
      proposed.forEach(function (p) { fpFlash(p.t, p.x, p.y, p.r, p); });
    }
    /* swallow the click that follows the drag */
    grid.dataset.fpSuppressClick = "1";
    setTimeout(function () { delete grid.dataset.fpSuppressClick; }, 50);
  });
  window.addEventListener("pointercancel", function (ev) {
    if (lp && ev.pointerId === lp.id) lpCancel();
    if (row && ev.pointerId === row.id) { row = null; fpGhostHide(); }
    if (band && ev.pointerId === band.id) {
      band.el.remove(); band = null;
    }
    if (drag) { dragCleanup(drag); drag = null; renderFloor(); }
  });
  /* placement ghost: while a palette pick (or a multi
     paste) is armed, hovering the grid shows the snapped
     footprint(s) that a tap would place, green when they
     fit and red when they do not — the same clamp and fit
     test the tap itself uses. A placed machine merely
     selected shows no ghost; its ghost is the drag's
     landing preview (fpGhostShow from updateDrag) */
  var fpGhosts = [];
  function fpGhostHide() {
    fpGhosts.forEach(function (g) { g.remove(); });
    fpGhosts = [];
  }
  function fpGhostShow(proposed, bad) {
    while (fpGhosts.length > proposed.length)
      fpGhosts.pop().remove();
    var redrawn = [];
    proposed.forEach(function (p, k) {
      var m = fpMach(p.t, p), look = [p.t, p.r, m.mw, m.md].join();
      if (!fpGhosts[k]) fpGhosts[k] = document.createElement("div");
      if (!fpGhosts[k].isConnected) grid.appendChild(fpGhosts[k]);
      fpGhosts[k].classList.add("fp-ghost");
      fpGhosts[k].classList.toggle("bad", bad);
      if (fpGhosts[k].dataset.look === look) {
        /* only moved */
        fpGhosts[k].style.left = ((p.x / 8 - m.w / 2) / balState.floor.cols * 100) + "%";
        fpGhosts[k].style.top = ((p.y / 8 - m.d / 2) / balState.floor.rows * 100) + "%";
        return;
      }
      fpGhosts[k].dataset.look = look;
      redrawn.push(fpGhosts[k]);
      fpGhosts[k].setAttribute("data-r", p.r);
      fpGhosts[k].setAttribute("style", fpBoxStyle(m, p.x, p.y, p.r));
      fpGhosts[k].innerHTML = fpPortMarks(m)
        + '<span class="fp-name" style="transform:rotate('
        + (-p.r * 45) + 'deg)">' + m.ja + "</span>"
        + '<span class="fp-glyph" style="transform:rotate('
        + (-p.r * 45) + 'deg)">' + m.g + "</span>";
    });
    fpFitLabels(redrawn);
  }
  /* the group about its centre, on the 0.5m grid a save keeps */
  function fpPasteEntries() {
    return fpPasteGroup.map(function (p) {
      return { t: p.t, r: p.r, x: Math.round(p.dx * 2) / 2, y: Math.round(p.dy * 2) / 2, w: p.w, h: p.h };
    });
  }
  function fpPasteProposed(cell) {
    var entries = fpPasteEntries();
    var delta = fpClampDelta(entries,
      Math.round(8 * cell.x * 2) / 2, Math.round(8 * cell.y * 2) / 2);
    var landed = fpPasteGroup.map(function (p, k) {
      return { t: p.t, p: p.p, a: p.a, r: p.r, x: Math.round((entries[k].x + delta.x) * 2) / 2,
        y: Math.round((entries[k].y + delta.y) * 2) / 2, w: p.w, h: p.h };
    });
    var pull = fpSnapDelta(landed, []);
    landed.forEach(function (p) { p.x += pull.x; p.y += pull.y; });
    return landed;
  }
  function fpHoverGhost(cell) {
    var f2 = balState.floor;
    if (!cell || cell.x < 0 || cell.y < 0
        || cell.x >= f2.cols || cell.y >= f2.rows) {
      fpGhostCell = null; fpGhostHide(); return;
    }
    var over = fpJustPlaced;
    if (over && 8 * cell.x >= over.l && 8 * cell.x <= over.r && 8 * cell.y >= over.t && 8 * cell.y <= over.b) {
      fpGhostCell = null; fpGhostHide(); return;
    }
    fpJustPlaced = null;
    var proposed = null;
    if (fpPasteGroup) {
      proposed = fpPasteProposed(cell);
    } else {
      if (!fpPick) { fpGhostCell = null; fpGhostHide(); return; }
      var pos = fpLanding(fpPick, cell, fpRot);
      proposed = [{ t: fpPick, x: pos.x, y: pos.y, r: fpRot,
        w: fpPick === "blocked" ? fpBlockW : undefined,
        h: fpPick === "blocked" ? fpBlockH : undefined }];
    }
    var bad = fpPasteGroup
      ? !fpGroupFits(proposed, [])
        : !fpFits(proposed[0].t, proposed[0].x, proposed[0].y,
                proposed[0].r, -1, proposed[0]);
    fpGhostCell = { x: cell.x, y: cell.y };
    fpGhostShow(proposed, bad);
  }
  grid.addEventListener("pointermove", function (ev) {
    if (drag || (row && row.list)) return; /* the drag owns the ghost */
    if (band
        || (ev.pointerType !== "mouse" && ev.pointerType !== "pen")) {
      fpGhostCell = null; fpGhostHide(); return;
    }
    fpHoverGhost(fpCellAt(ev));
  });
  grid.addEventListener("pointerleave", function () {
    fpGhostCell = null; fpGhostHide();
  });
  window.addEventListener("resize", function () {
    fpCoverChanged();
  });
  if (document.fonts && document.fonts.ready)
    document.fonts.ready.then(fpFitAll);
  /* land the armed machine at a cell; the pick stays for the
     next one unless the imported count is now complete */
  function placePick(cell) {
    var t = fpPick, area = t === "blocked" ? { w: fpBlockW, h: fpBlockH } : undefined;
    var pos = fpLanding(t, cell, fpRot, area);
    if (!fpHasRoom(1)) return false;
    if (!fpFits(t, pos.x, pos.y, fpRot, -1, area)) {
      fpFlash(t, pos.x, pos.y, fpRot, area);
      return false;
    }
    placeRow([Object.assign({ t: t, r: fpRot, x: pos.x, y: pos.y }, area)]);
    return true;
  }
  function placeRow(list) {
    var t = list[0].t, last = list[list.length - 1], dm = fpDims(t, last.r, last);
    /* one that is wanted beyond the calculated number does not
       end the placing: more may follow */
    var wanted = fpRemaining(t) > 0;
    historyCommitPending();
    if (fpPlacedNow.length && fpPlacedNow[0].t !== t) fpPlacedNow = [];
    list.forEach(function (p) {
      var it = Object.assign({}, p, fpNext(t));
      fpItems().push(it);
      if (t !== "blocked") fpPlacedNow.push(it);
    });
    fpClearSel();
    fpNotice = list.length > 1 ? list.length + "台を並べました" : "";
    fpJustPlaced = { l: last.x - 4 * dm.w, r: last.x + 4 * dm.w, t: last.y - 4 * dm.d, b: last.y + 4 * dm.d };
    if (wanted && !fpRemaining(t)) {
      fpPick = null;
      fpNotice = "必要な" + fpMach(t).ja + "をすべて置きました";
    }
    saveState(); renderFloor();
  }
  /* a machine can also be dragged from the list onto the grid */
  var chip = null;
  document.getElementById("fp-palette").addEventListener("pointerdown", function (ev) {
    var btn = ev.target.closest("[data-fp-pick]");
    if (!btn || ev.pointerType !== "mouse" || ev.button !== 0) return;
    chip = { id: btn.getAttribute("data-fp-pick"), x: ev.clientX, y: ev.clientY, moved: false };
  });
  window.addEventListener("pointermove", function (ev) {
    if (!chip || chip.moved || Math.abs(ev.clientX - chip.x) + Math.abs(ev.clientY - chip.y) < 6) return;
    chip.moved = true;
    fpArm(chip.id); fpClearSel(); fpPasteGroup = null; fpNotice = "";
    renderFloor();
  });
  window.addEventListener("pointerup", function (ev) {
    var c = chip;
    chip = null;
    if (!c || !c.moved || fpPick !== c.id) return;
    fpGhostHide();
    var at = document.elementFromPoint(ev.clientX, ev.clientY);
    var landed = !!(at && at.closest("#fp-grid")) && placePick(fpCellAt(ev));
    if (landed || !(at && at.closest("#fp-grid"))) {
      /* one drag, one machine; let go elsewhere places none */
      fpEndPlacing();
    }
    grid.dataset.fpSuppressClick = "1";
    setTimeout(function () { delete grid.dataset.fpSuppressClick; }, 50);
  });
  document.getElementById("fp-grid-wrap").addEventListener("click", function (ev) {
    fpGhostHide(); fpNotice = "";
    if (grid.dataset.fpSuppressClick) return;
    var f = balState.floor;
    var el = ev.target.closest ? ev.target.closest("[data-fp-i], [data-fp-run]") : null;
    if (el) {
      var pressed = fpPressed(el);
      if (fpMultiMode || ev.shiftKey || ev.ctrlKey || ev.metaKey) {
        /* add-select toggles, as in Excel */
        fpSetSel(pressed.every(fpSelHas)
          ? fpSelList.filter(function (i) { return pressed.indexOf(i) < 0; })
          : fpSelList.concat(pressed));
      } else {
        fpSetSel(pressed);
      }
      fpPick = null; fpPasteGroup = null;
      renderFloor();
      fpClearOfFlow();
      return;
    }
    var cell = fpCellAt(ev);
    if (cell.x < 0 || cell.y < 0 || cell.x >= f.cols || cell.y >= f.rows) return;
    if (fpPasteGroup) {
      var gpos = fpPasteProposed(cell);
      if (!fpHasRoom(gpos.length)) return;
      if (fpGroupFits(gpos, [])) {
        var gbase = fpItems().length;
        gpos.forEach(function (p) { fpItems().push(p); });
        fpPasteGroup = null;
        fpSetSel(gpos.map(function (p, k) { return gbase + k; }));
        saveState(); renderFloor();
      } else {
        gpos.forEach(function (p) { fpFlash(p.t, p.x, p.y, p.r, p); });
      }
    } else if (fpPick) {
      placePick(cell);
    } else if (fpSelOne() >= 0 && ev.pointerType === "mouse") {
      /* a mouse drags to move; its click on empty ground lets go */
      fpClearSel();
      renderFloor();
    } else if (fpSelOne() >= 0 && fpItems()[fpSelOne()]) {
      var oneIdx = fpSelOne();
      var it = fpItems()[oneIdx];
      var mpos = fpLanding(it.t, cell, it.r, it, [oneIdx]);
      if (fpFits(it.t, mpos.x, mpos.y, it.r, oneIdx, it)) {
        it.x = mpos.x; it.y = mpos.y;
        /* finishing a re-place disarms too, same as a
           fresh placement: the ghost must not linger.
           A refused re-place keeps the selection (below)
           so it can be retried */
        fpClearSel(); fpPick = null;
        saveState(); renderFloor();
      } else {
        fpFlash(it.t, mpos.x, mpos.y, it.r, it);
      }
    } else if (fpSelList.length > 1) {
      /* tapping empty ground clears a multi-selection
         (a single selection tap-moves, as before) */
      fpClearSel();
      renderFloor();
    }
  });
}
(function initTools() {
  var inc = document.getElementById("bal-incount");
  var outc = document.getElementById("bal-outcount");
  if (!inc || !outc) return;
  var s = "", i;
  for (i = 1; i <= BAL_MAX_IN; i++) s += '<option value="' + i + '">' + i + ' 本</option>';
  inc.innerHTML = s;
  s = "";
  for (i = 2; i <= BAL_MAX_OUT; i++) s += '<option value="' + i + '">' + i + ' 本</option>';
  outc.innerHTML = s;
  inc.addEventListener("change", function () {
    var n = Number(inc.value);
    balState.inCount = n;
    while (balState.inputs.length < n) balState.inputs.push(600);
    balState.inputs.length = n;
    saveState();
    renderBalSettings();
    renderBalOutput();
  });
  outc.addEventListener("change", function () {
    balState.out = Number(outc.value);
    saveState();
    renderBalOutput();
  });
  document.getElementById("toolsw-balancer").addEventListener("click", function () {
    if (balState.tool !== "balancer") { balState.tool = "balancer"; saveState(); renderTools(); renderToolOfPlan(); }
  });
  document.getElementById("toolsw-power").addEventListener("click", function () {
    if (balState.tool !== "power") { balState.tool = "power"; saveState(); renderTools(); renderToolOfPlan(); }
  });
  document.getElementById("toolsw-gen").addEventListener("click", function () {
    if (balState.tool !== "gen") { balState.tool = "gen"; saveState(); renderTools(); }
    renderGen();
  });
  initGen();
  document.getElementById("toolsw-floor").addEventListener("click", function () {
    if (balState.tool !== "floor") { balState.tool = "floor"; saveState(); renderTools(); renderFloor(); }
  });
  initFloor();
  document.getElementById("fp-pick-item").addEventListener("change", function (e) {
    var to = e.target.value.split("/");
    fpArm(to[1] || null, to[1] && to[0]);
    fpPlacedNow = [];
    fpClearSel(); fpPasteGroup = null; fpNotice = "";
    if (fpPick) fpFoldWindowForPick();
    renderFloor();
  });
  document.getElementById("fp-cost").addEventListener("click", function (e) {
    if (e.target.closest("#fp-cost-all")) { fpClearSel(); fpNotice = ""; renderFloor(); return; }
    var go = e.target.closest("#fp-to-gen");
    if (!go) return;
    historyCommitPending();
    balState.genMw = Math.min(GEN_MAX_MW, Number(go.dataset.mw));
    balState.genAuto = false;
    document.getElementById("toolsw-gen").click();
    window.scrollTo(0, 0);
  });
  document.getElementById("fp-flow").addEventListener("change", function (e) {
    if (e.target.id === "fp-built") {
      historyCommitPending();
      fpSelList.forEach(function (i) {
        if (e.target.checked && fpItems()[i].t !== "blocked") fpItems()[i].b = true; else delete fpItems()[i].b;
      });
      saveState();
      renderFloor();
      return;
    }
    if (e.target.id !== "fp-make") return;
    historyCommitPending();
    fpSelList.forEach(function (i) {
      var it = fpItems()[i], to = e.target.value.split("/");
      delete it.p; delete it.a;
      if (to[0]) it.p = to[0];
      if (to[1]) it.a = to[1];
    });
    saveState();
    renderFloor();
  });
  /* a partner on another floor: go there, with its row chosen */
  document.getElementById("fp-flow").addEventListener("click", function (e) {
    var b = e.target.closest("[data-fp-goto]");
    if (e.target.closest(".fp-make, .fp-built")) e.stopPropagation();
    var more = e.target.closest("[data-fp-more]");
    if (e.target.closest("[data-fp-all]")) {
      e.stopPropagation();
      fpAddChain();
      return;
    }
    if (more) {
      e.stopPropagation();
      fpAddMakers(more.dataset.fpRow.split("/"), Number(more.dataset.fpMore));
      return;
    }
    if (!b) return;
    e.stopPropagation(); /* a click beside the grid lets the selection go */
    balState.floor.cur = Number(b.dataset.fpGoto);
    fpPick = null; fpPasteGroup = null; fpNotice = "";
    fpSetSel(fpItems().map(function (it, i) { return b.dataset.fpRow === fpKey(it) || b.dataset.fpRow === it.t + "/" + it.p + "/*" ? i : -1; })
      .filter(function (i) { return i >= 0; }));
    saveState();
    renderFloor(); fpShowSel();
  });
  var prc = document.getElementById("pow-rowcount");
  var ppl = document.getElementById("pow-pole");
  if (prc && ppl) {
    var ps = "";
    for (i = 1; i <= POW_MAX_ROWS; i++) ps += '<option value="' + i + '">' + i + ' 列</option>';
    prc.innerHTML = ps;
    prc.addEventListener("change", function () {
      var n = Number(prc.value);
      powFreeze();
      while (balState.powRows.length < n) balState.powRows.push(6);
      balState.powRows.length = n;
      balState.powItems.length = Math.min(n, balState.powItems.length);
      saveState();
      renderPowSettings();
      renderPowOutput();
    });
    ppl.addEventListener("change", function () {
      balState.powMk = Number(ppl.value);
      saveState();
      renderPowOutput();
    });
  }
  renderTools();
  /* settings / diagrams render on first entry to the tools
     tab (switchTab), not at startup */
})();
