/* the diagram viewport's zoom and pan, shared by the balancer
   and the layout plan. The scale starts at the fit (the whole
   canvas inside the viewport), the zoom buttons step it
   between the fit and 3x the fit around the viewport centre,
   a two-finger pinch (or a trackpad pinch) zooms it around
   the pinch centre inside that same range, and a one-pointer
   drag pans like a map, on touch and mouse
   alike. Nothing is persisted: every render starts fitted
   again. Both tabs start hidden, so a render can run before
   the viewport has any size — the setup then waits until the
   view first comes on screen (the caller may also retry
   init() when its tab is shown). opts.natWidth, when given,
   decides the canvas's natural width from the viewport width
   at fit time (the layout plan's readable column pitch); the
   balancer sets its canvas width in the markup instead.
   The box owns its gestures like a map once zoomed in
   (apply() switches it to touch-action: none): a
   one-finger drag pans on both axes and a pinch zooms
   around its centre, and the page never scrolls along.
   A drag may overscroll half a screen past every canvas
   edge (so left-right pan works in the fitted initial
   state too, where the canvas is exactly the viewport's
   width) and simply stops there — it does not hand the
   rest to the page scroll; the 初期位置 button returns
   the position to the top-left at the current scale
   (that hand-off was removed: while zoomed in, the box
   is a map and nothing else, and lifting the finger
   stops dead, no fling). At fit scale there is no pan
   room, so apply() leaves the box at touch-action:
   pan-y and a vertical drag is the browser's native page
   scroll outright. Pan-y excludes pinch-zoom, so a
   pinch starting from fit still arrives as pointer
   events and zooms; the switch to none then applies
   from the next gesture on (a touch-action change never
   retargets a gesture already running).
   The box is at least the canvas height at
   fit scale (its min-height), so the whole diagram shows
   at fit and zooming in opens up pan room on both axes;
   a card that stretches the box taller only adds room.
   The returned controller is what the layout tab drives:
   panToCanvasY for the step index, refit on width changes,
   and scale() so measured geometry can be unscaled. */
function setupDiagramView(view, canvas, zin, zout, zfit, zhome, opts) {
  var ready = false;
  var natW = 0, natH = 0, fit = 1, start = 1, min = 1, max = 1, s = 1, tx = 0, ty = 0;
  var lastTransform = "";
  var seenW = 0, seenH = 0; /* the view when the pan was last set */
  /* the part of the viewport nothing covers (the layout tab's
     plan window rides over it), as an inset per side */
  var pad = { left: 0, right: 0, top: 0 }, whole = 1, homeAt = null;
  /* the whole canvas in the middle of what is left uncovered */
  function showWhole() {
    s = whole;
    tx = opts && opts.homeLeft && opts.homeLeft() ? 0 : pad.left + (view.clientWidth - pad.left - pad.right - natW * s) / 2;
    ty = pad.top + (opts && opts.wholeHome ? Math.min(opts.homeTop ? opts.homeTop() : Infinity, Math.max(0, (view.clientHeight - pad.top - natH * s) / 2)) : 0);
  }
  function goHome() {
    if (opts && opts.wholeHome) showWhole();
    else { s = start; tx = pad.left; ty = pad.top; }
    apply();
    homeAt = { s: s, tx: tx, ty: ty };
  }
  function atHome() { return !!homeAt && homeAt.s === s && homeAt.tx === tx && homeAt.ty === ty; }
  function panRoom() {
    return natW * s > view.clientWidth + 1
      || natH * s > view.clientHeight + 1;
  }
  /* opts.mapOnly: a drag inside is always the diagram's and one
     outside always the page's. Without it the box hands a
     vertical drag to the page while there is no pan room */
  function ownsTouch() {
    /* only wider than its box: sideways is the diagram's, up and
       down stay the page's */
    if (start > fit && natH * s <= view.clientHeight + 1) return false;
    return !!(opts && opts.mapOnly) || panRoom();
  }
  function apply() {
    /* half a screen of overscroll room on every side: at the
       fitted scale the canvas is exactly the viewport's width,
       so a hard edge clamp locked left-right pan in the
       initial state while vertical pan (the capped height)
       worked. The margin lets the diagram shift sideways
       from the start — e.g. out from under the plan window —
       and the 初期位置 button brings it back */
    var mx = Math.round(view.clientWidth / 2);
    var my = Math.round(view.clientHeight / 2);
    /* zoomed out below fit the canvas is smaller than the
       viewport and the lower bound above would pass 0,
       pushing the diagram away from the origin even at the
       home position: the clamp range always includes 0 */
    /* a whole view centred beside the plan window sits right of the middle */
    if (opts && opts.inset) mx = Math.max(mx, Math.round(view.clientWidth - natW * s));
    var edge = opts && opts.edgeRoom ? opts.edgeRoom() : null;
    if (edge != null) {
      /* only this far past an edge, or past the middle of a
         view that the whole canvas fits into */
      mx = Math.max(0, Math.round((view.clientWidth - natW * s) / 2)) + edge;
      my = Math.max(0, Math.round((view.clientHeight - natH * s) / 2)) + edge;
    }
    tx = Math.min(mx, Math.max(Math.min(0, view.clientWidth - natW * s - mx), tx));
    /* what lies over the top or bottom edge can be pulled clear of */
    var over = opts && opts.over ? opts.over() : { top: 0, bottom: 0 };
    var up = view.clientHeight - natH * s - my, down = my;
    if (over.top) down = Math.max(down, over.top + 40);
    if (over.bottom) up = Math.min(up, view.clientHeight - natH * s - over.bottom - 40);
    ty = Math.min(down, Math.max(Math.min(0, up), ty));
    /* never rewrite the same transform: a same-value write
       still invalidates the canvas's rendering, and a drag
       held against the canvas edge would repaint (and
       judder) on every move for no movement at all */
    var tf = "translate(" + tx + "px, " + ty + "px) scale(" + s + ")";
    if (tf !== lastTransform) {
      lastTransform = tf;
      canvas.style.transform = tf;
    }
    seenW = view.clientWidth; seenH = view.clientHeight;
    if (opts && opts.onView) opts.onView(s, tx, pad.left, natW);
    if (zout && zout.disabled !== (s <= min * 1.001)) zout.disabled = s <= min * 1.001;
    if (zin && zin.disabled !== (s >= max * 0.999)) zin.disabled = s >= max * 0.999;
    /* with no pan room the browser scrolls the page itself
       (pan-y); with pan room (zoomed in, or a canvas taller
       than its capped viewport even at fit) the box owns
       the gesture outright (none) */
    var ta = ownsTouch() ? "none" : "pan-y";
    if (view.style.touchAction !== ta) view.style.touchAction = ta;
  }
  function measure() {
    if (opts && opts.natWidth) canvas.style.width = opts.natWidth(view.clientWidth) + "px";
    var was = natW;
    natW = canvas.offsetWidth; natH = canvas.offsetHeight;
    /* a reader's own view keeps its size when the canvas's changes */
    if (was && opts && opts.wholeHome) s *= was / natW;
    if (opts && opts.inset) pad = opts.inset();
    fit = (view.clientWidth - pad.left - pad.right) / natW;
    /* the fitted whole view is 100%: zooming out below it is
       allowed down to 50% of fit, on every path (buttons,
       ctrl+wheel, pinch) */
    max = Math.max(fit * 3, opts && opts.readable ? 2 * opts.readable(fit) : 0, opts && opts.minMaxScale
      ? (typeof opts.minMaxScale === "function" ? opts.minMaxScale(natW) : opts.minMaxScale) : 0);
    /* the fitted height is a floor, not the height: a
       viewport stretched taller by its card (the wide
       layout tab) keeps that height, and apply() clamps
       the pan against the real clientHeight either way */
    view.style.height = "";
    /* a canvas too wide to be read when it fits starts at a
       readable size instead, and is panned */
    start = Math.max(fit, opts && opts.readable ? opts.readable(fit) : 0);
    var fitH = Math.round(natH * fit);
    if (start > fit) fitH = Math.ceil(natH * start);
    if (opts && opts.maxFitHeight) fitH = Math.min(fitH, opts.maxFitHeight());
    if (opts && opts.fitHeight) fitH = opts.fitHeight();
    view.style.minHeight = fitH + "px";
    whole = opts && opts.inset
      ? Math.min(fit, (view.clientHeight - pad.top) / natH) : fit;
    min = Math.min(fit * 0.5, whole);
  }
  function init() {
    if (ready || !view.clientWidth) return;
    ready = true;
    measure();
    goHome();
    /* zoom to ns keeping the canvas point under (cx, cy) —
       viewport coordinates — under that same point */
    function zoomAt(ns, cx, cy) {
      if (opts && opts.onUse) opts.onUse();
      ns = Math.min(max, Math.max(min, ns));
      if (ns === s) { apply(); return; }
      tx = cx - (cx - tx) * ns / s;
      ty = cy - (cy - ty) * ns / s;
      s = ns;
      apply();
    }
    function zoomStep(f) {
      /* the middle of what can be seen: a window may cover a side */
      if (opts && opts.inset) pad = opts.inset();
      zoomAt(s * f, pad.left + (view.clientWidth - pad.left - pad.right) / 2,
        pad.top + (view.clientHeight - pad.top) / 2);
    }
    if (zin) zin.addEventListener("click", function () { zoomStep(1.3); });
    if (zout) zout.addEventListener("click", function () { zoomStep(1 / 1.3); });
    if (zfit) zfit.addEventListener("click", function () {
      showWhole();
      apply();
    });
    /* back to the initial position (top-left) at the current
       scale; 全体表示 above also resets the scale to the fit */
    if (zhome) zhome.addEventListener("click", function () {
      if (opts && opts.inset) { goHome(); return; }
      tx = 0; ty = 0; apply();
    });
    /* a trackpad pinch arrives as ctrl+wheel: inside the
       viewport it zooms the diagram around the cursor (the
       document-level handler still swallows it everywhere
       else, and this one stops it reaching that handler
       only by having already zoomed — the page itself never
       zooms either way) */
    view.addEventListener("wheel", function (e) {
      /* a horizontal wheel (trackpad side-swipe, tilt wheel)
         scrolls the diagram sideways, in the initial state
         too */
      if (!e.ctrlKey && Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        e.preventDefault();
        var k = e.deltaMode === 1 ? 33 : 1;
        tx -= e.deltaX * k;
        ty -= e.deltaY * k;
        apply();
        return;
      }
      if (!e.ctrlKey) {
        /* zoomed in, the wheel goes through the canvas first and
           then on to the page, like any box that scrolls */
        if (!(opts && opts.wheelPans && opts.wheelPans())) return;
        var room = e.deltaY > 0 ? natH * s + ty - view.clientHeight : pad.top - ty;
        if (natH * s <= view.clientHeight + 1 || room < 1) return;
        e.preventDefault();
        ty -= Math.sign(e.deltaY) * Math.min(room, Math.abs(e.deltaY) * (e.deltaMode === 1 ? 33 : 1));
        apply();
        return;
      }
      e.preventDefault();
      var d = e.deltaY * (e.deltaMode === 1 ? 33 : 1);
      var f = Math.min(1.3, Math.max(1 / 1.3, Math.exp(-d * 0.01)));
      var rect = view.getBoundingClientRect();
      zoomAt(s * f, e.clientX - rect.left, e.clientY - rect.top);
    }, { passive: false });
    /* one pointer pans (the drag below); two pointers pinch:
       the scale follows the finger distance from where the
       pinch started, anchored on the pinch centre, inside
       the same 50%..3x range as the buttons, so buttons,
       fit and pan all keep reading the one s/tx/ty state.
       The page-level pinch stays suppressed (see the top of
       the script) — only this viewport's own scale moves.
       Zoomed in, touch-action: none keeps the browser from
       taking any of the gesture as a page scroll: the drag
       pans like a map and stops at the canvas edge. At fit
       the box is pan-y instead: a one-finger vertical drag
       never reaches this code as moves at all — the browser
       scrolls natively and cancels the pointer — while a
       pinch (excluded from pan-y) still does. The
       touchstart guard covers engines that ignore pan-y
       and would otherwise claim the pinch as a page zoom:
       a second finger landing on the box is always ours */
    var pointers = {}, pointerIds = [];
    var drag = null, pinch = null, pinchEndedAt = 0, dragEndedAt = 0;
    view.addEventListener("touchstart", function (e) {
      if (e.touches.length > 1) e.preventDefault();
    }, { passive: false });
    /* zoomed in, the gesture is the box's alone: stop any
       native page scroll an engine that ignores
       touch-action: none would otherwise run alongside the
       pan. At fit this stays out of the way and the native
       scroll is the whole gesture, as before */
    view.addEventListener("touchmove", function (e) {
      if (ownsTouch()) e.preventDefault();
    }, { passive: false });
    /* pointer positions are plain client coordinates: the
       page does not scroll during a zoomed-in gesture, so
       client deltas are the finger's own travel */
    function viewPoint(px, py) {
      var rect = view.getBoundingClientRect();
      return { x: px - rect.left, y: py - rect.top };
    }
    function startDrag(id, p) {
      drag = { id: id, x: p.x, y: p.y, sx: p.x, sy: p.y, moved: false };
    }
    function startPinch() {
      var a = pointers[pointerIds[0]], b = pointers[pointerIds[1]];
      var c = viewPoint((a.x + b.x) / 2, (a.y + b.y) / 2);
      pinch = { idA: pointerIds[0], idB: pointerIds[1],
                dist: Math.hypot(b.x - a.x, b.y - a.y) || 1,
                s0: s, tx0: tx, ty0: ty, cx0: c.x, cy0: c.y };
      drag = null;
      /* a canvas with its own one-pointer drag (the floor
         plan's machines) cancels it when the pinch takes
         the gesture over */
      if (opts && opts.onPinchStart) opts.onPinchStart();
    }
    view.addEventListener("pointerdown", function (e) {
      if (pointers[e.pointerId]) return;
      /* the right button opens the browser's menu, which can
         swallow the release and leave the pan stuck on */
      if (e.pointerType === "mouse" && e.button === 2) return;
      pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
      pointerIds.push(e.pointerId);
      /* an interactive target (a placed machine) keeps its
         own drag: the pointer is tracked so a second finger
         can still pinch, but it neither pans nor captures —
         capture would retarget the machine's click */
      /* a pan gate (the floor plan's space key) can refuse
         the one-pointer pan outright: the pointer is still
         tracked for a pinch, but the gesture belongs to
         the canvas's own handling (range selection) */
      var gated = pointerIds.length === 1
        && opts && opts.panGate && !opts.panGate(e);
      var interactive = pointerIds.length === 1
        && (gated || (opts && opts.interactive && opts.interactive(e)));
      if (!interactive) {
        try { view.setPointerCapture(e.pointerId); } catch (err) {}
        view.classList.add("drag");
      }
      if (pointerIds.length === 2) startPinch();
      else if (pointerIds.length === 1 && !interactive) startDrag(e.pointerId, pointers[e.pointerId]);
    });
    /* move/up on the window: captured pointers bubble here
       anyway, and an uncaptured interactive pointer that
       leaves the box still ends (and pinches) correctly */
    var live = new AbortController(), onWindow = { signal: live.signal };
    window.addEventListener("pointermove", function (e) {
      /* a rebuilt diagram replaces this viewport: let the old one go */
      if (!view.isConnected) { live.abort(); return; }
      var p = pointers[e.pointerId];
      if (!p) return;
      if (opts && opts.onUse) opts.onUse();
      p.x = e.clientX; p.y = e.clientY;
      if (pinch && (e.pointerId === pinch.idA || e.pointerId === pinch.idB)) {
        var a = pointers[pinch.idA], b = pointers[pinch.idB];
        if (!a || !b) return;
        var c = viewPoint((a.x + b.x) / 2, (a.y + b.y) / 2);
        var ns = Math.min(max, Math.max(min,
          pinch.s0 * Math.hypot(b.x - a.x, b.y - a.y) / pinch.dist));
        /* from the pinch's starting state, not incrementally,
           so hitting the 50%/3x clamp mid-pinch and coming
           back does not drift */
        tx = c.x - (pinch.cx0 - pinch.tx0) * ns / pinch.s0;
        ty = c.y - (pinch.cy0 - pinch.ty0) * ns / pinch.s0;
        s = ns;
        apply();
        return;
      }
      if (!drag || e.pointerId !== drag.id) return;
      /* map pan, incremental so reversing at the edge
         pans back at once: the canvas takes the finger's
         travel and apply() clamps it at the edges. Travel
         past an edge goes nowhere — the page does not
         scroll while zoomed in (at fit scale a touch drag
         is the browser's native scroll and never gets
         here as moves) */
      tx += p.x - drag.x;
      ty += p.y - drag.y;
      if (Math.abs(p.x - drag.sx) + Math.abs(p.y - drag.sy) > 6) drag.moved = true;
      drag.x = p.x; drag.y = p.y;
      apply();
    }, onWindow);
    function endPointer(e) {
      if (!pointers[e.pointerId]) return;
      delete pointers[e.pointerId];
      pointerIds = pointerIds.filter(function (id) { return id !== e.pointerId; });
      if (pinch && (e.pointerId === pinch.idA || e.pointerId === pinch.idB)) {
        pinch = null;
        pinchEndedAt = Date.now();
        /* the finger still down carries on as a pan from
           where it is, so the view does not jump */
        if (pointerIds.length === 1) startDrag(pointerIds[0], pointers[pointerIds[0]]);
      } else if (drag && e.pointerId === drag.id) {
        /* no fling on release: the canvas stops where
           the finger leaves it */
        if (drag.moved) dragEndedAt = Date.now();
        drag = null;
      }
      if (!pointerIds.length) view.classList.remove("drag");
    }
    window.addEventListener("pointerup", endPointer, onWindow);
    window.addEventListener("pointercancel", endPointer, onWindow);
    /* lifting the fingers after a pinch must not click
       whatever sits under them in the canvas; on an
       interactive canvas a pan drag must not click either
       (it would place a machine where the pan ended) */
    view.addEventListener("click", function (e) {
      if (Date.now() - pinchEndedAt < 400
          || (opts && opts.suppressClickAfterDrag
              && Date.now() - dragEndedAt < 400)) {
        /* one suppressed click only: a deliberate click
           right after must still land */
        pinchEndedAt = 0; dragEndedAt = 0;
        e.preventDefault();
        e.stopPropagation();
      }
    }, true);
    apply();
  }
  if (view.clientWidth) init();
  else if ("IntersectionObserver" in window) {
    var io = new IntersectionObserver(function (entries) {
      for (var i = 0; i < entries.length; i++) {
        if (entries[i].isIntersecting) { init(); if (ready) { io.disconnect(); break; } }
      }
    });
    io.observe(view);
  }
  return {
    init: init,
    ready: function () { return ready; },
    scale: function () { return s; },
    isFit: function () { return ready && s <= fit * 1.001; },
    /* back to the fitted whole view, remeasuring first (the
       viewport width or the canvas height may have changed) */
    refit: function () {
      if (!ready) { init(); return; }
      if (!view.clientWidth) return;
      measure();
      goHome();
    },
    /* what covers the viewport changed: a view the reader has
       not moved follows it, any other stays put */
    coverChanged: function () {
      if (!ready || !view.clientWidth) return;
      var still = atHome();
      measure();
      if (still) { goHome(); return; }
      /* a turned phone or a resized window: what was in the
         middle stays there */
      tx += (view.clientWidth - seenW) / 2;
      ty += (view.clientHeight - seenH) / 2;
      apply();
    },
    /* remeasure without touching the reader's zoom or pan
       (late webfonts can change the canvas height): the
       scale is only clamped back inside the 50%..3x range */
    remeasure: function () {
      if (!ready) { init(); return; }
      if (!view.clientWidth) return;
      measure();
      s = Math.min(max, Math.max(min, s));
      apply();
    },
    /* up or down by dy, as far as the view goes; 0 only puts a
       view back in range once nothing lies over it any more */
    shift: function (dy) {
      if (!ready || !view.clientWidth) return;
      var still = atHome();
      ty += dy;
      apply();
      /* not the reader's own move */
      if (still) homeAt = { s: s, tx: tx, ty: ty };
    },
    /* the least pan that shows this part of the canvas (fractions
       of its size), zoomed out as far as it needs to be whole */
    reveal: function (l, t, r, b) {
      if (!ready || !view.clientWidth) return;
      if (opts && opts.inset) pad = opts.inset();
      if (tx + l * natW * s > pad.left - 2 && tx + r * natW * s < view.clientWidth - pad.right + 2
          && ty + t * natH * s > pad.top - 2 && ty + b * natH * s < view.clientHeight + 2) return;
      var w = view.clientWidth - pad.left - pad.right - 48, h = view.clientHeight - pad.top - 48;
      s = Math.max(Math.min(s, whole), Math.min(s, w / ((r - l) * natW), h / ((b - t) * natH)));
      function into(at, from, to, lo, hi) {
        if (at + to > hi) at = hi - to;
        return at + from < lo ? lo - from : at;
      }
      tx = into(tx, l * natW * s, r * natW * s, pad.left + 24, view.clientWidth - pad.right - 24);
      ty = into(ty, t * natH * s, b * natH * s, pad.top + 24, view.clientHeight - 24);
      apply();
    },
    /* bring the canvas y to the viewport's top. From the
       fitted view of a shrunk diagram (fit below natural
       size) the scale first steps up to natural size — still
       inside the 3x-fit ceiling — because the step would
       otherwise stay unreadably small; an already-zoomed
       view keeps its scale. Returns false before the view
       has a size. */
    panToCanvasY: function (y, x, w) {
      if (!ready) return false;
      if (opts && opts.inset) pad = opts.inset();
      /* the whole width w, while that can still be read */
      if ((s <= fit * 1.001 || s < 0.7) && s < 1)
        s = Math.min(max, 1, Math.max(0.7, w ? (view.clientWidth - pad.left - pad.right - 16) / w : 1));
      ty = pad.top - y * s;
      /* a step in the far column also pans horizontally to
         its left edge (apply clamps to the canvas) */
      if (x != null) tx = pad.left + 8 - x * s;
      apply();
      return true;
    }
  };
}
