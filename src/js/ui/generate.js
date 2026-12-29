/* the items the generated layout's process passes through
   (production rows and raw inputs), kept for the
   required-actions list below */
var layoutItemSet = {};
var layoutMachineSet = {};
/* the conditions a layout depends on, in one comparable form;
   under the node limit an unchecked target's number is unused */
function conditionsKey(c) {
  var spec = normNodeSpec(c.nodeSpec);
  return JSON.stringify([
    (normTargets(c.targets) || []).map(function (t) {
      return [t.id, c.mode === "limit" && !t.priority ? null : t.rate, !!t.priority];
    }),
    c.mode, c.ocCap, c.tier, c.useTierAlt, c.useUnacquiredAlt,
    c.useUnresearchedAlt, c.nodeMaximize, c.recipeMix,
    Object.keys(spec).sort().map(function (id) { return [id, spec[id]]; })
  ]);
}
function currentConditions() {
  return Object.assign({}, state, { targets: targetsPayload(), nodeSpec: nodeSpec });
}
/* fields an older save did not record count as unchanged */
function snapshotConditions(snap) {
  return Object.assign({}, snap, {
    targets: snap.targets || [{ id: snap.target, rate: snap.rate }],
    tier: snap.tier == null ? state.tier : snap.tier,
    recipeMix: typeof snap.recipeMix === "boolean" ? snap.recipeMix : state.recipeMix,
    nodeSpec: snap.nodeSpecEdited || nodeSpec
  });
}
var layoutStaleSeen = null; /* the conditions the notice was closed for */
function syncLayoutStale() {
  var box = document.getElementById("layout-stale");
  if (!box || !layoutSnapshot) return;
  var now = conditionsKey(currentConditions());
  var stale = now !== conditionsKey(snapshotConditions(layoutSnapshot));
  box.hidden = !stale || now === layoutStaleSeen;
  if (stale) document.getElementById("layout-stale-text").textContent = "計算タブの今の条件とは違う条件で作った配置です（"
    + conditionsDiffText(snapshotConditions(layoutSnapshot), currentConditions()) + "）。";
}
/* what differs between the layout's conditions and today's */
function conditionsDiffText(was, now) {
  var a = JSON.parse(conditionsKey(was)), b = JSON.parse(conditionsKey(now)), out = [];
  function onOff(v) { return v ? "ON" : "OFF"; }
  [["目標"], ["計算モード"],
    ["クロック上限", function (v) { return Math.round((v || 1) * 100) + "%"; }],
    ["ティア", String], ["未解放ティアを含める", onOff], ["未獲得の代替レシピを含める", onOff],
    ["未研究のレシピを含める", onOff], ["ノード最大化", onOff], ["レシピの併用", onOff], ["ノード指定"]
  ].forEach(function (field, i) {
    if (JSON.stringify(a[i]) === JSON.stringify(b[i])) return;
    out.push(field[0] + (field[1] ? " " + field[1](a[i]) + "→今は" + field[1](b[i]) : ""));
  });
  return out.join("、");
}
/* the layout the last generation or load replaced, for this
   session only, so an unsaved one is not lost to one press */
var prevLayout = null;
function notePrevLayout(before) {
  /* the regeneration on load replaces nothing */
  if (settingsSyncGuard || !before) return;
  if (conditionsKey(snapshotConditions(before)) !== conditionsKey(snapshotConditions(layoutSnapshot))
      || JSON.stringify(before.altMap) !== JSON.stringify(layoutSnapshot.altMap)) prevLayout = before;
}
function generateLayout() {
  var replaced = layoutSnapshot;
  var plan = computePlan();
  var res = plan.res;
  markBigLayout(res.totalCeil);
  layoutItemSet = {};
  layoutMachineSet = {};
  res.rows.forEach(function (r) {
    layoutItemSet[r.itemId || r.id] = true;
    if (r.machine) layoutMachineSet[r.machine] = true;
  });
  res.raws.forEach(function (r) { layoutItemSet[r.id] = true; });
  var totals = { split: 0, merge: 0, junction: 0, found: 0, machines: 0, splitLines: 0, plug: 0, over: 0, balanced: 0 };
  var cond = Object.assign({},
    layoutTransportPin || { tier: state.tier, useTierAlt: state.useTierAlt },
    { orderManifold: true, capBin: displayCapBinGrouping() });
  var units = planUnits(plan, cond);
  /* extraction rows follow the plan's STEP order: each raw is
     placed by the first step that consumes it; ties, and raws
     no step consumes directly, keep the solver's order */
  var firstUse = {};
  units.forEach(function (u, i) {
    Object.keys(u.inputs || {}).forEach(function (k) {
      if (!(k in firstUse)) firstUse[k] = i;
    });
  });
  var orderedRaws = res.raws.map(function (r, i) { return { r: r, i: i }; })
    .sort(function (a, b) {
      var fa = a.r.id in firstUse ? firstUse[a.r.id] : Infinity;
      var fb = b.r.id in firstUse ? firstUse[b.r.id] : Infinity;
      return fa - fb || a.i - b.i;
    }).map(function (x) { return x.r; });
  /* the belt / pipe caps for this generation: the current tier
     and include toggle, or the pinned condition when a saved
     layout is being restored (layoutTransportPin). The cap is
     live only while the plan's HTML is built — beltFor and
     topCap read it — and rests back at uncapped afterwards, so
     the balancer never sees it. The condition is recorded in
     the snapshot below, whichever way it came in. */
  transportCapTier = cond.useTierAlt ? 9 : cond.tier;
  /* tally the belt / pipe Mk this plan actually rides on while
     its diagram is built (beltFor notes each flow's Mk); the
     finished maxima feed the prerequisite list */
  layoutTransportTrack = { belt: 0, pipe: 0 };
  /* the node counts this plan is drawn with: the restored
     snapshot's recorded counts while restoring, the current
     edited / automatic counts otherwise. The effective counts
     are recorded into the snapshot below, so the
     extraction step reproduces exactly on restore */
  var specSource = layoutNodePin || nodeSpec;
  var effSpecs = {}, recordedSpecs = {};
  orderedRaws.forEach(function (rw) {
    var kind = nodeKind(rw.id);
    if (!kind) return;
    effSpecs[rw.id] = effectiveNodeSpec(rw.id, rw.rate, cond, specSource);
    recordedSpecs[rw.id] = effSpecs[rw.id];
  });
  /* dedicated-line grouping (see planGroups): the plates
     it settled on — a grouped producer as one plate per
     consumer plate, sharing the producer's STEP number,
     every other unit one plate. Display units are shallow
     copies so step / anchor bookkeeping never sticks to
     plan rows. The feed partition of each plate (which
     lines each external line bundles) is attached here,
     the one partition the bus model and the plates read */
  var grouped = planGroups(plan, units, cond);
  var groupsMap = grouped.map;
  var displayUnits = grouped.plates.map(function (p) {
    var v = {};
    Object.keys(p.row).forEach(function (k) { v[k] = p.row[k]; });
    v.produced = p.produced;
    v.machines = p.machines;
    v.count = p.count; v.clock = p.clock; v.cp = p.cp; v.shards = p.shards;
    v.by = p.by;
    v.stepNo = p.stepNo;
    v.anchorKey = p.key;
    v.plateId = p.plateId;
    if (p.groupInfo) v.groupInfo = p.groupInfo; else delete v.groupInfo;
    return v;
  });
  displayUnits.forEach(function (u) {
    if (!u.groupInfo) return;
    u.groupInfo.consumerDisplayIdx = displayUnits.findIndex(function (d) {
      return d.anchorKey === u.groupInfo.consumerKey;
    });
  });
  var feedParts = feedPartitions(displayUnits, groupsMap, cond.capBin);
  displayUnits.forEach(function (u) { u.feed = feedParts[u.anchorKey]; });
  /* the item buses between steps, built under the same tier
     cap so their segment Mk, parallel line counts and the
     splitter / merger totals agree with the plates */
  busModel = buildBusModel(displayUnits, orderedRaws, groupsMap, feedParts,
    plan.demands || targetDemandsAt(plan.rate));
  busModel.cond = cond;
  totals.split += busModel.split;
  totals.merge += busModel.merge;
  totals.junction += busModel.junction;
  /* plate models -> placement -> routing, all in the one
     coordinate space (see the coordinate-layout note) */
  var models = [extractionModel(orderedRaws, cond, effSpecs,
    busModel.extractionRates)];
  displayUnits.forEach(function (u) {
    models.push(stageModel(u, u.stepNo, totals, u));
  });
  var genAvailW = layoutAvailW();
  var layout = layoutPlan(models, busModel, genAvailW);
  /* device totals follow the placed parallel-line
     assignment, not the bus model's STEP-order count */
  totals.split -= layout.coSaved.split;
  totals.merge -= layout.coSaved.merge || 0;
  totals.junction -= layout.coSaved.junction;
  layoutCanvasW = layout.W;
  layoutCache = { models: models, bus: busModel, cond: cond,
    availW: genAvailW,
    key: layout.key,
    splitBase: totals.split + layout.coSaved.split,
    mergeBase: totals.merge + (layout.coSaved.merge || 0),
    junctionBase: totals.junction + layout.coSaved.junction };
  var body = '<div class="bus-plan" id="bus-plan" style="width:' + layout.W
    + 'px;height:' + layout.H + 'px">'
    + layout.placed.map(function (pl) {
        return pl.model.render(pl.orient, pl.left, pl.top);
      }).join("")
    + '<div class="bus-overlay" aria-hidden="true">'
    + busOverlayHtml(layout, busModel) + '</div></div>';
  layoutTransportMax = layoutTransportTrack;
  layoutTransportTrack = null;

  var t = ITEMS[state.target];
  /* a rate lowered by less than 0.01% for the clocks is still
     the one that was asked for */
  var asked = planScaled(plan) && !planScaledSeen(plan) && plan.pureRate != null;
  var echo = { rate: asked ? plan.pureRate : plan.rate, demands: (asked ? plan.pureDemands : plan.demands) || null };
  var html = '<div class="target-echo layout-target" style="margin:0 0 12px">'
    + (plan.modeEff === "limit" && (plan.limit || plan.priorityInfo)
      ? '<span class="lt-head">限界率：</span>' + targetsEchoHtml(echo.rate, echo.demands)
        + '<span class="lt-foot">で生産する工場ライン（'
        + (planScaledSeen(plan)
          ? '純粋な限界 ' + esc(targetsRateText(
              plan.pureRate != null ? plan.pureRate
                : plan.limit ? plan.limit.rate : plan.rate,
              plan.pureDemands || null))
            + ' から -' + fmtLossPct(plan) + '%'
            + (plan.limit ? '・' : '')
          : '')
        + (plan.priorityInfo && plan.priorityInfo.apportion
          ? esc(apportionSummaryText(plan.priorityInfo))
          : plan.limit
            ? 'ボトルネック：' + esc(ITEMS[plan.limit.bottleneck].ja)
              + ' 容量 ' + fmt(plan.limit.supply) + ' '
              + unit(plan.limit.bottleneck)
            : plan.priorityInfo && plan.priorityInfo.q != null
              ? '優先確保後の残りで最大化' : '優先目標を確保')
        + '）</span></div>'
      : '<span class="lt-head">目標：</span>' + targetsEchoHtml(echo.rate, echo.demands)
        + '<span class="lt-foot">で生産する工場ライン'
        + (function () {
            var parts = [];
            var ce = targetCheckEcho(plan);
            if (ce) parts.push(ce);
            if (planScaledSeen(plan)) {
              parts.push((plan.targetCheck && !plan.targetCheck.reachable
                  ? '到達上限 ' : '指定 ')
                + targetsRateText(plan.pureRate != null ? plan.pureRate : state.rate,
                    plan.pureDemands || null)
                + ' から -' + fmtLossPct(plan) + '%');
            }
            return parts.length ? '（' + esc(parts.join('・')) + '）' : '';
          })()
        + '</span></div>');

  /* the step index: one row per STEP, just enough to find
     the stage — STEP number, icon, item names and the
     alternate tag; tapping a row pans the diagram viewport
     to that stage. Machine counts, clocks, shards and
     rates live on the plates and in the calc tab, not
     repeated here. STEP 0 leads it */
  html += '<button class="default-rate-btn layout-back" id="layout-back" type="button" hidden>1つ前の配置に戻す</button>';
  var tocStep0 = orderedRaws.length
    ? '<button class="toc-row" type="button" data-goto-step="0">'
      + '<span class="step">STEP 0</span>'
      + iconImg(orderedRaws[0].id, ITEMS[orderedRaws[0].id].ja)
      + '<span class="toc-names"><span class="ja">採掘・抽出</span>'
      + '<span class="en">EXTRACTION</span></span></button>'
    : "";
  html += '<div class="toc" role="navigation" aria-label="工程の目次">'
    + tocStep0
    + units.map(function (u, i) {
        var n = i + 1;
        var iid2 = u.itemId || u.id, it2 = ITEMS[iid2];
        return '<button class="toc-row" type="button" data-goto-step="' + n + '"><span class="step">STEP ' + n + '</span>'
          + iconImg(iid2, it2.ja)
          + '<span class="toc-names"><span class="ja">' + esc(it2.ja)
          + (u.altId && ALT_BY_ID[u.altId] ? '<span class="alt-tag">' + esc(ALT_BY_ID[u.altId].ja) + '</span>' : '')
          + '</span><span class="en">' + esc(it2.en) + '</span></span></button>';
      }).join("") + '</div>';

  html += '<div class="stats">'
    + '<div class="stat hero"><div class="k">必要土台</div><div class="v num">約' + totals.found + '<span class="u">枚</span></div></div>'
    + '<div class="stat"><div class="k">分配器</div><div class="v num" id="stat-split">' + totals.split + '<span class="u">個</span></div></div>'
    + '<div class="stat"><div class="k">合流器</div><div class="v num" id="stat-merge">' + totals.merge + '<span class="u">個</span></div></div>'
    + '</div>'
    + '<button class="default-rate-btn to-floor" id="btn-to-floor" type="button">土台の上に実寸で並べる</button>';

  html += '<div class="legend-panel"><button class="legend-head" id="legend-toggle" type="button" aria-expanded="' + (legendOpen ? "true" : "false") + '"><span class="tick" aria-hidden="true"></span>凡例<span class="chev" aria-hidden="true"><svg viewBox="0 0 20 20" width="18" height="18" focusable="false"><path d="M4 6.5 L16 6.5 L10 15 Z" fill="currentColor"/></svg></span></button><div class="legend-body" id="legend-body"' + (legendOpen ? "" : " hidden") + '><div class="legend">'
    + '<div class="lg-row"><span class="li"><span class="line-sample">' + chevHtml() + '</span><b>ベルト</b></span>'
    + '<span class="li"><span class="lg-node">' + chevHtml() + '<span class="nd split-r"></span></span>分岐</span>'
    + '<span class="li"><span class="lg-node">' + chevHtml() + '<span class="nd merge"></span></span>合流</span>'
    + '</div>'
    + '<div class="lg-row">'
    + BELTS.map(function (b) { return '<span class="mk-chip"><span class="lg-mk-swatch' + beltBgClass(b.mk, false) + '">' + chevHtml(b.mk) + '</span><b>Mk.' + b.mk + '</b> ' + b.cap + '/分</span>'; }).join("")
    + '</div>'
    + '<div class="lg-row"><span class="li"><span class="line-sample pipe">' + chevHtml() + '</span><b>パイプ</b>＝液体・気体</span>'
    + '<span class="li"><span class="lg-node pipe">' + chevHtml() + '<span class="nd split-r pipe"></span></span>パイプ分岐</span>'
    + '</div>'
    + '<div class="lg-row">'
    + PIPES.map(function (p) { return '<span class="mk-chip pipe"><span class="lg-mk-swatch' + beltBgClass(p.mk, true) + '">' + chevHtml(p.mk, true) + '</span><b>Mk.' + p.mk + '</b> ' + p.cap + ' m³/分</span>'; }).join("")
    + '</div>'
    + '<div class="lg-row"><span class="li"><span class="mclock under num">50%</span><b>アンダークロック</b></span>'
    + '<span class="li"><span class="mclock over num">150%</span><b>オーバークロック</b></span>'
    + '<span class="li">生産機械タイルのバッジなし＝100%（STEP 0の抽出タイルは100%も表示）</span></div>'
    + '<div class="lg-row"><span class="li">縦線＝アイテムごとの<b>幹線</b>（上限を超える幹線は並行ラインとして複数本並び、各ラインの流量は幹線タグの下の小タグです。専用ラインは1本ごとに別の縦線、プレート端の縦線はライン間の分配・合流です）</span></div>'
    + '<div class="lg-row"><span class="li"><span class="line-sample over">' + chevHtml() + '</span><span class="over-tag">⚠ 上限超過</span>1台の機械（または1ノード）の流量がベルト／パイプ上限を超え、そのままでは建てられない区間です</span></div>'
    + '</div></div>';

  /* the diagram card goes to its own container outside the
     panel (see #layout-stages in the markup) and the surplus /
     closing guide to #layout-notes; only the summary head stays
     inside the panel. On a phone the three stack in that order;
     at 1024px and up the plan side and the diagram stand the
     same height and the notes run the whole width below them.
     The diagram itself — extraction and the STEP plates —
     rides the balancer-style
     viewport: fitted whole at first, zoom buttons in the card
     head, drag to pan on both axes like a map. The stats, the
     step index above and the surplus / guide stay in the page's
     normal scroll, outside the viewport. */
  var diagramHtml = '<div class="stage layout-view-card" id="layout-view-card"><div class="stage-head"><span class="step">図</span>'
    + '<span class="st-name">配置図</span>'
    + '<span class="bal-zoom" role="group" aria-label="配置図の表示倍率">'
    + '<button class="bal-zbtn" type="button" id="layout-zout" aria-label="縮小">−</button>'
    + '<button class="bal-zbtn" type="button" id="layout-zin" aria-label="拡大">+</button>'
    + '<button class="bal-zbtn fit" type="button" id="layout-zhome">初期位置</button>'
    + '<button class="bal-zbtn fit" type="button" id="layout-zfit">全体表示</button></span></div>'
    + '<div class="plate layout-plate"><div class="bal-view" id="layout-view"><div class="bal-canvas" id="layout-canvas">'
    + body
    + '</div></div>'
    + '<p class="layout-hint" id="layout-hint"' + (layoutHintSeen ? ' hidden' : '') + '>'
    + (window.matchMedia("(hover: hover)").matches
      ? 'ドラッグで移動、Ctrl＋ホイールで拡大・縮小' : 'ドラッグで移動、2本指で拡大・縮小') + '</p>'
    + '<div class="layout-stale" id="layout-stale" role="status" hidden>'
    + '<p id="layout-stale-text"></p>'
    + '<button class="bal-zbtn fit" id="layout-rebuild" type="button">今の条件で作り直す</button>'
    + '<button class="bal-zbtn fit" id="layout-stale-close" type="button">このまま見る</button></div>'
    + '</div></div>';

  var notesHtml = "";
  var loopText = plan.rate > 0 ? loopNotes(res) : [];
  if (loopText.length) notesHtml += '<div class="calc-notes">'
    + loopText.map(function (n) { return "<p>" + esc(n) + "</p>"; }).join("") + "</div>";
  if (plan.rate > 0 && plan.clockGridOk === false && layoutClockPin !== "legacy") {
    notesHtml += '<div class="calc-notes"><p>' + (plan.priorityKept
      ? "優先目標を設定した数で確保するため、ライン全体は下げていません。全機械のクロックを0.0001%刻みにそろえられる組み合わせが見つからなかったため、表示のクロックは0.0001%刻みに丸めています。"
      : "全機械のクロックを0.0001%刻みにそろえられる生産率が見つかりませんでした。表示のクロックは0.0001%刻みに丸めています。レートを下げるか、ティアを上げてベルト／パイプ上限を広げてください。") + '</p></div>';
  }
  if (plan.rate > 0 && clockDriftNote(plan)) {
    notesHtml += '<div class="calc-notes"><p>' + clockDriftNote(plan) + '</p></div>';
  }
  var floorNote = clockFloorNote(plan, groupsMap, cond);
  if (floorNote) notesHtml += '<div class="calc-notes"><p>' + esc(floorNote) + "</p></div>";
  if (plan.rate > 0 && plan.clockGridOk !== false && layoutClockPin !== "legacy"
      && plan.cleanScale < 0.99) {
    notesHtml += '<div class="calc-notes"><p>この生産率は、探索した構成（マニホールド基本・専用ライン例外のグループ分け、クロック上限以下の各上限、グループ分けが変わる開始レート）の中で一番高い実レートです。台数をさらに増やす組み方、並行ラインを増やす組み方、消費先を専用ラインと幹線で分け合う組み方は探索していないため、全体の最大である保証はありません。</p></div>';
  }
  if (res.surplus.length) {
    notesHtml += '<p class="sub-head green"><span class="tick" aria-hidden="true"></span>余剰（行き場のない副産物）</p><div class="raw-grid">';
    res.surplus.forEach(function (r) {
      notesHtml += '<div class="raw-cell surplus"><div class="n">' + iconImg(r.id, ITEMS[r.id].ja) + esc(ITEMS[r.id].ja) + '</div><div class="v num">' + fmt(r.rate) + ' <span class="u">' + unit(r.id) + '</span></div></div>';
    });
    notesHtml += '</div>';
  }

  /* the closing guide is structured — a title, short headed
     sections and bullet lines — instead of one unbroken
     paragraph. Its conditional sections are only written when
     they happened in this plan: a single-machine (plug-in)
     line, a stage split into lines, or pipe junctions.
     The overlay rested the transport cap back at uncapped,
     so the plan's own cap is restored for the guide's
     cap figures */
  transportCapTier = cond.useTierAlt ? 9 : cond.tier;
  var guideHtml = '<div class="guide">'
    + '<h3 class="guide-title"><span class="tick" aria-hidden="true"></span>読み方</h3>'
    + '<h4 class="guide-h">プレートと幹線の並び</h4>'
    + '<ul>'
    + '<li>プレートはSTEP順に左上から右下へ、列に並びます。スマホ幅でも2列に折り返し、画面が広いほど列が増えます。</li>'
    + '<li>幹線（アイテムごとの縦線）は列のすき間を通ります。使う工程に近いすき間を通るため、ラインが左端へ戻ることはありません。離れた列へはプレートのすき間を通ります。</li>'
    + '</ul>'
    + '<h4 class="guide-h">幹線の読み方</h4>'
    + '<ul>'
    + '<li><b>幹線</b>：アイテムごとに1本です。採掘・抽出と生産（副産物を含みます）が、上限に収まるラインごとに合流します。</li>'
    + '<li><b>分岐・合流</b>：分岐で消費STEPへ取り出し、生産物は合流して戻ります。丸＝分配器、三角＝合流器です（曲がり角には付きません）。生産が消費より下にある幹線は上向きに流れ、流量は取り出すと減り、合流すると増えます。</li>'
    + '<li><b>終端タグ</b>：ラインの終わりのアイコンと流量です。橙色は完成品、緑色は余剰・副産物です。</li>'
    + '<li><b>並行ライン</b>：流量が1本の上限を超える幹線は、複数本の縦線として並びます。各ラインの流量は幹線タグの下の小タグ、終端タグもラインごとです。合流・分岐は分配器・合流器の印の所でラインへ分かれて入ります。合計流量を1本で運ぶ区間はありません。流量のない区間は描かれないため、縦線が途中で終わって次の合流・分岐から始まることがあります。</li>'
    + (busModel.reverse ? '<li><b>上向きの区間</b>：下流の副産物や循環レシピの材料が、上流へ戻る流れです。</li>' : '')
    + '</ul>'
    + '<h4 class="guide-h">プレート内の本線</h4>'
    + '<ul>'
    + '<li><b>入口（上の本線）</b>：分配器で1台ずつ機械へ分岐します。進むほど残量が減ります。</li>'
    + '<li><b>出力（下の本線）</b>：合流器で集めます。進むほど流量が増えます。終端の出力は下のタグへつなぎます。</li>'
    + '<li>合計が1本の上限に収まる流量は、行の折り返しや出力ラインの数によらず、1本の本線で全台を順につなぎます。見出しの数字はその合計です。</li>'
    + '<li>本線は行の端で折り返して次の行へ続きます。折り返しの縦線がその接続です。</li>'
    + '</ul>'
    + '<h4 class="guide-h">' + (BELT_STYLE.enabled ? '数字とバー' : '数字とチップ') + '</h4>'
    + '<ul>'
    + (BELT_STYLE.enabled
      ? '<li><b>タグの数字</b>：幹線タグは合流する合計流量（/分）、その下の小タグは各並行ラインの流量です。専用ラインはその流量です。</li>'
      : '<li><b>数字</b>：その区間の流量（/分）です。幹線タグにも併記します。</li>')
    + (BELT_STYLE.enabled
      ? '<li><b>バー</b>：色と数字は、必要なベルト／パイプのMk.です（凡例を参照してください）。</li>'
      : '<li><b>チップ</b>：必要なベルト／パイプのMk.です。</li>')
    + '</ul>';
  if (totals.plug > 0) guideHtml += '<h4 class="guide-h">機械が1台のライン</h4>'
    + '<ul><li>本線は引かず、入力は機械の上辺へ、出力は下辺から直結します。</li><li>複数入力は遠いものほど上を通り、交差しません。横並びの機械の出力は同じ高さでつながります。</li></ul>';
  if (Object.keys(groupsMap).length) guideHtml += '<h4 class="guide-h">専用ライン</h4>'
    + '<ul><li>マニフォールドでは取り出せない所は、生産機械を消費先ごとのグループに分け、専用ラインで直結します（見出しの「専用ライン → STEP○」です）。</li>'
    + '<li>1本ごとに別レーンを通り、交差は切れ目で示します（合流ではありません）。採掘・抽出と副産物は幹線へ、ラインごとに分かれて合流します。</li></ul>';
  if (totals.splitLines > 0) guideHtml += '<h4 class="guide-h">ライン分割</h4>'
    + '<ul><li>上限（ベルト最大' + topCap(false) + '個/分・パイプ最大' + topCap(true) + 'm³/分'
    + (cond.useTierAlt ? '' : '、生成時のティアで解放されている範囲')
    + '）を超える工程は、流量が上限に収まる台数ずつラインを分けます（点線枠＝1ライン。1台のラインは横並びです）。</li>'
    + '<li>幹線との出入りはプレート単位にまとめ、上限に収まる分ずつ分けます。プレート端の縦線が各ラインへ分配・合流し、幹線側も並行ラインに分かれて受けます。</li>'
    + (totals.balanced > 0
      ? '<li>台数がライン数で割り切れない工程は、端数の機械の出力を分配器で分けて残りの機械と合わせ、どのラインも同じ流量にします（例：ネジ7台を3ラインへ分ける時は、2台ずつの3ラインへ残り1台を3分割して足します）。</li>'
      : '')
    + '</ul>';
  if (totals.over > 0 || (models[0].overCount || 0) > 0
      || busModel.overBranches > 0) {
    guideHtml += '<h4 class="guide-h">上限超過</h4>'
      + '<ul><li>赤枠の区間と「⚠ 上限超過」のタグは、1台の機械の入出力（または1ノードの抽出）がベルト／パイプ上限を超えている所です。ラインを分けても解消しないため、そのままでは建てられません。</li>'
      + '<li>クロックを下げる、ティアを上げて上のMk.を使う、ノードを増やす、のいずれかで解消します。</li></ul>';
  }
  guideHtml += '<h4 class="guide-h">前提</h4>'
    + '<ul>'
    + '<li>分岐はマニフォールド方式です。比率分割はしません。</li>'
    + '<li>台数・クロックの決め方は計算タブ「補足・出典」のとおりです。クロックは機械カードのバッジ（100%はバッジなし）、パワー・シャード数は計算タブで確認できます。</li>'
    + '<li>土台は設置面積＋前後のライン幅からの概算です（1列8台で折り返します）。</li>'
    + '</ul>'
    + '<h4 class="guide-h">採掘・抽出とノード指定</h4>'
    + '<ul>'
    + '<li>採鉱機のMk.はティアで決まります（Mk.2＝ティア4、Mk.3＝ティア8。「未解放ティアを含める」ONではMk.3です）。</li>'
    + '<li>1ノード（100%）：固体は高120・中60・低30×Mk.倍率（×1／×2／×4）、原油は高240・中120・低60、水は120m³/分（揚水ポンプ1台）、窒素は高120・中60・低30m³/分（サブノード1基）です。1ノードの供給は、解放済みのベルト1本の上限（ティア1では60/分）までです。</li>'
    + '<li>純度・個数は計算タブ一番上のノード指定で指定します。指定したノードのうち、必要量を満たせる一番少ない個数だけを使い（同じ個数なら高純度を優先）、使わない指定ノードはSTEP 0に表示しません。目標生産数モードの初期値は高純度で足りる個数で、通常はこの構成のまま計算します。その構成では厳密に釣り合わず、全体を下げる低下が大きい場合だけ容量の小さい純度構成を選ぶことがあり、STEP 0にその構成を表示します。ノード限界モードでは、指定した資源だけを使います。</li>'
    + '<li>採掘・抽出は、使うノード1台ごとにタイルで表示します。タイルには純度とその台の流量、右上にクロックのバッジ（100%も表示）が出ます。純度が混ざる場合も全台同じクロック設定で、必要量だけを出す値です。各タイルの出力は他の工程と同じ合流バーで集まって幹線へつながります。見出し右の「容量」は使うノードの100%時の供給容量です（供給量そのものは出力行の流量です）。</li>'
    + '<li>目標生産数モードで指定した供給が足りない場合は、達成できないことと不足量を表示し、プランは到達できる上限の範囲で生成します。</li>'
    + '</ul>';
  if (totals.junction + layout.coSaved.junction > 0) guideHtml += '<h4 class="guide-h" id="guide-junction-h"'
    + (totals.junction > 0 ? '' : ' hidden') + '>パイプ分岐</h4>'
    + '<p id="guide-junction-p"' + (totals.junction > 0 ? '' : ' hidden')
    + '>ジャンクションは延べ <span id="guide-junction">' + totals.junction + '</span> か所です。</p>';
  guideHtml += '</div>';
  /* the closing guide is standing explanation: it lives
     below the diagram behind one fold (the calc / alt tabs'
     legend manner), not resident on the page. The surplus
     and the plan's own notes above stay visible */
  notesHtml += '<div class="legend-panel"><button class="legend-head fold-head" id="layout-guide-toggle" type="button" aria-expanded="false"><span class="tick" aria-hidden="true"></span>読み方・補足<span class="chev" aria-hidden="true"><svg viewBox="0 0 20 20" width="18" height="18" focusable="false"><path d="M4 6.5 L16 6.5 L10 15 Z" fill="currentColor"/></svg></span></button><div class="legend-body" id="layout-guide-body" hidden>'
    + guideHtml + '</div></div>';
  transportCapTier = 9; /* the cap was for this plan's HTML only */

  layoutEl.innerHTML = html;
  layoutStagesEl.innerHTML = diagramHtml;
  document.getElementById("layout-rebuild").addEventListener("click", function () {
    if (startGeneration()) return;
    switchTab("calc");
    showToast("今の条件では生成できません。計算結果を確認してください。");
  });
  document.getElementById("layout-stale-close").addEventListener("click", function () {
    layoutStaleSeen = conditionsKey(currentConditions());
    syncLayoutStale();
  });
  applyCrossGaps();
  layoutNotesEl.innerHTML = notesHtml;
  document.getElementById("layout-back").addEventListener("click", function () {
    if (!prevLayout) return;
    applyTreeSnapshot(prevLayout);
    showToast("1つ前の配置に戻しました。計算タブの条件も、その配置のものに変わりました。");
  });
  layoutEl.querySelectorAll("[data-goto-step]").forEach(function (b) {
    b.addEventListener("click", function () {
      var el = document.getElementById("stage-step-" + b.getAttribute("data-goto-step"));
      if (!el) return;
      /* panToCanvasY pans the diagram itself to the STEP
         (zooming up to natural size first when the fitted
         view is shrunk) beside whatever the plan window
         covers, and flashes its outline, so the tapped STEP
         is what the reader sees. Before the
         viewport has a size (it fits itself when the tab is
         shown) the old scroll-into-view stands in. */
      /* on a phone the window covers the diagram: fold it first */
      if (planWinCtrl && window.matchMedia("(max-width: 1023px)").matches)
        planWinCtrl.setMinimized(true);
      if (layoutViewCtrl && layoutViewCtrl.panToCanvasY(el.offsetTop, el.offsetLeft)) {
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
    });
  });
  var guideBtn = document.getElementById("layout-guide-toggle");
  if (guideBtn) guideBtn.addEventListener("click", function () {
    var open = guideBtn.getAttribute("aria-expanded") === "true";
    guideBtn.setAttribute("aria-expanded", open ? "false" : "true");
    var gb = document.getElementById("layout-guide-body");
    if (gb) gb.hidden = open;
    if (!open) fitGuideColumns();
  });
  document.getElementById("btn-to-floor").addEventListener("click", openFloorWithPlan);
  var legendBtn = document.getElementById("legend-toggle");
  if (legendBtn) legendBtn.addEventListener("click", function () {
    legendOpen = !legendOpen;
    legendBtn.setAttribute("aria-expanded", legendOpen ? "true" : "false");
    var lb = document.getElementById("legend-body");
    if (lb) lb.hidden = !legendOpen;
  });
  layoutUsesOc = res.rows.some(function (r) { return r.clock > 1 + 1e-9; })
    || Object.keys(groupsMap).some(function (k) {
      return groupsMap[k].groups.some(function (g) { return g.clock > 1 + 1e-9; });
    });
  layoutSnapshot = { target: state.target, rate: state.rate, rateText: state.rateText || undefined, targets: targetsPayload(), mode: state.mode, targetCap: layoutLegacyTargetPin ? undefined : true, byproducts: layoutLegacyWastePin ? undefined : true, allocation: allocationMark(), allocWeights: allocationWeights() || undefined, ocCap: state.ocCap, flowUnit: state.flowUnit, useUnresearchedAlt: state.useUnresearchedAlt, nodeMaximize: state.nodeMaximize, useUnacquiredAlt: state.useUnacquiredAlt, tier: cond.tier, useTierAlt: cond.useTierAlt, nodeSpec: recordedSpecs, nodeSpecEdited: JSON.parse(JSON.stringify(layoutNodeEditedPin || (layoutNodePin ? {} : nodeSpec))), clockGrid: layoutClockPin === "legacy" ? undefined : clockMarkerForMode(plan.groupMode), clockCap: plan.clockCap, altMap: autoAltMap(optimizedOverrides()), recipeMix: state.recipeMix };
  notePrevLayout(replaced);
  saveState();
  syncSaveBar();
  renderLayoutActions();
  /* a fresh diagram starts fitted: drop the old viewport
     controller with the DOM it drove, and fit the new one now
     if the tab is already showing (otherwise switchTab fits
     it on entry, when it first has a size) */
  layoutViewCtrl = null;
  setupLayoutView();
  fitGuideColumns();
}

/* ---------- the layout's required actions ----------
   What the generated layout uses but the current progress
   (tier / acquired / research) does not cover yet, collected
   into one list above the stages. Driven purely by what the
   layout uses, never by the include settings; when everything
   is covered the block is not shown at all. Recomputed when a
   layout is generated and whenever the layout tab is opened,
   so returning after progress changes shows the fresh state —
   except the belt / pipe lines, which judge against the
   generation tier pinned in the snapshot (see below). */
function renderLayoutActions() {
  var box = document.getElementById("layout-actions");
  if (!box) return;
  syncLayoutStale();
  var back = document.getElementById("layout-back");
  if (back) back.hidden = !prevLayout;
  if (!layoutSnapshot) { box.innerHTML = ""; return; }
  var usedAlts = altMapIds(layoutSnapshot.altMap);
  var tierLines = [], acqLines = [];
  var needNodes = {};
  Object.keys(usedAlts).forEach(function (altId) {
    var a = ALT_BY_ID[altId];
    var t = ALT_TIER[altId];
    if (t != null && t > state.tier) tierLines.push({ tier: t, text: (a.std ? "『" : "代替『") + a.ja + "』：ティア" + t + "で解放" });
    if (!altOwned(altId)) acqLines.push("ハードドライブで代替『" + a.ja + "』の解放が必要");
    /* every dependency on the alternate's schematic must
       hold (see altResearchOk), so each unfinished research
       entry is due a line, whatever the tier already covers */
    var routes = ALT_ROUTES[altId] || [];
    routes.forEach(function (r) {
      if (r.r && !researchNameDone(r.r)) needNodes[r.r] = true;
    });
  });
  Object.keys(BASE_RESEARCH).forEach(function (itemId) {
    if (layoutItemSet[itemId] && !researchNameDone(BASE_RESEARCH[itemId])) needNodes[BASE_RESEARCH[itemId]] = true;
  });
  /* a plan that actually overclocks needs the MAM unlock */
  if (layoutUsesOc && !ocResearchDone()) needNodes[OC_RESEARCH] = true;
  /* the transport the plan rides on: the highest belt / pipe
     Mk it actually uses (tallied while the diagram was built),
     when that Mk unlocks above the tier the layout was
     generated under — the condition pinned in the snapshot
     (cond.tier in generateLayout), not the current tier
     setting, so restoring the plan after the setting has
     moved neither drops nor gains the line. This includes
     the pipe Mk.1 floor a pre-tier-3 plan still needs. The
     lines join the tier group and sort in by tier below.
     (The alternate / research lines above keep judging
     against the current progress.) */
  var genTier = transportCondFrom(layoutSnapshot).tier;
  [["belt", BELTS, "ベルト"], ["pipe", PIPES, "パイプ"]].forEach(function (fam) {
    var mk = layoutTransportMax[fam[0]];
    if (!mk) return;
    var entry = null;
    fam[1].forEach(function (b) { if (b.mk === mk) entry = b; });
    if (entry && entry.tier > genTier) {
      tierLines.push({ tier: entry.tier, text: fam[2] + "Mk." + mk + "：ティア" + entry.tier + "で解放" });
    }
  });
  /* the miner Mk the extraction step rides on, judged the
     same way: only a plan that actually mines solids, and
     only when that Mk unlocks above the generation tier
     (the include toggle's Mk.3) */
  var miner = minerFor(transportCondFrom(layoutSnapshot));
  var usesMiner = Object.keys(layoutItemSet).some(function (id) { return nodeKind(id) === "miner"; });
  if (usesMiner && miner.tier > genTier) {
    tierLines.push({ tier: miner.tier, text: "採鉱機 Mk." + miner.mk + "：ティア" + miner.tier + "で解放" });
  }
  /* the other extractors, judged the same way against the
     generation tier: only a plan that actually draws that
     resource, and only while its building unlocks above
     the tier the layout was generated under */
  EXTRACTOR_TIER.forEach(function (e) {
    var used = Object.keys(layoutItemSet).some(function (id) {
      return nodeKind(id) === e.kind;
    });
    if (used && e.tier > genTier) {
      tierLines.push({ tier: e.tier,
        text: e.ja + "：ティア" + e.tier + "で解放" });
    }
  });
  /* production machines and the target recipe, judged
     against the current tier setting like the alternate
     lines above */
  Object.keys(MACHINES).forEach(function (mk) {
    var mc = MACHINES[mk];
    if (layoutMachineSet[mk] && mc.tier > state.tier) {
      tierLines.push({ tier: mc.tier, text: mc.ja + "：ティア" + mc.tier + "で解放" });
    }
  });
  (normTargets(layoutSnapshot.targets)
    || [{ id: layoutSnapshot.target, rate: layoutSnapshot.rate }])
    .forEach(function (tt) {
      if (!(tt.rate > 0)) return;
      var layoutRecipeTier = RECIPE_TIER[tt.id];
      if (layoutRecipeTier != null && layoutRecipeTier > state.tier
          && !(layoutSnapshot.altMap && layoutSnapshot.altMap[tt.id]
            && !(Array.isArray(layoutSnapshot.altMap[tt.id])
              && layoutSnapshot.altMap[tt.id].some(function (p) { return !p.alt; })))) {
        tierLines.push({ tier: layoutRecipeTier,
          text: "レシピ『" + ITEMS[tt.id].ja + "』：ティア" + layoutRecipeTier + "で解放" });
      }
    });
  /* the list's order: tier unlocks youngest tier first, then
     MAM research shallowest in its tree first (ties broken by
     tree order), then the hard-drive (alternate) unlocks. The
     research names show in Japanese, like the MAM tab. */
  tierLines.sort(function (a, b) { return a.tier - b.tier; });
  var treeOrder = {};
  MAM_NODES.forEach(function (n) { if (!(n.tree in treeOrder)) treeOrder[n.tree] = Object.keys(treeOrder).length; });
  var nodeLines = Object.keys(needNodes).map(function (name) {
    var node = MAM_BY_NAME[name];
    return { name: name, depth: mamDepthOf(name), tree: node ? treeOrder[node.tree] : 99 };
  }).sort(function (a, b) { return a.depth - b.depth || a.tree - b.tree; })
    .map(function (x) { return "MAM研究『" + mamNodeJa(x.name) + "』が必要"; });
  var lines = tierLines.map(function (x) { return x.text; })
    .concat(nodeLines)
    .concat(acqLines);
  if (!lines.length) { box.innerHTML = ""; return; }
  /* the guide's own margin-top is zeroed here so the space
     above the first line equals the space below the last one
     (the panel body's padding alone) */
  box.innerHTML = '<section class="panel" aria-label="このプランの前提条件"><div class="panel-head"><h2>このプランの前提条件</h2></div><div class="panel-body"><div class="guide" style="margin-top:0"><ul>'
    + lines.map(function (l) { return "<li>" + esc(l) + "</li>"; }).join("")
    + "</ul></div></div></section>";
}

/* ================= generation flow （生産ツリーを生成） =================
   The generate button's behaviour, by depth:
   - オフ: generate at once from the standard recipes and move
     to the layout tab, exactly as this button always did.
   - 小: generate at once from the fast search (the same result
     the calc tab already shows), then a completion dialog.
   - 中 / 大 / 最大: the exact search runs only here. When the
     pre-estimated scale passes the depth's line, a warning
     dialog asks first (once per depth per session; the answer
     is not saved). The search itself runs in chunks behind a
     progress dialog that blocks other input; it can be stopped
     from there, and stopping asks whether to build from the
     best combination found so far, keep searching, or abandon
     the generation entirely (the existing layout is then left
     untouched). Every searched generation ends in a completion
     dialog that reports the time taken, how many steps were
     saved against the standard recipes, and honestly whether
     the shortest combination is guaranteed. */
var WARN_LINE = { mid: 100000, large: 100000, max: 100000 };
var LIGHT_LINE = 2000; /* at or below this estimate the search runs without a progress dialog */
var warnApproved = {}; /* depth -> true, for this session only (never saved) */
var genSession = null; /* the running chunked search, while one is up */
var warnChoice = null; /* callback awaiting the warning dialog's answer */
/* the progress dialog doubles as the press feedback for
   every generation, fast or slow: it is shown (with an
   indeterminate bar) before any work starts, the work is
   deferred until it has painted, and it stays up at least
   GEN_BUSY_MIN_MS so a fast generation still visibly
   registers. A heavy exact search then takes the same
   dialog over with its measured bar and cancel button */
var GEN_BUSY_MIN_MS = 350;
var genBusy = false, genBusyShownAt = 0;
function showGenBusy() {
  genBusy = true;
  genBusyShownAt = Date.now();
  var title = document.getElementById("progress-title");
  if (title) title.textContent = "生成中";
  var wrap = document.getElementById("prog-bar-wrap");
  if (wrap) { wrap.classList.add("indeterminate"); wrap.removeAttribute("aria-valuenow"); }
  var body = document.getElementById("progress-body");
  if (body) body.textContent = "生産ツリーを生成しています…";
  var pc = document.getElementById("prog-cancel");
  if (pc) pc.hidden = true; /* nothing to cancel until a search session exists */
  showModal("progress-modal");
}
function hideGenBusy() {
  genBusy = false;
  hideModal("progress-modal");
  var pc = document.getElementById("prog-cancel");
  if (pc) pc.hidden = false;
}
/* run cb once the busy dialog has been up for the minimum
   time, hiding it first; a long search passes straight
   through with no added wait */
function genBusyDone(cb) {
  var wait = GEN_BUSY_MIN_MS - (Date.now() - genBusyShownAt);
  if (!genBusy || wait <= 0) { hideGenBusy(); cb(); return; }
  setTimeout(function () { hideGenBusy(); cb(); }, wait);
}
/* defer the work until the busy dialog has painted (two
   animation frames), with a timer fallback for a hidden
   or throttled page where frames may not fire */
function afterGenBusyPaint(cb) {
  var ran = false;
  function run() { if (!ran) { ran = true; cb(); } }
  if (window.requestAnimationFrame) {
    requestAnimationFrame(function () { requestAnimationFrame(run); });
  }
  setTimeout(run, 80);
}

/* while a dialog is open the page behind it is inert, focus is
   in the dialog, and it goes back where it was on closing */
var modalReturn = null;
function openModal() { return document.querySelector(".modal-backdrop:not([hidden])"); }
function showModal(id) {
  var m = document.getElementById(id);
  if (!m) return;
  if (!openModal()) modalReturn = document.activeElement;
  m.hidden = false;
  document.querySelector(".wrap").inert = true;
  var box = m.querySelector(".modal");
  /* a text box is focused only where that opens no on-screen keyboard */
  var field = window.matchMedia("(hover: hover)").matches && m.querySelector("input[type=text]");
  if (box) box.tabIndex = -1;
  if (field || box) (field || box).focus({ preventScroll: true });
}
function hideModal(id) {
  var m = document.getElementById(id);
  if (m) m.hidden = true;
  if (openModal()) return;
  document.querySelector(".wrap").inert = false;
  var back = modalReturn;
  modalReturn = null;
  if (back && back.isConnected && back !== document.body) back.focus({ preventScroll: true });
}
/* Escape presses the button that leaves things as they are (over
   a running search, the one that pauses it and asks) */
document.addEventListener("keydown", function (e) {
  if (e.key !== "Escape" || e.isComposing) return;
  var m = openModal();
  if (!m) return;
  var id = { "warn-modal": "warn-no", "progress-modal": "prog-cancel", "cancel-modal": "cancel-continue", "done-modal": "done-close",
    "save-modal": "save-cancel", "rename-modal": "rename-cancel", "confirm-modal": "confirm-cancel" }[m.id];
  var btn = id && document.getElementById(id);
  if (id === "confirm-cancel" && btn.hidden && document.getElementById("confirm-no").hidden)
    btn = document.getElementById("confirm-yes"); /* a notice: its one button closes it */
  e.preventDefault(); /* this press is the dialog's alone */
  if (btn && !btn.hidden && !btn.disabled) btn.click();
});
var toastTimer = null;
function showToast(msg, undoable) {
  var el = document.getElementById("toast");
  if (!el) return;
  el.textContent = msg;
  if (undoable) {
    historyCommitPending();
    var at = historyCommitted, btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = "元に戻す";
    btn.addEventListener("click", function () {
      historyCommitPending();
      /* a later edit would be undone in its place */
      if (historyCommitted !== at) showToast("そのあとに別の変更をしたため、ここからは戻せません。");
      else historyStep(true);
    });
    el.appendChild(btn);
  }
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { el.textContent = ""; }, undoable ? 10000 : 4000);
}
function dropUndoToast() {
  var el = document.getElementById("toast");
  if (el && el.querySelector("button")) { clearTimeout(toastTimer); el.textContent = ""; }
}
function fmtInt(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ","); }
function fmtElapsed(ms) {
  var s = ms / 1000;
  if (s < 10) return (Math.round(s * 10) / 10) + "秒";
  if (s < 60) return Math.round(s) + "秒";
  var m = Math.floor(s / 60), r = Math.round(s - m * 60);
  return m + "分" + (r ? r + "秒" : "");
}

/* a diagram draws every machine. From LAYOUT_BIG machines it takes
   seconds and a phone's browser may close the page for want of
   memory; past LAYOUT_MAX (see calc/format.js) a computer's does too */
var LAYOUT_BIG = 3000;
var LAYOUT_BIG_KEY = "satisfactory-big-layout"; /* set while a big one is drawn */
function confirmBigLayout(count) {
  var over = count > LAYOUT_MAX;
  showConfirm({
    title: over ? "台数が多すぎます" : "大きな工場です",
    bodyHtml: "この条件の工場は約" + count.toLocaleString("ja-JP") + "台です。<br>"
      + (over
        ? "配置図にできるのは" + LAYOUT_MAX.toLocaleString("ja-JP") + "台までです。目標の数や供給を減らしてください。計算結果はこのまま使えます。"
        : "配置図の表示に時間がかかり、スマホではページが閉じることがあります。生成しますか？"),
    yesLabel: over ? "閉じる" : "生成する",
    cancelLabel: over ? null : undefined,
    onYes: over ? null : function () { startGeneration(true); }
  });
}
/* the mark is taken off once the page has survived the drawing; one
   found at the next start means it did not (see startup.js) */
function markBigLayout(count) {
  if (!(count > LAYOUT_BIG)) return;
  try {
    localStorage.setItem(LAYOUT_BIG_KEY, "1");
    setTimeout(function () { localStorage.removeItem(LAYOUT_BIG_KEY); }, 3000);
  } catch (e) { /* no storage: nothing is restored either */ }
}
function startGeneration(sized) {
  if (genSession || genBusy) return true;
  if (noRateYet()) return false;
  /* nothing to generate while the plan is a diagnosis with
     no resource specified, or a zero rate the current depth
     already searched; at an exact depth a forbidden or
     zero-rate small result still gets its proper search */
  var plan0 = computePlan();
  var exactDepth = searchDepth === "mid" || searchDepth === "large" || searchDepth === "max";
  if (plan0.limitDiag === "no-spec") return false;
  if (!(plan0.rate > 0) && !exactDepth) return false;
  var count = plan0.res.totalCeil;
  if (count > LAYOUT_BIG && !sized) {
    confirmBigLayout(count);
    return true;
  }
  var t0 = Date.now();
  showGenBusy();
  afterGenBusyPaint(function () { startGenerationWork(t0); });
  return true;
}
function startGenerationWork(t0) {
  if (searchDepth === "off") {
    layoutOvrPin = {};
    generateLayout();
    layoutOvrPin = null;
    genBusyDone(function () { switchTab("layout"); });
    return;
  }
  if (searchDepth === "small") {
    finishGeneration(optimizedOverrides(), { t0: t0, note: "small" });
    return;
  }
  var depth = searchDepth;
  /* the mixed plan already stands at what the resources
     allow: the one-recipe-per-item walk cannot beat it */
  var quick = optimizedOverrides(), share = mixBoundShare(quick);
  if (share >= 0.99) {
    finishGeneration(quick, { t0: t0, note: "bound", share: share });
    return;
  }
  var est = estimateSearchScale();
  if (est.cands === 0) {
    finishGeneration({}, { t0: t0, note: "done" });
    return;
  }
  if (est.combos > WARN_LINE[depth] && !warnApproved[depth]) {
    warnChoice = function (choice) {
      if (choice === "yes") {
        warnApproved[depth] = true;
        showGenBusy();
        afterGenBusyPaint(function () { runExactGeneration(depth, est, t0); });
      } else if (choice === "small") {
        showGenBusy();
        afterGenBusyPaint(function () {
          finishGeneration(optimizedOverrides(), { t0: t0, note: "small" });
        });
      }
    };
    var timeText = depth === "mid" ? "最大で10秒ほど" : (depth === "large" ? "最大で2分ほど" : null);
    var wb = document.getElementById("warn-body");
    if (wb) wb.textContent = "深度「" + depthJa(depth) + "」で代替レシピを探索します。候補の組み合わせが多いため、"
      + (timeText ? "生成に" + timeText + "かかる見込みです。" : "上限がないため、生成にかなり時間がかかる場合があります。")
      + "よろしいですか？";
    hideGenBusy();
    showModal("warn-modal");
    var wy = document.getElementById("warn-yes");
    if (wy) wy.focus();
    return;
  }
  runExactGeneration(depth, est, t0);
}

function runExactGeneration(depth, est, t0) {
  if (est.combos <= LIGHT_LINE) {
    var lightCtrl = createExactSearch(SEARCH_LIMITS[depth]);
    if (!lightCtrl) { finishGeneration({}, { t0: t0, note: "done" }); return; }
    var st = "running", guard = 0;
    while (st === "running" && guard++ < 1000000) st = lightCtrl.step();
    finishGeneration(lightCtrl.resultOvr(), { t0: t0, note: st === "done" ? "done" : "budget" });
    return;
  }
  /* heavy searches go to the workers when available; the
     adapter falls back to the single-thread walk on any
     worker failure, and a null here (no workers at all)
     takes the same chunked single-thread path as before */
  var ctrl = createParallelExactSearch(SEARCH_LIMITS[depth]);
  var parallel = !!ctrl;
  if (!ctrl) ctrl = createExactSearch(SEARCH_LIMITS[depth]);
  if (!ctrl) { finishGeneration({}, { t0: t0, note: "done" }); return; }
  var session = {
    ctrl: ctrl, depth: depth, t0: t0, timer: null, tick: null, parallel: parallel,
    nodeBudget: SEARCH_LIMITS[depth].nodes || 0,
    predictedMs: Math.max(4000, Math.min(600000, est.combos * 2.5))
  };
  genSession = session;
  var genTitle = document.getElementById("progress-title");
  if (genTitle) genTitle.textContent = "代替レシピを探索中";
  var genPc = document.getElementById("prog-cancel");
  if (genPc) genPc.hidden = false;
  updateProgress(session);
  showModal("progress-modal");
  var pc = document.getElementById("prog-cancel");
  if (pc) pc.focus();
  if (parallel) {
    ctrl.onProgress = function () { if (genSession === session) updateProgress(session); };
    ctrl.onDone = function (status) {
      if (genSession !== session) return;
      if (session.timer) { clearInterval(session.timer); session.timer = null; }
      genSession = null;
      hideModal("progress-modal");
      finishGeneration(ctrl.resultOvr(), { t0: t0, note: status === "done" ? "done" : "budget" });
    };
    session.tick = function () {
      if (genSession !== session) return;
      updateProgress(session);
      ctrl.checkDeadline();
    };
    session.timer = setInterval(session.tick, 100);
    ctrl.start();
    return;
  }
  session.tick = function () {
    if (genSession !== session) return;
    var status = ctrl.step();
    if (genSession !== session) return;
    updateProgress(session);
    if (status === "running") { session.timer = setTimeout(session.tick, 0); return; }
    genSession = null;
    hideModal("progress-modal");
    finishGeneration(ctrl.resultOvr(), { t0: t0, note: status === "done" ? "done" : "budget" });
  };
  session.timer = setTimeout(session.tick, 0);
}

function updateProgress(session) {
  var ctrl = session.ctrl;
  var elapsed = Date.now() - session.t0;
  var best = ctrl.bestObj();
  var bestTxt = !best ? "現在の最良：―"
    : allocationActive() && !priorityActive()
      ? "現在の最良：チェックなし目標の割合 ×" + fmt(-best[1])
    : priorityActive()
      ? "現在の最良：優先確保 " + fmt(-best[1]) + " "
        + unit((targetList().filter(function (t) {
            return t.priority && t.rate > 0;
          })[0] || {}).id || state.target)
    : state.mode === "limit" && specifiedNodeSupply()
      ? "現在の最良：限界率 " + fmt(-best[1]) + " " + unit(state.target)
      : "現在の最良：生産率 " + fmt(-best[1]) + " " + unit(state.target)
        + (best[0] > 0 ? "（指定ノードでは目標に届きません）" : "");
  var pct, head;
  if (session.depth === "max") {
    /* 最大 has no total to measure against, so the bar follows
       a slow saturating curve over the predicted time: it
       creeps, stays well short of full however long the search
       runs, and only the real completion fills it. The elapsed
       time beside it keeps the prediction honest. */
    pct = Math.floor(90 * (1 - Math.exp(-elapsed / (session.predictedMs * 2.5))));
    head = "進捗 約" + pct + "%（目安時間からの予測です）";
  } else {
    pct = session.nodeBudget ? Math.min(99, Math.floor(ctrl.nodes() / session.nodeBudget * 100)) : 0;
    head = "進捗 " + pct + "%（探索ノード数 " + fmtInt(ctrl.nodes()) + " / " + fmtInt(session.nodeBudget) + "）";
  }
  var bar = document.getElementById("prog-bar");
  var wrap = document.getElementById("prog-bar-wrap");
  if (wrap) wrap.classList.remove("indeterminate");
  if (bar) bar.style.width = pct + "%";
  if (wrap) wrap.setAttribute("aria-valuenow", String(pct));
  var body = document.getElementById("progress-body");
  if (body) body.innerHTML = esc(head) + "<br>" + esc("経過時間：" + fmtElapsed(elapsed) + " ・ " + bestTxt);
}

/* build the layout from a finished (or stopped) search and
   close with the completion dialog */
function finishGeneration(ovr, info) {
  /* the exact searches walk one recipe per item */
  if (searchDepth !== "off" && !hasRecipeMix(ovr)) ovr = withRecipeMix(ovr);
  var mixed = hasRecipeMix(ovr);
  var newPlan = runPlan(ovr);
  if (newPlan.limitDiag || !(newPlan.rate > 0)) {
    /* the search found no assignment the specified
       resources can make (or only a zero rate): say so in
       the completion dialog instead of drawing a layout
       that cannot run, and leave the old layout as it was */
    var title = document.getElementById("done-title");
    if (title) title.textContent = "生成できませんでした";
    var gotoBtn = document.getElementById("done-goto");
    if (gotoBtn) gotoBtn.hidden = true;
    var failBody = document.getElementById("done-body");
    if (failBody) failBody.textContent = newPlan.limitDiag
      ? (info.note === "budget" || info.note === "cancel"
        ? "上限までの探索では、指定した資源だけで作れる組み合わせが見つかりませんでした。使う資源を指定するか、代替レシピの条件を変えてください。"
        : "指定した資源だけでは作れる組み合わせがありません。使う資源を指定するか、代替レシピの条件を変えてください。")
      : "生産率が0のため生成できません。指定したノードの供給を確認してください。";
    genBusyDone(function () {
      showModal("done-modal");
      var dc = document.getElementById("done-close");
      if (dc) dc.focus();
    });
    return;
  }
  var stdPlan = runPlan({});
  var stdSteps = (stdPlan.compositionRes || stdPlan.res).rows.length;
  var newSteps = newPlan.res.rows.length;
  layoutOvrPin = ovr;
  generateLayout();
  layoutOvrPin = null;
  var lines = [];
  lines.push("所要時間は約" + fmtElapsed(Date.now() - info.t0) + "でした。");
  if (newSteps < stdSteps) lines.push("工程数は、標準レシピの" + stdSteps + "工程から" + newSteps + "工程へ、" + (stdSteps - newSteps) + "工程減りました。");
  else if (newSteps > stdSteps) lines.push("工程数は、標準レシピの" + stdSteps + "工程に対して" + newSteps + "工程です。");
  else lines.push("工程数は標準レシピと同じ" + stdSteps + "工程でした。");
  if (mixed) lines.push("同じ品目を複数のレシピで並行して作り、1品目1レシピの場合より多く生産する組み合わせです。");
  var optWord = state.mode === "limit" && specifiedNodeSupply()
    ? "最良（限界率が最も高い）"
    : specifiedNodeSupply() ? "最良（指定ノードで達成できる範囲でレートが最も高い）" : "最短（工程数が最も少ない）";
  if (info.note === "bound") lines.push((state.nodeMaximize ? "資源ノードの使用量は、" : "生産量は、")
    + "指定した資源から計算した上限の" + (Math.floor(info.share * 1000) / 10) + "%です。これ以上はほぼ増やせないため、長い探索は省きました。");
  else if (mixed) lines.push("計算上の上限に届いたとは確認できていないため、最良の保証はありません。");
  else if (info.note === "done") lines.push("探索が完了し、" + optWord + "の組み合わせであることを確認できました。");
  else if (info.note === "budget") lines.push("探索が上限に達したため、" + optWord + "の保証はありません。その時点で見つかっていた最良の組み合わせを使っています。");
  else if (info.note === "cancel") lines.push("探索を途中で中止したため、" + optWord + "の保証はありません。そこまでの最良の組み合わせを使っています。");
  else lines.push("速い探索（深度「小」）のため、" + optWord + "の保証はありません。計算タブの「探索の深度」を上げると、時間をかけてより良い組み合わせを探します。");
  var doneTitle = document.getElementById("done-title");
  if (doneTitle) doneTitle.textContent = "生成が完了しました";
  var doneGoto = document.getElementById("done-goto");
  if (doneGoto) doneGoto.hidden = false;
  var body = document.getElementById("done-body");
  if (body) body.innerHTML = lines.map(function (l) { return esc(l); }).join("<br>");
  /* the quick search has nothing to report that is worth a press each
     time: its layout is shown at once */
  if (searchDepth === "small" && Date.now() - info.t0 < 3000) {
    genBusyDone(function () {
      switchTab("layout");
      showToast("配置を生成しました（" + newSteps + "工程" + (newSteps === stdSteps ? ""
        : "。標準レシピでは" + stdSteps + "工程") + "）。");
    });
    return;
  }
  genBusyDone(function () {
    showModal("done-modal");
    var dg = document.getElementById("done-goto");
    if (dg) dg.focus();
  });
}

(function initGenDialogs() {
  function warnAnswer(choice) {
    hideModal("warn-modal");
    var cb = warnChoice; warnChoice = null;
    if (cb) cb(choice);
  }
  var wy = document.getElementById("warn-yes");
  if (wy) wy.addEventListener("click", function () { warnAnswer("yes"); });
  var ws = document.getElementById("warn-small");
  if (ws) ws.addEventListener("click", function () { warnAnswer("small"); });
  var wn = document.getElementById("warn-no");
  if (wn) wn.addEventListener("click", function () { warnAnswer("no"); });
  var pc = document.getElementById("prog-cancel");
  if (pc) pc.addEventListener("click", function () {
    var s = genSession;
    if (!s) return;
    if (s.timer) { clearTimeout(s.timer); clearInterval(s.timer); s.timer = null; }
    if (s.ctrl.pause) s.ctrl.pause();
    hideGenBusy();
    var best = s.ctrl.bestObj();
    var body = document.getElementById("cancel-body");
    if (body) body.textContent = best
      ? (allocationActive() && !priorityActive()
          ? "ここまでの最良はチェックなし目標の割合 ×" + fmt(-best[1])
            + "です。探索を中止しますか？"
        : priorityActive()
          ? "ここまでの最良は優先確保 " + fmt(-best[1]) + " "
            + unit((targetList().filter(function (t) {
                return t.priority && t.rate > 0;
              })[0] || {}).id || state.target)
            + "です。探索を中止しますか？"
        : state.mode === "limit" && specifiedNodeSupply()
          ? "ここまでの最良は限界率 " + fmt(-best[1]) + " " + unit(state.target) + "です。探索を中止しますか？"
          : "ここまでの最良は生産率 " + fmt(-best[1]) + " " + unit(state.target) + "です。探索を中止しますか？")
      : "まだ組み合わせは見つかっていません。探索を中止しますか？";
    showModal("cancel-modal");
    var cb2 = document.getElementById("cancel-best");
    if (cb2) cb2.focus();
  });
  var cc = document.getElementById("cancel-continue");
  if (cc) cc.addEventListener("click", function () {
    var s = genSession;
    hideModal("cancel-modal");
    if (!s) return;
    var resumeTitle = document.getElementById("progress-title");
    if (resumeTitle) resumeTitle.textContent = "代替レシピを探索中";
    var resumePc = document.getElementById("prog-cancel");
    if (resumePc) resumePc.hidden = false;
    updateProgress(s);
    showModal("progress-modal");
    if (s.ctrl.resume) s.ctrl.resume();
    s.timer = s.parallel ? setInterval(s.tick, 100) : setTimeout(s.tick, 0);
  });
  var cbx = document.getElementById("cancel-best");
  if (cbx) cbx.addEventListener("click", function () {
    var s = genSession;
    hideModal("cancel-modal");
    if (!s) return;
    genSession = null;
    if (s.ctrl.dispose) s.ctrl.dispose();
    finishGeneration(s.ctrl.resultOvr(), { t0: s.t0, note: "cancel" });
  });
  var ca = document.getElementById("cancel-abort");
  if (ca) ca.addEventListener("click", function () {
    hideModal("cancel-modal");
    hideGenBusy();
    if (genSession && genSession.ctrl.dispose) genSession.ctrl.dispose();
    genSession = null; /* the existing layout is left as it was */
  });
  var dg = document.getElementById("done-goto");
  if (dg) dg.addEventListener("click", function () { hideModal("done-modal"); switchTab("layout"); });
  var dc = document.getElementById("done-close");
  if (dc) dc.addEventListener("click", function () { hideModal("done-modal"); });
})();
