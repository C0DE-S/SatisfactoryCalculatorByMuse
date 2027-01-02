function render() {
  clearTimeout(renderTimer);
  renderAfterPress = false;
  var t0 = Date.now();
  renderNow();
  lastRenderMs = Date.now() - t0;
  document.getElementById("calc-result").classList.remove("busy");
  document.getElementById("calc-busy").textContent = "";
}
function renderNow() {
  saveState();
  syncModeUI();
  var t = ITEMS[state.target];
  var actT = activeTarget();
  if (defaultRateBtn && ITEMS[actT.id] && ITEMS[actT.id].recipe) {
    defaultRateBtn.textContent = "1台分に戻す（" + fmt(ITEMS[actT.id].recipe.out) + " " + unit(actT.id) + "）";
  }
  if (noRateYet()) {
    updateTargetResults(null, 0);
    summaryEl.innerHTML = "";
    var emptyCond = { tier: state.tier, useTierAlt: state.useTierAlt };
    /* the same cells stay while the number is being retyped */
    renderNodePanel(lastNodeRaws.map(function (r) { return { id: r.id, rate: 0 }; }), emptyCond);
    outEl.innerHTML = '<p class="empty-note">目標の数を入力すると、必要な機械・原材料・電力がここに表示されます。</p>';
    renderDepthPanel();
    setCalcBar("目標の数を入力してください", "", false);
    return;
  }
  var plan = computePlan();
  var res = plan.res;
  var nodeCond = { tier: state.tier, useTierAlt: state.useTierAlt };
  if (plan.limitDiag) {
    var diag = limitDiagText(plan);
    updateTargetResults({}, 0);
    summaryEl.innerHTML = "<strong>生産不可</strong>（"
      + esc(diag.echo) + "）" + nodeFixHtml(nodeFixIds(plan));
    var diagRaws = res.raws.map(function (r) { return { id: r.id, rate: 0 }; });
    renderNodePanel(diagRaws, nodeCond);
    outEl.innerHTML = '<div class="limit-diag">' + diag.body
      + '<p class="mode-switch">作りたい数が決まっているときは、資源を指定しなくても計算できます。'
      + '<button class="default-rate-btn" id="btn-to-target" type="button">目標生産数モードにする</button></p></div>'
      + genButtonHtml(plan);
    renderDepthPanel();
    bindGenButton();
    document.getElementById("btn-to-target").addEventListener("click", function () { setMode("target"); });
    setCalcBar("生産不可", diag.echo, genEnabled(plan));
    return;
  }
  if (plan.modeEff === "limit" && (plan.limit || plan.priorityInfo)) {
    updateTargetResults(plan.demands || null, plan.rate);
    summaryEl.innerHTML = "<strong>作れる上限</strong>（"
      + (planScaledSeen(plan)
        ? "純粋な限界 " + targetsRateText(
            plan.pureRate != null ? plan.pureRate
              : plan.limit ? plan.limit.rate : plan.rate,
            plan.pureDemands || null)
          + " から -" + fmtLossPct(plan) + "%"
          + (plan.limit ? "・" : "")
        : "")
      + (plan.priorityInfo && plan.priorityInfo.apportion
        ? esc(apportionSummaryText(plan.priorityInfo))
        : plan.limit
          ? esc(ITEMS[plan.limit.bottleneck].ja) + (plan.limit.supply > 0
            ? " " + fmt(plan.limit.supply) + " " + unit(plan.limit.bottleneck) + "を使い切る数"
            : "の供給が0")
          : plan.priorityInfo && plan.priorityInfo.q != null
            ? "優先確保後の残りで最大化" : "優先目標を確保")
      + "）" + nodeFixHtml(nodeFixIds(plan)) + needNodesHtml(plan);
  } else {
    /* the plan rate, not the typed target: the clock-grid
       scale can put the actual production below the target
       cap, and the rows must name what will really run and
       how far below the typed rate it sits. With nodes
       specified the summary also names the verdict */
    /* the reachable ceiling itself is on the rows now, so
       the summary names only the verdict; the typed rates
       are on the rows too, so a clock cut is named as a
       loss from the typed rate without repeating them */
    var check = plan.targetCheck;
    var echoParts = [];
    if (check) echoParts.push(!check.consumed
      ? "指定した資源は未使用"
      : check.reachable ? "指定ノードで達成可能"
      : "指定ノードでは達成不可");
    if (planScaledSeen(plan)) {
      echoParts.push((plan.targetCheck && !plan.targetCheck.reachable
          ? "到達上限" : "指定レート")
        + "から -" + fmtLossPct(plan) + "%");
    }
    updateTargetResults(plan.demands || null, plan.rate);
    summaryEl.innerHTML = echoParts.length
      ? "<strong>目標</strong>（" + esc(echoParts.join("・")) + "）"
      : "";
  }
  var displayCond = { tier: state.tier,
    useTierAlt: state.useTierAlt, orderManifold: true,
    capBin: displayCapBinGrouping() };
  var totals = planTotals(plan, displayCond);
  /* a specified supply of 0 is a real limit: the limit rate
     is 0 and that resource is the bottleneck. At rate 0 the
     solver drops every zero-need raw, which would take the
     node steppers with it and leave no way back up in limit
     mode — so the raw rows are kept from the chain's
     composition at the search scale, shown at zero need,
     and the steppers raise the counts from there */
  var displayRaws = res.raws, refRes = null;
  if ((plan.modeEff === "limit" || plan.targetCheck) && !(plan.rate > 0)) {
    var refPlan = runPlanAt(optimizedOverrides(), searchScaleRate());
    refRes = refPlan.res;
    displayRaws = refPlan.res.raws.map(function (r) {
      return { id: r.id, rate: 0 };
    });
  }
  var html = targetShortHtml(plan);
  html += priorityPanelHtml(plan, refRes);
  if (!html) html = shortagePanelHtml(plan, refRes);
  /* what this plan makes, first: beside the inputs on a wide
     screen this panel has to stand on its own */
  html += '<div class="out-rates">' + targetsEchoHtml(plan.rate, plan.demands || null) + "</div>";
  html += '<div class="stats">'
    + '<div class="stat hero"><div class="k">合計電力</div><div class="v num">' + fmtMw(totals.mw) + '<span class="u">MW</span></div>'
    + '<div class="note">生産 ' + fmtMw(totals.productionMw) + '／抽出 ' + fmtMw(totals.extractorMw) + ' MW</div></div>'
    + '<div class="stat"><div class="k">設置台数</div><div class="v num">' + totals.machines + '<span class="u">台</span></div>'
    + '<div class="note">パワー・シャード ×' + totals.shards + '個</div></div>'
    + '<div class="stat"><div class="k">原材料</div><div class="v num">' + displayRaws.length + '<span class="u">種</span></div></div>'
    + "</div>" + powerNoteHtml(plan, totals);


  /* the raw resources themselves stand in the node panel
     at the top of the tab, not repeated here */

  /* the per-step process list, in the layout's STEP order
     and the step index's form: machine count with the clock
     breakdown, so the clock split reads here without
     generating the layout. A dedicated-line producer lists
     one row per consumer group, as its plates do */
  var procRows = "";
  var procUnits = planUnits(plan, displayCond);
  procUnits.forEach(function (u, i) {
    var n = i + 1;
    var iid = u.itemId || u.id, it = ITEMS[iid], mc = MACHINES[u.machine];
    var grp = totals.groups[iid] && totals.groups[iid].producer === u
      ? totals.groups[iid] : null;
    var variants = grp
      ? grp.groups.map(function (g) {
          return { count: g.count, cp: g.cp, shards: g.shards,
            produced: g.demand, consumerStep: g.consumerStep };
        })
      : [{ count: u.count, cp: u.cp, shards: u.shards,
          produced: u.produced, consumerStep: null }];
    variants.forEach(function (v) {
      var bd = clockBreakdown(v.cp);
      var clockLine = (bd ? 'クロック ' + bd
          : v.consumerStep ? 'クロック 100%' : '')
        + (v.shards > 0
          ? ((bd || v.consumerStep) ? ' ・ ' : '') + 'シャード ×' + v.shards : '');
      procRows += '<div class="toc-row static"><span class="step">STEP ' + n + '</span>'
        + iconImg(iid, it.ja)
        + '<span class="toc-names"><span class="ja">' + esc(it.ja)
        + recipeTagHtml(u)
        + (v.consumerStep ? '<span class="src-tag">専用ライン → STEP ' + v.consumerStep + '</span>' : '')
        + '</span><span class="en">' + esc(it.en) + '</span></span>'
        + '<span class="toc-meta">' + esc(mc.ja) + ' ×' + v.count + '台'
        + (clockLine ? '<br>' + clockLine : '')
        + '<br>生産 ' + fmt(v.produced) + ' ' + unit(iid)
        + (v.count > 1 ? '（1台 ' + fmt(v.produced / v.count) + '）' : '') + '</span></div>';
    });
  });
  html += '<div class="legend-panel" style="margin-top:14px">'
    + '<button class="legend-head" id="process-fold-head" type="button" aria-expanded="'
    + (foldOpen.process ? "true" : "false") + '" aria-controls="process-fold-body">'
    + '<span class="tick" aria-hidden="true"></span>工程（' + procUnits.length + 'ステップ）'
    + '<span class="chev" aria-hidden="true"><svg viewBox="0 0 20 20" width="18" height="18" focusable="false"><path d="M4 6.5 L16 6.5 L10 15 Z" fill="currentColor"/></svg></span></button>'
    + '<div class="toc" id="process-fold-body"' + (foldOpen.process ? "" : " hidden") + '>'
    + procRows + "</div></div>";

  if (plan.rate > 0) html += buildCostHtml(plan, totals, displayCond);

  if (res.surplus.length) {
    html += '<p class="sub-head green"><span class="tick" aria-hidden="true"></span>副産物・余剰</p><div class="raw-grid">';
    var itemOrder = Object.keys(ITEMS);
    res.surplus.slice().sort(function (a, b) {
      return itemOrder.indexOf(a.id) - itemOrder.indexOf(b.id);
    }).forEach(function (r) {
      html += '<div class="raw-cell surplus"><div class="n">' + iconImg(r.id, ITEMS[r.id].ja) + esc(ITEMS[r.id].ja) + '</div><div class="v num">' + fmt(r.rate) + ' <span class="u">' + unit(r.id) + "</span></div></div>";
    });
    html += "</div>" + residueHtml(res.surplus);
  }

  /* notes live with the result and appear only when they apply to
     this calculation: a variable-power machine in the chain, or
     hand-gathered / external supplies among the raw resources */
  var notes = loopNotes(res);
  /* the clock-grid note: only when the tolerance stands
     at the nominal rate, when the scale actually cut
     the rate, or when no feasible grid rate was found at
     all (then it says so instead of claiming the grid) */
  if (plan.rate > 0 && layoutClockPin !== "legacy") {
    if (plan.clockGridOk === false) {
      notes.push(plan.priorityKept
        ? "優先目標を設定した数で確保するため、ライン全体は下げていません。全機械のクロックを0.0001%刻みにそろえられる組み合わせが見つからなかったため、表示のクロックは0.0001%刻みに丸めています。"
        : "全機械のクロックを0.0001%刻みにそろえられる生産率が見つかりませんでした。表示のクロックは0.0001%刻みに丸めています。レートを下げるか、ティアを上げてベルト／パイプ上限を広げてください。");
    } else if (clockDriftNote(plan)) {
      notes.push(clockDriftNote(plan));
    } else if (planScaled(plan)) {
      notes.push("全機械のクロックを0.0001%刻みで入力できるよう、ライン全体を" + clockPct(plan.cleanScale) + "に切り下げています（"
        + (plan.modeEff === "limit" ? "純粋な限界"
            : (plan.targetCheck && !plan.targetCheck.reachable ? "到達上限" : "指定レート"))
        + "から -" + fmtLossPct(plan) + "%）。"
        + (specifiedNodeSupply() ? "指定した鉱脈の採掘・抽出も同じ比率でアンダークロックし、" : "")
        + "余剰は出ません。");
    }
    if (plan.clockGridOk !== false && plan.clockCap != null
        && plan.clockCap < effectiveOcCap() - 1e-9) {
      notes.push("クロック上限" + Math.round(effectiveOcCap() * 100)
        + "%でも、上限" + Math.round(plan.clockCap * 100)
        + "%以下で組んだ構成の方がレート・誤差の条件に合うため、その構成で計算しています。");
    }
    if (plan.clockGridOk !== false && plan.cleanScale < 0.99) {
      notes.push("この低下率は、探索した構成（マニホールド基本・専用ライン例外のグループ分け、クロック上限以下の各上限、グループ分けが変わる開始レート）の中で一番高い実レートです。台数をさらに増やす組み方、並行ラインを増やす組み方、消費先を専用ラインと幹線で分け合う組み方は探索していないため、全体の最大である保証はありません。");
    }
  }
  var floorNote = clockFloorNote(plan, totals.groups, displayCond);
  if (floorNote) notes.push(floorNote);
  if (quickSearchCut) notes.push("計算の規模が大きいため、代替レシピの探索を時間で打ち切りました。もっと多く作れる組み合わせが残っている可能性があります。");
  if (plan.limitFallback) notes.push("指定した資源を使わないチェーンのため、限界率ではなく目標生産数で計算しています。");
  if (state.ocCap > 1 && effectiveOcCap() <= 1) notes.push("クロック上限" + Math.round(state.ocCap * 100) + "%が選ばれていますが、MAM研究「生産のオーバークロック」が未完了のため、上限100%で計算しています。「未研究のレシピを含める」をONにすると上限を使って計算し、前提条件に研究が表示されます。");
  var varNames = [];
  res.rows.forEach(function (r) {
    if ((r.machine === "particle_accelerator" || r.machine === "converter" || r.machine === "quantum_encoder") && varNames.indexOf(MACHINES[r.machine].ja) === -1) varNames.push(MACHINES[r.machine].ja);
  });
  if (varNames.length) notes.push(varNames.join("・") + "は消費電力がレシピごとに変動する機械なので、レシピごとの平均値で計算しています。");
  var manNames = [], extNames = [];
  displayRaws.forEach(function (r) {
    if (ITEMS[r.id].manual) manNames.push(ITEMS[r.id].ja);
    if (ITEMS[r.id].external) extNames.push(ITEMS[r.id].ja);
  });
  if (manNames.length) notes.push(manNames.join("・") + "は手動供給の原材料として上限なしで扱います。");
  if (extNames.length) notes.push(extNames.join("・") + "は外部供給として扱います。");
  if (notes.length) {
    html += '<div class="calc-notes">' + notes.map(function (n) { return "<p>" + esc(n) + "</p>"; }).join("") + "</div>";
  }

  html += genButtonHtml(plan);
  /* the resources a target stands at 0 for want of come out of the
     fold, so that they can be specified where the others are */
  var shown = {};
  displayRaws.forEach(function (r) { shown[r.id] = true; });
  renderNodePanel(displayRaws.concat(missingNodeIds(plan.priorityInfo)
    .filter(function (id) { return !shown[id]; })
    .map(function (id) { return { id: id, rate: 0 }; })), nodeCond);
  outEl.innerHTML = html;
  renderDepthPanel();
  bindGenButton();
  setCalcBar(calcBarTitle(plan), fmtMw(totals.mw) + " MW・" + totals.machines + "台",
    genEnabled(plan), calcBarWarn(plan));
  var bcHead = document.getElementById("build-cost-head");
  if (bcHead) bcHead.addEventListener("click", function () {
    foldOpen.build = !foldOpen.build;
    bcHead.setAttribute("aria-expanded", foldOpen.build ? "true" : "false");
    document.getElementById("build-cost-body").hidden = !foldOpen.build;
    if (foldOpen.build) revealFold(bcHead.parentElement);
  });
  var useUp = document.getElementById("use-residue");
  if (useUp) useUp.addEventListener("click", useUpResidue);
  var pfHead = document.getElementById("process-fold-head");
  if (pfHead) pfHead.addEventListener("click", function () {
    foldOpen.process = !foldOpen.process;
    processFoldTouched = true;
    saveState();
    pfHead.setAttribute("aria-expanded", foldOpen.process ? "true" : "false");
    var pfBody = document.getElementById("process-fold-body");
    if (pfBody) pfBody.hidden = !foldOpen.process;
    if (foldOpen.process) revealFold(pfHead.parentElement);
  });
}
function costCells(items) {
  return items.map(function (c) {
    var own = ITEMS[c.id];
    return '<div class="raw-cell"><div class="n">' + (own ? iconImg(c.id, own.ja) + esc(own.ja) : c.id === SOMERSLOOP ? "サマースループ" : "携帯式採鉱機")
      + '</div><div class="v num">' + fmtInt(c.amount) + ' <span class="u">個</span></div></div>';
  }).join("");
}
/* what has to be carried to the site to place this plan's machines
   and extractors */
function buildCostHtml(plan, totals, cond) {
  var cost = buildCost(plan, totals.groups, cond);
  var cells = costCells(cost.items);
  if (totals.shards) cells += '<div class="raw-cell"><div class="n">' + iconImg("power_shard", ITEMS.power_shard.ja)
    + esc(ITEMS.power_shard.ja) + '</div><div class="v num">' + fmtInt(totals.shards) + ' <span class="u">個</span></div></div>';
  return '<div class="legend-panel" style="margin-top:14px"><button class="legend-head" id="build-cost-head" type="button" aria-expanded="'
    + (foldOpen.build ? "true" : "false") + '" aria-controls="build-cost-body"><span class="tick" aria-hidden="true"></span>建設に必要な素材'
    + '<span class="chev" aria-hidden="true"><svg viewBox="0 0 20 20" width="18" height="18" focusable="false"><path d="M4 6.5 L16 6.5 L10 15 Z" fill="currentColor"/></svg></span></button>'
    + '<div class="legend-body" id="build-cost-body"' + (foldOpen.build ? "" : " hidden") + '><p class="prog-hint">'
    + cost.buildings.map(function (b) { return esc(b.ja) + " " + fmtInt(b.count) + "台"; }).join("、")
    + "を建てる分です。ベルト、パイプ、分配器、合流器、土台、電線は含みません。</p>"
    + '<div class="raw-grid">' + cells + "</div></div></div>";
}
/* heavy oil residue nobody takes fills its pipe and stops the
   refineries that give it, and no sink takes a fluid: one press
   turns all of it into coke, which a belt and a sink do take */
var COKE = "petroleum_coke";
function residueCoke(surplus) {
  var left = surplus.find(function (r) { return r.id === "heavy_oil_residue"; }), rec = ITEMS[COKE].recipe;
  /* what the clocks' last digit leaves is nothing to act on */
  return left && left.rate >= 0.01 ? left.rate * rec.out / rec.in.heavy_oil_residue : 0;
}
/* the button only where the target takes exactly the residue: a
   node-limit plan shares its nodes out anew for each target */
function residueJoins() {
  return state.mode === "target" && (state.targets.length < TARGET_MAX
    || state.targets.some(function (t) { return t.id === COKE; }));
}
function residueHtml(surplus) {
  var coke = residueCoke(surplus);
  if (!(coke > 0)) return "";
  return '<div class="residue"><p>廃重油は、たまると精製機が止まります。' + (residueJoins()
    ? '</p><button class="alt-action" id="use-residue" type="button">' + iconImg(COKE, "") + "石油コークス " + fmt(coke) + " 個/分にして使い切る</button>"
    : "精製機をあと" + Math.ceil(coke / ITEMS[COKE].recipe.out - 1e-6) + "台建てて石油コークス " + fmt(coke) + " 個/分にすると、使い切れます。</p>") + "</div>";
}
function useUpResidue() {
  var coke = residueCoke(computePlan().res.surplus);
  if (!(coke > 0)) return;
  historyCommitPending(); /* its own undo step, for the toast's button */
  var row = state.targets.find(function (t) { return t.id === COKE; });
  state.targets = normTargets(row ? state.targets.map(function (t) {
    return t === row ? Object.assign({}, t, { rate: t.rate + coke, rateText: null }) : t;
  }) : state.targets.concat({ id: COKE, rate: coke }), true);
  syncTargetMirror();
  renderTargetRows();
  syncPickerPressed();
  render();
  showToast("「" + ITEMS[COKE].ja + "」を" + (row ? "増やしました。" : "生産目標に足しました。"), true);
}
