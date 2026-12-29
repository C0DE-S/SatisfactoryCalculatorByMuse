/* ================= tools tab: power map =================
   A standalone designer, independent of the calc / layout
   data. Machines sit packed in columns on an abstract grid —
   a column is a vertical run, so its machines stack top to
   bottom — and each column gets a pole lane in the gap to
   its left (between that column and the one before), so no
   wire ever crosses a machine box. Poles chain down their
   lane and tap a spine that runs along the top edge from
   the single input point; every machine wires sideways to
   the nearest pole on its own column's lane, and since both
   poles and machines are ordered top to bottom, the wires
   fan out without crossing. A pole's connection budget is
   its Mk cap minus the trunk connections it spends (the
   spine tap and the links to its neighbours on the lane). */
var POW_CAP = { 1: 4, 2: 7, 3: 10 };
/* pole build cost per pole, by Mk (game data) */
var POW_COST = {
  1: [["wire", 3], ["iron_rod", 1], ["concrete", 1]],
  2: [["quickwire", 6], ["iron_rod", 2], ["concrete", 2]],
  3: [["high_speed_connector", 2], ["steel_pipe", 2], ["rubber", 3]]
};
/* grid scale: one cell (100 svg units) is one foundation =
   8 m, and a power line takes one cable per 25 m of length,
   rounded up per wire */
var POW_M_PER_CELL = 8, POW_M_PER_CABLE = 25;
/* one row's pole plan: the smallest pole count whose machine
   slots (cap minus trunk) cover the row, with the machines
   spread over the poles as evenly as their slots allow */
function powRowPlan(n, cap) {
  if (n <= 0) return [];
  function slots(p) { return p === 1 ? cap - 1 : (p - 1) * (cap - 2) + (cap - 1); }
  var p = 1;
  while (slots(p) < n) p++;
  var plan = [], left = n;
  for (var i = 0; i < p; i++) {
    var trunk = p === 1 ? 1 : (i === p - 1 ? 1 : 2);
    var take = Math.min(cap - trunk, Math.ceil(left / (p - i)));
    plan.push({ n: take, trunk: trunk, used: take + trunk });
    left -= take;
  }
  return plan;
}
/* one row for each item the plan makes, a long one split
   evenly: { rows, items, over } */
function powPlanRows() {
  var rows = [], items = [];
  planMachineList().forEach(function (m) {
    var parts = Math.ceil(m.n / POW_MAX_PER);
    for (var i = 0; i < parts; i++) {
      rows.push(Math.floor((m.n + i) / parts));
      items.push(m.p);
    }
  });
  return { rows: rows.slice(0, POW_MAX_ROWS), items: items.slice(0, POW_MAX_ROWS), over: rows.length > POW_MAX_ROWS };
}
/* the rows follow the plan until one is changed by hand */
var powShown = null;
function powRead() {
  var plan = balState.powAuto ? powPlanRows() : null;
  powShown = plan && plan.rows.length ? { rows: plan.rows, items: plan.items, over: plan.over, auto: true }
    : { rows: balState.powRows, items: balState.powItems };
  var note = document.getElementById("pow-auto-note");
  note.hidden = !powShown.auto;
  note.textContent = "計算した工場の機械を、作るものごとに並べています。"
    + (powShown.over ? "機械が多いため、最初の" + POW_MAX_ROWS + "列だけです。" : "");
  document.getElementById("pow-from-plan").hidden = !!powShown.auto;
}
function powFreeze() {
  if (powShown && powShown.auto) {
    balState.powRows = powShown.rows.slice();
    balState.powItems = powShown.items.slice();
  }
  balState.powAuto = false;
  powRead();
}
/* the settings rows above the map; rebuilt only when the row
   count changes, so typing a count never loses focus */
function renderPowSettings() {
  var wrap = document.getElementById("pow-rows");
  if (!wrap) return;
  var html = "", was = powShown && !!powShown.auto;
  powRead();
  /* by hand the counts are what one is here for */
  if (was !== !!powShown.auto) document.getElementById("pow-fold").open = !powShown.auto;
  powShown.rows.forEach(function (n, i) {
    var item = powShown.items[i];
    html += '<div class="bal-set-row"><span class="bal-set-label' + (item ? " item" : "") + '">' + (item
        ? iconImg(item, "") + esc(ITEMS[item].ja) : "列" + (i + 1)) + '</span>'
      + '<input class="bal-rate-input num" type="number" inputmode="numeric" min="0" max="' + POW_MAX_PER + '" step="1" data-pow-row="' + i + '" value="' + n + '" aria-label="列' + (i + 1) + 'の機械台数" />'
      + '<span class="bal-unit">台</span></div>';
  });
  wrap.innerHTML = html;
  wrap.querySelectorAll("[data-pow-row]").forEach(function (inp) {
    inp.addEventListener("input", function () {
      var i = Number(inp.getAttribute("data-pow-row"));
      var v = Math.floor(Number(inp.value));
      powFreeze();
      balState.powRows[i] = isFinite(v) ? Math.min(POW_MAX_PER, Math.max(0, v)) : 0;
      saveState();
      renderPowOutput();
    });
    inp.addEventListener("change", function () {
      if (Number(inp.value) > POW_MAX_PER) showToast("1列に並べられる機械は" + POW_MAX_PER + "台までです。");
      inp.value = powShown.rows[Number(inp.getAttribute("data-pow-row"))];
    });
  });
  document.getElementById("pow-rowcount").value = String(powShown.rows.length);
  document.getElementById("pow-pole").value = String(balState.powMk);
}
function renderPowOutput() {
  var st = document.getElementById("pow-stats");
  var dg = document.getElementById("pow-diagram");
  if (!st || !dg) return;
  var cap = POW_CAP[balState.powMk] || 4;
  if (!powShown) powRead();
  var rows = powShown.rows.map(function (n, i) {
    return { n: n, item: powShown.items[i], plan: powRowPlan(n, cap) };
  });
  var total = 0, poles = 0;
  rows.forEach(function (r) { total += r.n; poles += r.plan.length; });
  var drawn = rows.filter(function (r) { return r.n > 0; });
  /* fixed grid geometry: every coordinate derives from the
     column / machine indices, never from measured layout.
     Columns run left to right; machines stack top to bottom
     inside a column; each column's pole lane sits in the gap
     to its left, under a spine that runs along the top */
  var SPINE_Y = 76, IN_X = 40, X0 = 108, COL_PITCH = 132, LANE_DX = 39;
  var Y0 = 128, VPITCH = 66, BOX_W = 54, BOX_H = 54;
  function laneX(ci) { return X0 + ci * COL_PITCH - LANE_DX; }
  function colX(ci) { return X0 + ci * COL_PITCH; }
  function machCY(j) { return Y0 + j * VPITCH + BOX_H / 2; }
  /* each drawn column's poles, placed at the centre of the
     machine span they serve, plus the full list of wire
     segments the map draws (spine runs along the top, trunks
     run down each lane, machine wires run sideways). The
     segment list drives both the wire count and the cable
     total, so the numbers always match the map */
  var colsData = drawn.map(function (r, ci) {
    var spans = [], at = 0;
    r.plan.forEach(function (pp) {
      spans.push({ a: at, b: at + pp.n - 1, pole: pp, y: (machCY(at) + machCY(at + pp.n - 1)) / 2 });
      at += pp.n;
    });
    return { n: r.n, item: r.item, spans: spans, lx: laneX(ci), cx: colX(ci) };
  });
  var segs = [];
  if (colsData.length) {
    var prevX = IN_X;
    colsData.forEach(function (cd) { segs.push([prevX, SPINE_Y, cd.lx, SPINE_Y]); prevX = cd.lx; });
    colsData.forEach(function (cd) {
      var prevY = SPINE_Y;
      cd.spans.forEach(function (sp) { segs.push([cd.lx, prevY, cd.lx, sp.y]); prevY = sp.y; });
      cd.spans.forEach(function (sp) {
        for (var c = sp.a; c <= sp.b; c++) segs.push([cd.lx, sp.y, cd.cx, machCY(c)]);
      });
    });
  }
  var wires = segs.length;
  var cables = 0;
  segs.forEach(function (sg) {
    var lenM = Math.sqrt(Math.pow(sg[2] - sg[0], 2) + Math.pow(sg[3] - sg[1], 2)) * POW_M_PER_CELL / 100;
    cables += Math.ceil(lenM / POW_M_PER_CABLE);
  });
  var statsHtml = '<div class="stats">'
    + '<div class="stat"><div class="k">機械</div><div class="v num">' + total + '<span class="u">台</span></div></div>'
    + '<div class="stat hero"><div class="k">電柱</div><div class="v num">' + poles + '<span class="u">本</span></div></div>'
    + '<div class="stat"><div class="k">電線</div><div class="v num">' + wires + '<span class="u">本</span></div></div>'
    + '</div>';
  if (poles > 0) {
    var mats = {};
    (POW_COST[balState.powMk] || POW_COST[1]).forEach(function (mc) { mats[mc[0]] = mc[1] * poles; });
    mats.cable = cables;
    statsHtml += '<div class="sub-head"><span class="tick" aria-hidden="true"></span>必要素材</div><div class="raw-grid">'
      + Object.keys(mats).map(function (id) {
          /* the cable count comes from the map's abstract
             lengths, so it is marked as an estimate; the pole
             materials are exact build costs */
          return '<div class="raw-cell"><div class="n">' + iconImg(id, ITEMS[id].ja) + esc(ITEMS[id].ja) + '</div><div class="v num">' + mats[id] + ' <span class="u">個</span>' + (id === "cable" ? ' <span class="u">目安</span>' : '') + '</div></div>';
        }).join("")
      + '</div>';
  }
  st.innerHTML = statsHtml;
  document.getElementById("pow-fold-lab").textContent = "列ごとの台数を変える（" + rows.length + "列）";
  if (!drawn.length) {
    dg.innerHTML = '<div class="stage"><div class="stage-head"><span class="step">図</span>'
      + '<span class="st-name">配電マップ</span></div>'
      + '<div class="plate"><p class="empty-note">機械がありません。列の台数を入力してください。</p></div></div>';
    return;
  }
  var maxN = 0;
  drawn.forEach(function (r) { maxN = Math.max(maxN, r.n); });
  var W = colX(colsData.length - 1) + BOX_W + 24;
  var H = Y0 + (maxN - 1) * VPITCH + BOX_H + 20;
  var lastLaneX = colsData[colsData.length - 1].lx;
  var s = '<svg class="pw-svg" style="max-width:' + W + 'px" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="配電マップ">';
  var icons = {};
  colsData.forEach(function (cd) { if (cd.item) icons[cd.item] = 1; });
  s += "<defs>" + Object.keys(icons).map(function (id) {
    return '<image id="pw-i-' + id + '" width="30" height="30" href="' + (ICON_DATA[id] || "data:,") + '" />';
  }).join("") + "</defs>";
  s += '<line class="pw-spine" x1="' + IN_X + '" y1="' + SPINE_Y + '" x2="' + lastLaneX + '" y2="' + SPINE_Y + '" />';
  colsData.forEach(function (cd, ci) {
    var lastPoleY = cd.spans[cd.spans.length - 1].y;
    s += '<line class="pw-trunk" x1="' + cd.lx + '" y1="' + SPINE_Y + '" x2="' + cd.lx + '" y2="' + lastPoleY + '" />';
    s += '<circle class="pw-tap" cx="' + cd.lx + '" cy="' + SPINE_Y + '" r="3.5" />';
    powLabel(cd.item ? ITEMS[cd.item].ja : (ci + 1) + "列目").forEach(function (line, k, all) {
      s += '<text class="pw-col-lab" x="' + (cd.cx + BOX_W / 2) + '" y="' + (Y0 - 14 - 15 * (all.length - 1 - k)) + '">' + esc(line) + '</text>';
    });
    cd.spans.forEach(function (sp) {
      for (var c = sp.a; c <= sp.b; c++) {
        s += '<line class="pw-wire" x1="' + cd.lx + '" y1="' + sp.y + '" x2="' + cd.cx + '" y2="' + machCY(c) + '" />';
      }
    });
    for (var c2 = 0; c2 < cd.n; c2++) {
      var by = Y0 + c2 * VPITCH;
      var mlabel = (ci + 1) + '-' + (c2 + 1);
      var bw = Math.min(BOX_W - 4, Math.max(24, mlabel.length * 7 + 10));
      s += '<rect class="pw-mach" x="' + cd.cx + '" y="' + by + '" width="' + BOX_W + '" height="' + BOX_H + '" rx="3" />'
        + '<rect class="pw-mach-top" x="' + cd.cx + '" y="' + by + '" width="' + BOX_W + '" height="3" />'
        + '<rect class="pw-mnum" x="' + cd.cx + '" y="' + by + '" width="' + bw + '" height="16" rx="2" />'
        + '<text class="pw-mnum-t" x="' + (cd.cx + bw / 2) + '" y="' + (by + 12.5) + '">' + mlabel + '</text>'
        + (cd.item ? '<use href="#pw-i-' + cd.item + '" x="' + (cd.cx + 12) + '" y="' + (by + 19) + '" />' : "");
    }
    cd.spans.forEach(function (sp) {
      s += '<circle class="pw-pole" cx="' + cd.lx + '" cy="' + sp.y + '" r="9" />'
        + '<circle class="pw-pole-dot" cx="' + cd.lx + '" cy="' + sp.y + '" r="3.5" />'
        + '<text class="pw-lab" text-anchor="end" x="' + (cd.lx - 14) + '" y="' + (sp.y + 5) + '">' + sp.pole.used + '/' + cap + '</text>';
    });
  });
  s += '<rect class="pw-in" x="' + (IN_X - 9) + '" y="' + (SPINE_Y - 9) + '" width="18" height="18" rx="3" />'
    + '<text class="pw-in-lab" x="' + (IN_X - 9) + '" y="' + (SPINE_Y - 16) + '">電源</text>';
  s += '</svg>';
  dg.innerHTML = '<div class="stage"><div class="stage-head"><span class="step">図</span>'
    + '<span class="st-name">配電マップ</span>'
    + '<span class="st-meta">機械 ' + total + ' 台 ・ 電柱 Mk.' + balState.powMk + '（' + cap + '接続）</span>'
    + '<span class="bal-zoom" role="group" aria-label="配電マップの表示倍率">'
    + '<button class="bal-zbtn" type="button" id="pow-zout" aria-label="縮小">−</button>'
    + '<button class="bal-zbtn" type="button" id="pow-zin" aria-label="拡大">+</button>'
    + '<button class="bal-zbtn fit" type="button" id="pow-zfit">全体表示</button></span></div>'
    + '<div class="plate bal-plate"><div class="bal-view" id="pow-view"><div class="bal-canvas" id="pow-canvas">' + s + '</div></div></div></div>';
  setupDiagramView(document.getElementById("pow-view"), document.getElementById("pow-canvas"),
    document.getElementById("pow-zin"), document.getElementById("pow-zout"), document.getElementById("pow-zfit"), null,
    /* the whole map across the card, a small one not blown up */
    { natWidth: function (viewW) { return Math.max(W, Math.round(viewW / 1.4)); },
      /* a phone, or many columns, would show the whole map in
         letters of 5px */
      readable: function (fit) { return fit < 0.6 ? 0.72 : 0; } });
}
/* a column is nine letters wide: a longer name takes two lines,
   parted where a word ends nearest its middle */
function powLabel(name) {
  if (name.length <= 9) return [name];
  var at = 0;
  for (var k = name.length - 10; k <= 9; k++) {
    var ends = /[・の]/.test(name[k - 1]) || /[ァ-ヺー][^ァ-ヺ・ーの]|[A-Z][^A-Zの]|[^ァ-ヺ・ー][ァ-ヺ]/.test(name.slice(k - 1, k + 1));
    if (ends && (!at || Math.abs(2 * k - name.length) < Math.abs(2 * at - name.length))) at = k;
  }
  at = at || Math.ceil(name.length / 2);
  return [name.slice(0, at), name.slice(at)];
}
function powFromPlan() {
  if (!powPlanRows().rows.length) { showToast("入れる機械がありません。計算タブで目標を設定してください。"); return; }
  historyCommitPending();
  balState.powAuto = true;
  saveState();
  renderPowSettings();
  renderPowOutput();
}
document.getElementById("pow-from-plan").addEventListener("click", powFromPlan);
