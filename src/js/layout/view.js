/* ================= layout tab （配置） =================
   Algorithm: take the solver's per-item rates, order stages upstream-first
   (extraction -> ... -> target). Between steps, flow rides one vertical
   spine per item in the central gutter (see buildBusModel and the
   coordinate-layout note at the plate models): producers merge their
   whole output in, consumers tap off in STEP order, and each segment
   is labelled with the flow left in it — the manifold form the game
   can actually build, never an exact-ratio split. Each stage is a
   foundation plate: machines in rows of up to 6, an input manifold
   along the top fed from the gutter side, and an output merger line
   along the bottom flowing back toward the gutter, so the exit belt
   continues straight into the merge connector in one direction.
   Solid items ride belts, fluids ride pipes (junctions instead of
   splitters/mergers). A stage whose flow exceeds one line's cap —
   the highest belt / pipe Mk the generation tier has unlocked
   (uncapped: belt 1200/min, pipe 600 m3/min) — is split into balanced
   independent lines, each with its own manifolds and its own spine
   tap / merge, like in game; a spine over the cap likewise stands
   as parallel vertical lines, each carrying at most the cap with
   its own head tag, so no segment ever carries an item's total
   on one bar. Only a single machine's or extractor's own flow
   can still exceed the cap, and that run is framed in red with
   an 上限超過 tag instead of being widened. */
var layoutEl = document.getElementById("layout");
var layoutStagesEl = document.getElementById("layout-stages");
var layoutNotesEl = document.getElementById("layout-notes");
var legendOpen = false; /* the legend stays closed until opened */
/* the plan diagram's viewport (the balancer's manner: fitted
   whole at first, − / ＋ / 全体表示 stepping the scale to at
   most 3x the fit, drag to pan on both axes like a map —
   see setupDiagramView). layoutViewCtrl is the live
   controller for the current diagram DOM — regeneration
   replaces the DOM and drops it, so a fresh plan starts fitted
   again, while switching tabs away and back keeps the view.
   The canvas's natural size is the coordinate layout's own
   computed width and height (layoutPlan), like the
   balancer's fixed canvas: the viewport fits it whole, and
   zooming reaches past natural size to read the labels. */
var layoutViewCtrl = null;
var layoutCanvasW = 800;
/* how much of the diagram the plan window covers: a column
   at the side while it is open on a wide screen, otherwise
   the height of its head (a phone folds it to that) */
function layoutInset() {
  var pad = { left: 0, right: 0, top: 0 };
  var view = document.getElementById("layout-view");
  var win = document.getElementById("layout-plan-window");
  if (!view || !win || !win.offsetWidth) return pad;
  var v = view.getBoundingClientRect(), w = win.getBoundingClientRect();
  if (w.top >= v.bottom || w.bottom <= v.top) return pad;
  if (!win.classList.contains("minimized")
      && window.matchMedia("(min-width: 1024px)").matches) {
    var left = w.right - v.left + 8, right = v.right - w.left + 8;
    if (Math.min(left, right) < v.width / 2) {
      if (left <= right) pad.left = left; else pad.right = right;
    }
    return pad;
  }
  var top = document.getElementById("layout-plan-head").getBoundingClientRect().bottom - v.top + 8;
  if (top > 0 && top < v.height / 3) pad.top = top;
  return pad;
}
function layoutCoverChanged() {
  if (layoutViewCtrl && currentTab === "layout") layoutViewCtrl.coverChanged();
}
var layoutHintSeen = false;
/* below this the names in the diagram cannot be read, and a
   press on a step shows it at natural size */
var LAYOUT_READABLE = 0.7;
/* pans the diagram itself to the STEP (zooming up to natural
   size first when the view is shrunk) beside whatever the plan
   window covers, and flashes its outline, so the tapped STEP is
   what the reader sees. Before the viewport has a size (it fits
   itself when the tab is shown) the old scroll-into-view stands
   in. */
function showLayoutStep(el) {
  if (!el) return;
  /* on a phone the window covers the diagram: fold it first */
  if (planWinCtrl && window.matchMedia("(max-width: 1023px)").matches)
    planWinCtrl.setMinimized(true);
  if (layoutViewCtrl && layoutViewCtrl.panToCanvasY(el.offsetTop, el.offsetLeft, el.offsetWidth)) {
    if (document.getElementById("layout-view").getBoundingClientRect().top < 84)
      window.scrollTo({ top: 0, behavior: "smooth" });
    el.classList.remove("found");
    void el.offsetWidth; /* a second tap flashes it again */
    el.classList.add("found");
    /* kept on, it would flash again on the next entry to the tab */
    setTimeout(function () { el.classList.remove("found"); }, 1700);
  } else {
    el.scrollIntoView({ behavior: "smooth", block: "start" });
  }
}
function layoutNeedW() { return layoutCanvasW; }
function setupLayoutView() {
  var view = document.getElementById("layout-view");
  var canvas = document.getElementById("layout-canvas");
  if (!view || !canvas) { layoutViewCtrl = null; return; }
  if (!layoutViewCtrl) {
    layoutViewCtrl = setupDiagramView(view, canvas,
      document.getElementById("layout-zin"),
      document.getElementById("layout-zout"),
      document.getElementById("layout-zfit"),
      document.getElementById("layout-zhome"),
      { natWidth: function () { return layoutNeedW(); },
        /* the viewport height is the CSS height (most of
           the screen): a fitted diagram taller than that
           pans inside it instead of stretching the page */
        maxFitHeight: function () { return view.clientHeight; },
        /* with a wide bus gutter the fitted scale shrinks, so
           the zoom ceiling is raised enough to always reach
           past natural size and read the bus labels */
        minMaxScale: 1.3,
        inset: layoutInset,
        mapOnly: true,
        /* beside the plan window the page itself has nothing to scroll */
        wheelPans: function () { return window.innerWidth >= 1024; },
        suppressClickAfterDrag: true,
        onView: function (s) { view.parentNode.classList.toggle("shrunk", s < LAYOUT_READABLE); },
        onUse: function () {
          if (layoutHintSeen) return;
          layoutHintSeen = true;
          var hint = document.getElementById("layout-hint");
          if (hint) hint.hidden = true;
        } });
    view.addEventListener("click", function (e) {
      if (!view.parentNode.classList.contains("shrunk")) return;
      /* the view holds the pointer: ask what lies under it */
      showLayoutStep(document.elementsFromPoint(e.clientX, e.clientY).map(function (el) {
        return el.closest('#layout-canvas .stage[id^="stage-step-"]');
      }).find(Boolean));
    });
  }
  layoutViewCtrl.init();
}
/* the guide below the plan / diagram row (wide screens
   only, see the wide-screen CSS): 3 or 4 text columns,
   whichever stands shorter for this width and this plan's
   guide — neither count wins everywhere, and the
   conditional sections change the answer again, so both
   are measured and the shorter kept (a tie keeps 3, the
   wider columns). Below 1024px the inline count is
   cleared so the one phone column reads as it always did.
   While the tab is hidden the guide has no width to
   measure, so entry to the tab (switchTab) and width
   changes re-run this */
function fitGuideColumns() {
  var guide = layoutNotesEl.querySelector(".guide");
  if (!guide) return;
  if (!window.matchMedia("(min-width: 1024px)").matches) {
    guide.style.columnCount = "";
    return;
  }
  if (!guide.clientWidth) return;
  var best = 3, bestH = Infinity;
  [3, 4].forEach(function (n) {
    guide.style.columnCount = n;
    var h = guide.offsetHeight;
    if (h < bestH) { bestH = h; best = n; }
  });
  guide.style.columnCount = best;
}
/* a late webfont changes the guide's line breaks, so the
   choice is re-measured once the fonts land */
if (document.fonts && document.fonts.ready) {
  document.fonts.ready.then(function () {
    fitGuideColumns();
    crossGapsDone = null; /* label sizes moved with the font */
    applyCrossGaps();
  });
}
/* the display width the placement spends: the diagram
   viewport's own width when it has one, otherwise the
   width the page structure gives it at this window width
   (the one phone column capped at 920px below 1024px;
   from 1024px the side column clamped to 300-360px, the
   14px column gap and the card borders come off the full
   window width). Generation runs while the layout tab is
   usually still hidden, so the estimate is the common
   path and the measurement the check on entry / resize */
function layoutAvailW() {
  var view = document.getElementById("layout-view");
  /* with its own scrollbar, as the estimate below cannot tell */
  if (view && view.offsetWidth) return view.offsetWidth;
  var w = document.documentElement.clientWidth || window.innerWidth;
  if (w < 1024) return Math.min(w, 920) - 20;
  return w - 34; /* full width: wrap padding + card borders */
}
/* the last generated plan's models and bus, kept so a
   width change that would pick a different column set can
   re-place the same plan without regenerating it (the
   calc settings may have moved on since). splitBase /
   junctionBase are the device totals before the shared-
   junction saving, which is the one total the column set
   changes */
var layoutCache = null;
/* lay the underpass masks (see .cross-gap) over every
   vertical run that passes through a manifold bar, in
   every plate alike. Geometry is read from the rendered
   boxes and converted back to plan pixels through the
   plate's own scale, so the masks sit in the plate's
   coordinate space and zoom/pan with it. A run that ends
   at the bar (a connection) gets no mask and stays
   continuous. Idempotent: old masks are dropped first.
   While the layout tab is hidden there is no geometry to
   read, so the pass waits for switchTab's entry call */
var crossGapsDone = null;
function applyCrossGaps() {
  var plan = document.getElementById("bus-plan");
  if (!plan || !plan.offsetWidth) return;
  /* a big plan takes over a second to measure: once per
     diagram, not on every entry to the tab */
  if (plan === crossGapsDone) return;
  crossGapsDone = plan;
  /* measured at natural size: a zoomed-out view rounds the
     boxes and opens gaps at corners that do connect */
  var zoomed = plan.parentElement.style.transform;
  plan.parentElement.style.transform = "none";
  plan.querySelectorAll(".cross-gap,.label-gap,.cross-mask,.cross-mask-v").forEach(function (m) {
    m.remove();
  });
  plan.classList.add("measuring");
  void plan.offsetHeight; /* lay out skipped plates once */
  plan.querySelectorAll(":scope > .stage").forEach(function (stage) {
    var sr = stage.getBoundingClientRect();
    if (!sr.width || !stage.offsetWidth) return;
    var scale = sr.width / stage.offsetWidth;
    function box(el) {
      var r = el.getBoundingClientRect();
      return {
        l: (r.left - sr.left) / scale, t: (r.top - sr.top) / scale,
        r: (r.right - sr.left) / scale, b: (r.bottom - sr.top) / scale,
        w: r.width / scale, h: r.height / scale
      };
    }
    var bars = Array.prototype.map.call(
      stage.querySelectorAll(".mani-bar"), box)
      .filter(function (b) { return b.w > 4; });
    var verts = Array.prototype.map.call(
      stage.querySelectorAll(".snake-run,.mani-thru"), box)
      .filter(function (v) { return v.h > 3 && v.w < 34; });
    /* an input chip sits on its manifold bar as an
       annotation: gap the bar 3px around the chip so it
       reads as passing under the label, not through it */
    var chips = Array.prototype.map.call(
      stage.querySelectorAll(".in-chip"), box);
    chips.forEach(function (c) {
      bars.forEach(function (b) {
        if (!(b.l < c.l - 4 && b.r > c.r + 4)) return;
        if (!(b.t < c.b + 3 && b.b > c.t - 3)) return;
        var m = document.createElement("span");
        m.className = "cross-gap";
        m.setAttribute("aria-hidden", "true");
        m.style.left = (c.l - 3) + "px";
        m.style.top = (b.t - 1) + "px";
        m.style.width = (c.w + 6) + "px";
        m.style.height = (b.h + 2) + "px";
        stage.appendChild(m);
      });
    });
    var seen = {};
    bars.forEach(function (b) {
      verts.forEach(function (v) {
        var x = v.l + v.w / 2;
        if (x < b.l - 1 || x > b.r + 1) return;
        /* through the bar, not ending at it */
        if (!(b.t - v.t > 4 && v.b - b.b > 4)) return;
        var key = Math.round(x) + ":" + Math.round(b.t);
        if (seen[key]) return;
        seen[key] = true;
        var m = document.createElement("span");
        m.className = "cross-gap";
        m.setAttribute("aria-hidden", "true");
        m.style.left = (x - (v.w + 4) / 2) + "px";
        m.style.top = (b.t - 3) + "px";
        m.style.width = (v.w + 4) + "px";
        m.style.height = (b.h + 6) + "px";
        stage.appendChild(m);
      });
    });
  });
  /* overlay labels over the spines: a run that passes
     THROUGH a label (extends beyond it on both sides
     along its axis) breaks 3px around it; a run that
     ends at the label — the exit elbow, the head
     leader, the tail dropping into its tag — stays
     continuous, so the connection still reads */
  var overlay = plan.querySelector(".bus-overlay");
  if (overlay) {
    var pr = plan.getBoundingClientRect();
    var pscale = pr.width / plan.offsetWidth;
    function pbox(el) {
      var r = el.getBoundingClientRect();
      return {
        l: (r.left - pr.left) / pscale,
        t: (r.top - pr.top) / pscale,
        r: (r.right - pr.left) / pscale,
        b: (r.bottom - pr.top) / pscale,
        w: r.width / pscale, h: r.height / pscale,
        overlay: !!el.closest(".bus-overlay"), el: el
      };
    }
    /* every horizontal x vertical crossing in the
       overlay gets the underpass gap, measured from the
       rendered boxes — the generator's cut list is an
       optimisation for the paths it knows, this pass is
       the rule. A junction (split/merge marker on the
       crossing) and a run ending at the vertical (a
       bend or connection, its centre within 8px of the
       horizontal's end) stay continuous */
    /* every horizontal run in the plan against every
       vertical run, whichever layer drew it: a plate's
       own manifold bar reaching into the gutter crosses
       spine verticals exactly as an overlay connector
       does, and the underpass gap is the same rule.
       Collinear segment elements merge into one run
       first, so a segment seam near a crossing cannot
       read as the run ending there */
    function mergeRuns(boxes, horiz) {
      var byKey = {};
      boxes.forEach(function (b) {
        var c = horiz ? b.t + b.h / 2 : b.l + b.w / 2;
        var key = Math.round(c * 2);
        (byKey[key] = byKey[key] || []).push(b);
      });
      var out = [];
      Object.keys(byKey).forEach(function (key) {
        var list = byKey[key].sort(function (a, b) {
          return horiz ? a.l - b.l : a.t - b.t;
        });
        var cur = null;
        list.forEach(function (b) {
          if (cur && (horiz ? b.l <= cur.r + 1 : b.t <= cur.b + 1)) {
            cur.l = Math.min(cur.l, b.l);
            cur.r = Math.max(cur.r, b.r);
            cur.t = Math.min(cur.t, b.t);
            cur.b = Math.max(cur.b, b.b);
            cur.segs.push(b);
          } else {
            cur = { l: b.l, r: b.r, t: b.t, b: b.b,
                    segs: [b], el: b.el };
            out.push(cur);
          }
        });
      });
      out.forEach(function (b) {
        b.w = b.r - b.l; b.h = b.b - b.t;
      });
      return out;
    }
    var hbars = mergeRuns(Array.prototype.map.call(
      plan.querySelectorAll(".bus-hbar,.mani-bar"), pbox)
      .filter(function (v) { return v.w > 4 && v.h < 20; }), true)
      .filter(function (v) { return v.w > 12; });
    var vparts = mergeRuns(Array.prototype.map.call(
      plan.querySelectorAll(
        ".bus-vpart,.snake-run,.mani-thru,.mani-drop"), pbox)
      .filter(function (v) { return v.h > 4 && v.w < 34; }), false)
      .filter(function (v) { return v.h > 12 && v.w < 20; });
    var marks = Array.prototype.map.call(
      overlay.querySelectorAll(".nd"), pbox);
    var maskSeen = {};
    hbars.forEach(function (h) {
      var cy = h.t + h.h / 2;
      vparts.forEach(function (v) {
        var cx = v.l + v.w / 2;
        if (cx <= h.l + 8 || cx >= h.r - 8) return;
        if (!(v.t < cy - 4 && v.b > cy + 4)) return;
        var junction = marks.some(function (n) {
          return Math.abs(n.l + n.w / 2 - cx) < 12
            && Math.abs(n.t + n.h / 2 - cy) < 12;
        });
        if (junction) return;
        /* provenance is the SEGMENT at the crossing, not
           the merged run: a plate manifold bar collinear
           with an overlay feed stub at its end is still a
           plate bar where a through drop crosses it, and
           that plate-internal crossing already got its
           underpass gap inside the plate, under the bar.
           An overlay mask there paints a black block OVER
           the bar and breaks both runs. Only crossings
           where the segment at the point is an overlay
           segment take this mask */
        /* at a seam (feed stub ending where the bar
           begins) both segments contain the point: the
           one whose interior the crossing sits in is the
           provenance, plate winning ties so a mask never
           paints over a plate bar */
        function segAt(segs, pos, horiz) {
          var best = segs[0], bestScore = -1e9;
          segs.forEach(function (s) {
            var a = horiz ? s.l : s.t, b = horiz ? s.r : s.b;
            var score = Math.min(pos - a, b - pos)
              + (s.overlay ? 0 : 1);
            if (score > bestScore) { bestScore = score; best = s; }
          });
          return best;
        }
        var hSeg = segAt(h.segs, cx, true);
        var vSeg = segAt(v.segs, cy, false);
        if (!hSeg.overlay && !vSeg.overlay) return;
        var key = Math.round(cx) + ":" + Math.round(cy);
        if (maskSeen[key]) return;
        maskSeen[key] = true;
        var m = document.createElement("span");
        m.className = "cross-mask";
        m.setAttribute("aria-hidden", "true");
        m.style.left = (cx - 7) + "px";
        m.style.top = h.t + "px";
        m.style.width = "14px";
        m.style.height = h.h + "px";
        overlay.appendChild(m);
        /* an overlay connector crossing a PLATE vertical:
           the mask sits above the plate, so it would cover
           the vertical too and break both runs. Redraw the
           vertical's own belt strip over the mask, so only
           the connector breaks under it */
        if (!vSeg.overlay && vSeg.el) {
          var strip = document.createElement("span");
          strip.className = vSeg.el.className + " cross-mask-v";
          strip.setAttribute("aria-hidden", "true");
          strip.innerHTML = vSeg.el.innerHTML;
          strip.style.left = (cx - 4) + "px";
          strip.style.top = h.t + "px";
          strip.style.width = "8px";
          strip.style.height = h.h + "px";
          overlay.appendChild(strip);
        }
      });
    });
    var labs = Array.prototype.map.call(
      overlay.querySelectorAll(
        ".bus-head,.bus-line-lab,.bus-lab,.exit-term"), pbox);
    var runs = Array.prototype.map.call(
      overlay.querySelectorAll(".bus-hbar,.bus-vpart"), pbox)
      .filter(function (v) { return v.w > 2 && v.h > 2; });
    labs.forEach(function (c) {
      runs.forEach(function (v) {
        var vert = v.h >= v.w;
        var through = vert
          ? (v.t < c.t - 4 && v.b > c.b + 4)
          : (v.l < c.l - 4 && v.r > c.r + 4);
        if (!through) return;
        var l = Math.max(v.l, c.l - 3), r = Math.min(v.r, c.r + 3);
        var t = Math.max(v.t, c.t - 3), b = Math.min(v.b, c.b + 3);
        if (r - l < 1 || b - t < 1) return;
        var m = document.createElement("span");
        m.className = "label-gap";
        m.setAttribute("aria-hidden", "true");
        m.style.left = l + "px";
        m.style.top = t + "px";
        m.style.width = (r - l) + "px";
        m.style.height = (b - t) + "px";
        overlay.appendChild(m);
      });
    });
  }
  plan.classList.remove("measuring");
  plan.parentElement.style.transform = zoomed;
}
var SCROLLBAR_W = 20;
function relayoutDiagram() {
  if (!layoutCache) return false;
  var canvas = document.getElementById("layout-canvas");
  if (!canvas) return false;
  /* layoutPlan searches column assignments and is by far the
     most expensive step of entering the layout tab; the same
     available width always picks the same assignment, so a
     re-entry at an unchanged width keeps the placed diagram
     (and the reader's zoom / pan) exactly as it was */
  var availW = layoutAvailW();
  /* the tabs differ by the page's scrollbar where one of them
     needs none: that much is no other width */
  if (Math.abs(layoutCache.availW - availW) <= SCROLLBAR_W) return false;
  var layout = layoutPlan(layoutCache.models, layoutCache.bus,
    availW);
  layoutCache.availW = availW;
  if (layout.key === layoutCache.key) return false;
  transportCapTier = layoutCache.cond.useTierAlt
    ? 9 : layoutCache.cond.tier;
  canvas.innerHTML = '<div class="bus-plan" id="bus-plan" style="width:'
    + layout.W + 'px;height:' + layout.H + 'px">'
    + layout.placed.map(function (pl) {
        return pl.model.render(pl.orient, pl.left, pl.top);
      }).join("")
    + '<div class="bus-overlay" aria-hidden="true">'
    + busOverlayHtml(layout, layoutCache.bus) + '</div></div>';
  transportCapTier = 9;
  applyCrossGaps();
  layoutCanvasW = layout.W;
  layoutCache.key = layout.key;
  var splitEl = document.getElementById("stat-split");
  if (splitEl) {
    splitEl.innerHTML = (layoutCache.splitBase - layout.coSaved.split)
      + '<span class="u">個</span>';
  }
  var mergeEl = document.getElementById("stat-merge");
  if (mergeEl) {
    mergeEl.innerHTML = (layoutCache.mergeBase
      - (layout.coSaved.merge || 0)) + '<span class="u">個</span>';
  }
  var junction = layoutCache.junctionBase - layout.coSaved.junction;
  var jh = document.getElementById("guide-junction-h");
  var jp = document.getElementById("guide-junction-p");
  var jn = document.getElementById("guide-junction");
  if (jh && jp && jn) {
    jh.hidden = junction <= 0;
    jp.hidden = junction <= 0;
    jn.textContent = junction;
  }
  /* a re-placed diagram starts fitted, like a fresh one */
  layoutViewCtrl = null;
  setupLayoutView();
  return true;
}
/* a width change (rotation, window resize) refits the
   diagram viewport to the new width — re-placing the plan
   first when the new width picks a different column set;
   a height-only change (the phone browser chrome coming
   and going) must not throw away the reader's zoom and
   pan */
var layoutResizeTimer = null;
var lastWinW = window.innerWidth;
window.addEventListener("resize", function () {
  if (layoutResizeTimer) clearTimeout(layoutResizeTimer);
  layoutResizeTimer = setTimeout(function () {
    var w = window.innerWidth;
    if (w !== lastWinW) {
      lastWinW = w;
      if (currentTab === "layout" && layoutViewCtrl && layoutViewCtrl.ready()
          && !relayoutDiagram()) {
        layoutViewCtrl.refit();
      }
      /* the guide's shorter column count can flip with the
         width (and crossing below 1024px clears it) */
      fitGuideColumns();
    }
  }, 150);
});
