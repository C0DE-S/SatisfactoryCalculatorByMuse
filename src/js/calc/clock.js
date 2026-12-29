/* ================= clock / overclock =================
   A step's installed count is the smallest that covers its
   produced rate within the clock cap the user allows
   (100% / 150% / 200% / 250% = 0..3 power shards), and the
   demand is then split evenly over that count: every
   machine runs at the same clock, so the count produces
   exactly the demand with no machine idling or backing up
   (2.4 machine-units at a 100% cap = 80% x3, not
   100% x2 + 40% x1). Power follows the game's clock curve
   (base MW x clock^1.321928 per machine) at each machine's
   actual clock; the exponent above 1 makes the curve
   convex, so for a fixed count and total output the even
   split is also the least-power split (80% x3 draws about
   2.8% less than 100% x2 + 40% x1). Shards are counted at
   the even clock, so an overclocked step can need a shard
   in every machine where a remainder split needed fewer.
   Overclocking itself is a MAM unlock
   (Overclock Production, after Blue Power Slugs): while that
   research is unfinished and 「未研究のレシピを含める」 is
   off, the effective cap stays at 100% whatever stage is
   selected; with the setting on the cap applies and the
   layout's prerequisite list names the research.
   Every clock the plan asks the user to type into the
   game — each production machine, each machine of a
   dedicated-line group, and every extractor (miner, oil
   extractor, water pump, nitrogen pressurizer), on
   automatic nodes exactly as on nodes the user
   specified — must land exactly on a multiple of
   0.0001% (CLOCK_UNIT as a fraction), so no clock ever
   repeats or needs a fifth decimal. An exact plan is
   preferred: every step's and group's TOTAL clock (its
   machine-equivalents) and every extractor's clock on
   that grid at the nominal rate, production and
   consumption exactly equal at every item. When no
   explored configuration is exact at the nominal rate,
   each step / group / extractor total clock instead
   takes its nearest grid value — floored where the
   nearest would pass a hard cap (the typed target for
   the final step; the clock cap and the specified
   node supply bound the others by construction; and
   the belt / pipe capacity of the lines its flows
   ride, so a flow sitting exactly on a line cap —
   steel ingot 120/min on a Mk.2 belt at tier 3 —
   floors to the grid value below instead of rounding
   past the cap) — and every material's actual supply
   and consumption and the final production are
   recomputed from those clocks (clockErrorFor). The
   nominal rate stands when the largest relative
   imbalance is at most 1ppm (CLOCK_ERROR_LIMIT_PPM,
   0.0001%), named in a note under the plan
   and never called exact; a 45/min machine at
   133.3333% for a nominal 60/min is 0.25ppm, one item
   of drift in about 46 days. Belt / pipe capacity is
   not part of the tolerance: no adopted clock pushes
   a line past its cap, and a configuration whose
   combined flows still would is rejected. Only when
   no explored
   configuration at the nominal rate is exact or within
   1ppm does the plan scale down as a whole — every
   step, group and extractor by the same factor — to
   the largest scale at or below 1 where every total
   sits on the grid at once (clockGridScale), exactly
   balanced, at the rate loss shown against the pure
   node limit or the typed target rate. The automatic
   specification keeps its meaning — pure nodes enough
   to cover the need — and is not quietly re-purified
   to fit the grid; only when the pure composition has
   no exact-or-tolerance plan at the nominal rate and
   its exact scale is missing or deep does
   applyCleanFlows try other automatic compositions
   (compact capacities in impure units, and neighbours)
   and keep one only when it is exact at the nominal
   rate or runs at a higher exact rate; the chosen
   composition is what STEP 0 and the raw cells then
   show, recorded into the snapshot like any effective
   count. A grid total splits over its installed count
   with at most a 0.0001% difference between machines
   (a total of 114.8849% over two machines is
   57.4424% + 57.4425%; a rounded total splits the same
   way). Equal clocks win whenever the total divides
   evenly.
   Which grouping the totals come from decides how
   coarse that lattice is. Grouping a producer per feed
   bundle of a consumer plate puts bundle fractions
   (bundle machines over the plate's machine count) into
   the group totals, and cascaded bundles multiply those
   denominators until the lattice is coarse or empty —
   at high flows that alone cut some plans by 40-80%.
   Grouping per consumer plate instead keeps only the
   recipe ratios in the totals, so the lattice stays
   fine and the loss stays near zero; the link segments
   then split producer / consumer lines where their
   boundaries misalign, which splitters and mergers
   build exactly like the balanced output segments.
   applyCleanFlows therefore searches configurations:
   the manifold stays the default and dedicated lines
   stay the exception (plate grouping only where whole
   taps cannot be assigned to the parallel lines), and
   that grouping is tried at every clock cap at or below
   the selected one — building below the cap changes the
   machine counts and the grouping, and including the
   lower caps keeps the real rate monotone in the cap,
   since a higher cap's candidates include every lower
   cap's configurations — over a bounded set of starting
   rates where the grouping or the parallel-line count
   can change. The candidate order is the highest
   nominal rate, then an exact plan, then the smallest
   maximum error, then the fewest machines and
   foundations (the alternate search's objective adds
   the step count between the error and the machines).
   Bundle
   grouping and a partial-tap manifold are not searched
   fresh: one multiplies dedicated plates to gain rate,
   the other drops the dedicated exception. That is the
   best rate among the configurations explored, not a
   proof over every buildable arrangement (machine
   counts past the cap variants, extra parallel lines
   past the cap minimum, partial-supply splits of one
   consumer between a dedicated group and the spine, and
   starting rates between the explored ones are not
   exhaustively searched); the result note and the guide
   say so when the loss is large.
   Layout snapshots carry the grouping they were
   generated with in the clockGrid marker (4 = bundle
   grouping, 5 = plate grouping, 6 = manifold — those
   three from when only specified extractors joined the
   grid — 7 = plate grouping with every extractor on
   the grid, exact scaling only, and 8 = the same
   grouping with the 1ppm tolerance above) and restore
   under it, so a snapshot comes back as generated;
   snapshots from before the clock grid carry no marker
   and restore under the old 1/16-flow rule
   (layoutClockPin "legacy", flowScaleFor below).
   Marker 9 is marker 8 plus the manifold usage order
   (see manifoldUsageOrder); everything generated fresh
   uses marker 9, and marker 8 and older restore in
   their generated STEP order. Marker 10 is marker 9
   plus cap-sized parallel-line bins (see planGroups);
   marker 9 and older restore with the equal-share tap
   fit they were generated under. Marker 11 is marker 10
   plus the 0.01% fallback tolerance: when nothing stands
   within 1ppm and exact scaling would cut more than
   0.01%, the rounded clocks stand at the nominal rate
   as long as the imbalance is at most 0.01% (long late
   chains have so coarse a common grid that exact scaling
   cost up to 7% to remove an error of a few ppm). Marker 12
   is marker 11 plus the game's lowest clock: a machine cannot
   be set below 1%, so one that needs less runs at 1% and
   waits whenever its output is full. Its average is then
   exactly the need, whatever the grid, so it neither counts
   toward the error nor scales the plan down. Marker 13 is
   marker 12 plus the belt / pipe limit of a single machine
   and node (lineClockCap, nodeRates): one machine is fed and
   emptied by one line per item, so its clock stops where that
   line is full and more machines take the rest. Fresh plans
   use marker 13; older markers restore as generated. */
var OC_RESEARCH = "Overclock Production";
function ocResearchDone() { return researchNameDone(OC_RESEARCH); }
function effectiveOcCap() {
  var cap = state.ocCap || 1;
  if (cap <= 1) return 1;
  if (ocResearchDone() || state.useUnresearchedAlt) return cap;
  return 1;
}
function shardsFor(clock) {
  return clock > 1 + 1e-9
    ? Math.min(3, Math.ceil((clock - 1) / 0.5 - 1e-9)) : 0;
}
/* one clock grid step: 0.0001% as a fraction */
var CLOCK_UNIT = 0.000001;
/* the lowest clock the game accepts (1%); see marker 12 */
var CLOCK_MIN = 0.01;
function clockFloored(total) {
  return (!layoutClockPin || layoutClockPin === "plate12"
    || layoutClockPin === "plate13")
    && total > 0 && total < CLOCK_MIN - 1e-9;
}
/* does one machine's / node's own line limit apply? (marker 13) */
function lineLimitMode() {
  return !layoutClockPin || layoutClockPin === "plate13";
}
/* the highest clock one machine of a recipe can run at: the clock
   cap, or lower where one of its flows would fill the best belt /
   pipe the tier has unlocked (a rotor's 100 screws a minute do not
   fit a 60/min belt, so its assembler stops at 60%). A whole
   number of grid units, never below the game's 1% */
var lineClockCaps = new WeakMap(); /* recipe inputs -> { tier: clock } */
function lineClockCap(row, cap) {
  if (!row || !row.inputs || !lineLimitMode()) return cap;
  var cond = layoutTransportPin || state;
  var tier = cond.useTierAlt ? 9 : cond.tier;
  var known = lineClockCaps.get(row.inputs);
  if (!known) lineClockCaps.set(row.inputs, known = {});
  if (!known[tier]) {
    var prevCapTier = transportCapTier, limit = Infinity;
    transportCapTier = tier;
    try {
      [row.inputs, row.by || {}].forEach(function (flows) {
        Object.keys(flows).forEach(function (k) {
          if (flows[k] > 0) limit = Math.min(limit, topCap(!!ITEMS[k].fluid) / flows[k]);
        });
      });
      limit = Math.min(limit, topCap(!!ITEMS[row.itemId || row.id].fluid) / row.outRate);
    } finally {
      transportCapTier = prevCapTier;
    }
    known[tier] = Math.max(CLOCK_MIN,
      Math.floor(limit / CLOCK_UNIT + 1e-6) * CLOCK_UNIT);
  }
  return Math.min(cap, known[tier]);
}
/* the largest flow imbalance a nearest-grid clock plan
   may carry at the nominal rate: 1ppm = 0.0001% (see
   the section note) */
var CLOCK_ERROR_LIMIT_PPM = 1;
var CLOCK_ERROR_LIMIT_MIX_PPM = 100; /* see clockErrorLimitFor */
/* the largest imbalance the rounded clocks may stand with
   instead of an exact scale that would cut more than this
   same share of the rate (see marker 11 in the section
   note) */
var CLOCK_ERROR_FALLBACK_PPM = 100;
function clockFallbackMode() {
  return !layoutClockPin || layoutClockPin === "plate11"
    || layoutClockPin === "plate12"
    || layoutClockPin === "plate13";
}
/* is an exact scale (relative to the nominal rate) too deep
   to be preferred over the rounded clocks? */
function clockScaleTooDeep(scale) {
  return !(scale >= 1 - CLOCK_ERROR_FALLBACK_PPM * 1e-6);
}
/* the clock / grouping rule a restored layout snapshot
   pins: "legacy" (pre-clock-grid, 1/16 flow), "bundle",
   "plate" or "manifold" (the markers from when only
   specified extractors joined the grid), "plate7"
   (plate grouping, every extractor on the grid, exact
   scaling only) or "plate8" (the same grouping with
   the 1ppm tolerance — see the section note); null
   while generating fresh, when applyCleanFlows
   searches the configurations itself under the plate8
   rule */
var layoutClockPin = null;
/* the 1ppm tolerance applies to fresh plans and to
   snapshots generated under it; older pins restore
   exactly as generated */
function clockToleranceMode() {
  return !layoutClockPin || layoutClockPin === "plate8"
    || layoutClockPin === "plate9"
    || layoutClockPin === "plate10"
    || layoutClockPin === "plate11"
    || layoutClockPin === "plate12"
    || layoutClockPin === "plate13";
}
/* a total clock in whole grid units: the nearest unit,
   or the unit at or below it when floorOnly (the final
   step, whose actual production must not pass the
   nominal rate). A total within float noise of a unit
   is that unit either way */
function roundedClockUnits(total, floorOnly) {
  var u = total / CLOCK_UNIT, r = Math.round(u);
  if (Math.abs(u - r) <= 0.02) return r;
  return floorOnly ? Math.floor(u) : r;
}
/* the grid units one step / dedicated-line group runs
   at under the tolerance rule: the nearest unit,
   floored for the final step, and floored likewise
   when rounding up would push one of its flows — its
   output, an input, a byproduct — past the belt /
   pipe capacity of the lines that flow rides (the
   whole-lines capacity of the flow's total, or one
   line's own cap in the plate's line split). Belt /
   pipe capacity is a hard cap like the target rate
   and the node supply, never part of the 1ppm
   tolerance: a flow sitting exactly on a line cap
   (steel ingot 120/min on the tier-3 Mk.2 belt)
   takes the grid value below, at a slightly larger
   error, instead of rounding past the cap and
   rejecting the whole configuration. The display
   split (clockPlan), the grouping and the error
   recomputation (clockErrorFor) all read this one
   decision, so the clocks shown are the clocks the
   error was computed from. row carries the recipe
   shape { itemId, machine, inputs, by, outRate };
   outside the tolerance rule (an older snapshot pin)
   the plain nearest / floored unit stands, exactly
   as generated */
function clockUnitsFor(row, demand, floorOnly, cap) {
  var total = demand / row.outRate;
  cap = lineClockCap(row, cap);
  var units = roundedClockUnits(total, floorOnly);
  var count = Math.max(1, Math.ceil(total / cap - 1e-9));
  var capUnits = count * Math.round(cap / CLOCK_UNIT);
  if (units > capUnits) units = capUnits;
  if (!clockToleranceMode() || floorOnly
      || units - total / CLOCK_UNIT <= 0.02
      || units - 1 < count) return units;
  var f = units * CLOCK_UNIT / total;
  if (!(f > 1)) return units;
  var cond = layoutTransportPin
    || { tier: state.tier, useTierAlt: state.useTierAlt };
  var prevCapTier = transportCapTier;
  transportCapTier = cond.useTierAlt ? 9 : cond.tier;
  try {
    var iid = row.itemId || row.id;
    var flows = [{ id: iid, ideal: demand }];
    Object.keys(row.inputs || {}).forEach(function (k) {
      flows.push({ id: k, ideal: total * row.inputs[k] });
    });
    if (row.by) Object.keys(row.by).forEach(function (k) {
      flows.push({ id: k, ideal: total * row.by[k] });
    });
    var maxFlow = 0, minCap = Infinity, cross = false;
    flows.forEach(function (fl) {
      var capF = topCap(!!ITEMS[fl.id].fluid);
      if (fl.ideal > maxFlow) maxFlow = fl.ideal;
      if (capF < minCap) minCap = capF;
      if (fl.ideal > 0
          && fl.ideal * f > Math.max(1,
            Math.ceil(fl.ideal / capF - 1e-9)) * capF + 1e-9) {
        cross = true;
      }
    });
    /* a single line can sit on its cap while the
       flow's total stays under its whole-lines
       capacity; only then read the plate's line split,
       the same gate clockErrorFor's rejection used. A step
       past LAYOUT_MAX has no plate to split */
    if (!cross && count <= LAYOUT_MAX && maxFlow > minCap * 0.999999) {
      var loUnits = Math.floor(units / count);
      var hiCount = units - loUnits * count;
      var pseudo = { id: row.id, itemId: iid,
        machine: row.machine, produced: demand,
        machines: total, count: count,
        cp: { count: count, units: units, hiCount: hiCount,
          lo: loUnits * CLOCK_UNIT,
          hi: (loUnits + (hiCount ? 1 : 0)) * CLOCK_UNIT,
          each: total / count },
        inputs: row.inputs, by: row.by || null,
        outRate: row.outRate };
      var info = stageLineCounts(pseudo);
      function lineCross(rates, fluid) {
        var capF = topCap(fluid);
        return (rates || []).some(function (r) {
          return r <= capF + 1e-9 && r * f > capF + 1e-9;
        });
      }
      if (lineCross(info.lineOut, !!ITEMS[iid].fluid)) cross = true;
      info.inputs.forEach(function (inp) {
        if (lineCross(inp.lineRates, inp.fluid)) cross = true;
      });
      info.bys.forEach(function (by) {
        if (lineCross(by.lineRates, by.fluid)) cross = true;
      });
    }
    return cross ? units - 1 : units;
  } finally {
    transportCapTier = prevCapTier;
  }
}
/* the grid units one raw resource's extractors run at
   under the tolerance rule: the nearest unit of the
   ideal clock, never past 100%, floored likewise
   when rounding up would push the extraction past
   the belt / pipe capacity of its lines (the
   whole-lines capacity of the need, or one unit's
   own line cap). The raw cell / STEP 0 display
   (extractorInfo) and clockErrorFor read this one
   decision. Null when there is nothing to clock */
function extractorClockUnits(rawId, need, supply, spec, cond) {
  if (!(need > 0) || !(supply > 0)) return null;
  var idealClock = Math.min(1, need / supply);
  if (clockFloored(idealClock)) return Math.round(CLOCK_MIN / CLOCK_UNIT);
  var units = Math.min(roundedClockUnits(idealClock, false),
    Math.round(1 / CLOCK_UNIT));
  if (!clockToleranceMode()
      || units - idealClock / CLOCK_UNIT <= 0.02
      || units - 1 < 1) return units;
  var actual = units * CLOCK_UNIT * supply;
  if (!(actual > need)) return units;
  var prevCapTier = transportCapTier;
  transportCapTier = cond.useTierAlt ? 9 : cond.tier;
  try {
    var capF = topCap(!!ITEMS[rawId].fluid);
    var lines = Math.max(1, Math.ceil(need / capF - 1e-9));
    var cross = actual > lines * capF + 1e-9;
    if (!cross) {
      var rates = nodeRates(rawId, cond), maxUnit = 0;
      Object.keys(spec || {}).forEach(function (k) {
        if ((spec[k] || 0) > 0 && rates[k] > maxUnit) {
          maxUnit = rates[k];
        }
      });
      if (maxUnit * idealClock <= capF + 1e-9
          && maxUnit * units * CLOCK_UNIT > capF + 1e-9) {
        cross = true;
      }
    }
    return cross ? units - 1 : units;
  } finally {
    transportCapTier = prevCapTier;
  }
}
/* the grouping a plan runs under: its own groupMode once
   applyCleanFlows has chosen one, else the pinned rule,
   else plate grouping (the fresh default) */
function groupModeForPlan(plan) {
  var mode = (plan && plan.groupMode) || layoutClockPin;
  if (mode === "legacy" || mode === "bundle") return "bundle";
  if (mode === "manifold") return "manifold";
  if (mode === "plate") return "plate";
  if (mode === "plate7") return "plate7";
  if (mode === "plate9") return "plate9";
  if (mode === "plate10") return "plate10";
  if (mode === "plate11") return "plate11";
  if (mode === "plate12") return "plate12";
  if (mode === "plate13") return "plate13";
  return "plate8";
}
/* the grouping planGroups actually builds: plate7,
   plate8 and plate9 group exactly like plate; the
   number only records which clock rule the plan runs
   under (see the note) */
/* the display tap-fit rule (see planGroups): the layout
   diagram of a fresh plan or a marker-10 / 11 snapshot sizes
   each parallel line to its taps' bin sum up to the belt /
   pipe cap; older pins keep the equal-share lines they
   were generated with. Evaluation — the alternate
   objective, the clock-error ppm, the clock-grid scaling
   and the machine / power tie-breaks inside it — never
   reads this: it groups with the equal-share rule
   (cond.capBin unset), so the rate and the chosen
   alternates are the equal-share plan's. Display reads it
   in both places that show the grouping: the drawn plates
   and the calc tab's totals / process list, so the machine
   count and power shown are the drawn plates' */
function displayCapBinGrouping() {
  return !layoutClockPin || layoutClockPin === "plate10"
    || layoutClockPin === "plate11"
    || layoutClockPin === "plate12"
    || layoutClockPin === "plate13";
}
function groupingModeForPlan(plan) {
  var mode = groupModeForPlan(plan);
  return mode === "plate7" || mode === "plate8"
    || mode === "plate9" || mode === "plate10"
    || mode === "plate11" || mode === "plate12"
    || mode === "plate13" ? "plate" : mode;
}
/* fresh plans record marker 13; a restored snapshot keeps its own marker, so
   re-saving it does not upgrade its STEP order */
function clockMarkerForMode(mode) {
  if (layoutClockPin) {
    return layoutClockPin === "bundle" ? 4
      : layoutClockPin === "manifold" ? 6
      : layoutClockPin === "plate" ? 5
      : layoutClockPin === "plate7" ? 7
      : layoutClockPin === "plate9" ? 9
      : layoutClockPin === "plate10" ? 10
      : layoutClockPin === "plate11" ? 11
      : layoutClockPin === "plate12" ? 12
      : layoutClockPin === "plate13" ? 13 : 8;
  }
  return mode === "bundle" ? 4 : mode === "manifold" ? 6
    : mode === "plate" ? 5 : mode === "plate7" ? 7 : 13;
}
function clockPinForMarker(marker) {
  return marker === 4 ? "bundle"
    : marker === 5 ? "plate"
    : marker === 6 ? "manifold"
    : marker === 7 ? "plate7"
    : marker === 8 ? "plate8"
    : marker === 9 ? "plate9"
    : marker === 10 ? "plate10"
    : marker === 11 ? "plate11"
    : marker === 12 ? "plate12"
    : marker === 13 ? "plate13" : "legacy";
}
function validClockMarker(marker) {
  return marker === 4 || marker === 5 || marker === 6
    || marker === 7 || marker === 8 || marker === 9
    || marker === 10 || marker === 11 || marker === 12
    || marker === 13
    ? marker : undefined;
}
/* the manifold usage order applies to fresh plans and
   to snapshots generated under marker 9; older pins
   restore in their generated order */
function manifoldOrderEnabled() {
  return !layoutClockPin || layoutClockPin === "plate9"
    || layoutClockPin === "plate10"
    || layoutClockPin === "plate11"
    || layoutClockPin === "plate12"
    || layoutClockPin === "plate13";
}
/* a configuration may build at a lower clock cap than the
   selected one — more machines at a lower clock, a
   different grouping — and that can land on the grid at a
   higher rate than the selected cap's own grouping.
   clockCapPin is the cap the configuration currently
   being solved / grouped / displayed builds at (null:
   the selected effective cap); plan.clockCap records the
   chosen one so grouping the finished plan reproduces
   its counts. Searching every cap at or below the
   selected one is also what makes the real rate monotone
   in the cap: a higher cap's candidate set includes every
   lower cap's configurations, so raising the cap can
   never lower the rate. layoutCapPin is the cap a
   restored snapshot was generated at */
var clockCapPin = null;
var layoutCapPin = null;
function capVariants() {
  var cap = effectiveOcCap();
  return [1, 1.5, 2, 2.5].filter(function (v) { return v <= cap + 1e-9; });
}
/* the clock split for one step (or one dedicated-line
   group): the smallest count that covers the demand
   within the cap. The total clock (rate / outRate)
   splits over the count in whole 0.0001% grid units:
   hiCount machines one unit above the rest, so the
   split differs by at most 0.0001% and is even whenever
   the total divides by the count. Under the tolerance
   rule the total itself first takes its nearest grid
   value (floored for the final step, floorOnly, so its
   actual production never passes the nominal rate,
   and floored where rounding up would pass a belt /
   pipe line cap — clockUnitsFor, read off the recipe
   shape flowRow when the caller carries one); under
   an older pin only a total already on the grid
   splits this way, exactly as generated. The rounded
   total can never push a machine past the cap: the
   count covers the ideal total within the cap, the
   cap total is itself a whole number of units, and
   rounding to the nearest unit stays at or below it.
   units / hi / lo carry the split for the display,
   power and shard counts; each stays the ideal average
   and clock the highest machine clock (what the
   overclock prerequisite check reads). Off the grid
   (a total under one unit per machine, or a legacy
   restore) the split is the plain even one and units
   stays null */
function clockPlan(rate, outRate, floorOnly, flowRow) {
  var cap = lineClockCap(flowRow, clockCapPin != null ? clockCapPin : effectiveOcCap());
  var total = rate / outRate;
  var count = Math.max(1, Math.ceil(total / cap - 1e-9));
  var each = total / count;
  var cp = { count: count, each: each, clock: each, total: total,
    units: null, hiCount: 0, hi: each, lo: each,
    shards: count * shardsFor(each) };
  /* an older layout keeps its rate, but no layout may ask for a
     clock the game refuses */
  if (layoutClockPin !== "legacy" && total > 0 && total < CLOCK_MIN - 1e-9) {
    cp.units = Math.round(CLOCK_MIN / CLOCK_UNIT);
    cp.clock = cp.hi = cp.lo = CLOCK_MIN;
    cp.floored = true;
    return cp;
  }
  if (layoutClockPin !== "legacy" && total > 0) {
    var units = flowRow
      ? clockUnitsFor(flowRow, rate, floorOnly, cap)
      : roundedClockUnits(total, floorOnly);
    if (units >= count
        && (clockToleranceMode()
          || Math.abs(total / CLOCK_UNIT - units) <= 0.02)) {
      var loUnits = Math.floor(units / count);
      cp.units = units;
      cp.hiCount = units - loUnits * count;
      cp.lo = loUnits * CLOCK_UNIT;
      cp.hi = (loUnits + (cp.hiCount ? 1 : 0)) * CLOCK_UNIT;
      cp.clock = cp.hi;
      cp.shards = cp.hiCount * shardsFor(cp.hi)
        + (count - cp.hiCount) * shardsFor(cp.lo);
    }
  }
  return cp;
}
/* power at the machines' actual clocks: the hi / lo split
   when the total is on the grid, the even clock otherwise */
function clockMw(mwEach, cp) {
  if (cp.units != null) {
    return mwEach * (cp.hiCount * Math.pow(cp.hi, 1.321928)
      + (cp.count - cp.hiCount) * Math.pow(cp.lo, 1.321928));
  }
  return mwEach * cp.count * Math.pow(cp.each, 1.321928);
}
/* the legacy 1/16 flow unit and its relaxation ladder,
   kept only so pre-clock-grid layout snapshots restore
   as generated (see the section note) */
var FLOW_UNIT = 1 / 16;
var FLOW_QUANTA = [FLOW_UNIT, 1 / 32, 1 / 64, 1 / 128];
var FLOW_MIN_SCALE = 0.9;
var FLOW_CLOCK_WINDOW = 0.99;
/* the rational a float value-in-units came from,
   as [numerator, denominator] in lowest terms, by
   continued fractions (denominator capped, tolerance
   far above float noise and far below the gap to a
   genuinely different value) */
function clockUnitRational(u) {
  var p0 = 0, p1 = 1, q0 = 1, q1 = 0, b = u, i, a, p, q;
  for (i = 0; i < 64; i++) {
    a = Math.floor(b);
    p = a * p1 + p0;
    q = a * q1 + q0;
    if (q > 1000000) break;
    p0 = p1; p1 = p; q0 = q1; q1 = q;
    if (Math.abs(u - p1 / q1) <= 1e-9) break;
    if (b - a < 1e-15) break;
    b = 1 / (b - a);
    if (!isFinite(b)) break;
  }
  return [p1, q1];
}
/* the scale lattice for a set of values at one quantum:
   a scale factor puts every value on a multiple of the
   quantum exactly when it is a multiple of the returned
   unit [numerator, denominator] in lowest terms. With
   the values in quantum units as fractions over a common
   denominator D and numerators a_i, that unit is
   D / gcd(a_i). Null when the ratios are too large to
   represent exactly (a finer quantum then applies) */
function scaleUnitFor(values, quantum) {
  var D = 1, fracs = [], i, r;
  for (i = 0; i < values.length; i++) {
    if (!(values[i] > 0) || !isFinite(values[i])) continue;
    r = clockUnitRational(values[i] / quantum);
    if (!(r[0] > 0) || !(r[1] > 0)) continue;
    fracs.push(r);
    D = D / gcdInt(D, r[1]) * r[1];
    if (D > 1e12) return null;
  }
  if (!fracs.length) return [0, 1];
  var g = 0;
  for (i = 0; i < fracs.length; i++) {
    var ai = fracs[i][0] * (D / fracs[i][1]);
    if (ai > 9e15) return null;
    g = gcdInt(g, ai);
  }
  if (!(g > 0)) return null;
  var d = gcdInt(D, g);
  return [D / d, g / d];
}
/* the largest scale at or below 1 on a scale lattice, or
   null when no positive scale fits (the unit exceeds 1:
   the values' ratios then need a finer quantum) */
function bestScaleForUnit(unit) {
  if (!unit) return null;
  if (unit[0] === 0) return 1;
  var k = Math.floor(unit[1] / unit[0]);
  if (!(k > 0)) return null;
  return Math.min(1, k * unit[0] / unit[1]);
}
/* the lattice of scales that sit on both given lattices:
   common multiples of two reduced units p1/q1 and p2/q2
   are the multiples of lcm(p1, p2) / gcd(q1, q2) */
function intersectScaleUnits(a, b) {
  if (!a || !b) return null;
  if (a[0] === 0) return b;
  if (b[0] === 0) return a;
  var num = a[0] / gcdInt(a[0], b[0]) * b[0];
  var den = gcdInt(a[1], b[1]);
  if (!(num > 0) || num > 1e15 || !(den > 0)) return null;
  var d = gcdInt(num, den);
  return [num / d, den / d];
}
/* the rational a float total-in-grid-units came from, as
   [numerator, denominator] BigInts in lowest terms, by
   continued fractions. The tolerance is relative: a total
   of thousands of machine-equivalents is billions of grid
   units, where the absolute tolerance the legacy flow
   lattice uses would fit float noise instead of the
   value. The denominator cap keeps a noise fit from
   standing in for a genuinely coarse lattice */
function clockRational(u) {
  var p0 = 0n, p1 = 1n, q0 = 1n, q1 = 0n, b = u, i, a, pp, qq;
  var tol = Math.max(1e-9, Math.abs(u) * 2e-12);
  for (i = 0; i < 200; i++) {
    a = Math.floor(b);
    if (!isFinite(a)) break;
    pp = BigInt(a) * p1 + p0;
    qq = BigInt(a) * q1 + q0;
    if (qq > 1000000000n) break;
    p0 = p1; p1 = pp; q0 = q1; q1 = qq;
    if (Math.abs(u - Number(p1) / Number(q1)) <= tol) break;
    if (b - a < 1e-15) break;
    b = 1 / (b - a);
    if (!isFinite(b)) break;
  }
  return [p1, q1];
}
function gcdBig(a, b) { return b ? gcdBig(b, a % b) : a; }
/* the largest scale at or below 1 that puts every total
   clock in the list on the 0.0001% grid at once, or null
   when no positive scale does for these totals (their
   lattice unit exceeds 1: a dedicated-line bundle
   fraction can do that, see the section note). With each
   total in grid units as a reduced fraction p_i / q_i, a
   scale works exactly when it is a multiple of
   lcm(q_i) / gcd(p_i); the running lcm passing the
   running gcd proves the unit exceeds 1 without letting
   either number grow without bound. The result is
   verified against the totals themselves, so a rational
   reconstruction that only approximated a total cannot
   pass a scale whose totals land off the grid */
function clockGridScale(totals) {
  var L = 1n, G = 0n, seen = {}, i, v, r;
  for (i = 0; i < totals.length; i++) {
    v = totals[i];
    if (!(v > 0) || !isFinite(v)) continue;
    var key = String(v);
    if (seen[key]) continue;
    seen[key] = true;
    r = clockRational(v / CLOCK_UNIT);
    if (!(r[0] > 0n) || !(r[1] > 0n)) continue;
    L = L / gcdBig(L, r[1]) * r[1];
    G = gcdBig(G, r[0]);
    if (G > 0n && L > G) return null;
  }
  if (G === 0n) return 1;
  var d = gcdBig(L, G), num = L / d, den = G / d;
  var k = den / num;
  if (k === 0n) return null;
  var scale = Math.min(1,
    Number((k * num * 1000000000000000n) / den) / 1e15);
  for (i = 0; i < totals.length; i++) {
    v = totals[i] * scale / CLOCK_UNIT;
    if (Math.abs(v - Math.round(v)) > 0.02) return null;
  }
  return scale;
}
/* the plan-wide flow-clean scale (see the section note):
   the largest scale at or below 1 that puts every
   material flow — final product included — on a
   multiple of FLOW_UNIT (1/16 per minute), relaxing
   the unit by halving (FLOW_QUANTA) while the best
   scale would keep less than the caller's floor of
   the rate (opts.minScale, FLOW_MIN_SCALE by default;
   applyCleanFlows raises it as its iterations spend
   the cut, so the total cut stays within a tenth).
   Within the flow-clean lattice, a scale that also
   puts every clock on a whole percent — failing that
   a tenth, then a hundredth of a percent — wins when
   it costs at most the FLOW_CLOCK_WINDOW share beyond
   the flow-clean best and stays at or above
   opts.clockMinScale (the same one-percent budget
   across iterations). flowScale rides along so the
   caller can tell the flow-only scale from the
   clock-cleaned one. When no quantum reaches the
   floor the plan runs unscaled rather than cut
   deeper, and the caller reads the unit the final
   flows actually land on for the result note */
function flowScaleFor(flows, clocks, opts) {
  var minScale = opts && opts.minScale != null ? opts.minScale : FLOW_MIN_SCALE;
  var clockMinScale = opts && opts.clockMinScale != null ? opts.clockMinScale : 0;
  /* the same flow arrives several times over (a step's
     output is the next step's input total); the lattice
     only needs each distinct value once, and this runs
     inside the alternate search's objective */
  function distinct(values) {
    var seen = {}, out = [];
    (values || []).forEach(function (v) {
      if (!(v > 0) || !isFinite(v)) return;
      var k = v.toPrecision(12);
      if (!seen[k]) { seen[k] = true; out.push(v); }
    });
    return out;
  }
  flows = distinct(flows);
  clocks = distinct(clocks);
  var qi, q, unit, s, ci, cUnit, both, si;
  for (qi = 0; qi < FLOW_QUANTA.length; qi++) {
    q = FLOW_QUANTA[qi];
    unit = scaleUnitFor(flows, q);
    s = bestScaleForUnit(unit);
    if (s == null || s < minScale) continue;
    if (clocks && clocks.length) {
      var steps = [0.01, 0.001, 0.0001]; /* 1% / 0.1% / 0.01% as clock fractions */
      for (ci = 0; ci < steps.length; ci++) {
        cUnit = scaleUnitFor(clocks, steps[ci]);
        both = intersectScaleUnits(unit, cUnit);
        si = bestScaleForUnit(both);
        if (si != null && si >= minScale && si >= clockMinScale
            && si >= s * FLOW_CLOCK_WINDOW - 1e-12) {
          return { scale: si, unit: q, clockStep: steps[ci] * 100, flowScale: s };
        }
      }
    }
    return { scale: s, unit: q, clockStep: null, flowScale: s };
  }
  return { scale: 1, unit: FLOW_UNIT, clockStep: null, flowScale: 1, fallback: true };
}
/* one raw resource's extractor clock: the share of its
   specified (or automatic) nodes' 100% supply the plan
   actually needs, so the extractors — miners on the
   specified nodes included — run underclocked to
   exactly the need and no surplus backs up. Null when
   there is no extractor to clock (hand-gathered,
   external) or the supply cannot cover the need at
   100% (the shortfall display already says so; the
   plan is not silently capped to the supply outside
   node-limit mode) */
function extractorClock(rawId, need, cond, spec) {
  var kind = nodeKind(rawId);
  if (!kind || !(need > 0)) return null;
  var sp = spec || effectiveNodeSpec(rawId, need, cond,
    layoutNodePin || nodeSpec);
  var supply = nodeSupply(rawId, sp, cond);
  if (!(supply > 0) || need > supply + 1e-9) return null;
  return Math.min(1, need / supply);
}
/* the extractor clock that joins the clock grid: every
   extractor's, automatic nodes included — the clock
   STEP 0 and the raw cell tell the user to dial in is
   the same setting whether the nodes were specified or
   automatic, so both stand on the 0.0001% grid (the
   automatic specification itself is pure nodes covering
   the need, its count following the scaled need, so a
   count boundary crossed while scaling simply re-enters
   the lattice at the new count; a rescue composition
   from applyCleanFlows stands in through
   autoSpecOverride). Only a snapshot restoring under a pre-7
   marker keeps the old rule — specified extractors
   only — so it comes back as generated. A shortfall
   (need past the specified supply) returns null here
   and displays as a flat-out 100%, itself on the grid;
   the shortfall figure says it is not enough */
function extractorGridClock(rawId, need, cond) {
  if (layoutClockPin && layoutClockPin !== "plate7"
      && layoutClockPin !== "plate8"
      && layoutClockPin !== "plate11"
      && layoutClockPin !== "plate12") {
    var src = layoutNodeEditedPin || (layoutNodePin ? {} : nodeSpec);
    if (!src[rawId]) return null;
    return extractorClock(rawId, need, cond, src[rawId]);
  }
  return extractorClock(rawId, need, cond);
}
/* a repeating clock % is not cut at the second decimal.
   The "..." form is only honest when the last two digits
   shown are exactly the repeating pair, so it is used
   only when the decimal expansion's period is 1 or 2:
   it shows at least four decimal digits, and at least two
   digits into the repeating part, then "..." — 85.333…%
   reads "85.3333...%（256/3%）", 12.056999…% reads
   "12.05699...%（12057/1000%）", and in both
   the final two digits are the part that repeats. The
   exact integer fraction rides in parentheses after the
   "%" so the "..." form never has to be taken on trust.
   A longer period cannot be written that way
   without lying about which digits repeat (100/7 % is
   14.285714285714…%, not 14.2857...%), so those clocks —
   under- and overclock alike — read as the exact integer
   fraction alone, "100/7%", with no second parenthetical
   copy. Integers and terminating decimals
   keep the plain fmt() form, likewise with nothing added.
   The value arrives as a
   float, so the test first reconstructs the rational it
   came from (continued fractions, denominator up to
   10000, within 1e-10 — far above float noise, far below
   the 1e-9 gap of a written-out 12.056999999): a
   denominator with a prime factor other than 2 or 5
   repeats, its period is the multiplicative order of 10
   modulo that factor, and its digits come from exact
   long division. A value no such rational matches but
   whose expansion runs one digit five or more times (the
   9s of 12.056999999) reads the same way, off its own
   digits, when the run reaches the last two digits shown.
   Eight decimals cap the "..." text; a repeating value
   whose pair would start past that cap falls back to the
   fraction form. Every clock display — tile badge, plate
   heading, step lists — goes through clockPct. The one
   exception is the machine tile's clock badge, which
   takes the compact form without the parenthetical: the
   badge is pinned to the tile's top-right corner inside
   an overflow-hidden tile at most 132px wide (narrower
   in a multi-machine row), so the full text would run
   over the machine-number badge or clip at the tile's
   left edge. Nothing is lost — the plate heading
   directly above the tiles carries the same clock with
   its fraction, as do both step lists. */
function gcdInt(a, b) { return b ? gcdInt(b, a % b) : a; }
/* the full clock-% text for a repeating value, "%" and
   any parenthetical fraction included; null when the
   value is an integer or terminating decimal and the
   plain fmt() form applies. compact drops the
   parenthetical (the tile badge, above) */
function repeatingClockText(x, compact) {
  if (!(x > 0) || !isFinite(x)) return null;
  var num1 = 1, num2 = 0, den1 = 0, den2 = 1, b = x, i, ai, num, den;
  for (i = 0; i < 64; i++) {
    ai = Math.floor(b);
    num = ai * num1 + num2;
    den = ai * den1 + den2;
    if (den > 10000) break;
    num2 = num1; num1 = num; den2 = den1; den1 = den;
    if (b - ai < 1e-15) break;
    b = 1 / (b - ai);
    if (!isFinite(b)) break;
  }
  if (den1 > 0 && Math.abs(x - num1 / den1) <= 1e-10) {
    var d = den1, twos = 0, fives = 0;
    while (d % 2 === 0) { d /= 2; twos++; }
    while (d % 5 === 0) { d /= 5; fives++; }
    if (d === 1) return null; /* terminating: plain form */
    var pre = Math.max(twos, fives);
    /* period of the repeating part */
    var period = 1, pow10 = 10 % d;
    while (pow10 !== 1 && period <= d) { pow10 = (pow10 * 10) % d; period++; }
    var digits = Math.max(4, pre + 2);
    if (period > 2 || digits > 8) return num1 + "/" + den1 + "%";
    var whole = Math.floor(num1 / den1), rem = num1 - whole * den1;
    var frac = "";
    for (i = 0; i < digits; i++) {
      rem *= 10;
      var dig = Math.floor(rem / den1);
      frac += dig;
      rem -= dig * den1;
    }
    return whole + "." + frac + "...%"
      + (compact ? "" : "（" + num1 + "/" + den1 + "%）");
  }
  var s = x.toFixed(12), dot = s.indexOf(".");
  var fracDigits = s.slice(dot + 1);
  for (i = 0; i < fracDigits.length; i++) {
    if (fracDigits[i] === "0") continue;
    var j = i;
    while (j < fracDigits.length && fracDigits[j] === fracDigits[i]) j++;
    if (j - i >= 5) {
      var keep = Math.max(4, i + 2);
      if (keep > 8) return null; /* run starts too late to show honestly */
      /* the fraction of the value the run stands for:
         the digits before the run, then that digit
         repeating — 12.056999… is (9×12056+9)/(9×10³),
         which reduces to 12057/1000 */
      var head = parseInt(s.slice(0, dot) + fracDigits.slice(0, i), 10);
      var fNum = 9 * head + Number(fracDigits[i]);
      var fDen = 9 * Math.pow(10, i);
      var g = gcdInt(fNum, fDen);
      return s.slice(0, dot) + "." + fracDigits.slice(0, keep) + "...%"
        + (compact ? ""
          : "（" + (fNum / g) + "/" + (fDen / g) + "%）");
    }
    i = j - 1;
  }
  return null;
}
/* a plan clock prints exactly as it is set in the game —
   whole percents as integers, finer steps with their
   decimals, trailing zeros dropped. A clock-grid clock
   needs at most four decimals; the repeating form above
   remains for the clocks the grid does not constrain
   (a pre-7 snapshot's automatic extractor clock, and a
   legacy snapshot's clocks), where it states the value
   exactly instead of rounding the display. The repeating
   test runs first, so a repeating value that happens to
   sit near an eight-decimal grid point still reads as
   its fraction */
function clockPct(clock, compact) {
  var x = clock * 100;
  var rep = repeatingClockText(x, compact);
  if (rep) return rep;
  var exact = Math.round(x * 1e8) / 1e8;
  if (Math.abs(x - exact) <= 1e-9) {
    return exact.toFixed(8).replace(/\.?0+$/, "") + "%";
  }
  return fmt(x) + "%";
}
/* the breakdown as displayed next to the machine count:
   the shared clock with the count when there is more
   than one machine, e.g. "80%×3", or the two clocks of
   a grid split that does not divide evenly, e.g.
   "57.4424%×1＋57.4425%×1"; null when every machine
   runs at 100% and there is nothing to adjust */
function clockBreakdown(cp) {
  if (!cp) return null;
  if (cp.units != null && cp.hiCount > 0 && cp.hiCount < cp.count) {
    return clockPct(cp.lo) + "×" + (cp.count - cp.hiCount)
      + "＋" + clockPct(cp.hi) + "×" + cp.hiCount;
  }
  if (Math.abs(cp.each - 1) <= 1e-9) return null;
  return clockPct(cp.units != null ? cp.lo : cp.each)
    + (cp.floored ? "（下限）" : "")
    + (cp.count > 1 ? "×" + cp.count : "");
}
/* the note for the steps that run at the game's lowest clock, or
   "" where none does */
function clockFloorNote(plan, groups, cond) {
  var names = [], least = 1, targets = [];
  function see(id, total, rate) {
    if (!(total > 0) || total >= CLOCK_MIN - 1e-9) return;
    if (names.indexOf(ITEMS[id].ja) === -1) names.push(ITEMS[id].ja);
    least = Math.min(least, total);
    if (isTargetDemand(id)) targets.push(ITEMS[id].ja + " " + fmt(rate) + " " + unit(id));
  }
  if (!(plan.rate > 0) || layoutClockPin === "legacy") return "";
  plan.res.raws.forEach(function (r) {
    if (!nodeKind(r.id) || !(r.rate > 0)) return;
    var info = extractorInfo(r.id, r.rate, cond, effectiveNodeSpec(r.id, r.rate, cond, layoutNodePin || nodeSpec));
    if (info && info.supply > 0) see(r.id, r.rate / info.supply, 0);
  });
  plan.res.rows.forEach(function (r) {
    var id = r.itemId || r.id, grp = groups[id];
    if (grp && grp.producer === r) grp.groups.forEach(function (g) { see(id, g.demand / r.outRate, r.outRate * CLOCK_MIN); });
    else see(id, r.machines, r.outRate * CLOCK_MIN);
  });
  if (!names.length) return "";
  return names.join("・") + "は、必要なクロックがゲームで設定できる下限の1%を下回るため、1%で表示しています。"
    + "1%では必要量より速く作りますが、出力が満杯になると止まるので、次の工程へ流れる量は変わりません。"
    + (targets.length ? "完成品は、取り出し続けると" + targets.join("、") + "まで増えます。" : "")
    + "生産数を約" + fmt(Math.ceil(CLOCK_MIN / least * 10 - 1e-6) / 10) + "倍にすると、すべて1%以上になります。";
}
