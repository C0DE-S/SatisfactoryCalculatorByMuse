/* the save button belongs to the layout tab alone, and only
   once a tree exists; every place that changes either fact
   (tab switch, generation, restore) funnels through here */
function syncSaveBar() {
  var sa = document.getElementById("layout-save");
  var show = currentTab === "layout" && !!layoutSnapshot;
  if (sa) sa.hidden = !show;
  document.body.classList.toggle("save-bar-on", show);
}

/* the column-swap button belongs to the layout tab alone
   (wide screens only, by CSS); the swapped class it drives
   is applied whatever the tab, so the restored preference
   is already in place when the layout tab first shows.
   Swapping keeps both column widths, so the diagram's size,
   pan and zoom carry over untouched and no refit is needed */
function syncSwapBar() {
  var sw = document.getElementById("layout-swap");
  if (sw) sw.hidden = currentTab !== "layout";
  var btn = document.getElementById("btn-swap-columns");
  if (btn) btn.setAttribute("aria-pressed", layoutSwapped ? "true" : "false");
  document.getElementById("tab-layout").classList.toggle("swapped", layoutSwapped);
}
document.getElementById("btn-swap-columns").addEventListener("click", function () {
  layoutSwapped = !layoutSwapped;
  saveState();
  /* the button mirrors the plan window to the other side:
     a dragged position is dropped so the window lands on
     the mirrored side's default spot */
  var win = document.getElementById("layout-plan-window");
  if (win) { win.style.left = ""; win.style.top = ""; win.style.right = ""; }
  syncSwapBar();
  layoutCoverChanged();
});
syncSwapBar();

/* the movable, minimisable windows — the layout plan over
   the diagram and the floor plan controls over the grid,
   one shared treatment: drag the head to move, the − / ＋
   button folds to the head alone. Position and folded
   state are this session's only (the saved format does
   not change); the window is an overlay, so neither
   moving nor folding shifts what is under it */
function setupModalWindow(winId, headId, minBtnId, boxId, label, canDrag, onChange) {
  var win = document.getElementById(winId);
  var head = document.getElementById(headId);
  var minBtn = document.getElementById(minBtnId);
  if (!win || !head || !minBtn) return null;
  function setMinimized(min) {
    win.classList.toggle("minimized", min);
    minBtn.textContent = min ? "開く" : "閉じる";
    minBtn.setAttribute("aria-expanded", min ? "false" : "true");
    minBtn.setAttribute("aria-label", label + (min ? "を開く" : "を閉じる"));
  }
  /* on a phone the window would cover the diagram / grid,
     so it starts folded to its head; the head stays
     tappable */
  if (window.matchMedia("(max-width: 1023px)").matches) setMinimized(true);
  minBtn.addEventListener("click", function () {
    setMinimized(!win.classList.contains("minimized"));
    if (onChange) onChange();
  });
  var drag = null;
  head.addEventListener("pointerdown", function (e) {
    if (e.target.closest("button")) return;
    if (canDrag && !canDrag()) return; /* plain panel */
    var box = document.getElementById(boxId);
    var wr = win.getBoundingClientRect(), br = box.getBoundingClientRect();
    drag = { id: e.pointerId, dx: e.clientX - wr.left, dy: e.clientY - wr.top,
             box: box, br: br };
    try { head.setPointerCapture(e.pointerId); } catch (err) {}
    win.classList.add("dragging");
    e.preventDefault();
  });
  head.addEventListener("pointermove", function (e) {
    if (!drag || e.pointerId !== drag.id) return;
    var box = drag.box;
    var maxL = Math.max(0, box.clientWidth - win.offsetWidth);
    var maxT = Math.max(0, box.clientHeight - win.offsetHeight);
    var l = Math.min(maxL, Math.max(0, e.clientX - drag.br.left - drag.dx));
    var tp = Math.min(maxT, Math.max(0, e.clientY - drag.br.top - drag.dy));
    win.style.left = l + "px"; win.style.top = tp + "px"; win.style.right = "auto";
  });
  function endDrag(e) {
    if (!drag || e.pointerId !== drag.id) return;
    drag = null;
    win.classList.remove("dragging");
    if (onChange) onChange();
  }
  head.addEventListener("pointerup", endDrag);
  head.addEventListener("pointercancel", endDrag);
  /* a narrower viewport must not strand the window
     outside its box: pull a dragged position back inside */
  window.addEventListener("resize", function () {
    if (!win.style.left) return;
    var box = document.getElementById(boxId);
    var l = parseFloat(win.style.left), tp = parseFloat(win.style.top);
    var maxL = Math.max(0, box.clientWidth - win.offsetWidth);
    var maxT = Math.max(0, box.clientHeight - win.offsetHeight);
    win.style.left = Math.min(maxL, Math.max(0, l)) + "px";
    win.style.top = Math.min(maxT, Math.max(0, tp)) + "px";
  });
  return { setMinimized: setMinimized };
}
var planWinCtrl = setupModalWindow("layout-plan-window", "layout-plan-head", "btn-plan-min",
  "tab-layout", "配置プラン", function () {
    var stages = document.getElementById("layout-stages");
    return !!(stages && stages.children.length);
  }, layoutCoverChanged);
var floorWinCtrl = setupModalWindow("floor-window", "floor-window-head",
  "btn-floor-min", "tool-floor", "配置レイアウトの操作",
  function () { return !fpNarrow(); }, /* on a phone it stays under its button */
  function () { fpSyncOpen(); fpCoverChanged(); });
function fpNarrow() { return window.matchMedia("(max-width: 1023px)").matches; }
document.getElementById("fp-open").addEventListener("click", function () {
  floorWinCtrl.setMinimized(!floorWindowFolded());
  fpSyncOpen();
});
function floorWindowFolded() { return document.getElementById("floor-window").classList.contains("minimized"); }
function fpSyncOpen() {
  var btn = document.getElementById("fp-open"), folded = floorWindowFolded();
  btn.setAttribute("aria-expanded", folded ? "false" : "true");
  btn.textContent = folded ? "機械・設定を開く" : "機械・設定を閉じる";
}
fpSyncOpen();
/* picking a machine (or a no-place area) on a phone folds
   the controls window away so the grid is tappable at
   once; on a wide screen the window stays where it is */
function fpFoldWindowForPick() {
  if (floorWinCtrl && fpNarrow()) {
    floorWinCtrl.setMinimized(true);
    fpSyncOpen();
  }
}

/* under the calc totals: the power the plan's fuel targets
   give when burned, and what its own power plants give */
function powerNoteHtml(plan, totals) {
  var lines = [], sum = totals.generatedMw || 0, pump = 0;
  if (sum > 0) lines.push("核廃棄物を作る原子力発電所：" + fmtMw(sum) + " MW");
  targetList().forEach(function (t) {
    var f = powerFuel(t.id);
    var rate = plan.demands ? plan.demands[t.id] || 0 : t.id === state.target ? plan.rate : 0;
    if (!f || !(rate > 0)) return;
    var mw = fuelMw(f, rate), gp = generatorPlan(f, mw, 1);
    sum += mw;
    pump += pumpMw(gp.water);
    lines.push(ITEMS[f.id].ja + " " + fmt(rate) + " " + unit(f.id) + "：" + GENERATORS[f.gen].ja
      + " " + gp.count + "台（" + generatorClockText(gp.clock) + "）で " + fmtMw(mw) + " MW"
      + (gp.water > 0 ? "、発電機の水 " + fmt(gp.water) + " m³/分" : "")
      + (gp.waste > 0 ? "、" + ITEMS[f.waste].ja + " " + fmt(gp.waste) + " 個/分" : ""));
  });
  if (!lines.length) return "";
  var net = sum - totals.mw - pump;
  return '<div class="gen-note"><div class="k">発電できる電力</div><div class="v num">' + fmtMw(sum)
    + '<span class="u">MW</span></div><div class="note">この工場' + (pump > 0 ? "と発電機の揚水" : "") + "の消費 "
    + fmtMw(totals.mw + pump) + " MWを引いて " + fmtSignedMw(net) + " MW</div>"
    + lines.map(function (l) { return "<p>" + esc(l) + "</p>"; }).join("") + "</div>";
}
/* rounded up to what the game takes, so the generators never
   fall short of the MW they are meant to give */
function generatorClockText(clock) { return fmt(Math.max(CLOCK_MIN * 100, Math.ceil(clock * 1e6 - 1e-4) / 1e4)) + "%"; }
function fmtSignedMw(n) { return n < 0 ? "−" + fmtMw(-n) : fmtMw(n); }
function switchTab(name) {
  /* 「元に戻す」 belongs to the tab where the change was made */
  if (name !== currentTab) dropUndoToast();
  currentTab = name;
  saveState();
  document.getElementById("tab-calc").hidden = name !== "calc";
  document.getElementById("tab-layout").hidden = name !== "layout";
  document.getElementById("tab-alt").hidden = name !== "alt";
  document.getElementById("tab-depot").hidden = name !== "depot";
  document.getElementById("tab-tools").hidden = name !== "tools";
  syncSaveBar();
  syncSwapBar();
  document.getElementById("tabbtn-calc").setAttribute("aria-selected", name === "calc" ? "true" : "false");
  document.getElementById("tabbtn-layout").setAttribute("aria-selected", name === "layout" ? "true" : "false");
  document.getElementById("tabbtn-alt").setAttribute("aria-selected", name === "alt" ? "true" : "false");
  document.getElementById("tabbtn-depot").setAttribute("aria-selected", name === "depot" ? "true" : "false");
  document.getElementById("tabbtn-tools").setAttribute("aria-selected", name === "tools" ? "true" : "false");
  document.querySelectorAll(".tab-btn").forEach(function (b) {
    b.tabIndex = b.getAttribute("aria-selected") === "true" ? 0 : -1;
  });
  window.scrollTo(0, 0);
  /* the diagram viewport only has a size (so can fit itself)
     once the layout tab is visible; entering also re-places
     the plan when the measured width picks a different
     column set than the estimate generation used */
  if (name === "layout") {
    renderLayoutActions();
    relayoutDiagram();
    applyCrossGaps();
    setupLayoutView();
    fitGuideColumns();
  }
  /* the depot list is re-rendered on entry; the GitHub side is
     fetched once per session (the refresh button refetches) */
  if (name === "alt") {
    renderProgressView();
    if (progressView === "mam") { if (mamDirty) renderMam(); }
    else if (altDirty) renderAlt();
  }
  if (name === "tools") { if (toolsDirty) renderToolsAll(); else renderToolOfPlan(); }
  if (name === "depot") {
    if (ghConfigured() && ghTreeIndex === null) ghLoadTreeList();
    renderDepotList();
  }
}
/* a message is about the tab being left */
document.querySelector(".tabs").addEventListener("click", function () { showToast(""); }, true);
document.getElementById("tabbtn-calc").addEventListener("click", function () { switchTab("calc"); });
document.getElementById("tabbtn-layout").addEventListener("click", function () { switchTab("layout"); });
document.getElementById("tabbtn-alt").addEventListener("click", function () { switchTab("alt"); });
document.getElementById("tabbtn-depot").addEventListener("click", function () { switchTab("depot"); });
document.getElementById("tabbtn-tools").addEventListener("click", function () { switchTab("tools"); });
/* the tab bar is one Tab stop; arrows, Home and End move in it */
document.querySelector(".tabs").addEventListener("keydown", function (e) {
  if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
  var btns = Array.prototype.slice.call(this.querySelectorAll(".tab-btn"));
  var i = btns.indexOf(e.target), n = btns.length;
  var to = { ArrowRight: (i + 1) % n, ArrowLeft: (i + n - 1) % n, Home: 0, End: n - 1 }[e.key];
  if (i < 0 || to === undefined) return;
  e.preventDefault();
  e.stopPropagation(); /* not also a nudge of the floor plan's selection */
  btns[to].click();
  btns[to].focus();
});
document.querySelectorAll('.tab-btn[aria-selected="false"]').forEach(function (b) { b.tabIndex = -1; });
var gotoCalcBtn = document.getElementById("btn-goto-calc");
if (gotoCalcBtn) gotoCalcBtn.addEventListener("click", function () { switchTab("calc"); });
