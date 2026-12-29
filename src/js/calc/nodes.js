/* ===== miners and node specification =====
   Miner unlocks: Mk.1 = Tier 0 HUB Upgrade 5 (always available
   here, the tier setting starts at 1), Mk.2 = Tier 4 Advanced
   Steel Production, Mk.3 = Tier 8 Leading-edge Production.
   Extraction per node at 100% clock: solids are purity
   (impure 30 / normal 60 / pure 120) times the miner Mk
   multiplier (x1 / x2 / x4), crude oil is 60 / 120 / 240 by
   purity with no Mk on the extractor, water is a flat 120 per
   extractor, and nitrogen is 30 / 60 / 120 by satellite
   purity with no Mk (the pressurizer's clock is the one
   clock every satellite of a well shares, so the specified
   satellites run at the shared extractor clock like every
   other resource). The miner Mk follows
   the same tier condition as the belts: the highest Mk the
   tier has unlocked, Mk.3 while 「未解放ティアを含める」 is on.
   Node counts are display-only — the solver's raw caps never
   see them — so a shortfall is shown, never enforced. */
var MINERS = [
  { mk: 1, tier: 0, mult: 1, mw: 5 }, { mk: 2, tier: 4, mult: 2, mw: 15 },
  { mk: 3, tier: 8, mult: 4, mw: 45 }
];
/* extractor power and unlock tier, from the game file
   (Build_* mPowerConsumption / mPowerConsumptionExponent
   1.321929 for every extractor, Schematic_* mTechTier):
   oil extractor 40 MW at tier 5 （石油の精製）, water
   extractor 20 MW at tier 3 （石炭発電）, and the resource
   well pressurizer 150 MW at tier 8 （先進的なアルミニウム
   生産） with the satellite extractors themselves drawing
   nothing. The pressurizer is one per well and its clock
   is the one clock every satellite of that well shares;
   the app does not tell wells apart, so the specified
   satellites together count as one pressurizer — the
   fewest a build can run on, stated where the nitrogen
   cell shows its supply so the figure is not misread as
   per-satellite. Extractor clocks never pass 100% here
   (the need caps them), so no extractor ever needs a
   power shard in this model. */
var EXTRACTOR_MW = { oil: 40, water: 20, nitrogen: 150 };
var EXTRACTOR_TIER = [
  { kind: "water", tier: 3, ja: "揚水ポンプ" },
  { kind: "oil", tier: 5, ja: "原油抽出機" },
  { kind: "nitrogen", tier: 8, ja: "資源井加圧機・地下資源抽出機" }
];
var PURITIES = [
  { key: "pure", ja: "高純度", solid: 120, oil: 240, nitrogen: 120 },
  { key: "normal", ja: "中純度", solid: 60, oil: 120, nitrogen: 60 },
  { key: "impure", ja: "低純度", solid: 30, oil: 60, nitrogen: 30 }
];
function minerFor(cond) {
  if (cond && cond.useTierAlt) return MINERS[2];
  var tier = cond && typeof cond.tier === "number" ? cond.tier : 9;
  var m = MINERS[0];
  MINERS.forEach(function (x) { if (x.tier <= tier) m = x; });
  return m;
}
/* which extraction family a raw resource belongs to, or null
   when it has no node specification (hand-gathered, external,
   or not a node resource at all) */
function nodeKind(id) {
  var it = ITEMS[id];
  if (!it || !it.raw || it.manual || it.external) return null;
  if (id === "water") return "water";
  if (id === "nitrogen_gas") return "nitrogen";
  if (id === "crude_oil") return "oil";
  return "miner";
}
/* what the best belt of a tier condition carries */
function beltCapFor(cond) {
  var tier = cond && !cond.useTierAlt && typeof cond.tier === "number" ? cond.tier : 9;
  return Math.max.apply(null, BELTS.filter(function (b) { return b.tier <= tier; })
    .map(function (b) { return b.cap; }));
}
/* per-node extraction rates under a tier condition:
   { pure, normal, impure } for purity resources (miner,
   oil, nitrogen), { count } for water */
function nodeRates(id, cond) {
  var kind = nodeKind(id), out = {};
  if (kind === "miner" || kind === "oil" || kind === "nitrogen") {
    var mult = kind === "miner" ? minerFor(cond).mult : 1;
    /* a node's miner empties onto one belt: before the Mk.2 belt
       a pure node gives what the Mk.1 belt carries (60), not 120 */
    var lineCap = kind === "miner" && lineLimitMode() ? beltCapFor(cond) : Infinity;
    PURITIES.forEach(function (p) {
      out[p.key] = Math.min(lineCap, p[kind === "miner" ? "solid" : kind] * mult);
    });
  } else if (kind) {
    out.count = 120;
  }
  return out;
}
/* the automatic specification: pure nodes (or extractors)
   enough to cover the need, nothing else */
function autoNodeSpec(id, need, cond) {
  var kind = nodeKind(id), rates = nodeRates(id, cond), spec = {};
  if (kind === "miner" || kind === "oil" || kind === "nitrogen") {
    spec = { pure: Math.max(need > 0 ? 1 : 0, Math.ceil(need / rates.pure - 1e-9)), normal: 0, impure: 0 };
  } else if (kind) {
    spec = { count: Math.max(need > 0 ? 1 : 0, Math.ceil(need / rates.count - 1e-9)) };
  }
  return spec;
}
/* the user's edited node counts, keyed by resource id; a
   resource absent here reads as its automatic specification.
   layoutNodePin is the same idea for a restored layout: the
   snapshot's recorded counts, pinned around generateLayout
   like the transport condition (an old snapshot without
   counts pins an empty map, i.e. automatic) */
var nodeSpec = {};
/* the node a first visit starts with, until the nodes are edited.
   An example must not cap a rate somebody asks for, so target
   mode lets go of it */
var sampleNode = false;
function dropSampleNode() {
  if (state.mode !== "target") return;
  if (sampleNode && Object.keys(nodeSpec).every(function (id) {
    var spec = nodeSpec[id];
    return (spec.normal === 1 || spec.count === 1) && !spec.pure && !spec.impure && !spec.typed;
  })) nodeSpec = {};
  sampleNode = false;
}
var layoutNodePin = null;
/* while a layout snapshot generated before the target rate
   became a hard cap (no targetCap marker) regenerates, this
   pin keeps the old rule for that regeneration only: in
   target mode with specified nodes the plan ran at the
   nodes' limit rate, even above the typed target. Fresh
   plans never set it, so the typed target always caps them */
var layoutLegacyTargetPin = false;
/* while a layout snapshot generated before a step's byproducts
   covered every other step's need (no byproducts marker)
   regenerates, this pin keeps the plan it was drawn with */
var layoutLegacyWastePin = false;
/* while a layout snapshot generated before the priority
   check came to decide number-setting (no allocation
   marker: unchecked rows scaled at their typed ratio, or
   capped inside the ratio search when a v1.9.43 no-number
   row was present) regenerates, this pin keeps that
   allocation rule for the regeneration only, so the
   restored layout is the one that was generated. Fresh
   plans never set it; snapshots from the grey-number
   weight era record allocation:"waterfill" and pin that
   rule, those up to v1.9.52 record allocation:"difficulty"
   (difficulty as items per minute) and pin that one, new
   snapshots record allocation:"share" */
var layoutAllocPin = null;
/* the weights an allocation:"share" snapshot was generated
   with (item id -> per minute). They follow the recipes that
   were available then, so a restore reads them back instead
   of working them out from today's */
var layoutWeightPin = null;
/* while a layout snapshot generated before the targets took up
   what the steps leave over (no spare marker, see growOnSpare)
   regenerates, this pin keeps the numbers it was drawn with */
var layoutSparePin = false;
/* a rescue automatic composition chosen by applyCleanFlows
   when the pure-node automatic specification cannot put
   every extractor clock on the 0.0001% grid (or only at a
   deep rate cut): resource id -> node counts, read only
   for fresh automatic resources (never over an edited or
   recorded specification). computePlan owns its lifecycle
   — cleared before a plan is computed, restored from the
   finished plan so the raw cells and STEP 0 draw the
   composition the plan actually runs — and objectiveOf
   clears it, so the alternate search always scores the
   plain automatic specification */
var autoSpecOverride = null;
/* the same idea for specified nodes: when the fewest-nodes
   subset (usedNodeSpec) cannot put the extractor clocks on
   the 0.0001% grid without a deep rate cut, applyCleanFlows
   may keep another subset of the specified nodes instead —
   the next combinations in the same order — and this map
   (resource id -> counts) carries that choice to the raw
   cells, STEP 0 and the recorded snapshot, exactly like
   autoSpecOverride does for automatic compositions */
var usedSpecOverride = null;
/* the nodes of a specification that actually run for a
   need: the fewest nodes whose supply covers it, taking
   the highest purities first — greedy by purity is the
   minimum count (any k nodes supply at most what the k
   highest-purity ones do) and, among minimum-count
   subsets, the one with the most pure nodes, then the
   most normal ones, so the choice is deterministic. When
   even the whole specification falls short, every
   specified node runs. Water units are identical, so the
   count is simply the fewest that cover the need. The
   specification itself is never rewritten — this only
   decides which of its nodes are in use */
function usedNodeSpec(id, need, cond, spec) {
  var kind = nodeKind(id), rates = nodeRates(id, cond), out = {};
  if (kind === "water") {
    out.count = need > 0
      ? Math.min(spec.count || 0,
          Math.ceil(need / rates.count - 1e-9))
      : 0;
    return out;
  }
  out = { pure: 0, normal: 0, impure: 0 };
  if (!(need > 0)) return out;
  var supply = 0;
  ["pure", "normal", "impure"].forEach(function (k) {
    if (supply >= need - 1e-9 * Math.max(1, need)) return;
    var take = Math.min(spec[k] || 0,
      Math.ceil((need - supply) / rates[k] - 1e-9));
    out[k] = take;
    supply += take * rates[k];
  });
  return out;
}
/* the other subsets of a specification that cover a need,
   in the order they may replace the fewest-nodes subset
   when that one cannot stand on the clock grid: fewest
   nodes first, then most pure, then most normal. Bounded
   enumeration — a specification with huge counts keeps
   the fewest-nodes subset, whose clock the grid scale
   still settles */
function usedSpecAlternatives(id, need, cond, spec) {
  var kind = nodeKind(id), rates = nodeRates(id, cond), out = [];
  if (!(need > 0)) return out;
  var base = usedNodeSpec(id, need, cond, spec);
  function sameSpec(a, b) {
    return Object.keys(a).every(function (k) { return a[k] === (b[k] || 0); });
  }
  if (kind === "water") {
    for (var c = base.count + 1; c <= (spec.count || 0) && out.length < 8; c++) {
      out.push({ count: c });
    }
    return out;
  }
  if ((spec.pure + 1) * (spec.normal + 1) * (spec.impure + 1) > 512) return out;
  for (var p = 0; p <= spec.pure; p++) {
    for (var n = 0; n <= spec.normal; n++) {
      for (var i = 0; i <= spec.impure; i++) {
        if (p + n + i === 0) continue;
        var cand = { pure: p, normal: n, impure: i };
        if (sameSpec(cand, base)) continue;
        if (nodeSupply(id, cand, cond) < need - 1e-9 * Math.max(1, need)) continue;
        out.push(cand);
      }
    }
  }
  out.sort(function (a, b) {
    var ca = a.pure + a.normal + a.impure;
    var cb = b.pure + b.normal + b.impure;
    return ca - cb || b.pure - a.pure || b.normal - a.normal;
  });
  return out.slice(0, 8);
}
function effectiveNodeSpec(id, need, cond, srcMap) {
  var edited = (srcMap || nodeSpec)[id];
  if (edited) {
    /* a recorded effective specification (a restored
       layout's used counts) and a legacy snapshot's
       specification stand exactly as recorded; a fresh
       specification runs only its fewest covering nodes,
       or the subset applyCleanFlows kept for the grid */
    if ((srcMap && srcMap !== nodeSpec) || layoutLegacyTargetPin) {
      var copy = {};
      Object.keys(edited).forEach(function (k) { copy[k] = edited[k]; });
      return copy;
    }
    if (usedSpecOverride && usedSpecOverride[id]) {
      var oc2 = {};
      Object.keys(usedSpecOverride[id]).forEach(function (k) {
        oc2[k] = usedSpecOverride[id][k];
      });
      return oc2;
    }
    /* a typed total names no purities: where a lower tier leaves
       its pure nodes short of it, more of them stand for it */
    if (edited.typed && nodeKind(id) !== "water"
        && edited.flow > nodeSupply(id, edited, cond) + 1e-9) {
      edited = { pure: Math.ceil(edited.flow / nodeRates(id, cond).pure - 1e-9),
        normal: 0, impure: 0 };
    }
    return usedNodeSpec(id, need, cond, edited);
  }
  if (autoSpecOverride && autoSpecOverride[id]
      && (!srcMap || srcMap === nodeSpec)) {
    var oc = {};
    Object.keys(autoSpecOverride[id]).forEach(function (k) {
      oc[k] = autoSpecOverride[id][k];
    });
    return oc;
  }
  return autoNodeSpec(id, need, cond);
}
/* one automatic composition strategy for the rescue search
   in applyCleanFlows: the capacity the automatic nodes
   cover the need with, in impure-node units (pure = 4,
   normal = 2, impure = 1, for miners and oil alike),
   decomposed into the fewest nodes. "grid" is the
   smallest capacity at or past the need whose extractor
   clock at the pure need already stands on the 0.0001%
   grid (searched up to half again the compact capacity;
   the compact capacity when none does), "compact" the
   smallest capacity that covers the need, "compact1" one
   impure unit more, "normal" the smallest normal-unit
   capacity, "purePlus" one pure node past the automatic
   count. Water units search the same way by
   count. Null when the strategy is the plain automatic
   spec */
function autoSpecStrategy(id, need, cond, strategy) {
  var kind = nodeKind(id);
  if (!kind || !(need > 0)) return null;
  var rates = nodeRates(id, cond), spec;
  /* the smallest unit count at or past the need whose
     clock at the pure need is a whole number of grid
     units, or the compact count when none in range is */
  function gridUnits(unitRate) {
    var m0 = Math.ceil(need / unitRate - 1e-9);
    var cap = Math.ceil(m0 * 1.5) + 10;
    for (var m = m0; m <= cap; m++) {
      var units = need / (m * unitRate) / 0.000001;
      if (Math.abs(units - Math.round(units)) <= 0.0001) return m;
    }
    return m0;
  }
  if (kind === "water") {
    var count = Math.ceil(need / rates.count - 1e-9);
    if (strategy === "grid") count = gridUnits(rates.count);
    else if (strategy === "compact1" || strategy === "purePlus") count += 1;
    spec = { count: count };
  } else {
    var u = rates.impure, m;
    if (strategy === "grid") m = gridUnits(u);
    else if (strategy === "compact") m = Math.ceil(need / u - 1e-9);
    else if (strategy === "compact1") m = Math.ceil(need / u - 1e-9) + 1;
    else if (strategy === "normal") m = 2 * Math.ceil(need / (2 * u) - 1e-9);
    else m = 4 * (Math.ceil(need / (4 * u) - 1e-9) + 1);
    spec = { pure: Math.floor(m / 4),
      normal: Math.floor((m % 4) / 2), impure: m % 2 };
  }
  var auto = autoNodeSpec(id, need, cond);
  var same = Object.keys(spec).every(function (k) {
    return spec[k] === (auto[k] || 0);
  });
  return same ? null : spec;
}
function nodeSupply(id, spec, cond) {
  var rates = nodeRates(id, cond), total = 0;
  Object.keys(rates).forEach(function (k) { total += rates[k] * (spec[k] || 0); });
  return total;
}
/* the supply a specification actually allows: the typed /
   button-built total flow when the specification carries
   one (spec.flow), else the node counts' whole capacity.
   The counts stay the composition STEP 0 and the extractor
   clock / power read — a hand-typed flow below the
   composition's capacity caps the plan without pretending
   the extractors run flat out */
function specifiedSupplyCap(id, spec, cond) {
  var supply = nodeSupply(id, spec, cond);
  if (!spec || typeof spec.flow !== "number" || !isFinite(spec.flow)) return supply;
  /* nodes picked by purity never give more than their capacity,
     also where a save or a link brings another tier with it */
  return Math.max(0, spec.typed || !lineLimitMode() ? spec.flow : Math.min(spec.flow, supply));
}
/* the node specifications after a change of miner Mk: supplies
   built from whole nodes give what the new miner digs from
   them. A total typed by hand (spec.typed) stays as typed,
   and so does one that is not the nodes' whole capacity.
   Saves from before the mark read as built from nodes */
function rescaledNodeSpec(src, before, after) {
  var out = {};
  Object.keys(src).forEach(function (id) {
    var spec = out[id] = Object.assign({}, src[id]);
    if (nodeKind(id) !== "miner" || spec.typed || !(spec.flow > 0)) return;
    var full = nodeSupply(id, spec, before);
    /* a save from before nodes stopped at their belt holds what
       the nodes would give without one */
    var unbelted = PURITIES.reduce(function (sum, p) {
      return sum + (spec[p.key] || 0) * p.solid * minerFor(before).mult;
    }, 0);
    if (Math.abs(spec.flow - full) > 1e-6 * full
        && Math.abs(spec.flow - unbelted) > 1e-6 * unbelted) return;
    spec.flow = Math.min(NODE_FLOW_CAP, nodeSupply(id, spec, after));
  });
  return out;
}
/* validate a node-count map coming from storage / a snapshot:
   known node resources only, counts clamped to whole numbers,
   each resource keeping only its own fields */
/* one resource's supply ceiling per minute: more than the
   whole map yields of any ore. Without it a slip of the
   finger (99999999) ran the page into minutes of work, and
   again at every reload */
var NODE_FLOW_CAP = 100000;
var NODE_FLOW_CAP_NOTE = "供給は1資源あたり合計"
  + NODE_FLOW_CAP.toLocaleString("ja-JP") + "/分までです。";
function normNodeSpec(src) {
  var out = {};
  if (!src || typeof src !== "object") return out;
  Object.keys(src).forEach(function (id) {
    var kind = nodeKind(id), s = src[id];
    if (!kind || !s || typeof s !== "object") return;
    var fields = kind === "water" ? ["count"] : ["pure", "normal", "impure"];
    var spec = {};
    fields.forEach(function (f) {
      var n = Math.floor(Number(s[f]));
      spec[f] = isFinite(n) ? Math.min(999, Math.max(0, n)) : 0;
    });
    if (typeof s.flow === "number" && isFinite(s.flow)) {
      spec.flow = Math.min(NODE_FLOW_CAP, Math.max(0, s.flow));
      if (s.typed === true) spec.typed = true;
    }
    out[id] = spec;
  });
  return out;
}
/* "高純度×1・中純度×2" — zero counts are left out; an all-zero
   specification says so instead of going blank */
function nodeCountText(id, spec) {
  var kind = nodeKind(id), parts = [];
  if (kind === "miner" || kind === "oil" || kind === "nitrogen") {
    PURITIES.forEach(function (p) { if (spec[p.key] > 0) parts.push(p.ja + "×" + spec[p.key]); });
    return parts.length ? parts.join("・") : "ノード未指定";
  }
  return "×" + (spec.count || 0);
}
