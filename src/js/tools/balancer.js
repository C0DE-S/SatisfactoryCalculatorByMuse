/* ================= tools tab: load balancer =================
   A standalone designer, independent of the calc / layout data.
   Shape of the build, top to bottom, drawn with the layout
   tab's manifold parts throughout:
   - several inputs drop from above onto ONE merger bus, their
     flow accumulating toward the bus's exit at the left: the
     centre of the first leaf's column. The merged trunk runs
     down that column — the spine: ONE continuous vertical
     line from the merger bus through every level's leftmost
     splitter to output port 1. A single input drops onto the
     same column instead;
   - the split tree: the outputs are padded up to K, the
     smallest count >= N of the form 2^a * 3^b. Every splitter
     sits on the feed column of its span's first leaf; its bar
     runs right from there over the feed columns of its
     remaining children (never reaching outside its own
     span), and a drop falls from each child feed column onto
     that same column below. Only the splitters on the spine
     column are fed along the spine — that is the one place a
     left-side feed has a reason to exist; every other
     splitter is fed from directly above, so no bar turns a
     corner it does not need. The final level's drops land on
     the numbered output ports;
   - when K > N, the extra K - N ports are return ports: their
     flow merges on a bus under the tree, rises along the
     plate's right edge, runs left along the return line above
     the tree and rejoins the trunk at the top of the spine
     column (the return loop), so every port ends up with
     exactly total / N. The last return port is the exception
     that keeps the route corner-minimal: it never drops to
     the bus — the final level's last bar runs straight to
     the right edge and meets the riser on its own row, and
     with a single return port there is no bus at all.
     Segment rates in the tree are the circulating rates
     (return flow included), which is what the belts actually
     carry. */
function balFactorK(N) {
  var K = N;
  while (true) {
    var x = K, f = [];
    while (x % 3 === 0) { f.push(3); x /= 3; }
    while (x % 2 === 0) { f.push(2); x /= 2; }
    if (x === 1) return { K: K, factors: f };
    K++;
  }
}
/* on the diagram a rate is read, not copied: two decimals keep
   it between the belts, the exact one is in the figures above */
function balRate(v) { return fmt(Math.round(v * 100) / 100); }
/* segment labels for the balancer's buses: the same parts and
   the same stagger estimate as the layout tab's segLabels —
   leftward buses included, since their bars now carry the Mk
   digit tile just like rightward ones, so no label anywhere
   needs a forced Mk chip. The block's height is returned too:
   the renderer's band stack is accumulated from these
   heights, which are the stylesheet's own constants (flat
   15px / 30px, staggered 30px / 60px), never measured */
function balLabels(segs, side, caption, natW) {
  var showChip = !BELT_STYLE.enabled;
  var vw = Math.min(window.innerWidth || 920, 920);
  var plateW = natW || Math.max(200, vw - 58);
  var mobile = natW ? natW <= 560 : (window.innerWidth || 920) <= 560;
  var digitW = mobile ? 5.5 : 6.3, charW = mobile ? 4.7 : 5.2, chipPad = mobile ? 6 : 8;
  var labels = segs.map(function (s) {
    return plugMkLabel(s.rate, false, true);
  });
  var breakdowns = segs.map(function (s) {
    return bundleBreakdown(s.rate, false);
  });
  /* wider than its own short bar: starts beside the belt that
     comes down to it, or ends beside the trunk that its bar
     runs into, instead of lying across that belt. Labels that
     would then meet take turns on two rows */
  var stagger = false, prevR = -Infinity;
  var sides = segs.map(function (s, i) {
    var w = Math.max(balRate(s.rate).length * digitW,
      estTextW(breakdowns[i], charW, charW * 2), showChip ? estTextW(labels[i], charW, charW * 2) + chipPad : 0);
    var from = s.from * plateW / 100, to = s.to * plateW / 100;
    var before = side === "out" && s.flip === false && segs[i + 1] && segs[i + 1].flip && to - from < w + 24;
    var beside = !before && (i === 0 || side === "in") && to - from < w + 24;
    var l = before ? to - 12 - w : beside ? from + 12 : (from + to - w) / 2;
    if (l < prevR + 4) stagger = true;
    prevR = l + w;
    return before ? " before" : beside ? " beside" : "";
  });
  var tall = !showChip && breakdowns.some(function (bd) { return !!bd; });
  var rowH = showChip || tall ? 30 : 15;
  var h = stagger ? rowH * 2 : rowH;
  var html = '<div class="mani-labels ' + side + (stagger ? " stagger" : "")
    + (showChip ? "" : " flat") + (tall ? " tall" : "") + '">'
    + segs.map(function (s, i) {
      return '<span class="lab' + (stagger && i % 2 === 1 ? " alt" : "") + sides[i]
        + '" style="left:' + s.from + '%;width:' + (s.to - s.from) + '%"><span class="srate num">'
        + (caption ? '<span class="bal-cap-in">' + caption + '</span> ' : "") + balRate(s.rate)
        + '</span>' + (showChip ? '<span class="smk">' + labels[i] + '</span>'
          : breakdowns[i] ? '<span class="sbundle">' + breakdowns[i] + '</span>' : "") + '</span>';
    }).join("") + '</div>';
  return { html: html, h: h };
}
/* one bus's segment bars: tiles the segments from the first
   one's start to the last one's end, each in its own Mk
   colour, with the half-drop overhang on the end the flow
   leaves by. o.top is the bar's own top edge in the diagram's
   coordinate space (see renderBalOutput's band stack). A
   segment's own flip flag wins over o.flip: on the merger
   bus each segment flows toward the exit at the spine
   column, segment by segment. flip draws the leftward
   digit tile (chevHtmlL): the same drawing as a rightward
   bar — belt colour and repeating Mk digits — with the
   chevrons pointing left and the digits upright */
function balBarHtml(segs, o) {
  var html = "";
  segs.forEach(function (s, i) {
    var b = beltFor(s.rate, false);
    var first = i === 0, last = i === segs.length - 1;
    var style = "left:" + (o.overStart && first ? "calc(" + s.from + "% - var(--drop-w) * 0.5)" : s.from + "%")
      + ";width:calc(" + (s.to - s.from) + "%" + ((o.overStart && first) || (o.overEnd && last && !s.edge) ? " + var(--drop-w) * 0.5" : "") + ")"
      + ";top:" + o.top + "px";
    if (!first) style += ";border-radius:0";
    var chev = (s.flip != null ? s.flip : o.flip) ? chevHtmlL(b.mk) : chevHtml(b.mk, false);
    html += '<div class="mani-bar ' + o.cls + beltBgClass(b.mk, false) + '" style="' + style + '">' + chev + '</div>';
  });
  return html;
}
function renderTools() {
  var tool = balState.tool;
  var bEl = document.getElementById("tool-balancer");
  var pEl = document.getElementById("tool-power");
  var fEl = document.getElementById("tool-floor");
  if (bEl) bEl.hidden = tool !== "balancer";
  if (pEl) pEl.hidden = tool !== "power";
  if (fEl) fEl.hidden = tool !== "floor";
  var gEl = document.getElementById("tool-gen");
  if (gEl) gEl.hidden = tool !== "gen";
  document.getElementById("toolsw-gen").setAttribute("aria-pressed", tool === "gen" ? "true" : "false");
  document.getElementById("toolsw-balancer").setAttribute("aria-pressed", tool === "balancer" ? "true" : "false");
  document.getElementById("toolsw-power").setAttribute("aria-pressed", tool === "power" ? "true" : "false");
  document.getElementById("toolsw-floor").setAttribute("aria-pressed", tool === "floor" ? "true" : "false");
}
/* what the calculated factory has to split: the belts of one
   item to the machines that take it, as many belts in as the
   tier's best one needs */
var balFlows = [];
function balPlanFlows() {
  var cap = BELTS.reduce(function (c, b) { return b.tier <= state.tier || state.useTierAlt ? b.cap : c; }, BELTS[0].cap);
  var list = [];
  planMachineList().forEach(function (m) {
    if (m.n < 2 || m.n > BAL_MAX_OUT || !ITEMS[m.p] || !MACHINES[m.t]) return;
    Object.keys(m.i).forEach(function (id) {
      var rate = m.i[id], lines = Math.ceil(rate / cap - 1e-9);
      if (!ITEMS[id] || ITEMS[id].fluid || !(rate > 0) || lines > BAL_MAX_IN) return;
      list.push({ id: id, rate: rate, lines: lines, n: m.n, per: Number((rate / lines).toFixed(4)),
        text: ITEMS[id].ja + " " + fmt(rate) + "個/分 → " + ITEMS[m.p].ja + "の" + MACHINES[m.t].ja + " " + m.n + "台" });
    });
  });
  return list;
}
function renderBalPlan(read) {
  var row = document.getElementById("bal-plan-row"), sel = document.getElementById("bal-plan");
  if (read) balFlows = balPlanFlows();
  row.hidden = !balFlows.length;
  /* still on the belt that was chosen, or on figures of its own */
  var at = balFlows.findIndex(function (f) {
    return f.n === balState.out && f.lines === balState.inCount
      && balState.inputs.every(function (v) { return Math.abs(v - f.per) < 1e-3; });
  });
  sel.innerHTML = '<option value="">分けるベルトを選ぶ</option>' + balFlows.map(function (f, i) {
    return '<option value="' + i + '">' + esc(f.text) + "</option>";
  }).join("");
  sel.value = at < 0 ? "" : String(at);
}
document.getElementById("bal-plan").addEventListener("change", function (e) {
  var f = balFlows[e.target.value];
  if (!f) return;
  balState.inCount = f.lines;
  balState.inputs = [];
  for (var i = 0; i < f.lines; i++) balState.inputs.push(f.per);
  balState.out = f.n;
  saveState();
  renderBalSettings();
  renderBalOutput();
});
/* the settings rows above the diagram; rebuilt only when the
   input count changes, so typing a rate never loses focus */
function renderBalSettings() {
  var wrap = document.getElementById("bal-inputs");
  if (!wrap) return;
  var html = "", j;
  for (j = 0; j < balState.inCount; j++) {
    html += '<div class="bal-set-row"><span class="bal-set-label">入力' + (j + 1) + '</span>'
      + '<input class="bal-rate-input num" type="number" inputmode="decimal" min="0" step="any" data-bal-in="' + j + '" value="' + balState.inputs[j] + '" aria-label="入力' + (j + 1) + 'の流量（個/分）" />'
      + '<span class="bal-unit">個/分</span></div>';
  }
  wrap.innerHTML = html;
  wrap.querySelectorAll("[data-bal-in]").forEach(function (inp) {
    inp.addEventListener("input", function () {
      var j = Number(inp.getAttribute("data-bal-in"));
      var v = Number(inp.value);
      balState.inputs[j] = v > 0 ? Math.min(BAL_MAX_RATE, v) : 0;
      saveState();
      renderBalOutput();
    });
    /* leaving the box shows the value in use */
    inp.addEventListener("change", function () {
      if (Number(inp.value) > BAL_MAX_RATE) showToast("流量は" + fmtInt(BAL_MAX_RATE) + "個/分までです。");
      inp.value = balState.inputs[Number(inp.getAttribute("data-bal-in"))];
    });
  });
  document.getElementById("bal-incount").value = String(balState.inCount);
  document.getElementById("bal-outcount").value = String(balState.out);
}
function renderBalOutput() {
  var st = document.getElementById("bal-stats");
  var wn = document.getElementById("bal-warnings");
  var dg = document.getElementById("bal-diagram");
  if (!st || !dg) return;
  renderBalPlan();
  var m = balState.inCount, N = balState.out, j, i;
  var T = 0;
  balState.inputs.forEach(function (v) { T += v; });
  var fk = balFactorK(N), K = fk.K, factors = fk.factors, r = K - N;
  /* the diagram's natural width: wide enough that every leaf
     column keeps a readable pitch, however many outputs the
     split tree has. The plate shows a fitted view of this
     canvas and the rest is reached by zooming and panning */
  var cardW = dg.clientWidth || (window.innerWidth || 920) - 22;
  var Tp = T * K / N, leaf = T / N, R = leaf * r;
  /* a phone's card shows it at full size where the rates fit
     between the drops */
  var natW = Math.max(Math.min(640, Math.max(cardW - 2, K * (fmt(leaf).length * 6 + 16))), K * 40, m * 64);
  var mergers = (m - 1) + (r > 0 ? r : 0);
  st.innerHTML = '<div class="stats">'
    + '<div class="stat"><div class="k">合計入力</div><div class="v num">' + fmt(T) + '<span class="u">個/分</span></div></div>'
    + '<div class="stat hero"><div class="k">出力 ×' + N + '（各）</div><div class="v num">' + fmt(leaf) + '<span class="u">個/分</span></div></div>'
    + '<div class="stat"><div class="k">部品</div><div class="v sm num">分配器 ' + (K - 1) + '</div><div class="note">合流器 ' + mergers + '</div></div>'
    + '</div>';
  var warns = [];
  var overInputs = [];
  balState.inputs.forEach(function (v, jj) {
    if (v > 1200) overInputs.push(jj + 1);
  });
  if (overInputs.length) warns.push('入力' + overInputs.join('・')
    + 'の流量がベルト上限（1,200個/分）を超えています。');
  if (T > 1200) warns.push('入力の合計が1,200個/分を超えています。合流した幹線は1本のベルトに乗り切らないため、入力を分けるか流量を下げてください。');
  else if (Tp > 1200) warns.push('帰還ループで循環する流量が最大 ' + fmt(Tp) + ' 個/分になり、ベルト上限を超える区間があります。');
  wn.innerHTML = warns.length ? '<div class="bal-warn">' + warns.map(function (w) { return '<p>' + w + '</p>'; }).join("") + '</div>' : "";
  wn.hidden = !warns.length;

  /* ---- pass 1: the split tree's levels (groups, segments,
     drops) and the return bus's segments. Nothing is drawn
     yet: pass 2 first stacks the bands, then places every
     part from the node anchors. The tree is recursive and
     left-fed: a group owns a run of leaves and its splitter
     sits on the feed column of its first leaf (the centre of
     that leaf's column). Its bar runs right from there over
     the feed columns of its remaining children, never
     leaving its own span, and a drop falls from each child
     feed column onto that same column below — so every
     splitter off the spine column is fed from directly
     above. The segment between two neighbouring child feed
     columns carries the flow of the children beyond it (to
     its right) and always runs rightward. The first child's
     drop is the group's own column continuing down: along
     the leftmost path those drops chain with the trunk into
     the spine ---- */
  var levels = [];
  var groups = [{ a: 0, b: 100, flow: Tp, leafStart: 0, leaves: K }];
  factors.forEach(function (f, li) {
    var isFinal = li === factors.length - 1;
    var levelGroups = [], segsAll = [];
    groups.forEach(function (g) {
      var childFlow = g.flow / f, childLeaves = g.leaves / f;
      var feeds = [], segs = [], drops = [];
      for (i = 0; i < f; i++) {
        feeds.push((g.leafStart + i * childLeaves + 0.5) * 100 / K);
        drops.push({ x: feeds[i], leaf: isFinal ? g.leafStart + i * childLeaves : -1 });
      }
      for (i = 0; i + 1 < f; i++) {
        segs.push({ from: feeds[i], to: feeds[i + 1], rate: childFlow * (f - 1 - i), flip: false, fluid: false });
      }
      segsAll = segsAll.concat(segs);
      levelGroups.push({ g: g, f: f, feedX: feeds[0], segs: segs, drops: drops });
    });
    levels.push({ groups: levelGroups, labSegs: segsAll, isFinal: isFinal });
    var next = [];
    groups.forEach(function (g) {
      for (var i2 = 0; i2 < f; i2++) next.push({ a: g.a + (g.b - g.a) * i2 / f, b: g.a + (g.b - g.a) * (i2 + 1) / f, flow: g.flow / f, leafStart: g.leafStart + i2 * (g.leaves / f), leaves: g.leaves / f });
    });
    groups = next;
  });
  /* the return bus's segments (under the tree): the return
     ports' drops land on it and the flow accumulates
     rightward toward the riser. The LAST return port never
     drops: it sits one column from the riser, so its drop
     would only dip down to the bus and climb straight back
     up — a fold-back with two corners for nothing. Its
     final-level bar segment is extended to the plate's
     right edge instead (below) and meets the riser on the
     bar's own row; the bus therefore collects only the
     remaining return ports, and with a single return port
     there is no bus at all */
  var rbSegs = [];
  if (r > 0) {
    var cum = 0;
    for (i = N; i < K - 1; i++) {
      cum += leaf;
      rbSegs.push({ from: (i + 0.5) * 100 / K, to: i === K - 2 ? 100 : (i + 1.5) * 100 / K, rate: cum, fluid: false });
    }
  }
  if (r > 0) {
    var lastLg = levels[levels.length - 1].groups;
    var lastSeg = lastLg[lastLg.length - 1].segs;
    lastSeg = lastSeg[lastSeg.length - 1];
    lastSeg.to = 100;
    lastSeg.edge = true;
  }
  /* the spine column: the centre of the first leaf's
     column. The merged flow leaves the merger bus down this
     column, the return loop rejoins it there, and the same
     column is the spine the whole tree hangs off */
  var spineX = 50 / K;
  /* the merger bus's segments (several inputs): the bar
     joins the input centres and the exit at spineX, and the
     flow accumulates toward that exit — right of it the
     flow runs leftward, left of it rightward, and a segment
     carries the inputs beyond it, away from the exit. The
     exit is one of the bar's nodes, so no segment ever
     straddles it */
  var msegs = null;
  if (m >= 2) {
    msegs = [];
    var nodes = [spineX];
    for (j = 0; j < m; j++) {
      var ixj = (j + 0.5) * 100 / m;
      if (Math.abs(ixj - spineX) > 0.001) nodes.push(ixj);
    }
    nodes.sort(function (a, b) { return a - b; });
    for (j = 0; j + 1 < nodes.length; j++) {
      var na = nodes[j], nb = nodes[j + 1], segRate = 0;
      if (nb <= spineX + 0.001) {
        balState.inputs.forEach(function (v, jj) { if ((jj + 0.5) * 100 / m <= na + 0.001) segRate += v; });
        msegs.push({ from: na, to: nb, rate: segRate, flip: false, fluid: false });
      } else {
        balState.inputs.forEach(function (v, jj) { if ((jj + 0.5) * 100 / m >= nb - 0.001) segRate += v; });
        msegs.push({ from: na, to: nb, rate: segRate, flip: true, fluid: false });
      }
    }
  }

  /* ---- pass 2: the band stack. Every band's top edge is
     the running sum of the bands above it — label blocks at
     their computed heights, tracks at the stylesheet's 20px,
     the same fixed gaps the flow layout put between a block
     and its track (6px, 10px above the output row, the 26px
     single-input entry strip). All y coordinates in the
     diagram come from this stack and from nothing else: no
     measured layout, no hand-tuned lengths ---- */
  var TRACK = 20, GAP = 6;
  var mlab = msegs ? balLabels(msegs, "out", null, natW) : null;
  var retLab = r > 0 ? balLabels([{ from: spineX, to: 100, rate: R, fluid: false }], "in", "帰還", natW) : null;
  var rbLab = r > 0 ? balLabels(rbSegs, "out", null, natW) : null;
  levels.forEach(function (level) { level.lab = balLabels(level.labSegs, "in", null, natW); });
  var y = 0, B = {};
  if (m >= 2) { B.merger = y; y += TRACK; B.mlab = y + GAP; y += GAP + mlab.h; }
  else { B.entry = y; y += 26; }
  if (r > 0) { B.retLab = y; y += retLab.h + GAP; B.ret = y; y += TRACK; }
  levels.forEach(function (level) { level.labY = y; y += level.lab.h + GAP; level.trackY = y; y += TRACK; });
  if (rbSegs.length) { B.retBus = y; y += TRACK; B.rbLab = y + GAP; y += GAP + rbLab.h; }
  B.outs = y + 10; y += 10 + (K > 16 ? 20 : 24);
  var gridH = y;

  /* ---- pass 3: place every part from the node anchors.
     An "in" bar's top edge is its track's top; an "out" bar
     sits at its track's bottom (top + 12). Vertical runs are
     NOT drawn per stage: every stage only contributes a
     segment (column x, top anchor, bottom anchor, Mk) to
     vSegs, and renderVruns then draws each column's chain of
     touching segments as ONE .bal-vrun element spanning the
     chain's top anchor to its bottom anchor. The element's
     centre x comes from the column alone — the spine
     included: its centre is the first leaf's column for
     EVERY segment, never one x for one stage and an offset
     for another — so the run's left and right edges are one
     straight line over its whole length, and node markers
     laid over it never bend it ---- */
  var vSegs = [];
  function addV(xPct, yTop, yBot, mk) {
    vSegs.push({ x: Math.round(xPct * 10000) / 10000, top: yTop, bot: yBot, mk: mk });
  }
  /* the centre x of a column as CSS: plate-edge columns sit
     half a drop width inside the edge (their outer edge flush
     with the bars that start / end there); interior columns
     sit on their percentage. Used for runs AND markers alike,
     so a marker's centre always lands on its run's centre */
  function colX(xPct) {
    if (xPct <= 0) return "calc(var(--drop-w) * 0.5)";
    if (xPct >= 100) return "calc(100% - var(--drop-w) * 0.5)";
    return xPct + "%";
  }
  function renderVruns() {
    var byCol = {};
    vSegs.forEach(function (s) {
      var k = String(s.x);
      if (!byCol[k]) byCol[k] = [];
      byCol[k].push(s);
    });
    var html = "";
    Object.keys(byCol).forEach(function (k) {
      var segs = byCol[k].slice().sort(function (a, b) { return a.top - b.top || a.bot - b.bot; });
      /* chain touching / overlapping segments into runs */
      var runs = [], run = null;
      segs.forEach(function (s) {
        if (!run || s.top > run.bot + 0.5) { run = { x: s.x, top: s.top, bot: s.bot, segs: [] }; runs.push(run); }
        if (s.bot > run.bot) run.bot = s.bot;
        run.segs.push(s);
      });
      runs.forEach(function (rn) {
        var totalH = rn.bot - rn.top;
        if (totalH <= 0) return;
        /* partition the run at every segment boundary; each
           elementary interval takes the Mk of the latest
           segment covering it (in an overlap at a bar, that
           is the segment leaving the bar downward) */
        var pts = [rn.top, rn.bot];
        rn.segs.forEach(function (s) {
          pts.push(Math.max(rn.top, Math.min(rn.bot, s.top)));
          pts.push(Math.max(rn.top, Math.min(rn.bot, s.bot)));
        });
        pts = pts.sort(function (a, b) { return a - b; }).filter(function (v, i2, a) { return i2 === 0 || v > a[i2 - 1]; });
        var parts = [];
        for (var pi = 0; pi + 1 < pts.length; pi++) {
          var pTop = pts[pi], pBot = pts[pi + 1], pick = null;
          rn.segs.forEach(function (s) {
            if (s.top <= pTop + 0.01 && s.bot >= pBot - 0.01 && (!pick || s.top >= pick.top)) pick = s;
          });
          if (!pick) pick = rn.segs[0];
          var last = parts[parts.length - 1];
          if (last && last.mk === pick.mk) last.bot = pBot;
          else parts.push({ top: pTop, bot: pBot, mk: pick.mk });
        }
        /* the run's fill: one background on the ONE element —
           a solid colour, or a hard-stop gradient where the
           Mk (and with it the belt colour) changes mid-run */
        var bgOf = function (mk) { return BELT_STYLE.enabled ? BELT_STYLE.bg[mk] : "#d7dbe0"; };
        var bg = parts.length === 1
          ? bgOf(parts[0].mk)
          : "linear-gradient(to bottom, " + parts.map(function (p) {
              return bgOf(p.mk) + " " + (p.top - rn.top) + "px " + (p.bot - rn.top) + "px";
            }).join(", ") + ")";
        /* the pattern: one clipped layer per part inside the
           same box; the layer's tile span is shifted up by
           the part's offset and sized to the FULL run, so
           its background stays anchored to the run's top —
           chevrons keep their 12px pitch and digits stay on
           the odd marks counted from the run's top, across
           every part boundary */
        var layers = parts.map(function (p) {
          var off = p.top - rn.top, ph = p.bot - p.top;
          var cls = BELT_STYLE.enabled ? "chevs-v bmk-v-" + p.mk : "chevs-v";
          return '<span style="position:absolute;left:0;width:100%;top:' + off + 'px;height:' + ph + 'px;overflow:hidden" aria-hidden="true">'
            + '<span class="' + cls + '" style="top:-' + off + 'px;height:' + totalH + 'px;bottom:auto" aria-hidden="true"></span></span>';
        }).join("");
        html += '<span class="bal-vrun" style="left:' + colX(rn.x) + ';top:' + rn.top + 'px;height:' + totalH + 'px;background:' + bg + '">' + layers + '</span>';
      });
    });
    return html;
  }
  function labAt(lab, yy) {
    return '<div style="position:absolute;left:0;width:100%;top:' + yy + 'px">' + lab.html + '</div>';
  }
  var tpMk = beltFor(Tp, false).mk;
  var bars = "", marks = "", labs = "", riser = "";
  if (m >= 2) {
    bars += balBarHtml(msegs, { cls: "out", overStart: true, overEnd: true, top: B.merger + 12 });
    balState.inputs.forEach(function (v, jj) {
      var ix = (jj + 0.5) * 100 / m;
      addV(ix, 0, B.merger + TRACK, beltFor(v, false).mk);
      /* an input off the exit turns onto the bus toward
         the exit (the triangle points the way its flow
         runs); an input on the spine column drops straight
         through as the trunk itself, no marker */
      if (Math.abs(ix - spineX) > 0.001) marks += '<span class="nd ' + (ix < spineX ? "merge" : "merge-l") + '" style="left:' + ix + '%;top:' + (B.merger + 16) + 'px" aria-hidden="true"></span>';
    });
    labs += labAt(mlab, B.mlab);
  }
  /* the trunk: one drop down the spine column, from the
     merger bar (or, for a single input, from the grid's top
     edge) to the root splitter's bar. It crosses the return
     line on the same column, where the return flow joins
     it. renderVruns chains it with the root's first-child
     drop below — and with every leftmost drop under that —
     as ONE element: the spine, one straight line from the
     top of the plate to port 1. An input whose centre is
     the spine column chains onto it from above the merger
     bar too */
  addV(spineX, m >= 2 ? B.merger + 12 : 0, levels[0].trackY + 8, tpMk);
  if (r > 0) {
    bars += balBarHtml([{ from: spineX, to: 100, rate: R, fluid: false }], { cls: "in", flip: true, overStart: true, top: B.ret });
    marks += '<span class="nd merge-v" style="left:' + spineX + '%;top:' + (B.ret + 4) + 'px" aria-hidden="true"></span>';
    labs += labAt(retLab, B.retLab);
  }
  levels.forEach(function (level, li) {
    level.groups.forEach(function (lg) {
      /* the bar runs from the group's feed column over its
         child feed columns and stays inside the group's
         span; the splitter marker sits on the feed column,
         where the drop from the level above lands (on the
         spine column, where the spine itself arrives) */
      bars += balBarHtml(lg.segs, { cls: "in", top: level.trackY, overStart: true, overEnd: true });
      marks += '<span class="nd split-v" style="left:' + colX(lg.feedX) + ';top:' + (level.trackY + 4) + 'px" aria-hidden="true"></span>';
      lg.drops.forEach(function (d) {
        /* the last leaf's drop is the one the extended bar
           replaces: when it is a return port it rides the
           bar straight to the riser instead of dropping */
        if (level.isFinal && r > 0 && d.leaf === K - 1) return;
        var rate = level.isFinal ? leaf : lg.g.flow / lg.f;
        var mk = beltFor(rate, false).mk;
        var yBot = level.isFinal ? (d.leaf < N ? B.outs : B.retBus + TRACK) : levels[li + 1].trackY + 8;
        addV(d.x, level.trackY, yBot, mk);
      });
    });
    labs += labAt(level.lab, level.labY);
  });
  if (rbSegs.length) {
    bars += balBarHtml(rbSegs, { cls: "out", overStart: true, top: B.retBus + 12 });
    for (i = N + 1; i < K - 1; i++) {
      marks += '<span class="nd merge" style="left:' + ((i + 0.5) * 100 / K) + '%;top:' + (B.retBus + 16) + 'px" aria-hidden="true"></span>';
    }
    labs += labAt(rbLab, B.rbLab);
  }
  if (r > 0) {
    /* the riser: one run up the right edge whose span is
       exactly the distance between the two bars it joins —
       the return line's bar above the tree and, below it,
       the return bus's bar (or, when the only return port
       rides the final bar straight in, that bar itself) —
       drawn with the upward digit tile, no element
       rotation. The extended final bar joins it on the
       way up, on the final track's own row */
    var riserMk = beltFor(R, false).mk;
    var riserBot = rbSegs.length ? B.retBus + TRACK : levels[levels.length - 1].trackY + 8;
    riser = '<span class="mani-thru bal-riser' + beltBgClass(riserMk, false) + '" style="left:calc(100% - var(--drop-w) * 0.5);top:' + B.ret + 'px;height:' + (riserBot - B.ret) + 'px" aria-hidden="true">' + chevHtmlU(riserMk) + '</span>';
  }
  var grid = '<div class="bal-grid" style="height:' + gridH + 'px">' + bars + renderVruns() + riser + marks + labs;
  if (m < 2) {
    var v0 = balState.inputs[0] || 0;
    grid += '<span class="bal-entry-label" style="position:absolute;left:calc(' + spineX + '% + 10px);top:4px">入力ベルト <b class="num">' + fmt(v0) + '</b> 個/分'
      + (BELT_STYLE.enabled ? "" : '<span class="plug-mk">' + plugMkLabel(v0, false, true) + '</span>')
      + '</span>';
  }
  grid += '<div class="bal-outs' + (K > 16 ? " dense" : "") + '" style="position:absolute;left:0;width:100%;top:' + B.outs + 'px;margin:0;grid-template-columns:repeat(' + K + ',minmax(0,1fr))">';
  for (i = 0; i < K; i++) grid += i < N ? '<div class="bal-out num">' + (i + 1) + '</div>' : '<div></div>';
  grid += '</div></div>';

  var html = "";
  if (m >= 2) {
    /* gap:0 so each plug column's centre is exactly the
       (j + 0.5) / m column centre the grid's input runs use —
       the entrance belt above the grid and the run below it
       then share one centre x and read as one straight line */
    html += '<div class="plug-inputs" style="grid-template-columns:repeat(' + m + ',minmax(0,1fr));gap:0">';
    balState.inputs.forEach(function (v, jj) {
      var mk = beltFor(v, false).mk;
      html += '<div class="plug-col"><div class="plug-label"><span class="plug-name"><span class="pname">入力' + (jj + 1) + '</span></span>'
        + '<span class="plug-rate num">' + fmt(v) + '<span class="pu"> 個/分</span></span>'
        + (BELT_STYLE.enabled ? "" : '<span class="plug-mk">' + plugMkLabel(v, false, true) + '</span>')
        + '</div><div class="plug-bar' + beltBgClass(mk, false) + '">' + chevHtmlV(mk, false) + '</div></div>';
    });
    html += '</div>';
  }
  html += grid;
  dg.innerHTML = '<div class="stage"><div class="stage-head"><span class="step">図</span>'
    + '<span class="st-name">バランサー設計図</span>'
    + '<span class="st-meta">入力 ' + m + ' 本 → 出力 ' + N + ' 本' + (r > 0 ? '（帰還ループ）' : '') + '</span>'
    + '<span class="bal-zoom" role="group" aria-label="設計図の表示倍率">'
    + '<button class="bal-zbtn" type="button" id="bal-zout" aria-label="縮小">−</button>'
    + '<button class="bal-zbtn" type="button" id="bal-zin" aria-label="拡大">+</button>'
    + '<button class="bal-zbtn fit" type="button" id="bal-zhome">初期位置</button>'
    + '<button class="bal-zbtn fit" type="button" id="bal-zfit">全体表示</button></span></div>'
    + '<div class="plate bal-plate"><div class="bal-view" id="bal-view"><div class="bal-canvas" id="bal-canvas" style="width:' + natW + 'px">' + html + '</div></div></div></div>';
  setupBalView();
}
function setupBalView() {
  var view = document.getElementById("bal-view");
  var canvas = document.getElementById("bal-canvas");
  if (!view || !canvas) return;
  setupDiagramView(view, canvas,
    document.getElementById("bal-zin"),
    document.getElementById("bal-zout"),
    document.getElementById("bal-zfit"),
    document.getElementById("bal-zhome"),
    /* many outputs on a phone: the start at a size that can be read */
    { readable: function (fit) { return fit < 0.6 ? 0.72 : 0; } });
}
