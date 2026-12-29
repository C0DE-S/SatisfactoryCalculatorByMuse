/* calculation mode and overclock cap chips: persisted
   settings, bound once (the chips are static markup);
   syncModeUI reflects them and dims the rate row in
   node-limit mode, where the rate is derived, not typed */
function syncModeUI() {
  document.querySelectorAll("#mode-chips .chip").forEach(function (b) {
    b.setAttribute("aria-pressed", b.getAttribute("data-mode") === state.mode ? "true" : "false");
  });
  document.querySelectorAll("#oc-chips .chip").forEach(function (b) {
    b.setAttribute("aria-pressed", parseFloat(b.getAttribute("data-oc")) === state.ocCap ? "true" : "false");
  });
  /* the priority check only means anything in node-limit
     mode, so it dims and disables outside it; the checked
     state itself is kept. Rate cells lock or unlock with
     the mode when the rows are rebuilt (the mode chips
     rebuild them; a render alone never does, so typing
     keeps focus) */
  document.querySelectorAll(".target-priority").forEach(function (lab) {
    var box = lab.querySelector('input[data-act="priority"]');
    var off = state.mode !== "limit";
    if (box) box.disabled = off;
    lab.classList.toggle("off", off);
  });
  document.getElementById("mode-hint").textContent = state.mode === "limit"
    ? "指定した資源だけを使い、作れる最大の数を計算します。"
    : "決めた数を作るのに必要な資源と機械を計算します。資源の指定はなくてもかまいません。";
  syncRateTools();
}
function setMode(mode) {
  state.mode = mode;
  dropSampleNode();
  saveState(); syncModeUI(); renderTargetRows(); renderSoon();
}
document.querySelectorAll("#mode-chips .chip").forEach(function (b) {
  b.addEventListener("click", function () {
    setMode(b.getAttribute("data-mode") === "limit" ? "limit" : "target");
  });
});
document.querySelectorAll("#oc-chips .chip").forEach(function (b) {
  b.addEventListener("click", function () {
    state.ocCap = parseFloat(b.getAttribute("data-oc")) || 1;
    saveState(); syncModeUI(); renderSoon();
  });
});
/* the depth slider and, directly under it, the tier stepper and
   the settings for the alternate gates, in the conditions
   panel. The depth is NOT saved (every load starts back at
   小); the tier and the settings ARE saved. render() redraws
   the box on every branch through renderDepthPanel(). */
function depthIndex() {
  for (var i = 0; i < DEPTH_LEVELS.length; i++) if (DEPTH_LEVELS[i].id === searchDepth) return i;
  return 0;
}
var settingDescs = false; /* the switches' explanations, on a wide screen */
function depthBoxHtml() {
  var idx = depthIndex();
  var tierDis = state.useTierAlt ? " disabled" : "";
  return '<div class="depth-box' + (settingDescs ? " descs" : "") + '">'
    + '<div class="depth-head"><span class="depth-label" id="depth-label">探索の深度</span><span class="depth-current" id="depth-current">' + esc(DEPTH_LEVELS[idx].ja) + "</span></div>"
    + '<input class="depth-slider" id="depth-slider" type="range" min="0" max="' + (DEPTH_LEVELS.length - 1) + '" step="1" value="' + idx + '" aria-labelledby="depth-label depth-current" />'
    + '<div class="depth-scale" role="group" aria-label="探索の深度の段階">'
    + DEPTH_LEVELS.map(function (d, i) {
        var p = DEPTH_LEVELS.length > 1 ? i / (DEPTH_LEVELS.length - 1) : 0;
        return '<button class="depth-scale-btn' + (i === idx ? " active" : "") + '" type="button" style="--p:' + p + '" data-depth-idx="' + i + '" aria-pressed="' + (i === idx ? "true" : "false") + '">' + d.ja + "</button>";
      }).join("")
    + "</div>"
    + '<p class="depth-hint" id="depth-hint">' + esc(DEPTH_HINTS[searchDepth]) + "</p>"
    + '<div class="depth-head tier-head-row" style="margin-top:12px"><span class="depth-label" id="tier-label">現在のティア</span></div>'
    + '<div class="tier-step-row' + (state.useTierAlt ? " off" : "") + '" id="tier-step-row" role="group" aria-labelledby="tier-label tier-current">'
    + '<button class="step-btn" id="tier-minus" type="button" aria-label="ティアを下げる"' + tierDis + ">−</button>"
    + '<span class="tier-step-val" id="tier-current">ティア' + state.tier + "</span>"
    + '<button class="step-btn" id="tier-plus" type="button" aria-label="ティアを上げる"' + tierDis + ">＋</button></div>"
    + '<div class="depth-setting"><div class="alt-setting-txt"><span class="alt-setting-name">未解放ティアを含める</span><span class="alt-setting-desc">ONの間は、現在のティアの指定を外し、すべての代替レシピが候補になります。</span></div>'
    + '<button class="switch" id="alt-use-tier" type="button" role="switch" aria-checked="' + (state.useTierAlt ? "true" : "false") + '" aria-label="未解放ティアを含める"><span class="knob" aria-hidden="true"></span></button></div>'
    + '<div class="depth-setting"><div class="alt-setting-txt"><span class="alt-setting-name">未獲得の代替レシピを含める</span><span class="alt-setting-desc">ONの間は、未獲得の代替レシピも計算で使えます（工程を短くする自動選択の対象になります）。</span></div>'
    + '<button class="switch" id="alt-use-unacquired" type="button" role="switch" aria-checked="' + (state.useUnacquiredAlt ? "true" : "false") + '" aria-label="未獲得の代替レシピを含める"><span class="knob" aria-hidden="true"></span></button></div>'
    + '<div class="depth-setting"><div class="alt-setting-txt"><span class="alt-setting-name">未研究のレシピを含める</span><span class="alt-setting-desc">ONの間は、前提のMAM研究が未完了の代替レシピや素材も計算で使えます。</span></div>'
    + '<button class="switch" id="alt-use-unresearched" type="button" role="switch" aria-checked="' + (state.useUnresearchedAlt ? "true" : "false") + '" aria-label="未研究のレシピを含める"><span class="knob" aria-hidden="true"></span></button></div>'
    + '<div class="depth-setting"><div class="alt-setting-txt"><span class="alt-setting-name">ノード最大化</span><span class="alt-setting-desc">ONの間は、指定したノードの種類と供給量をできるだけ多く使う代替レシピの組み合わせを優先し、そのうえで目標をできるだけ多く作ります（優先目標の確保はそのままです）。</span></div>'
    + '<button class="switch" id="alt-node-maximize" type="button" role="switch" aria-checked="' + (state.nodeMaximize ? "true" : "false") + '" aria-label="ノード最大化"><span class="knob" aria-hidden="true"></span></button></div>'
    + '<div class="depth-setting"><div class="alt-setting-txt"><span class="alt-setting-name">レシピの併用</span><span class="alt-setting-desc">ONの間は、指定したノードを使い切るために、同じ品目を複数のレシピで並行して作る組み合わせも選びます（深度「小」以上。生産量が0.1%以上増えるときだけ使います）。SAMのノードを指定すると、変換機での鉱石変換も使います（ティア9）。</span></div>'
    + '<button class="switch" id="alt-recipe-mix" type="button" role="switch" aria-checked="' + (state.recipeMix ? "true" : "false") + '" aria-label="レシピの併用"><span class="knob" aria-hidden="true"></span></button></div>'
    + '<button class="desc-toggle" id="desc-toggle" type="button" aria-expanded="' + settingDescs + '">' + (settingDescs ? "設定の説明を隠す" : "設定の説明を表示") + "</button>"
    + "</div>";
}
/* both tier steppers (this box and the progress tab's copy)
   show the same state.tier. While "未解放ティアを含める" is on
   the steppers are disabled and dimmed — the cap is off, so
   there is nothing for them to set; at the range ends the
   button that cannot move is disabled too */
function syncTierUI() {
  var label = "ティア" + state.tier;
  var cur = document.getElementById("tier-current");
  if (cur) cur.textContent = label;
  var pCur = document.getElementById("prog-tier-current");
  if (pCur) pCur.textContent = label;
  var off = state.useTierAlt;
  [["tier-minus", state.tier <= 1], ["prog-tier-minus", state.tier <= 1],
   ["tier-plus", state.tier >= 9], ["prog-tier-plus", state.tier >= 9]].forEach(function (pair) {
    var b = document.getElementById(pair[0]);
    if (b) b.disabled = off || pair[1];
  });
  ["tier-step-row", "prog-tier-step-row"].forEach(function (id) {
    var row = document.getElementById(id);
    if (row) row.classList.toggle("off", off);
  });
}
/* change the tier or its include switch, the miners' supplies
   following a change of Mk */
function changeTier(tier, useTierAlt) {
  var before = { tier: state.tier, useTierAlt: state.useTierAlt };
  var old = nodeSpec;
  state.tier = tier;
  state.useTierAlt = useTierAlt;
  var minerMoved = minerFor(before).mk !== minerFor(state).mk;
  if (!minerMoved && beltCapFor(before) >= 120 && beltCapFor(state) >= 120) return;
  nodeSpec = rescaledNodeSpec(old, before, state);
  var moved = Object.keys(nodeSpec).filter(function (id) { return nodeSpec[id].flow !== old[id].flow; });
  if (moved.length) showToast((minerMoved ? "採鉱機がMk." + minerFor(state).mk + "になる"
      : "ベルトの上限が" + beltCapFor(state) + "/分になる") + "ため、純度ボタンで足した供給を変えました（"
    + moved.slice(0, 2).map(function (id) {
        return ITEMS[id].ja + " " + fmt(old[id].flow) + "→" + fmt(nodeSpec[id].flow);
      }).join("、") + (moved.length > 2 ? "など" + moved.length + "種" : "") + "）。");
}
function commitTier(v) {
  var t = Math.min(9, Math.max(1, Math.floor(v) || 1));
  changeTier(t, state.useTierAlt);
  saveState();
  syncTierUI();
  renderAlt();
  renderSoon();
}
/* redrawing replaces the control that was just used, so focus
   is handed to its successor and keyboard use can go on */
function renderDepthPanel() {
  var act = document.activeElement, sel = null;
  if (act && depthPanelEl.contains(act)) {
    sel = act.id ? "#" + act.id
      : '[data-depth-idx="' + act.getAttribute("data-depth-idx") + '"]';
  }
  depthPanelEl.innerHTML = depthBoxHtml();
  bindDepthBox();
  var next = sel && depthPanelEl.querySelector(sel);
  if (next) next.focus({ preventScroll: true });
}
function bindDepthBox() {
  document.getElementById("desc-toggle").addEventListener("click", function () {
    settingDescs = !settingDescs;
    renderDepthPanel();
  });
  syncTierUI();
  var slider = document.getElementById("depth-slider");
  if (slider) {
    /* while sliding, only the label / hint / scale follow, so the
       drag is never interrupted by a re-render; the plan itself
       is recalculated once, when the slider is released (change) */
    slider.addEventListener("input", function () {
      var idx = parseInt(slider.value, 10);
      if (isNaN(idx) || idx < 0 || idx >= DEPTH_LEVELS.length) idx = 0;
      searchDepth = DEPTH_LEVELS[idx].id;
      var cur = document.getElementById("depth-current");
      if (cur) cur.textContent = DEPTH_LEVELS[idx].ja;
      var hint = document.getElementById("depth-hint");
      if (hint) hint.textContent = DEPTH_HINTS[searchDepth];
      depthPanelEl.querySelectorAll("[data-depth-idx]").forEach(function (b, bi) {
        b.classList.toggle("active", bi === idx);
        b.setAttribute("aria-pressed", bi === idx ? "true" : "false");
      });
    });
    slider.addEventListener("change", function () { renderSoon(); });
  }
  depthPanelEl.querySelectorAll("[data-depth-idx]").forEach(function (b) {
    b.addEventListener("click", function () {
      var idx = parseInt(b.getAttribute("data-depth-idx"), 10);
      if (isNaN(idx) || idx < 0 || idx >= DEPTH_LEVELS.length) idx = 0;
      searchDepth = DEPTH_LEVELS[idx].id;
      renderSoon();
    });
  });
  /* the tier stepper: the same − / ＋ buttons as the rate
     stepper; each tap commits at once (state, save, re-render),
     and syncTierUI keeps the progress tab's copy in step. The
     progress tab's copy is bound in initProgress. */
  var tierMinus = document.getElementById("tier-minus");
  if (tierMinus) tierMinus.addEventListener("click", function () { commitTier(state.tier - 1); });
  var tierPlus = document.getElementById("tier-plus");
  if (tierPlus) tierPlus.addEventListener("click", function () { commitTier(state.tier + 1); });
  /* setting: lift the tier cap entirely (persisted). While on,
     both tier steppers are disabled — the cap is off, so there
     is nothing for them to set. */
  var useTierEl = document.getElementById("alt-use-tier");
  if (useTierEl) {
    useTierEl.addEventListener("click", function () {
      changeTier(state.tier, !state.useTierAlt);
      useTierEl.setAttribute("aria-checked", state.useTierAlt ? "true" : "false");
      saveState();
      syncTierUI();
      renderAlt();
      renderSoon();
    });
  }
  /* setting: let unacquired alternates be used in calculations —
     as fuel-recipe / coal-supply choices and by the chain's
     automatic recipe selection. Like the other two 「含める」
     switches it is kept on this device only (browser save),
     so it marks neither the acquired list nor the conditions
     for the repository sync */
  var useUnEl = document.getElementById("alt-use-unacquired");
  if (useUnEl) {
    useUnEl.addEventListener("click", function () {
      state.useUnacquiredAlt = !state.useUnacquiredAlt;
      useUnEl.setAttribute("aria-checked", state.useUnacquiredAlt ? "true" : "false");
      saveState();
      renderAlt();
      renderSoon();
    });
  }
  /* setting: let alternates and base items whose prerequisite
     MAM research is not done yet be used in calculations
     (persisted) */
  var useUnresEl = document.getElementById("alt-use-unresearched");
  if (useUnresEl) {
    useUnresEl.addEventListener("click", function () {
      state.useUnresearchedAlt = !state.useUnresearchedAlt;
      useUnresEl.setAttribute("aria-checked", state.useUnresearchedAlt ? "true" : "false");
      saveState();
      renderSoon();
    });
  }
  /* setting: node maximization — the alternate search then
     leads with how much of the specified nodes a combination
     runs (types, then utilisation), ahead of the target
     rate and the step count (persisted, and carried in the
     share code / tree / settings sync like the other
     calculation conditions) */
  var nodeMaxEl = document.getElementById("alt-node-maximize");
  if (nodeMaxEl) {
    nodeMaxEl.addEventListener("click", function () {
      state.nodeMaximize = !state.nodeMaximize;
      nodeMaxEl.setAttribute("aria-checked", state.nodeMaximize ? "true" : "false");
      saveState();
      renderSoon();
    });
  }
  var recipeMixEl = document.getElementById("alt-recipe-mix");
  if (recipeMixEl) {
    recipeMixEl.addEventListener("click", function () {
      state.recipeMix = !state.recipeMix;
      recipeMixEl.setAttribute("aria-checked", state.recipeMix ? "true" : "false");
      saveState();
      renderSoon();
    });
  }
}
/* every raw resource, in the fixed order the resource
   section keeps: the used and specified ones on top, the
   rest folded below, so a resource can be specified before
   any chain needs it and a specification never seems to
   vanish when the chain changes */
var RESOURCE_IDS = ["iron_ore", "copper_ore", "limestone", "coal",
  "crude_oil", "water", "raw_quartz", "caterium_ore", "bauxite",
  "nitrogen_gas", "sulfur", "uranium", "sam_ore", "leaves", "wood",
  "mycelia"];
var unusedResourcesOpen = false;
var foldHeld = {};     /* specified inside the open fold, still shown there */
var nodePanelTop = {}; /* the resources last drawn above the fold */
var nodeFocusKeep = false;
function setNodeNote(text) {
  document.getElementById("node-note").textContent = text;
}
function badNumberText(text) {
  return "「" + (text.length > 20 ? text.slice(0, 20) + "…" : text)
    + "」は数として読めません。120、2.5、10/3 のように入力してください。";
}
/* one raw-resource cell of the calc tab. Node resources carry
   their node specification under the need: the extractor and
   per-node rates, supply against need (a shortfall flagged),
   and a stepper per purity — the tier stepper's construction
   at cell size. In target mode an unedited resource shows its
   automatic specification (pure nodes covering the need)
   with a 自動 tag; in node-limit mode unedited means
   unspecified and unusable, and the tag says 未指定. Once
   edited, the tag becomes the way back. Hand-gathered /
   external supplies stay plain cells; in node-limit mode
   they carry a ノード指定不可 tag, as they cannot be
   specified. */
function rawCellHtml(r, cond) {
  var it = ITEMS[r.id], kind = nodeKind(r.id);
  var limitMode = state.mode === "limit";
  /* the tag names why this cell cannot be specified, not
     just that it cannot: a research-gated item whose MAM
     research is unfinished (and not included by the
     setting) reads as research-missing in either mode,
     hand-gathered / external supplies as unspecifiable in
     node-limit mode; the diagnosis panel above the cells
     carries the full reason per item */
  var researchMissing = BASE_RESEARCH[r.id]
    && !researchNameDone(BASE_RESEARCH[r.id])
    && !state.useUnresearchedAlt;
  var tag = it.manual
    ? '<span class="mini-tag">' + (limitMode ? "手動供給・ノード指定不可" : "手動供給") + "</span>"
    : (it.external
      ? '<span class="mini-tag ext">' + (limitMode ? "外部供給・ノード指定不可" : "外部供給") + "</span>"
      : (researchMissing
        ? '<span class="mini-tag">MAM研究未完了</span>'
        : (limitMode && !kind ? '<span class="mini-tag">使用不可</span>' : "")));
  var html = '<div class="raw-cell"><div class="n">' + iconImg(r.id, it.ja) + esc(it.ja);
  if (!kind) {
    return html + tag + '</div><div class="v num">' + fmt(r.rate) + ' <span class="u">' + unit(r.id) + "</span></div></div>";
  }
  var edited = !!nodeSpec[r.id];
  html += edited
    ? '<button class="node-reset" type="button" data-node-reset="' + r.id + '">'
      + (limitMode ? "未指定に戻す" : "自動に戻す") + "</button>"
    : '<span class="node-auto-tag">' + (limitMode ? "未指定" : "自動") + "</span>";
  var rates = nodeRates(r.id, cond);
  var meta;
  if (kind === "miner") meta = "採鉱機 Mk." + minerFor(cond).mk;
  else if (kind === "oil") meta = "原油抽出機";
  else if (kind === "water") meta = "揚水ポンプ";
  else meta = "加圧機×1台分";  // full names in STEP 0 / prerequisites; the cell keeps the pressurizer count note
  if (kind === "miner" && rates.pure === rates.normal) meta += "・ベルト上限" + rates.pure;
  html += '</div><div class="node-head"><div class="v num">' + fmt(r.rate)
    + ' <span class="u">' + unit(r.id) + '</span></div>'
    + '<div class="node-meta">' + esc(meta) + "</div></div>";
  /* the supply and clock read the nodes actually in use
     (the fewest of the specification that cover the
     need); the steppers below keep the specification
     itself, so an unused specified node stays specified
     without reading as in use */
  var spec = effectiveNodeSpec(r.id, r.rate, cond);
  var editSpec = edited ? nodeSpec[r.id] : spec;
  var info = extractorInfo(r.id, r.rate, cond, spec);
  /* the extractor clock that produces exactly the need
     from these nodes, in the extraction step's wording
     (extractorClockLabel): stated at 100% too, since it is
     a setting to dial in, and 全台 when several units
     share it. The supply figures are the extraction
     step's wording too (extractorSupplyText): actual
     supply, capacity when it differs, the need — the
     cell's main value — repeated only under a shortfall */
  var clockLabel = extractorClockLabel(info);
  var usedDiffers = edited && Object.keys(editSpec).some(function (k) {
    return k !== "flow" && k !== "typed" && (spec[k] || 0) !== (editSpec[k] || 0);
  });
  /* "supply 0, in use: none" under a typed 60 read as if the 60
     had been lost */
  html += '<div class="node-supply">' + (edited && !r.rate && specifiedSupplyCap(r.id, editSpec, cond)
    ? "この計算では使っていません" : extractorSupplyHtml(info, r.rate, r.id)
        .split(" " + unit(r.id)).join("")
    + (clockLabel
        ? '・<b class="num">' + esc(clockLabel) + "</b>" : "")
    + (usedDiffers
        ? '・使用中 ' + esc(kind === "water"
            ? "×" + (spec.count || 0) + "台"
            : nodeCountText(r.id, spec) === "ノード未指定"
              ? "なし" : nodeCountText(r.id, spec)
                + (kind === "nitrogen" ? "基" : "台"))
        : "")) + "</div>";
  /* flow input: low / normal / pure buttons at the current
     extractor's per-node rates, each tap adding that flow
     (and that node) to the specification, and one textbox
     holding the total supply flow. Empty is unspecified /
     automatic; a typed 0 is a specified supply of 0 */
  var flowVal = edited ? specifiedSupplyCap(r.id, editSpec, cond) : null;
  var btns = kind === "water"
    ? [{ field: "count", label: String(rates.count) }]
    : [{ field: "impure", label: "低" + rates.impure },
       { field: "normal", label: "中" + rates.normal },
       { field: "pure", label: "高" + rates.pure }];
  html += '<div class="flow-btns">' + btns.map(function (b) {
    return '<button class="flow-btn" type="button" data-flow-add="'
      + r.id + ":" + b.field + '" aria-label="' + esc(it.ja)
      + "の供給に" + esc(b.label) + 'を加える">' + esc(b.label) + "</button>";
  }).join("") + "</div>"
    + '<div class="flow-row"><input class="flow-in num" type="text" inputmode="decimal" data-flow-input="'
    + r.id + '" value="' + (flowVal == null ? "" : fmt(flowVal)) + '" placeholder="'
    + (limitMode ? "未指定" : "自動 " + fmt(nodeSupply(r.id, spec, cond)))
    + '" aria-label="' + esc(it.ja) + 'の供給流量">'
    + '<span class="flow-unit">' + unit(r.id) + "</span></div>";
  /* what the taps above added up to, each with its way back */
  var picked = edited ? btns.filter(function (b) { return editSpec[b.field] > 0; }) : [];
  if (picked.length) {
    html += '<div class="flow-picked">' + picked.map(function (b) {
      var name = kind === "water" ? "ポンプ" : b.label.charAt(0);
      return '<button class="flow-sub" type="button" data-flow-sub="' + r.id + ":" + b.field
        + '" aria-label="' + esc(it.ja) + "の" + esc(b.label) + 'を1つ減らす（今は' + editSpec[b.field] + '）">'
        + esc(name) + "×" + editSpec[b.field] + '<span aria-hidden="true">−</span></button>';
    }).join("") + "</div>";
  }
  return html + "</div>";
}
/* the resource section: the chain's raw inputs and every
   specified resource on top, the remaining resources folded
   below in the same cells, so an unused resource can be
   specified (and a specification survives a chain change) */
function resourceSectionHtml(displayRaws, cond) {
  /* fixed order, never by rate: the cells must not swap
     places as the typed numbers change */
  var rateById = {}, top = [], folded = [];
  displayRaws.forEach(function (r) { rateById[r.id] = r.rate; });
  RESOURCE_IDS.forEach(function (id) {
    if (foldHeld[id]) folded.push({ id: id, rate: rateById[id] || 0 });
    else if (id in rateById) top.push({ id: id, rate: rateById[id] });
    else if (nodeSpec[id]) top.push({ id: id, rate: 0 });
    else folded.push({ id: id, rate: 0 });
  });
  displayRaws.forEach(function (r) {
    if (RESOURCE_IDS.indexOf(r.id) === -1) top.push(r);
  });
  nodePanelTop = {};
  top.forEach(function (r) { nodePanelTop[r.id] = true; });
  /* no sub-head: the panel head (01 ノード指定) names the
     section, and the same cells are never repeated in the
     results panel */
  var html = "";
  if (top.length) {
    html += '<div class="raw-grid nodes">'
      + top.map(function (r) { return rawCellHtml(r, cond); }).join("") + "</div>";
  }
  if (folded.length) {
    html += '<div class="legend-panel" style="margin-top:8px">'
      + '<button class="legend-head" id="unused-res-head" type="button" aria-expanded="'
      + (unusedResourcesOpen ? "true" : "false")
      + '"><span class="tick" aria-hidden="true"></span>ほかの資源を指定する（' + folded.length + '種）'
      + '<span class="chev" aria-hidden="true"><svg viewBox="0 0 20 20" width="18" height="18" focusable="false"><path d="M4 6.5 L16 6.5 L10 15 Z" fill="currentColor"/></svg></span></button>'
      + '<div class="legend-body" id="unused-res-body"' + (unusedResourcesOpen ? "" : " hidden") + '>'
      + '<div class="raw-grid nodes">'
      + folded.map(function (r) { return rawCellHtml(r, cond); }).join("")
      + "</div></div></div>";
  }
  return html;
}
/* node steppers and the unused-resources fold, bound fresh
   with each render like the depth box: a tap edits that
   resource's specified counts (from the automatic values
   while unedited; an unused resource starts from zero)
   and re-renders, like the tier stepper; the reset drops
   the edit. Editing never starts from the used subset, so
   specified nodes not currently in use survive a tap */
function bindResourceCells(displayRaws, cond) {
  var ids = {};
  RESOURCE_IDS.forEach(function (id) { ids[id] = true; });
  displayRaws.forEach(function (r) { ids[r.id] = true; });
  /* a resource first specified inside the open fold stays
     there until the fold is closed: moved up at once, its
     neighbour would slide under the finger and take the
     next tap */
  function commitSpec(id, spec) {
    sampleNode = false;
    if (spec) {
      if (unusedResourcesOpen && !nodeSpec[id] && !nodePanelTop[id]) foldHeld[id] = true;
      nodeSpec[id] = spec;
    } else delete nodeSpec[id];
    saveState();
    renderSoon();
  }
  function addNodes(id, field, n) {
    var rates = nodeRates(id, cond);
    var spec = nodeSpec[id]
      ? JSON.parse(JSON.stringify(nodeSpec[id]))
      : (nodeKind(id) === "water" ? { count: 0 }
         : { pure: 0, normal: 0, impure: 0 });
    var base = nodeSpec[id] ? specifiedSupplyCap(id, spec, cond) : 0;
    var flow = base + rates[field] * n;
    setNodeNote(flow > NODE_FLOW_CAP ? NODE_FLOW_CAP_NOTE : "");
    if (flow > NODE_FLOW_CAP) return;
    spec[field] = Math.min(999, Math.max(0, (spec[field] || 0) + n));
    spec.flow = Math.max(0, flow);
    var left = Object.keys(spec).some(function (k) { return k !== "flow" && k !== "typed" && spec[k] > 0; });
    commitSpec(id, n < 0 && !left ? null : spec);
  }
  nodePanelEl.querySelectorAll("[data-flow-add],[data-flow-sub]").forEach(function (b) {
    var add = b.hasAttribute("data-flow-add");
    b.addEventListener("click", function () {
      var parts = b.getAttribute(add ? "data-flow-add" : "data-flow-sub").split(":");
      if (ids[parts[0]]) addNodes(parts[0], parts[1], add ? 1 : -1);
    });
  });
  nodePanelEl.querySelectorAll("[data-flow-input]").forEach(function (inp) {
    var id = inp.getAttribute("data-flow-input");
    function commit() {
      if (!ids[id] || inp.value === inp.defaultValue) return;
      var text = inp.value.trim();
      if (text === "") {
        setNodeNote("");
        commitSpec(id, null);
        return;
      }
      var p = parseRateText(text);
      if (!p) {
        setNodeNote(badNumberText(text) + "供給は元の値に戻しました。");
        inp.value = inp.defaultValue;
        return;
      }
      var flow = Math.min(NODE_FLOW_CAP, p.value);
      setNodeNote(p.value > NODE_FLOW_CAP ? NODE_FLOW_CAP_NOTE : "");
      var rates = nodeRates(id, cond), spec;
      if (nodeKind(id) === "water") {
        spec = { count: flow > 0 ? Math.ceil(flow / rates.count - 1e-9) : 0 };
      } else {
        spec = { pure: flow > 0 ? Math.ceil(flow / rates.pure - 1e-9) : 0,
          normal: 0, impure: 0 };
      }
      spec.flow = flow;
      spec.typed = true;
      /* so that the same text is not taken twice */
      inp.defaultValue = inp.value;
      commitSpec(id, spec);
    }
    inp.addEventListener("change", commit);
    inp.addEventListener("keydown", function (e) {
      if ((e.key !== "Enter" && e.key !== "Tab") || e.isComposing) return;
      /* Tab goes on from the redrawn box; Enter stays in it,
         except on a touch screen, where it puts the keyboard
         away */
      nodeFocusKeep = e.key === "Tab" || window.matchMedia("(hover: hover)").matches;
      commit();
      nodeFocusKeep = false;
    });
  });
  nodePanelEl.querySelectorAll("[data-node-reset]").forEach(function (b) {
    b.addEventListener("click", function () {
      setNodeNote("");
      commitSpec(b.getAttribute("data-node-reset"), null);
    });
  });
  var head = document.getElementById("unused-res-head");
  if (head) head.addEventListener("click", function () {
    unusedResourcesOpen = !unusedResourcesOpen;
    if (!unusedResourcesOpen && Object.keys(foldHeld).length) {
      foldHeld = {};
      renderSoon();
      return;
    }
    head.setAttribute("aria-expanded", unusedResourcesOpen ? "true" : "false");
    var body = document.getElementById("unused-res-body");
    if (body) body.hidden = !unusedResourcesOpen;
    if (unusedResourcesOpen) revealFold(head.parentElement);
  });
}
