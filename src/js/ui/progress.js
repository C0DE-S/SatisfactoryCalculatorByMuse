/* standing explanations folded behind a head button (calc /
   alt tabs): same toggle behaviour as the layout legend */
document.querySelectorAll(".fold-head").forEach(function (btn) {
  btn.addEventListener("click", function () {
    var open = btn.getAttribute("aria-expanded") === "true";
    btn.setAttribute("aria-expanded", open ? "false" : "true");
    var body = btn.parentElement.querySelector(".legend-body");
    if (body) body.hidden = open;
  });
});

/* ---------- progress tab: alternate recipes ---------- */
var LOCK_SVG = '<svg class="lock-ic" viewBox="0 0 24 24" width="12" height="12" focusable="false" aria-hidden="true"><path d="M12 2a5 5 0 0 0-5 5v3H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2h-1V7a5 5 0 0 0-5-5zm-3 8V7a3 3 0 1 1 6 0v3H9z" fill="currentColor"/></svg>';
/* an alternate above the current tier cap is locked: shown with
   a padlock and its required tier, and not tappable. It turns
   back into a plain unacquired card on its own when the tier
   rises or the cap is lifted. */
function altTierLocked(r) { return (ALT_TIER[r.id] || 0) > tierCap(); }
/* one foldable group of cards, shared by the two progress
   lists: the item picker's tier group with a done count */
function progressGroup(title, done, total, open, onToggle) {
  var sec = document.createElement("div");
  sec.className = "tier";
  var head = document.createElement("button");
  head.type = "button";
  head.className = "tier-head";
  head.setAttribute("aria-expanded", open ? "true" : "false");
  head.innerHTML = '<span class="tname">' + esc(title) + '</span>'
    + '<span class="tcount">' + done + " / " + total + "</span>"
    + '<span class="chev" aria-hidden="true"><svg viewBox="0 0 20 20" width="20" height="20" focusable="false"><path d="M4 6.5 L16 6.5 L10 15 Z" fill="currentColor"/></svg></span>';
  var body = document.createElement("div");
  body.className = "tier-body";
  body.hidden = !open;
  head.addEventListener("click", function () {
    var now = head.getAttribute("aria-expanded") !== "true";
    onToggle(now);
    head.setAttribute("aria-expanded", now ? "true" : "false");
    body.hidden = !now;
  });
  var grid = document.createElement("div");
  grid.className = "alt-grid";
  body.appendChild(grid);
  sec.appendChild(head);
  sec.appendChild(body);
  return { el: sec, body: body, grid: grid };
}
/* a redraw replaces the pressed card: hand focus to the new one */
function refocusCard(rootId, cardId) {
  var el = document.querySelector("#" + rootId + ' [data-card="' + cardId + '"]');
  if (el) el.focus({ preventScroll: true });
}
/* search text and names compared without regard to width, case
   or hiragana / katakana */
function searchFold(v) {
  return v.normalize("NFKC").toLowerCase()
    .replace(/[\u3041-\u3096]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) + 0x60); });
}
var altOpen = {}; /* tier -> open, once the person has folded it */
function renderAlt() {
  if (currentTab !== "alt") { altDirty = true; return; }
  altDirty = false;
  var grid = document.getElementById("alt-grid");
  var empty = document.getElementById("alt-empty");
  if (!grid) return;
  /* the progress bar counts only the alternates at or below
     the current tier cap (all of them while the cap is
     lifted); the table's second standard recipes need no
     hard drive and are not listed */
  var list = ALT_RECIPES.filter(function (r) { return !r.std; });
  var cap = tierCap();
  var inScope = list.filter(function (r) { return (ALT_TIER[r.id] || 0) <= cap; });
  var got = inScope.filter(function (r) { return altAcquired[r.id]; }).length;
  var total = inScope.length;
  var countEl = document.getElementById("alt-count");
  var totalEl = document.getElementById("alt-total");
  var barEl = document.getElementById("alt-bar");
  var wrapEl = document.getElementById("alt-bar-wrap");
  if (countEl) countEl.textContent = got;
  if (totalEl) totalEl.textContent = "/ " + total;
  var pct = total ? Math.round(got / total * 100) : 0;
  if (barEl) barEl.style.width = pct + "%";
  if (wrapEl) wrapEl.setAttribute("aria-valuenow", String(pct));
  var q = searchFold(altSearch).split(/\s+/).filter(Boolean);
  var visible = list.filter(function (r) {
    var isGot = !!altAcquired[r.id];
    if (altFilter === "got" && !isGot) return false;
    if (altFilter === "not" && isGot) return false;
    if (!q.length) return true;
    var outItem = ITEMS[r.out];
    var hay = [r.ja, r.en, outItem ? outItem.ja : "", outItem ? outItem.en : ""].join(" ");
    Object.keys(r.in).forEach(function (k) { if (ITEMS[k]) hay += " " + ITEMS[k].ja + " " + ITEMS[k].en; });
    hay = searchFold(hay);
    return q.every(function (w) { return hay.indexOf(w) !== -1; });
  });
  grid.innerHTML = "";
  /* the cards are grouped under their required tier, youngest
     tier first; search / filter / the progress bar above all
     work on the same filtered list as before */
  var altTiers = [];
  var altByTier = {};
  visible.forEach(function (r) {
    var t = ALT_TIER[r.id] || 0;
    if (!altByTier[t]) { altByTier[t] = []; altTiers.push(t); }
    altByTier[t].push(r);
  });
  altTiers.sort(function (a, b) { return a - b; });
  /* the current tier starts open; a search or a filter shows
     every group it matched */
  var narrowed = !!q.length || altFilter !== "all";
  var nowTier = altTiers.filter(function (t) { return t <= state.tier; }).pop();
  altTiers.forEach(function (t) {
    var all = list.filter(function (r) { return (ALT_TIER[r.id] || 0) === t; });
    var group = progressGroup("ティア" + t,
      all.filter(function (r) { return altAcquired[r.id]; }).length, all.length,
      narrowed || (altOpen[t] != null ? altOpen[t] : t === nowTier),
      function (now) { if (!narrowed) altOpen[t] = now; });
    var g = group.grid;
    grid.appendChild(group.el);
    altByTier[t].forEach(function (r) {
    var outItem = ITEMS[r.out];
    var mc = MACHINES[r.m];
    var isGot = !!altAcquired[r.id];
    var inputsHtml = Object.keys(r.in).map(function (k) {
      return "<b>" + esc(ITEMS[k] ? ITEMS[k].ja : k) + "</b> " + fmt(r.in[k]);
    }).join(" ＋ ");
    var locked = altTierLocked(r);
    var b = document.createElement("button");
    b.type = "button";
    b.className = "alt-card" + (locked ? " locked" : "");
    b.setAttribute("data-card", r.id);
    b.setAttribute("aria-pressed", isGot ? "true" : "false");
    b.setAttribute("aria-label", r.ja + (locked ? "（ティア" + ALT_TIER[r.id] + "で解放）" : (isGot ? "（獲得済み）" : "（未獲得）")));
    b.innerHTML = '<span class="alt-card-top">' + iconImg(r.out, outItem ? outItem.ja : r.ja)
      + '<span class="alt-card-names"><span class="ja">' + esc(r.ja) + '</span><span class="en">' + esc(r.en) + '</span></span>'
      + '<span class="alt-badge">' + (locked ? LOCK_SVG + "ティア" + ALT_TIER[r.id] : (isGot ? "✓ 獲得済み" : "未獲得")) + '</span></span>'
      + '<span class="alt-card-meta"><span class="mach-tag">' + esc(mc ? mc.ja : r.m) + '</span><span style="font-size:12px;color:var(--muted)">生産物：' + esc(outItem ? outItem.ja : r.out) + '</span></span>'
      + '<span class="alt-card-io">' + inputsHtml + '<span class="arrow">→</span><b>' + esc(outItem ? outItem.ja : "") + "</b> " + fmt(r.outRate) + " " + unit(r.out) + "/台</span>";
    b.addEventListener("click", function () {
      if (locked) {
        showToast("「" + r.ja + "」はティア" + ALT_TIER[r.id] + "で解放されます。上の「現在のティア」を上げると登録できます。");
        return;
      }
      if (altFilter !== "all") historyCommitPending(); /* the toast below undoes this alone */
      if (altAcquired[r.id]) delete altAcquired[r.id]; else altAcquired[r.id] = true;
      saveState();
      markAltChanged();
      renderAlt();
      refocusCard("alt-grid", r.id);
      render();
      /* the card leaves a filtered list at once: say where it went */
      if (altFilter !== "all") showToast("「" + r.ja + "」を" + (altAcquired[r.id] ? "獲得済み" : "未獲得") + "にしました。", true);
    });
    g.appendChild(b);
    });
  });
  if (empty) {
    empty.hidden = visible.length !== 0;
    empty.textContent = q.length ? "条件に合う代替レシピがありません。"
      : altFilter === "got" ? "獲得済みの代替レシピはまだありません。「すべて」からカードを押して登録します。"
      : "未獲得の代替レシピはありません。";
  }
}
(function initAlt() {
  var searchEl = document.getElementById("alt-search");
  if (searchEl) searchEl.addEventListener("input", function () { altSearch = searchEl.value; renderAlt(); });
  document.querySelectorAll("[data-alt-filter]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      altFilter = btn.getAttribute("data-alt-filter") || "all";
      document.querySelectorAll("[data-alt-filter]").forEach(function (x) { x.setAttribute("aria-pressed", x === btn ? "true" : "false"); });
      renderAlt();
    });
  });
  var allBtn = document.getElementById("alt-all");
  if (allBtn) allBtn.addEventListener("click", function () {
    showConfirm({
      title: "すべて獲得済みにする",
      bodyHtml: "全ティアの代替レシピを、すべて獲得済みにします。",
      yesLabel: "すべて獲得済みにする",
      onYes: function () { historyCommitPending(); ALT_RECIPES.forEach(function (r) { altAcquired[r.id] = true; }); saveState(); markAltChanged(); renderAlt(); render(); showToast("すべて獲得済みにしました。", true); }
    });
  });
  var clearBtn = document.getElementById("alt-clear");
  if (clearBtn) clearBtn.addEventListener("click", function () {
    showConfirm({
      title: "獲得リストのリセット",
      bodyHtml: "獲得済みの代替レシピを、すべて未獲得に戻します。",
      yesLabel: "すべて未獲得に戻す",
      onYes: function () { historyCommitPending(); altAcquired = {}; saveState(); markAltChanged(); renderAlt(); render(); showToast("すべて未獲得に戻しました。", true); }
    });
  });
  /* the unacquired-alternates switch used to live here; it now
     sits under the depth slider in the calc tab and is bound by
     bindDepthBox() on every render, so there is nothing to wire
     up in this tab anymore */
  renderAlt();
})();

/* ---------- progress tab: MAM research ---------- */
var mamOpen = {}; /* tree name -> open; the first tree starts open */
var mamFilter = "all"; /* all / calc / todo */
/* the studies a recipe or a setting of the calculator waits for */
var MAM_IN_CALC = (function () {
  var used = {};
  function add(name) { var n = MAM_BY_NAME[name]; if (n) used[n.id] = true; }
  Object.keys(BASE_RESEARCH).forEach(function (id) { add(BASE_RESEARCH[id]); });
  Object.keys(ALT_ROUTES).forEach(function (id) { ALT_ROUTES[id].forEach(function (r) { add(r.r); }); });
  add(OC_RESEARCH);
  return used;
})();
function mamShown(n) {
  return mamFilter === "calc" ? !!MAM_IN_CALC[n.id] : mamFilter === "todo" ? !researchDone[n.id] : true;
}
/* what the game had to have finished before this one. Where
   any of several would do, nobody can tell which it was */
function finishPrereqs(name) {
  var added = 0;
  for (var pres = mamPrereqNames(name); pres.length === 1; pres = mamPrereqNames(pres[0])) {
    var node = MAM_BY_NAME[pres[0]];
    if (researchDone[node.id]) break;
    researchDone[node.id] = true;
    added++;
  }
  return added;
}
function renderMam() {
  if (currentTab !== "alt") { mamDirty = true; return; }
  mamDirty = false;
  var wrap = document.getElementById("mam-groups");
  if (!wrap) return;
  var done = MAM_NODES.filter(function (n) { return researchDone[n.id]; }).length;
  var countEl = document.getElementById("mam-count");
  var totalEl = document.getElementById("mam-total");
  var barEl = document.getElementById("mam-bar");
  var wrapEl = document.getElementById("mam-bar-wrap");
  if (countEl) countEl.textContent = done;
  if (totalEl) totalEl.textContent = "/ " + MAM_NODES.length;
  var pct = MAM_NODES.length ? Math.round(done / MAM_NODES.length * 100) : 0;
  if (barEl) barEl.style.width = pct + "%";
  if (wrapEl) wrapEl.setAttribute("aria-valuenow", String(pct));
  /* grouped by research tree, in the data's order; the groups
     open and close exactly like the item picker's tier groups */
  var trees = [], byTree = {};
  MAM_NODES.forEach(function (n) {
    if (!byTree[n.tree]) { byTree[n.tree] = []; trees.push(n.tree); }
    byTree[n.tree].push(n);
  });
  wrap.innerHTML = "";
  document.querySelectorAll("[data-mam-filter]").forEach(function (b) {
    b.setAttribute("aria-pressed", b.dataset.mamFilter === mamFilter ? "true" : "false");
  });
  trees.filter(function (tree) { return byTree[tree].some(mamShown); }).forEach(function (tree, ti) {
    var nodes = byTree[tree];
    var tDone = nodes.filter(function (n) { return researchDone[n.id]; }).length;
    var open = mamOpen[tree] != null ? mamOpen[tree] : ti === 0 || mamFilter === "calc";
    var group = progressGroup(mamTreeJa(tree), tDone, nodes.length, open,
      function (now) { mamOpen[tree] = now; });
    var grid = group.grid;
    nodes.filter(mamShown).forEach(function (n) {
      var isDone = !!researchDone[n.id];
      var b = document.createElement("button");
      b.type = "button";
      b.className = "alt-card";
      b.setAttribute("data-card", n.id);
      b.setAttribute("aria-pressed", isDone ? "true" : "false");
      b.setAttribute("aria-label", mamNodeJa(n.name) + (isDone ? "（完了）" : "（未完了）"));
      b.innerHTML = '<span class="alt-card-top"><span class="alt-card-names"><span class="ja">' + esc(mamNodeJa(n.name)) + '</span><span class="en">' + esc(n.name) + '</span></span>'
        + '<span class="alt-badge">' + (isDone ? "✓ 完了" : "未完了") + "</span></span>"
        + (MAM_IN_CALC[n.id] ? '<span class="mam-use">計算に使う</span>' : "")
        + '<span class="mam-meta"><b>素材</b>' + esc(mamLocalize(n.cost)) + "</span>"
        + '<span class="mam-meta"><b>解放</b>' + esc(mamLocalize(n.unlocks)) + "</span>"
        + '<span class="mam-meta"><b>前提</b>' + esc(mamLocalize(n.prereq)) + "</span>";
      b.addEventListener("click", function () {
        historyCommitPending(); /* its own step, for the notice's undo */
        var before = 0;
        if (researchDone[n.id]) delete researchDone[n.id];
        else { researchDone[n.id] = true; before = finishPrereqs(n.name); }
        saveState();
        markResearchChanged();
        renderMam();
        refocusCard("mam-groups", n.id);
        render();
        if (before) showToast("先に必要な研究" + before + "件も完了にしました。", true);
      });
      grid.appendChild(b);
    });
    /* a whole tree at once: over a hundred cards is too many
       to press one by one */
    var acts = document.createElement("div");
    acts.className = "group-acts";
    var bulk = document.createElement("button");
    var finish = tDone < nodes.length;
    bulk.type = "button";
    bulk.className = "alt-action";
    bulk.textContent = finish ? "この分野をすべて完了にする" : "この分野をすべて未完了に戻す";
    bulk.addEventListener("click", function () {
      showConfirm({
        title: mamTreeJa(tree),
        bodyHtml: "この分野の研究" + nodes.length + "件を、すべて" + (finish ? "完了にします。" : "未完了に戻します。"),
        yesLabel: finish ? "すべて完了にする" : "すべて未完了に戻す",
        onYes: function () {
          historyCommitPending(); /* its own undo step */
          nodes.forEach(function (n) { if (finish) researchDone[n.id] = true; else delete researchDone[n.id]; });
          saveState();
          markResearchChanged();
          renderMam();
          render();
          showToast("「" + mamTreeJa(tree) + "」を" + (finish ? "すべて完了にしました。" : "すべて未完了に戻しました。"), true);
        }
      });
    });
    acts.appendChild(bulk);
    if (mamFilter === "all") group.body.appendChild(acts); /* only where all it does is in view */
    wrap.appendChild(group.el);
  });
}
function renderProgressView() {
  var alt = progressView !== "mam";
  var aEl = document.getElementById("prog-alt");
  var mEl = document.getElementById("prog-mam");
  if (aEl) aEl.hidden = !alt;
  if (mEl) mEl.hidden = alt;
  var sa = document.getElementById("progsw-alt");
  var sm = document.getElementById("progsw-mam");
  if (sa) sa.setAttribute("aria-pressed", alt ? "true" : "false");
  if (sm) sm.setAttribute("aria-pressed", alt ? "false" : "true");
}
(function initProgress() {
  var sa = document.getElementById("progsw-alt");
  var sm = document.getElementById("progsw-mam");
  if (sa) sa.addEventListener("click", function () { if (progressView !== "alt") { progressView = "alt"; saveState(); renderProgressView(); if (altDirty) renderAlt(); } });
  if (sm) sm.addEventListener("click", function () { if (progressView !== "mam") { progressView = "mam"; saveState(); renderProgressView(); if (mamDirty) renderMam(); } });
  /* the progress tab's tier stepper: the same commit as the
     calc tab's copy; syncTierUI (inside commitTier) keeps both
     copies showing the same tier */
  var pMinus = document.getElementById("prog-tier-minus");
  if (pMinus) pMinus.addEventListener("click", function () { commitTier(state.tier - 1); });
  var pPlus = document.getElementById("prog-tier-plus");
  if (pPlus) pPlus.addEventListener("click", function () { commitTier(state.tier + 1); });
  document.querySelectorAll("[data-mam-filter]").forEach(function (b) {
    b.addEventListener("click", function () { mamFilter = b.dataset.mamFilter; renderMam(); });
  });
  syncTierUI();
  renderProgressView();
  renderMam();
})();
