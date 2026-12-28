/* one raw resource's extractor facts under a node
   specification: family, unit count, 100% supply
   capacity, the actual supply at the clock every unit
   is set to, and that clock. The clock is uniform
   across purities (extractorClock is need over total
   capacity), so the label says 全台 when there is more
   than one unit; 100% is stated like any other
   setting, and a shortfall still reads クロック 100%
   — the units run flat out and the 不足 figure beside
   it says that is not enough. No clock only when there
   is nothing to set: no units, or no need. The actual
   supply is the need itself whenever the capacity
   covers it (the nominal supply the plan balances
   against; under the clock tolerance the dialled
   clock is the nearest grid value and the plan's
   a note names the drift), and the whole capacity
   under a shortfall. The displayed clock is that
   nearest grid value, never past 100% and floored
   where rounding up would pass a belt / pipe line
   cap (extractorClockUnits, the same decision
   clockErrorFor reads); an older pin keeps the clock
   it was generated with */
function extractorInfo(rawId, need, cond, spec) {
  var kind = nodeKind(rawId);
  if (!kind) return null;
  var total = 0;
  Object.keys(spec || {}).forEach(function (k) {
    if (k !== "flow" && k !== "typed") total += spec[k] || 0;
  });
  var supply = nodeSupply(rawId, spec, cond);
  var clock = extractorClock(rawId, need, cond, spec);
  if (clock == null && supply > 0 && need > supply + 1e-9) clock = 1;
  if (clock != null && clockToleranceMode()) {
    clock = Math.max(CLOCK_MIN,
      extractorClockUnits(rawId, need, supply, spec, cond) * CLOCK_UNIT);
  }
  return { kind: kind, total: total, supply: supply,
    actual: total > 0 ? Math.min(need, supply) : 0,
    clock: clock, short: need - supply };
}
/* the supply figures beside the clock, one wording for
   STEP 0 and the raw cell: 供給 is the actual supply
   at the displayed clock, 容量 the 100% capacity when
   it differs — never the capacity labelled as supply.
   The need itself stands in the row header / cell
   value, so it repeats here only under a shortfall,
   where actual, need and the missing amount are three
   different numbers the reader must tell apart */
function extractorSupplyText(info, need, rawId) {
  var u = unit(rawId);
  if (info.short > 1e-9) {
    return "供給 " + fmt(info.actual) + " ／ 必要 " + fmt(need)
      + " " + u + " 不足 " + fmt(info.short) + " " + u;
  }
  if (info.supply > info.actual + 1e-9) {
    return "供給 " + fmt(info.actual) + "／容量 "
      + fmt(info.supply) + " " + u;
  }
  return "供給 " + fmt(info.actual) + " " + u;
}
/* the same figures as HTML, the shortfall amount in its
   warning colour */
function extractorSupplyHtml(info, need, rawId) {
  var text = extractorSupplyText(info, need, rawId);
  if (!(info.short > 1e-9)) return esc(text);
  var at = text.indexOf(" 不足 ");
  return esc(text.slice(0, at))
    + ' <span class="short">' + esc(text.slice(at + 1)) + "</span>";
}
function extractorClockLabel(info) {
  if (!info || info.clock == null) return "";
  return (info.total > 1
      ? (info.kind === "nitrogen" ? "全基" : "全台") : "")
    + "クロック " + clockPct(info.clock);
}
/* "採鉱機 Mk.1・中純度×1台" / "揚水ポンプ×3台" — the
   machine and the purity groups with their counts, the
   unit word once at the end */
function extractorHeadText(rawId, cond, spec, info) {
  if (info.kind === "miner" || info.kind === "oil") {
    var name = info.kind === "miner"
      ? "採鉱機 Mk." + minerFor(cond).mk : "原油抽出機";
    return name + "・" + (info.total > 0
      ? nodeCountText(rawId, spec) + "台" : "ノード未指定");
  }
  if (info.kind === "water") return "揚水ポンプ×" + info.total + "台";
  return "地下資源抽出機・" + (info.total > 0
    ? nodeCountText(rawId, spec) + "基" : "ノード未指定");
}
/* the extractor units one raw resource actually runs, one
   entry per node / pump / sub-node in use, in purity
   order: each unit's label, its own output rate at the
   shared clock, and that clock (100% included — on STEP 0
   the badge is a setting to dial in, unlike a production
   tile). The head text and supply figures are the
   aggregated wording the raw cell also uses. Hand-gathered
   and external supplies stand as one unit with no clock;
   a resource with no node family is supplied from outside
   the same way */
function extractorUnits(rawId, need, cond, spec) {
  if (ITEMS[rawId].manual || ITEMS[rawId].external) {
    var name = ITEMS[rawId].manual
      ? "手動供給（ノード上限なし）" : "外部供給（原子力発電）";
    return { info: null, head: name,
      supplyHtml: esc("供給 " + fmt(need) + " " + unit(rawId)),
      units: [{ label: ITEMS[rawId].manual ? "手動供給" : "外部供給",
        rate: need, clock: null }] };
  }
  var info = extractorInfo(rawId, need, cond, spec);
  if (!info) {
    return { info: null, head: "外部から供給",
      supplyHtml: esc("供給 " + fmt(need) + " " + unit(rawId)),
      units: [{ label: "外部から供給", rate: need, clock: null }] };
  }
  var rates = nodeRates(rawId, cond);
  /* at the lowest clock a unit still only gives what is used */
  var clock = info.clock == null ? 1
    : info.clock <= CLOCK_MIN ? Math.min(info.clock, need / info.supply) : info.clock;
  var units = [];
  if (info.kind === "miner" || info.kind === "oil"
      || info.kind === "nitrogen") {
    PURITIES.forEach(function (p) {
      for (var i = 0; i < (spec[p.key] || 0); i++) {
        units.push({ label: p.ja, rate: rates[p.key] * clock,
          clock: info.clock });
      }
    });
  } else {
    var label = "揚水ポンプ";
    for (var j = 0; j < (spec.count || 0); j++) {
      units.push({ label: label, rate: rates.count * clock,
        clock: info.clock });
    }
  }
  return { info: info,
    /* the tiles carry the counts and purities; the head
       names only the extractor, so it never truncates */
    head: info.kind === "miner"
        ? "採鉱機 Mk." + minerFor(cond).mk
        : info.kind === "oil" ? "原油抽出機"
        : info.kind === "water" ? "揚水ポンプ" : "地下資源抽出機",
    /* the exit row already states the supply as its rate;
       only the capacity the used nodes could reach at
       100% adds anything, and a shortfall keeps the full
       supply / need / shortfall wording */
    supplyHtml: info.short > 1e-9
      ? extractorSupplyHtml(info, need, rawId)
      : info.supply > info.actual + 1e-9
        ? esc("容量 " + fmt(info.supply) + " " + unit(rawId)) : "",
    units: units };
}
/* one extractor unit's tile, the production machine tile's
   construction (.mbox): its number, the clock badge in
   the corner (100% stated too), the resource icon, the
   purity / unit label and the unit's own output rate, so
   the units in use can be counted off the plate and their
   rates sum to the line's exit rate */
function extractorTileHtml(rawId, unitInfo, idx, col) {
  var clock = unitInfo.clock;
  var badge = clock == null ? ""
    : '<span class="mclock '
      + (clock < 1 - 1e-9 ? "under" : "exact")
      + ' num">' + esc(clockPct(clock, true)) + "</span>";
  return '<div class="mbox'
    + (clock != null && clock < 1 - 1e-9 ? " under" : "")
    + '" style="grid-column:' + col + '">'
    + '<span class="mnum num">' + (idx + 1) + "</span>"
    + badge + iconImg(rawId, ITEMS[rawId].ja)
    + '<span class="mn">' + esc(unitInfo.label) + "</span>"
    /* the machine tiles' own form (rate + /分): the full
       個/分 unit clipped to an ellipsis in the tile */
    + '<span class="mi num">' + fmt(unitInfo.rate)
    + "/分" + "</span></div>";
}

/* foundations estimate: machine footprint + 2m side gap, +10m depth for
   the front/back conveyor lanes, machines wrapped at 8 per row */
function stageFoundations(machineId, n) {
  var fp = FOOTPRINTS[machineId];
  var slotW = Math.max(1, Math.ceil((fp[0] + 2) / 8));
  var depthF = Math.ceil((fp[1] + 10) / 8);
  var rows = Math.ceil(n / 8);
  var cols = Math.min(n, 8) * slotW;
  return { count: rows * depthF * cols, cols: cols, depth: depthF * rows };
}

/* flow-direction chevrons: an empty span styled with a repeating SVG
   background (see .chevs in CSS), so pitch and centering are fixed.
   Passed a transport Mk (and only then), the span takes that Mk's
   digit+chevron pattern from the style block instead — bmk for
   belts, pmk for pipes; no Mk, or the scheme off, keeps the plain
   chevron spans */
function chevHtml(mk, fluid, style) {
  var st = style ? ' style="' + style + '"' : "";
  if (!mk || !BELT_STYLE.enabled) return '<span class="chevs"' + st + ' aria-hidden="true"></span>';
  return '<span class="chevs ' + (fluid ? "pmk-h-" : "bmk-h-") + mk + '"' + st + ' aria-hidden="true"></span>';
}
function chevHtmlV(mk, fluid, style) {
  var st = style ? ' style="' + style + '"' : "";
  if (!mk || !BELT_STYLE.enabled) return '<span class="chevs-v"' + st + ' aria-hidden="true"></span>';
  return '<span class="chevs-v ' + (fluid ? "pmk-v-" : "bmk-v-") + mk + '"' + st + ' aria-hidden="true"></span>';
}
/* the same digit tiles for leftward and upward flow (belts
   only): the leftward tile mirrors the rightward one's
   chevrons while its digit stays upright, the upward tile
   turns the marks up with the digit reading along the flow.
   With the scheme off there are no digits to protect, so the
   plain chevron spans are mirrored instead */
function chevHtmlL(mk, fluid, style) {
  var st = style ? ' style="' + style + '"' : "";
  if (!mk || !BELT_STYLE.enabled) return '<span class="chevs bal-flip"' + st + ' aria-hidden="true"></span>';
  return '<span class="chevs ' + (fluid ? "pmk-l-" : "bmk-l-") + mk + '"' + st + ' aria-hidden="true"></span>';
}
function chevHtmlU(mk, fluid, style) {
  var st = style ? ' style="' + style + '"' : "";
  if (!mk || !BELT_STYLE.enabled) return '<span class="chevs-v bal-flip-v"' + st + ' aria-hidden="true"></span>';
  return '<span class="chevs-v ' + (fluid ? "pmk-u-" : "bmk-u-") + mk + '"' + st + ' aria-hidden="true"></span>';
}
