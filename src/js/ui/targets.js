var pickerEl = document.getElementById("picker");
var outEl = document.getElementById("output");
var depthPanelEl = document.getElementById("depth-panel");
var nodePanelEl = document.getElementById("node-panel-body");
var summaryEl = document.getElementById("target-summary");
/* the last per-row results render() computed, reapplied
   when the rows are rebuilt structurally (add / remove /
   item swap) so the result lines do not blank out between
   the rebuild and the next render */
var lastTargetResults = null;
var defaultRateBtn = document.getElementById("btn-default-rate");
var targetRowsEl = document.getElementById("target-rows");
var addTargetBtn = document.getElementById("btn-add-target");
function activeTarget() {
  var list = targetList();
  if (activeTargetIdx < 0 || activeTargetIdx >= list.length)
    activeTargetIdx = 0;
  return list[activeTargetIdx];
}
/* picker pressed state: every target item is pressed, the
   active row's item carries the wider left edge */
function syncPickerPressed() {
  var ids = {};
  targetList().forEach(function (t) { ids[t.id] = true; });
  var act = activeTarget();
  pickerEl.querySelectorAll(".item-btn").forEach(function (x) {
    x.setAttribute("aria-pressed", ids[x.dataset.item] ? "true" : "false");
    x.classList.toggle("active-target",
      !pendingAddTarget && !!act && x.dataset.item === act.id);
  });
}
/* the rate chips and the 1-machine button type a number
   into the active row, so they lock with it: in node-limit
   mode an unchecked active row cannot take a number */
function syncRateTools() {
  var act = activeTarget();
  var locked = state.mode === "limit"
    && !(act.priority && !act.noSet);
  document.querySelectorAll("#chips .chip").forEach(function (c) {
    c.disabled = locked;
  });
  if (defaultRateBtn) defaultRateBtn.disabled = locked;
  /* a locked row has no number to set: the shortcuts give
     way to one line saying how to unlock it */
  document.getElementById("target-tools").hidden = locked;
  document.getElementById("rate-lock-note").hidden = !locked;
}
function syncAddTargetBtn() {
  if (!addTargetBtn) return;
  var full = targetList().length >= TARGET_MAX;
  addTargetBtn.disabled = full && !pendingAddTarget;
  addTargetBtn.setAttribute("aria-pressed", pendingAddTarget ? "true" : "false");
  addTargetBtn.textContent = pendingAddTarget
    ? "追加するアイテムを選択（押すと取消）"
    : "＋ 目標を追加";
}
/* the target rows: rebuilt only on structural changes
   (add / remove / item swap / settings applied), never on
   a rate keystroke, so typing keeps focus. Rate inputs
   show the fraction text when the rate was given as one. */
function syncRateCapNote() {
  var el = document.getElementById("rate-cap-note");
  if (el) el.textContent = rateCapNotice || "";
}
/* set one target's rate under the total ceiling: the other
   targets keep theirs, this row takes at most what is left.
   Returns true when the value was clamped (and the note
   says so); a value that fits clears any standing note. */
function setTargetRate(idx, value) {
  var list = targetList(), t = list[idx];
  var others = 0;
  list.forEach(function (o, i) { if (i !== idx && o.rate > 0) others += o.rate; });
  var allowed = Math.max(0, RATE_CAP_TOTAL - others);
  if (value > allowed) {
    t.rate = allowed;
    t.rateText = null;
    rateCapNotice = "合計"
      + RATE_CAP_TOTAL.toLocaleString("ja-JP") + "/分が上限です。"
      + (others > 0
        ? "残りの" + fmt(allowed) + "/分に合わせました。"
        : "上限に合わせました。");
    syncRateCapNote();
    return true;
  }
  t.rate = value;
  if (rateCapNotice) { rateCapNotice = null; syncRateCapNote(); }
  return false;
}
function renderTargetRows() {
  if (!targetRowsEl) return;
  syncRateCapNote();
  var list = targetList();
  activeTarget();
  targetRowsEl.innerHTML = list.map(function (t, i) {
    var it = ITEMS[t.id];
    var prio = !!(t.priority && !t.noSet);
    var locked = state.mode === "limit" && !prio;
    return '<div class="target-row' + (list.length > 1 ? " multi" : "") + (i === activeTargetIdx && !pendingAddTarget ? " active" : "") + '" data-idx="' + i + '">'
      + (list.length > 1
        ? '<span class="target-move">'
          + '<button type="button" data-act="up"'
          + (i === 0 ? " disabled" : "")
          + ' aria-label="' + esc(it.ja) + 'を上へ（優先順を上げる）">'
          + '<svg viewBox="0 0 20 20" width="15" height="15" focusable="false" aria-hidden="true"><path d="M4 13.5 L16 13.5 L10 5 Z" fill="currentColor"/></svg></button>'
          + '<button type="button" data-act="down"'
          + (i === list.length - 1 ? " disabled" : "")
          + ' aria-label="' + esc(it.ja) + 'を下へ（優先順を下げる）">'
          + '<svg viewBox="0 0 20 20" width="15" height="15" focusable="false" aria-hidden="true"><path d="M4 6.5 L16 6.5 L10 15 Z" fill="currentColor"/></svg></button>'
          + "</span>"
        : "")
      + '<label class="target-priority' + (prio ? " on" : "")
      + (state.mode !== "limit" ? " off" : "") + '">'
      + '<input type="checkbox" data-act="priority"'
      + (prio ? " checked" : "")
      + (state.mode !== "limit" ? " disabled" : "")
      + ' aria-label="' + esc(it.ja)
      + 'を優先目標にする（チェックを付けると数を設定でき、ノード限界モードで先に確保します。はずすと数は設定できず、残り資源を使い切る割合を探します）" />'
      + "<span>優先</span></label>"
      + '<button class="target-pick" type="button" data-act="pick" aria-label="目標' + (i + 1) + '：' + esc(it.ja) + '（選択）">'
      + iconImg(t.id, it.ja) + '<span class="txt"><span>' + esc(it.ja) + '</span>'
      + '<span class="target-result num" hidden></span></span></button>'
      + '<div class="target-rate' + (locked ? " locked" : "") + '">'
      + '<button class="step-btn" type="button" data-act="minus"'
      + (locked ? " disabled" : "")
      + ' aria-label="レートを下げる">−</button>'
      + '<input type="text" data-act="rate" value="'
      + (locked ? "" : esc(t.rateText || String(t.rate)))
      + '"' + (locked ? ' placeholder="自動"' : "") + ' autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="done"'
      + (locked ? " disabled" : "")
      + ' aria-label="' + esc(it.ja)
      + (locked ? 'は優先チェックなしのため数を設定できません（難度 ' + fmt(targetDifficulty(t.id)) + '、残り資源を難度に応じて分け合います）'
                : 'の目標レート（毎分）') + '" />'
      + '<span class="rate-unit">' + unit(t.id) + "</span>"
      + '<button class="step-btn" type="button" data-act="plus"'
      + (locked ? " disabled" : "")
      + ' aria-label="レートを上げる">＋</button>'
      + "</div>"
      + (list.length > 1
        ? '<button class="target-del" type="button" data-act="del" aria-label="' + esc(it.ja) + 'を目標から外す">×</button>'
        : "")
      + "</div>";
  }).join("");
  targetRowsEl.querySelectorAll(".target-row").forEach(function (rowEl) {
    var idx = +rowEl.dataset.idx;
    rowEl.querySelector('[data-act="pick"]').addEventListener("click", function () {
      activeTargetIdx = idx;
      pendingAddTarget = false;
      syncAddTargetBtn();
      renderTargetRows();
      syncPickerPressed();
      renderSoon();
    });
    var prioBox = rowEl.querySelector('[data-act="priority"]');
    if (prioBox) prioBox.addEventListener("change", function () {
      var t = targetList()[idx];
      if (prioBox.checked) {
        t.priority = true;
        delete t.noSet;
      } else {
        delete t.priority;
        delete t.noSet;
        /* the number shown stays as the ratio search's
           weight; a 0 weight would take the row out of
           the search, so it reads as one machine's rate */
        if (!(t.rate > 0) && ITEMS[t.id] && ITEMS[t.id].recipe) {
          t.rate = ITEMS[t.id].recipe.out;
          t.rateText = null;
        }
      }
      syncTargetMirror();
      /* the row is rebuilt so the rate cell locks or
         unlocks with the check, and focus returns to the
         same check */
      renderTargetRows();
      syncPickerPressed();
      renderSoon();
      var rows = targetRowsEl.querySelectorAll(".target-row");
      var box = rows[idx]
        && rows[idx].querySelector('[data-act="priority"]');
      if (box) box.focus({ preventScroll: true });
    });
    /* 自動 pressed: who wants to type a number there needs no
       trip to the priority check first */
    var cell = rowEl.querySelector(".target-rate.locked");
    if (cell) cell.addEventListener("click", function () {
      prioBox.click();
      var box = targetRowsEl.querySelectorAll('[data-act="rate"]')[idx];
      box.focus({ preventScroll: true });
      box.select();
    });
    var input = rowEl.querySelector('[data-act="rate"]');
    input.addEventListener("focus", function () {
      if (activeTargetIdx !== idx || pendingAddTarget) {
        activeTargetIdx = idx;
        pendingAddTarget = false;
        syncAddTargetBtn();
        targetRowsEl.querySelectorAll(".target-row").forEach(function (r2, i2) {
          r2.classList.toggle("active", i2 === idx);
        });
        syncPickerPressed();
      }
    });
    input.addEventListener("input", function () {
      var p = parseRateText(input.value);
      var t = targetList()[idx];
      if (p && setTargetRate(idx, p.value)) {
        /* clamped: show the value actually in force */
        input.value = String(t.rate);
      } else {
        t.rate = p ? p.value : 0;
        t.rateText = p && p.fraction ? input.value.trim() : null;
        rateCapNotice = p || !input.value.trim() ? null : badNumberText(input.value.trim());
        syncRateCapNote();
      }
      syncTargetMirror();
      renderSoon();
    });
    function stepRow(dir) {
      var t = targetList()[idx];
      /* going down takes the size of the range below, so that
         − undoes ＋ */
      var from = t.rate + (dir < 0 ? -1e-9 : 0);
      var size = from >= 60 ? 10 : (from >= 10 ? 5 : 1);
      setTargetRate(idx,
        Math.max(0, Math.round((t.rate + dir * size) * 100) / 100));
      t.rateText = null;
      input.value = t.rate;
      activeTargetIdx = idx;
      syncTargetMirror();
      renderTargetRows();
      syncPickerPressed();
      renderSoon();
      var btn = targetRowsEl.querySelectorAll(".target-row")[idx]
        .querySelector('[data-act="' + (dir < 0 ? "minus" : "plus") + '"]');
      btn.focus({ preventScroll: true });
    }
    rowEl.querySelector('[data-act="minus"]').addEventListener("click", function () { stepRow(-1); });
    rowEl.querySelector('[data-act="plus"]').addEventListener("click", function () { stepRow(1); });
    ["up", "down"].forEach(function (dir) {
      var mv = rowEl.querySelector('[data-act="' + dir + '"]');
      if (!mv) return;
      mv.addEventListener("click", function () {
        var to = idx + (dir === "up" ? -1 : 1);
        if (to < 0 || to >= state.targets.length) return;
        var tmp = state.targets[idx];
        state.targets[idx] = state.targets[to];
        state.targets[to] = tmp;
        /* the active row keeps its identity across the
           swap; reordering another row does not steal it */
        if (activeTargetIdx === idx) activeTargetIdx = to;
        else if (activeTargetIdx === to) activeTargetIdx = idx;
        syncTargetMirror();
        syncAddTargetBtn();
        renderTargetRows();
        syncPickerPressed();
        renderSoon();
        /* keep focus on the moved row's button so repeated
           presses (tap or keyboard) keep moving the same
           row; at the end, focus the opposite button */
        var rows = targetRowsEl.querySelectorAll(".target-row");
        var btn = rows[to]
          && rows[to].querySelector('[data-act="' + dir + '"]');
        if (btn && btn.disabled)
          btn = rows[to].querySelector(
            '[data-act="' + (dir === "up" ? "down" : "up") + '"]');
        if (btn) btn.focus({ preventScroll: true });
      });
    });
    var del = rowEl.querySelector('[data-act="del"]');
    if (del) del.addEventListener("click", function () {
      historyCommitPending(); /* its own undo step, for the toast's button */
      var gone = state.targets.splice(idx, 1)[0];
      if (activeTargetIdx >= state.targets.length)
        activeTargetIdx = state.targets.length - 1;
      syncTargetMirror();
      syncAddTargetBtn();
      renderTargetRows();
      syncPickerPressed();
      renderSoon();
      showToast("「" + ITEMS[gone.id].ja + "」を目標から外しました。", true);
    });
  });
  syncAddTargetBtn();
  syncRateTools();
  if (lastTargetResults)
    updateTargetResults(lastTargetResults.demands, lastTargetResults.rate);
}
if (addTargetBtn) addTargetBtn.addEventListener("click", function () {
  if (!pendingAddTarget && targetList().length >= TARGET_MAX) return;
  pendingAddTarget = !pendingAddTarget;
  syncAddTargetBtn();
  renderTargetRows();
  syncPickerPressed();
  if (pendingAddTarget && pickerSearchEl) { pickerSearchEl.focus(); showPickerMatches(); }
});

var tierRecs = [];
var pickerSearchEl = document.getElementById("picker-search");
var pickerSuggestEl = document.getElementById("picker-suggest");
/* choosing an item, from a tier group or from the search
   candidates under the search box: one shared manner */
function pickPickerItem(id, rec) {
  historyCommitPending(); /* its own undo step, for the toast's button */
  var list = targetList(), done = "";
  var existing = -1;
  list.forEach(function (t, i) { if (t.id === id) existing = i; });
  if (existing !== -1) {
    /* no duplicate rows: choosing an existing target
       just makes its row active */
    activeTargetIdx = existing;
    if (pendingAddTarget) showToast("「" + ITEMS[id].ja + "」はすでに目標にあります。");
  } else if (pendingAddTarget) {
    if (list.length >= TARGET_MAX) return;
    list.push({ id: id, rate: ITEMS[id].recipe.out, rateText: null });
    activeTargetIdx = list.length - 1;
    setTargetRate(activeTargetIdx, ITEMS[id].recipe.out);
    done = "「" + ITEMS[id].ja + "」を目標に追加しました。";
  } else {
    done = "目標を「" + ITEMS[activeTarget().id].ja + "」から「" + ITEMS[id].ja + "」に変えました。";
    activeTarget().id = id;
  }
  pendingAddTarget = false;
  if (rec) rec.open = true;
  syncTargetMirror();
  if (done) {
    var came = sampleNodesFollow();
    if (came.length) done += namesText(came) + "のノードも1つ" + (came.length > 1 ? "ずつ" : "") + "入れました。";
  }
  syncAddTargetBtn();
  renderTargetRows();
  syncPickerPressed();
  if (pickerSearchEl && pickerSearchEl.value) { pickerSearchEl.value = ""; applyPickerSearch(); }
  renderSoon();
  showActiveTarget();
  if (done) showToast(done, true);
}
TIERS.forEach(function (tier) {
  var sec = document.createElement("div");
  sec.className = "tier";
  var open = tier.items.some(function (id) {
    return targetList().some(function (t) { return t.id === id; });
  });
  var head = document.createElement("button");
  head.type = "button";
  head.className = "tier-head";
  head.setAttribute("aria-expanded", open ? "true" : "false");
  head.innerHTML = '<span class="badge">' + esc(tier.badge) + '</span>'
    + '<span class="tname">' + esc(tier.label) + '</span>'
    + '<span class="tcount">' + tier.items.length + ' アイテム</span>'
    + '<span class="chev" aria-hidden="true"><svg viewBox="0 0 20 20" width="20" height="20" focusable="false"><path d="M4 6.5 L16 6.5 L10 15 Z" fill="currentColor"/></svg></span>';
  var body = document.createElement("div");
  body.className = "tier-body";
  body.hidden = !open;
  var rec = { sec: sec, head: head, body: body, grid: null, open: open };
  tierRecs.push(rec);
  head.addEventListener("click", function () {
    rec.open = head.getAttribute("aria-expanded") !== "true";
    head.setAttribute("aria-expanded", rec.open ? "true" : "false");
    body.hidden = !rec.open;
    if (rec.open) revealFold(sec);
  });
  sec.appendChild(head);
  var grid = document.createElement("div");
  grid.className = "items";
  rec.grid = grid;
  tier.items.forEach(function (id) {
    var it = ITEMS[id], r = it.recipe, mc = MACHINES[r.m];
    var b = document.createElement("button");
    b.type = "button";
    b.className = "item-btn";
    b.dataset.item = id;
    b.setAttribute("aria-pressed", "false");
    b.innerHTML = iconImg(id, it.ja) + '<span class="txt">' + esc(it.ja) + '<span class="sub">' + esc(mc.ja) + ' ・ <span class="sub-rate">' + fmt(r.out) + " " + unit(id) + "/台</span></span></span>";
    b.addEventListener("click", function () { pickPickerItem(id, rec); });
    grid.appendChild(b);
  });
  body.appendChild(grid);
  sec.appendChild(body);
  pickerEl.appendChild(sec);
});

/* item search: while a query is present, ALL tiers are searched and
   only tiers with a match stay open (the rest close away); clearing
   the query restores each tier's own open/closed state, so groups
   are only ever open when they are needed. While the whole tier
   list is folded away, the matches instead drop down under the
   search box as predictive candidates to pick from */
var pickerAsked = null, pickerNear = false; /* the last query, and that nothing matches it exactly */
function pickerItemHit(id, q) {
  function text(k) { return ITEMS[k].ja + " " + ITEMS[k].en + " " + MACHINES[ITEMS[k].recipe.m].ja; }
  if (pickerAsked !== q) {
    pickerAsked = q;
    pickerNear = !TIERS.some(function (tier) {
      return tier.items.some(function (k) { return searchHit(text(k), q); });
    });
  }
  return pickerNear ? searchNear(ITEMS[id].ja, q) : searchHit(text(id), q);
}
function renderPickerSuggest(q) {
  if (!pickerSuggestEl) return;
  if (!q || foldOpen.picker) {
    pickerSuggestEl.hidden = true;
    pickerSuggestEl.innerHTML = "";
    return;
  }
  var ids = {};
  targetList().forEach(function (t) { ids[t.id] = true; });
  var act = activeTarget();
  var html = "";
  TIERS.forEach(function (tier) {
    tier.items.forEach(function (id) {
      if (!pickerItemHit(id, q)) return;
      var it = ITEMS[id], r = it.recipe, mc = MACHINES[r.m];
      html += '<button type="button" class="item-btn'
        + (!pendingAddTarget && act && act.id === id ? " active-target" : "")
        + '" data-item="' + id + '" aria-pressed="'
        + (ids[id] ? "true" : "false") + '">'
        + iconImg(id, it.ja) + '<span class="txt">' + esc(it.ja)
        + '<span class="sub">' + esc(mc.ja) + ' ・ <span class="sub-rate">' + fmt(r.out)
        + " " + unit(id) + "/台</span></span></span></button>";
    });
  });
  pickerSuggestEl.innerHTML = html
    || '<div class="suggest-empty">一致するアイテムがありません</div>';
  pickerSuggestEl.hidden = false;
  pickerSuggestEl.querySelectorAll(".item-btn").forEach(function (b) {
    b.addEventListener("click", function () {
      pickPickerItem(b.dataset.item, null);
    });
  });
}
function applyPickerSearch() {
  if (!pickerSearchEl) return;
  var q = pickerSearchEl.value.trim(), none = !!q;
  tierRecs.forEach(function (rec) {
    var any = false;
    rec.grid.querySelectorAll(".item-btn").forEach(function (b) {
      var hit = !q || pickerItemHit(b.dataset.item, q);
      b.hidden = !hit;
      if (hit) any = true;
    });
    if (any) none = false;
    rec.sec.hidden = !!q && !any;
    if (q) {
      rec.body.hidden = !any;
      rec.head.setAttribute("aria-expanded", any ? "true" : "false");
    } else {
      rec.body.hidden = !rec.open;
      rec.head.setAttribute("aria-expanded", rec.open ? "true" : "false");
    }
  });
  var empty = document.getElementById("picker-empty");
  empty.hidden = !none || !foldOpen.picker;
  empty.textContent = "「" + q + "」に一致するアイテムがありません。";
  renderPickerSuggest(q);
}
/* the item Enter takes: the one named so, else the first whose
   name begins so, else the first shown */
function pickerBest(q) {
  var hits = [], want = searchFold(q);
  TIERS.forEach(function (tier) {
    tier.items.forEach(function (id) { if (pickerItemHit(id, q)) hits.push(id); });
  });
  function named(test) {
    return hits.find(function (id) {
      return searchHay(ITEMS[id].ja).split(" ").concat(searchFold(ITEMS[id].en)).some(test);
    });
  }
  return named(function (n) { return n === want; })
    || named(function (n) { return n.indexOf(want) === 0; }) || hits[0];
}
/* the targets scroll in their own column on a wide screen and with
   the page on a phone, there between the tab bar and the result bar:
   the scroller, and where its visible part starts and ends */
function targetPane() {
  var pane = document.querySelector(".calc-inputs");
  if (getComputedStyle(pane).overflowY === "auto") {
    var box = pane.getBoundingClientRect();
    return { el: pane, top: box.top, height: box.height };
  }
  var top = Math.max(0, document.querySelector(".tabbar").getBoundingClientRect().bottom);
  return { el: document.scrollingElement, top: top, height: window.innerHeight - top };
}
/* bring the search box to its upper part, so the items to pick show below it */
function showPickerMatches() {
  var pane = targetPane(), y = pickerSearchEl.getBoundingClientRect().top - pane.top;
  if (y < 0 || y > pane.height * 0.3) pane.el.scrollTop += y - 8;
}
/* and once one is picked, back to its row if that is out of sight above */
function showActiveTarget() {
  var pane = targetPane(), row = targetRowsEl && targetRowsEl.querySelector(".target-row.active");
  if (!row) return;
  var y = row.getBoundingClientRect().top - pane.top;
  if (y < 0) pane.el.scrollTop += y - 8;
}
if (pickerSearchEl) pickerSearchEl.addEventListener("input", function () {
  applyPickerSearch();
  if (pickerSearchEl.value.trim()) showPickerMatches();
});
if (pickerSearchEl) pickerSearchEl.addEventListener("keydown", function (e) {
  var q = pickerSearchEl.value.trim();
  if (e.key !== "Enter" || e.isComposing || !q) return;
  e.preventDefault();
  var id = pickerBest(q);
  if (id) pickPickerItem(id, null);
});

var PRESETS = [1, 2.5, 5, 10, 30, 60, 120];
var chipsEl = document.getElementById("chips");
PRESETS.forEach(function (v) {
  var c = document.createElement("button");
  c.type = "button";
  c.className = "chip num";
  c.textContent = fmt(v) + " /分";
  c.addEventListener("click", function () {
    var t = activeTarget();
    if (state.mode === "limit" && !(t.priority && !t.noSet))
      return;
    delete t.noSet;
    setTargetRate(activeTargetIdx, v); t.rateText = null;
    syncTargetMirror();
    renderTargetRows();
    renderSoon();
  });
  chipsEl.appendChild(c);
});
if (defaultRateBtn) {
  defaultRateBtn.addEventListener("click", function () {
    var t = activeTarget();
    if (state.mode === "limit" && !(t.priority && !t.noSet))
      return;
    delete t.noSet;
    setTargetRate(activeTargetIdx,
      ITEMS[t.id] && ITEMS[t.id].recipe ? ITEMS[t.id].recipe.out : 0);
    t.rateText = null;
    syncTargetMirror();
    renderTargetRows();
    renderSoon();
  });
}
/* the parent fold over every tier group (Tier 0 .. MAM),
   under the search box: closing it folds only the groups,
   the target rows and the search box stay visible, and a
   search while closed shows predictive candidates */
function syncPickerFold() {
  var head = document.getElementById("picker-fold-head");
  if (head) head.setAttribute("aria-expanded",
    foldOpen.picker ? "true" : "false");
  if (pickerEl) pickerEl.hidden = !foldOpen.picker;
  applyPickerSearch();
}
(function initPickerFold() {
  var head = document.getElementById("picker-fold-head");
  if (head) head.addEventListener("click", function () {
    foldOpen.picker = !foldOpen.picker;
    saveState();
    syncPickerFold();
  });
  syncPickerFold();
})();
renderTargetRows();
syncPickerPressed();
