/* ================= DATA (game v1.x standard recipes, per-minute rates at 100% clock) =================
/* machine tier = the milestone tier unlocking the building
   (ja.json Schematic_* mTechTier), for prerequisite lines */
var MACHINES = {
  smelter:     { ja: "製錬炉",   en: "Smelter",     mw: 4, tier: 0 },
  constructor: { ja: "製作機",   en: "Constructor", mw: 4, tier: 0 },
  assembler:   { ja: "組立機",   en: "Assembler",   mw: 15, tier: 2 },
  manufacturer:{ ja: "製造機",   en: "Manufacturer",mw: 55, tier: 6 },
  foundry:     { ja: "鋳造炉",   en: "Foundry",     mw: 16, tier: 3 },
  refinery:    { ja: "精製機",   en: "Refinery",    mw: 30, tier: 5 },
  blender:     { ja: "混合機", en: "Blender",   mw: 75, tier: 7 },
  particle_accelerator: { ja: "粒子加速器", en: "Particle Accelerator", mw: 1000, tier: 8 },
  converter:   { ja: "変換機",   en: "Converter",   mw: 250, tier: 9 },
  quantum_encoder: { ja: "量子エンコーダー", en: "Quantum Encoder", mw: 1000, tier: 9 },
  packager:    { ja: "充填機",   en: "Packager",    mw: 10, tier: 5 },
  /* a producer only of nuclear waste: it draws nothing, and
     genMw is what one gives at 100% clock (linear in the
     clock, unlike the draw of a production machine) */
  nuclear_power_plant: { ja: "原子力発電所", en: "Nuclear Power Plant", mw: 0, genMw: 2500, tier: 8 }
};
/* conveyor belts (items/min) and pipes (m3/min), vanilla Mk tiers,
   each with the tier whose milestone unlocks it (belt Mk.1 = tier 0
   HUB Upgrade 4, Mk.2 = tier 2 Logistics Mk.2, Mk.3 = tier 4
   Logistics Mk.3, Mk.4 = tier 5 Logistics Mk.4, Mk.5 = tier 7
   Logistics Mk.5, Mk.6 = tier 9 Peak Efficiency; pipe Mk.1 = tier 3
   Coal Power, Mk.2 = tier 6 Pipeline Engineering Mk.2 — current
   milestone table; pre-1.0 sources that put Logistics Mk.4 in
   tier 6 are outdated) */
var BELTS = [
  { mk: 1, cap: 60, tier: 0 }, { mk: 2, cap: 120, tier: 2 }, { mk: 3, cap: 270, tier: 4 },
  { mk: 4, cap: 480, tier: 5 }, { mk: 5, cap: 780, tier: 7 }, { mk: 6, cap: 1200, tier: 9 }
];
var PIPES = [ { mk: 1, cap: 300, tier: 3 }, { mk: 2, cap: 600, tier: 6 } ];
/* the layout tab caps its belts / pipes at the highest Mk the
   generation tier has unlocked: while generateLayout builds the
   plan it sets this to that tier (9 when 「未解放ティアを含める」
   is on, the same cap tierCap gives the alternate recipes), and
   beltFor / topCap then only see the unlocked part of the table.
   It rests at 9 — the whole table — everywhere else, so the tools
   tab's balancer, which shares beltFor, is never capped. When no
   Mk is unlocked yet (pipes before tier 3) the smallest Mk stays
   as the floor, so the diagram still draws. */
var transportCapTier = 9;
/* the highest belt / pipe Mk the generated layout actually
   uses, noted by beltFor while generateLayout builds the plan:
   layoutTransportTrack is the live tally (null outside that
   build, so the balancer's beltFor calls never count), and
   layoutTransportMax keeps the finished plan's result for the
   prerequisite list. Restoring a snapshot regenerates under
   its pinned tier / toggle, so the same maxima — and the same
   prerequisite lines — come back without storing them */
var layoutTransportTrack = null;
var layoutTransportMax = { belt: 0, pipe: 0 };
function transportTable(fluid) {
  var table = fluid ? PIPES : BELTS;
  var avail = table.filter(function (b) { return b.tier <= transportCapTier; });
  return avail.length ? avail : [table[0]];
}
/* machine footprints in meters [width, depth] (game data, approx.) */
var FOOTPRINTS = {
  smelter: [6, 9], constructor: [8, 10], assembler: [10, 15],
  manufacturer: [18, 20], foundry: [10, 9], refinery: [10, 20], blender: [18, 16],
  particle_accelerator: [24, 38], converter: [16, 16], quantum_encoder: [22, 50], packager: [8, 8],
  nuclear_power_plant: [36, 43]
};
/* smallest belt/pipe Mk that carries the rate; when the rate exceeds
   one line's cap it is split into that many lines, and the Mk is the
   tier ONE line's share needs (a 1440/min flow split into 2 lines of
   720 rides Mk.5 per line, not Mk.6) */
function beltFor(rate, fluid) {
  var table = transportTable(fluid), i, res = null;
  for (i = 0; i < table.length; i++) {
    if (rate <= table[i].cap + 1e-9) { res = { mk: table[i].mk, cap: table[i].cap, lines: 1 }; break; }
  }
  if (!res) {
    var top = table[table.length - 1];
    var lines = Math.ceil(rate / top.cap);
    var per = rate / lines;
    for (i = 0; i < table.length; i++) {
      if (per <= table[i].cap + 1e-9) { res = { mk: table[i].mk, cap: table[i].cap, lines: lines }; break; }
    }
    if (!res) res = { mk: top.mk, cap: top.cap, lines: lines };
  }
  if (layoutTransportTrack && rate > 0) {
    var key = fluid ? "pipe" : "belt";
    if (res.mk > layoutTransportTrack[key]) layoutTransportTrack[key] = res.mk;
  }
  return res;
}
/* the bundle breakdown, kept for the tools tab's balancer
   alone: its segment labels still name the per-line share
   and the line count (37/分×2ライン) beside the total it
   splits. The layout diagram draws parallel lines as
   parallel lines instead, so nothing there reads this */
function bundleBreakdown(rate, fluid) {
  var b = beltFor(rate, fluid);
  return b.lines > 1 ? fmt(rate / b.lines) + "/分×" + b.lines + "ライン" : "";
}
/* whether one line at the generation tier's cap cannot
   carry this rate: in the layout diagram every flow that
   can be split is split over parallel lines, so an
   over-cap run is always a single machine's or
   extractor's own flow, drawn framed in red with an
   上限超過 tag rather than widened into a bundle */
function overCap(rate, fluid) {
  var t = transportTable(fluid);
  return rate > t[t.length - 1].cap + 1e-9;
}
function overClass(rate, fluid) {
  return overCap(rate, fluid) ? " over" : "";
}
/* estimated text width at a label's font size, for the
   coordinate placement that must not measure the DOM:
   asciiW per narrow glyph, wideW per wide glyph. The
   estimates run slightly wide on purpose, so a placed
   label clears its neighbour in the real render too */
function estTextW(s, asciiW, wideW) {
  var w = 0, i;
  for (i = 0; i < s.length; i++) w += s.charCodeAt(i) > 255 ? wideW : asciiW;
  return w;
}
/* what to lay for a flow with the belts of a tier: the slowest
   that carries it, or as many of the best as it takes */
function beltToLay(rate, fluid, tier) {
  var was = transportCapTier;
  transportCapTier = tier;
  var b = beltFor(rate, fluid);
  transportCapTier = was;
  return (fluid ? "パイプ Mk." : "ベルト Mk.") + b.mk + (b.lines > 1 ? " ×" + b.lines + "本" : "");
}
function beltLabel(rate, fluid) {
  var b = beltFor(rate, fluid);
  return (fluid ? "パイプ Mk." : "ベルト Mk.") + b.mk
    + (overCap(rate, fluid) ? "（上限超過）" : "");
}
