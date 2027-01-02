/* ================= tools tab: power generation =================
   Two questions: how many generators and how much fuel a MW
   figure takes, per fuel, and which fuel gives the most from
   the nodes specified on the calc tab. The second runs one
   node-limit plan per fuel, a fuel per timer tick so the page
   keeps answering; its result is dropped once a condition it
   was calculated under changes */
var genBest = null, genRun = 0;
function genConditionKey() {
  return JSON.stringify([Object.keys(nodeSpec).sort().map(function (id) { return [id, specifiedSupplyCap(id, nodeSpec[id], state)]; }),
    state.tier, state.ocCap, state.useTierAlt, state.useUnacquiredAlt,
    state.useUnresearchedAlt, state.recipeMix, searchDepth === "off", Object.keys(altAcquired).filter(function (id) { return altAcquired[id]; }).sort(),
    Object.keys(researchDone).filter(function (id) { return researchDone[id]; }).sort()]);
}
/* the counted generators, in rows on the floor plan with one press */
var GEN_FLOOR = { biomass: "biomass_burner", coal: "coal_generator", fuel: "fuel_generator", nuclear: "nuclear_power_plant" }, GEN_FLOOR_MAX = 200;
function genPlaceHtml(t, n, storage) {
  return t && n > 0 && n <= GEN_FLOOR_MAX ? '<button class="bal-zbtn gen-place" type="button" data-gen-place="' + t + '" data-n="' + n + '" data-storage="' + (storage || 0)
    + '" aria-label="' + FP_BY_ID[t].ja + n + "台" + (storage ? "と蓄電装置" + storage + "台" : "") + 'を配置レイアウトに並べる">配置レイアウトに並べる</button>' : "";
}
function genCardHtml(f, value, lines, button, off, place) {
  return '<div class="gen-card' + (off ? " off" : "") + '">' + iconImg(f.id, "")
    + '<div><div class="gen-name">' + esc(ITEMS[f.id].ja) + (value ? "<b>" + esc(value) + "</b>" : "") + "</div>"
    + lines.map(function (l) { return "<p>" + esc(l) + "</p>"; }).join("") + (place || "") + "</div>"
    + (button === "in" ? '<span class="gen-in">目標に<br>入っています</span>' : button && !ITEMS[f.id].raw
      ? '<button class="alt-action" type="button" data-gen-fuel="' + f.id + '" data-gen-mode="' + button
        + '" aria-label="' + esc(ITEMS[f.id].ja) + 'を生産目標に' + (button === "add" ? "足す" : "する") + '">目標に' + (button === "add" ? "足す" : "する") + "</button>" : "<span></span>")
    + "</div>";
}
/* the MW the fuel generators have to give themselves, before the
   augmenters raise the sum: what the geysers and the augmenters
   give is off it */
function genFuelNeed() {
  var aug = augmenterPlan(balState.augmenters);
  return Math.max(0, genMwNow() / aug.boost - aug.mw - geothermalPlan(balState.geysers).mw);
}
function augCardHtml(aug, left) {
  var row = aug.matrices && state.mode === "target" && state.targets.find(function (t) { return t.id === "alien_power_matrix"; });
  return '<div class="gen-card">' + iconImg("alien_power_matrix", "")
    + '<div><div class="gen-name">' + AUGMENTER.ja + "<b>" + aug.count + "台</b></div>"
    + "<p>" + fmtMw(aug.mw) + " MWを出し、発電量の合計を" + fmt((aug.boost - 1) * 100) + "%増やす</p>"
    + (aug.matrices ? "<p>" + ITEMS.alien_power_matrix.ja + " " + fmt(aug.matrices) + " 個/分</p>" : "")
    + "<p>" + (left > 0 ? "燃料の発電機は " + fmtMw(left) + " MW分で足ります。" : "燃料の発電機は要りません。") + "</p>"
    + genPlaceHtml("alien_power_augmenter", aug.count) + "</div>"
    + (row && row.rate >= aug.matrices ? '<span class="gen-in">目標に<br>入っています</span>'
      : aug.matrices && state.mode === "target" && (row || state.targets.length < TARGET_MAX)
        ? '<button class="alt-action" type="button" data-gen-matrix="' + aug.matrices + '" aria-label="' + ITEMS.alien_power_matrix.ja + 'を生産目標に足す">目標に足す</button>' : "<span></span>")
    + "</div>";
}
/* the matrices the augmenters take, made along with the rest */
function addMatrixTarget(rate) {
  historyCommitPending();
  var was = state.targets.find(function (t) { return t.id === "alien_power_matrix"; });
  state.targets = normTargets(state.targets.filter(function (t) { return t !== was; })
    .concat([{ id: "alien_power_matrix", rate: rate, priority: !!was && was.priority }]), true);
  showGenTargets();
  showToast("「" + ITEMS.alien_power_matrix.ja + "」を生産目標に足しました。", true);
}
function geoCardHtml(geo, left, last) {
  return '<div class="gen-card"><img src="' + ICON_DATA.geothermal + '" alt="" />'
    + '<div><div class="gen-name">地熱発電機<b>' + geo.count + "台</b></div>"
    + "<p>平均 " + fmtMw(geo.mw) + " MW（" + fmtMw(geo.min) + "〜" + fmtMw(geo.max) + " MWで変動）、燃料なし</p>"
    + "<p>変動をならす蓄電装置 " + geo.storage + "台</p>"
    + (!last ? "" : "<p>" + (left > 0 ? "残り " + fmtMw(left) + " MWを燃料で補う場合は、次のとおりです。"
      : "必要な電力を平均で賄えます。") + "</p>") + genPlaceHtml("geothermal_generator", geo.count, geo.storage) + "</div><span></span></div>";
}
/* the figure follows the calc tab's plan until one is typed */
function genMwNow() {
  return balState.genAuto && genPlanMw() || balState.genMw;
}
function genPlanMw() {
  return Math.min(GEN_MAX_MW, Math.ceil(planTotals(computePlan(),
    { tier: state.tier, useTierAlt: state.useTierAlt }).mw * 10) / 10);
}
function genFollowPlan() {
  var mw = balState.genAuto ? genPlanMw() : 0, note = document.getElementById("gen-auto-note");
  note.hidden = !(mw > 0);
  note.textContent = "計算中の工場（" + calcBarTitle(computePlan()) + "）の消費電力です。ほかの値に書き換えられます。";
  document.getElementById("gen-from-plan").hidden = mw > 0;
}
function renderGenNeed() {
  var geo = geothermalPlan(balState.geysers), aug = augmenterPlan(balState.augmenters), mw = genFuelNeed();
  /* what the current tier can burn comes first */
  function locked(f) { return f.tier > state.tier && !state.useTierAlt; }
  var fuels = POWER_FUELS.filter(function (f) { return !locked(f); }).concat(POWER_FUELS.filter(locked));
  document.getElementById("gen-need").innerHTML = !(genMwNow() > 0)
    ? '<p class="gh-status">必要な電力を入力すると、燃料ごとの台数と量が出ます。</p>'
    : (geo.count ? geoCardHtml(geo, mw, !aug.count) : "") + (aug.count ? augCardHtml(aug, mw) : "") + (mw > 0 ? fuels : []).map(function (f) {
    var g = GENERATORS[f.gen], p = generatorPlan(f, genMwWithPumps(f), balState.genClock);
    return genCardHtml(f, p.count + "台", [
      g.ja + "（" + generatorClockText(p.clock) + "）、燃料 " + fmt(p.rate) + " " + unit(f.id)
        + (p.water > 0 ? "、水 " + fmt(p.water) + " m³/分（揚水ポンプ " + Math.ceil(p.water / 120 - 1e-6) + "台の電力 " + fmtMw(pumpMw(p.water)) + " MWも賄う）" : "")
        + (p.waste > 0 ? "、" + ITEMS[f.waste].ja + " " + fmt(p.waste) + " 個/分" : "")].concat(!f.biomass ? [] :
      "原料：" + BIOMASS_SOURCES.map(function (b) {
        return b.ja + " " + fmt(Math.ceil(p.rate * f.biomass * b.per * 100 - 1e-6) / 100);
      }).join("、") + " 個/分のどれか1種類").concat(locked(f) ? "ティア" + f.tier + "で解放（今はティア" + state.tier + "）" : []),
      !genJoins(f.id) ? "target" : genJoined(f) ? "in" : "add", locked(f), locked(f) ? "" : genPlaceHtml(GEN_FLOOR[f.gen], p.count));
  }).join("");
}
function renderGenBest() {
  var el = document.getElementById("gen-best"), status = document.getElementById("gen-status");
  var btn = document.getElementById("gen-compare");
  btn.disabled = !!(genBest && !genBest.done);
  if (genBest && genBest.done && genBest.key !== genConditionKey()) {
    genBest = null;
    status.textContent = "条件が変わったため、もう一度比べてください。";
  }
  if (!genBest) { el.innerHTML = ""; return; }
  var list = genBest.list.slice().sort(function (a, b) {
    return (b.rate > 0) - (a.rate > 0) || b.net - a.net;
  });
  el.innerHTML = list.map(function (r) {
    if (!(r.rate > 0)) return genCardHtml(r.fuel, "", [r.reason], "", true);
    return genCardHtml(r.fuel, "差引 " + fmtSignedMw(r.net) + " MW", [
      "発電 " + fmtMw(r.gross) + " MW − 消費 " + fmtMw(r.used) + " MW、燃料 " + fmt(r.rate) + " " + unit(r.fuel.id)
        + (r.waterShort ? "（水の指定量まで減らした値）" : "")], r.waterShort ? "" : "limit");
  }).join("");
}
function renderGen() {
  genFollowPlan();
  var input = document.getElementById("gen-mw");
  if (document.activeElement !== input) input.value = fmt(genMwNow());
  document.getElementById("gen-clock").value = String(balState.genClock);
  GEYSERS.forEach(function (g) {
    document.getElementById("gen-geyser-" + g.key).value = String(balState.geysers[g.key] || 0);
  });
  AUGMENTER.kinds.forEach(function (k) {
    document.getElementById("gen-augmenter-" + k.key).value = String(balState.augmenters[k.key] || 0);
  });
  renderGenNeed();
  renderGenBest();
}
function compareFuels() {
  var status = document.getElementById("gen-status");
  if (!specifiedNodeSupply()) {
    genBest = null;
    status.textContent = "計算タブの「ノード指定」で、使うノードを指定してください。";
    renderGenBest();
    return;
  }
  var run = ++genRun, i = 0;
  genBest = { key: genConditionKey(), list: [], done: false };
  (function step() {
    if (run !== genRun) return;
    if (genBest.key !== genConditionKey()) {
      genBest.done = true;
      renderGenBest();
      return;
    }
    if (i) genBest.list.push(powerFromNodes(POWER_FUELS[i - 1]));
    genBest.done = i === POWER_FUELS.length;
    status.textContent = genBest.done ? "" : "計算中 " + (i + 1) + "/" + POWER_FUELS.length + "（" + ITEMS[POWER_FUELS[i].id].ja + "）";
    renderGenBest();
    if (i++ < POWER_FUELS.length) setTimeout(step, 20);
  })();
}
/* the power is for the factory on the calc tab: its fuel is made
   along with it, not in its place */
function genJoins(id) {
  return state.mode === "target" && balState.genAuto && genPlanMw() > 0
    && (state.targets.length < TARGET_MAX || state.targets.some(function (t) { return t.id === id; }));
}
/* what the generators have to give: their own pumps run on it too */
function genMwWithPumps(f) {
  var g = GENERATORS[f.gen];
  return genFuelNeed() / (1 - pumpMw(g.water || 0) / g.mw / augmenterPlan(balState.augmenters).boost);
}
function genFuelToRun(f) { return fuelRateFor(f, genMwWithPumps(f)); }
function genJoined(f) {
  var row = state.targets.find(function (t) { return t.id === f.id; });
  return !!row && row.rate >= genFuelToRun(f) * 0.999;
}
/* as much fuel as runs the factory and the making of the fuel
   itself: each round adds what the round before used. False
   when the fuel costs more than it gives */
function addFuelToTargets(f) {
  var before = state.targets, was = before.find(function (t) { return t.id === f.id; });
  var rest = before.filter(function (t) { return t !== was; });
  if (!rest.length) return false;
  var rate = 0, first = 0;
  function set(rate) {
    state.targets = normTargets(rest.concat(rate > 0 ? [{ id: f.id, rate: rate, priority: !!was && was.priority }] : []), true);
    activeTargetIdx = 0;
    syncTargetMirror();
  }
  set(0);
  for (var i = 0; i < 12; i++) {
    var next = genFuelToRun(f);
    if (!first) first = next;
    if (!(next > rate * 1.0005) || next > first * 20) break;
    rate = Math.ceil(next * 1000 - 1e-6) / 1000;
    set(rate);
  }
  if (i < 12 && !(next > first * 20) && rate > 0) return true;
  state.targets = before;
  syncTargetMirror();
  return false;
}
/* the chosen fuel becomes the calc tab's one target; the undo
   button brings the replaced targets back */
function useFuelAsTarget(id, mode) {
  historyCommitPending(); /* its own undo step, for the toast's button */
  var f = powerFuel(id), added = mode === "add" && addFuelToTargets(f);
  if (!added) {
    mode = mode === "add" ? "target" : mode;
    balState.genMw = genMwNow();
    balState.genAuto = false; /* the fuel's own factory is not what needs the power */
    var rate = mode === "target" ? genFuelToRun(f) : ITEMS[id].recipe.out;
    state.targets = normTargets([{ id: id, rate: rate }], true);
    state.mode = mode;
    dropSampleNode();
  }
  showGenTargets();
  showToast(added ? "工場と燃料づくりの電力をまかなう分の「" + ITEMS[id].ja + "」を、生産目標に足しました。"
    : "生産目標を「" + ITEMS[id].ja + "」に置き換えました。", true);
}
function showGenTargets() {
  activeTargetIdx = 0;
  pendingAddTarget = false;
  syncTargetMirror();
  syncModeUI();
  renderTargetRows();
  syncPickerPressed();
  render();
  switchTab("calc");
}
function initGen() {
  var input = document.getElementById("gen-mw");
  input.addEventListener("input", function () {
    var text = input.value.replace(/[,，](?=[0-9０-９]{3})/g, "");
    var v = parseRateText(text);
    if (!v && text.trim()) return; /* not a number: the last value stays */
    if (v && v.value > GEN_MAX_MW) showToast("必要な電力は" + fmtInt(GEN_MAX_MW) + " MWまでです。");
    balState.genMw = v ? Math.min(GEN_MAX_MW, v.value) : 0;
    balState.genAuto = false;
    saveState();
    genFollowPlan();
    renderGenNeed();
  });
  input.addEventListener("blur", function () { input.value = fmt(genMwNow()); });
  document.getElementById("gen-clock").addEventListener("change", function (e) {
    balState.genClock = Number(e.target.value);
    saveState();
    renderGenNeed();
  });
  var geyserRow = document.getElementById("gen-geysers");
  GEYSERS.forEach(function (g) {
    var sel = document.createElement("select");
    sel.className = "bal-select";
    sel.id = "gen-geyser-" + g.key;
    sel.setAttribute("aria-label", g.ja + "の間欠泉の数");
    for (var n = 0; n <= g.count; n++) sel.add(new Option(g.ja + " " + n, String(n)));
    sel.addEventListener("change", function () {
      balState.geysers[g.key] = Number(sel.value);
      saveState();
      renderGenNeed();
    });
    geyserRow.appendChild(sel);
  });
  AUGMENTER.kinds.forEach(function (k) {
    var sel = document.createElement("select");
    sel.className = "bal-select";
    sel.id = "gen-augmenter-" + k.key;
    sel.setAttribute("aria-label", "パワーマトリックスの投入" + k.ja + "の増幅装置の数");
    for (var n = 0; n <= AUGMENTER.max; n++) sel.add(new Option(k.ja + " " + n + "台", String(n)));
    sel.addEventListener("change", function () {
      var now = balState.augmenters, n = Number(sel.value);
      /* the two together stay within what can be built: the one
         just chosen stands */
      AUGMENTER.kinds.forEach(function (o) { now[o.key] = o === k ? n : Math.min(now[o.key] || 0, AUGMENTER.max - n); });
      saveState();
      renderGen();
    });
    document.getElementById("gen-augmenters").appendChild(sel);
  });
  document.getElementById("gen-from-plan").addEventListener("click", function () {
    balState.genAuto = true;
    saveState();
    renderGen();
  });
  document.getElementById("gen-compare").addEventListener("click", compareFuels);
  document.getElementById("tool-gen").addEventListener("click", function (e) {
    var b = e.target.closest("[data-gen-fuel]"), put = e.target.closest("[data-gen-place]");
    if (put) { fpAddRows(put.dataset.genPlace, Number(put.dataset.n), Number(put.dataset.storage)); return; }
    var feed = e.target.closest("[data-gen-matrix]");
    if (feed) { addMatrixTarget(Number(feed.dataset.genMatrix)); return; }
    if (b) useFuelAsTarget(b.dataset.genFuel, b.dataset.genMode);
  });
}
