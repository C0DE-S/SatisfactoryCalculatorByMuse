/* ================= formatting ================= */
/* enough decimals that the printed per-machine rate
   multiplies back to the printed total: a repeating
   rate rounded to two decimals read 21.91 for a wire
   constructor, and 21.91 x 17 = 372.47 against the
   372.5 total — the line looked 0.03 short. Four
   decimals at 10 and up (21.9118), five below it,
   seven for sub-unit flows (0.0078125), trailing
   zeros dropped; a clock-grid rate a hair off a
   round number (24.9999925) prints as that number */
function fmt(n) {
  var a = Math.abs(n);
  var d = a >= 10 ? 4 : a >= 1 ? 5 : 7;
  var r = Math.round(n * Math.pow(10, d)) / Math.pow(10, d);
  return r.toFixed(d).replace(/\.?0+$/, "");
}
function fmtMw(n) {
  if (n >= 1000) return String(Math.round(n));
  /* four digits, like the lines above: seven decimals of a tiny
     plant ran out of the power box on a phone */
  return String(Number(n.toPrecision(4)));
}
/* a rate that does not terminate (the pure node limit)
   still needs enough decimals to sit next to the actual
   grid rate and the loss between them */
function fmtFine(n) {
  var exact = Math.round(n * 1e7) / 1e7;
  if (Math.abs(n - exact) <= 1e-9) return fmt(n);
  var d = n >= 100 ? 4 : n >= 10 ? 5 : 6;
  return n.toFixed(d).replace(/\.?0+$/, "");
}
/* the clock-grid loss in percent, with decimals enough
   that a 0.0075% loss does not read as 0% */
function fmtLossPct(plan) {
  var loss = (1 - (plan.cleanScale == null ? 1 : plan.cleanScale)) * 100;
  var d = loss < 0.1 ? 4 : loss < 1 ? 3 : 2;
  return loss.toFixed(d).replace(/\.?0+$/, "");
}
function planScaled(plan) {
  return plan.cleanScale != null && plan.cleanScale < 1 - 1e-12;
}
/* ... by enough to be worth a figure beside the rate */
function planScaledSeen(plan) { return plan.cleanScale != null && plan.cleanScale < 0.9999; }
/* one line on how far the rounded clocks may drift from the
   nominal rate; empty for an exact plan, which has no drift.
   In percent, since nobody types ppm into the game */
function clockDriftNote(plan) {
  var ppm = !plan ? 0 : plan.clockErrorPpm > 0 ? plan.clockErrorPpm
    : planScaled(plan) && !planScaledSeen(plan) ? 100 : 0;
  if (!ppm) return "";
  return "クロックは、ゲームで入力できる0.0001%刻みに丸めてあります。計算した数とのずれは"
    + (ppm <= 100 ? "0.01%以下" : "最大" + (Math.ceil(ppm / 100) / 100) + "%") + "です。";
}
function unit(id) { return ITEMS[id].fluid ? "m³/分" : "個/分"; }
function esc(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;"); }
/* target-rate input: a plain number ("5", "3.02") or a
   fraction ("10/3", "151/50") for rates that do not end
   in decimal. The numeric value is what every calculation
   and save uses; a fraction's text is kept alongside it
   (state.rateText) only so the input can show it back.
   Anything else — empty, letters, a zero denominator, a
   negative or non-finite result — is invalid and reads
   as 0, the same as an unusable number did before.
   Full-width digits and the full-width slash are accepted
   as typed. */
function parseRateText(s) {
  if (typeof s !== "string") return null;
  var t = s.trim().replace(/[０-９．／＋－−，]/g, function (c) {
    if (c >= "０" && c <= "９") return String.fromCharCode(c.charCodeAt(0) - 0xFEE0);
    return { "．": ".", "／": "/", "＋": "+", "－": "-", "−": "-", "，": "," }[c];
  });
  /* thousands separators, only where they stand as such */
  if (/^\+?\d{1,3}(?:,\d{3})+(?:\.\d*)?$/.test(t)) t = t.replace(/,/g, "");
  var num = "[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?";
  var m = new RegExp("^(" + num + ")(?:\\s*/\\s*(" + num + "))?$").exec(t);
  if (!m) return null;
  var v = parseFloat(m[1]);
  if (m[2] !== undefined) {
    var d = parseFloat(m[2]);
    if (d === 0) return null;
    v = v / d;
  }
  if (!isFinite(v) || v < 0) return null;
  return { value: v, fraction: m[2] !== undefined };
}
/* a saved fraction text is shown back only when it still
   parses to the saved numeric rate; the number stays
   authoritative, so saves without the text (every save
   from before fractions) and mismatched texts simply
   show the number */
function validRateText(text, rate) {
  if (typeof text !== "string" || typeof rate !== "number") return null;
  var p = parseRateText(text);
  if (!p || !p.fraction) return null;
  return Math.abs(p.value - rate) <= 1e-12 * Math.max(1, Math.abs(rate)) ? text.trim() : null;
}

/* a saved targets array, validated row by row: unknown
   items drop, duplicate ids merge by summing rates (the
   fraction text only survives a single unmerged row), at
   most TARGET_MAX rows. Returns null when nothing usable
   remains, so callers fall back to the single target. */
var TARGET_MAX = 10;
/* the target-rate ceiling, on the SUM over all targets:
   a single 100,000/min plan computes fine, but ~500,000/min
   (or ten targets at 100,000) overflows the call stack in
   the grouping search and the page died silently with the
   value saved, so every entry path — typing, steppers,
   chips, adding a target, and every load (browser save,
   synced settings, depot trees, share codes, the API) —
   clamps to this total and says so in the reserved note
   line under the target rows. 100,000/min is far past any
   buildable line (a Mk.6 belt carries 1,200/min), so the
   ceiling only ever catches values that cannot be built
   or computed. Calculation itself is unchanged. */
var RATE_CAP_TOTAL = 100000;
/* the most machines a diagram is made for */
var LAYOUT_MAX = 10000;
var rateCapNotice = null;
function rateCapLoadNotice() {
  rateCapNotice = "保存値が上限を超えたため、合計"
    + RATE_CAP_TOTAL.toLocaleString("ja-JP") + "/分で読み込みました。";
}
/* clamp one rate value to the ceiling (single-rate fields:
   the saved primary rate, a layout snapshot's rate) */
function clampRateValue(v, notify) {
  if (typeof v !== "number" || !isFinite(v) || v <= RATE_CAP_TOTAL) return v;
  if (notify) rateCapLoadNotice();
  return RATE_CAP_TOTAL;
}
function normTargets(list, notify) {
  if (!Array.isArray(list)) return null;
  var out = [], byId = {}, total = 0;
  list.forEach(function (t) {
    if (!t || !isTargetId(t.id)) return;
    if (typeof t.rate !== "number" || !isFinite(t.rate) || t.rate < 0) return;
    if (!byId[t.id] && out.length >= TARGET_MAX) return;
    var rate = t.rate;
    if (total + rate > RATE_CAP_TOTAL) {
      rate = Math.max(0, RATE_CAP_TOTAL - total);
      if (notify) rateCapLoadNotice();
    }
    total += rate;
    if (byId[t.id]) {
      byId[t.id].rate += rate;
      byId[t.id].rateText = null;
      if (t.noSet === true) {
        byId[t.id].noSet = true;
        delete byId[t.id].priority;
      } else if (t.priority === true && !byId[t.id].noSet)
        byId[t.id].priority = true;
      return;
    }
    var row = { id: t.id, rate: rate,
      rateText: rate === t.rate ? validRateText(t.rateText, t.rate) : null };
    /* a v1.9.43 no-number row reads across as an unchecked
       row with its rate as the weight (the flag itself is
       kept only so a legacy snapshot regeneration can
       still tell it apart; fresh saves never write it).
       A save carrying both flags reads as unchecked. A
       0 weight reads as one machine's rate instead of
       dropping the row out */
    if (t.noSet === true) {
      row.noSet = true;
      if (!(row.rate > 0) && ITEMS[t.id] && ITEMS[t.id].recipe)
        row.rate = ITEMS[t.id].recipe.out;
    } else if (t.priority === true) row.priority = true;
    byId[t.id] = row;
    out.push(row);
  });
  return out.length ? out : null;
}
/* the weights this plan allocates by; null when an allocation
   pin or a plan without a ratio search has none */
function allocationWeights() {
  return !layoutAllocPin && uncheckedActive() ? shareWeights() : null;
}
/* the allocation a snapshot being taken now records */
function allocationMark() {
  return layoutAllocPin === "legacy" ? undefined : layoutAllocPin || "share";
}
/* a stored snapshot's allocation fields, unknown values out */
function validAllocation(v) {
  return ["share", "difficulty", "waterfill"].indexOf(v) !== -1 ? v : undefined;
}
function validAllocWeights(src) {
  if (!src || typeof src !== "object") return undefined;
  var out = {};
  Object.keys(src).forEach(function (id) {
    if (ITEMS[id] && typeof src[id] === "number" && isFinite(src[id]) && src[id] > 0) out[id] = src[id];
  });
  return Object.keys(out).length ? out : undefined;
}
/* regenerate a snapshot under the allocation it was generated
   with; clearAllocationPin ends it */
function pinAllocation(snap) {
  var kind = validAllocation(snap.allocation);
  layoutAllocPin = kind === "share" ? null : kind || "legacy";
  layoutWeightPin = kind === "share" ? validAllocWeights(snap.allocWeights) || null : null;
  layoutSparePin = snap.spare !== true;
}
function clearAllocationPin() {
  layoutAllocPin = null;
  layoutWeightPin = null;
  layoutSparePin = false;
}
function targetsPayload() {
  return targetList().map(function (t) {
    return { id: t.id, rate: t.rate,
      rateText: t.rateText || undefined,
      priority: t.priority && !t.noSet ? true : undefined,
      /* the old no-number flag is written back only into a
         legacy snapshot being regenerated, so its next
         restore still allocates as generated; every fresh
         save, share code and settings sync omits it and
         the row simply reads as unchecked */
      noSet: layoutAllocPin === "legacy" && t.noSet
        ? true : undefined };
  });
}
/* heavy oil residue made without an alternate recipe is what the
   plastic recipe leaves: the item that recipe is named after */
function standInRecipe(row) {
  var it = ITEMS[row.itemId || row.id];
  return !row.altId && it && it.viaByproduct && it.recipe && it.recipe.by ? Object.keys(it.recipe.by)[0] : null;
}
/* the recipe to choose in the machine, where the item alone does
   not tell */
function recipeTagHtml(row) {
  var alt = row.altId && ALT_BY_ID[row.altId], main = standInRecipe(row);
  return alt || main ? '<span class="alt-tag">' + esc(alt ? alt.ja : ITEMS[main].ja) + "</span>" : "";
}
