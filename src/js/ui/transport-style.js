/* ===== transport Mk colour scheme (layout tab) — ONE place =====
   Every bar in the layout tab is coloured by the Mk its flow
   needs, and its flow marks repeat on a 24px cycle — a digit
   with a chevron, then a chevron alone — so chevrons keep the
   real 12px pitch while the digit lands only on every other
   mark (the odd ones: 1st, 3rd, 5th…). The vertical variant
   is the horizontal tile itself rotated 90° clockwise: the
   digit is rotated with it, so it reads along the downward
   flow, and the chevrons point down. Belts step yellow ->
   orange -> deep orange
   (ColorBrewer YlOrBr, no blue mixed in), so the tiers also
   read as a plain light-to-dark scale; pipes use their own
   two-step blue scale so the two families never blur together.
   Marks are dark on the light tiers, white on the dark ones.
   Because the Mk now lives on the bar itself, the Mk chips
   next to the bars (segment labels, plug-in labels, extraction
   rows) are not rendered while this scheme is on; the legend
   keeps its Mk colour swatches.
   REVERTING: set enabled to false and everything falls back to
   the old look — plain gray belts / plain blue pipes with the
   chevron-only .chevs / .chevs-v patterns, and the Mk chips
   return — with no other change needed anywhere. */
var BELT_STYLE = {
  enabled: true,
  bg: { 1: "#FFFFD4", 2: "#FEE391", 3: "#FEC44F", 4: "#FE9929", 5: "#EC7014", 6: "#CC4C02" },
  ink: { 1: "#6B3200", 2: "#6B3200", 3: "#6B3200", 4: "#6B3200", 5: "#FFFFFF", 6: "#FFFFFF" }
};
var PIPE_STYLE = {
  bg: { 1: "#D9F3FF", 2: "#A5DDF8" },
  ink: { 1: "#08384F", 2: "#08384F" }
};
/* one pattern tile as a data URI, a 24px cycle holding two
   12px marks: the Mk digit (~6.5px, small enough to sit
   inside the 8px bar) with a thin chevron, then the same
   chevron alone — chevrons keep the 12px pitch, the digit
   appears only on the odd marks. There is only ONE tile
   drawing (the horizontal 24x12 one); the vertical 12x24
   tile reuses those exact same elements wrapped in a 90°
   clockwise rotation that maps the tile's length onto the
   vertical axis, so digit and chevrons rotate together —
   the digit ends up on top reading along the flow and the
   chevrons point down. Two more directions reuse the same
   elements for the balancer's return loop: "l" keeps the
   horizontal tile but flips its chevrons in place, so a
   leftward bar is the rightward bar mirrored EXCEPT the
   digit, which stays upright and unmirrored in the same
   spot; "u" wraps the elements in a 90° counter-clockwise
   rotation, so an upward run's chevrons point up and its
   digit reads along the upward flow */
function flowPatternUri(mk, vertical, inkColor) {
  var ink = inkColor.replace("#", "%23");
  /* the digit keeps the full ink colour; the chevrons draw the
     same ink at 60% opacity so they sit one step lighter */
  var chevTail = "' fill='none' stroke='" + ink + "' stroke-opacity='.4' stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round'/%3E";
  var digit = "%3Ctext x='3' y='6' font-family='Arial, sans-serif' font-size='6.5' font-weight='700' fill='" + ink + "' text-anchor='middle' dominant-baseline='central'%3E" + mk + "%3C/text%3E";
  var chevR = "%3Cpath d='M7.2 2.4 L10.8 6 L7.2 9.6" + chevTail
    + "%3Cpath d='M19.2 2.4 L22.8 6 L19.2 9.6" + chevTail;
  if (vertical === "l") {
    var chevL = "%3Cpath d='M10.8 2.4 L7.2 6 L10.8 9.6" + chevTail
      + "%3Cpath d='M22.8 2.4 L19.2 6 L22.8 9.6" + chevTail;
    return "data:image/svg+xml;utf8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='12' viewBox='0 0 24 12'%3E" + digit + chevL + "%3C/svg%3E";
  }
  if (vertical === "u") {
    return "data:image/svg+xml;utf8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='24' viewBox='0 0 12 24'%3E%3Cg transform='translate(0 24) rotate(-90)'%3E" + digit + chevR + "%3C/g%3E%3C/svg%3E";
  }
  if (vertical) {
    return "data:image/svg+xml;utf8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='24' viewBox='0 0 12 24'%3E%3Cg transform='translate(12 0) rotate(90)'%3E" + digit + chevR + "%3C/g%3E%3C/svg%3E";
  }
  return "data:image/svg+xml;utf8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='12' viewBox='0 0 24 12'%3E" + digit + chevR + "%3C/svg%3E";
}
/* the generated classes: .bbg-N / .pbg-N fill a bar with its
   Mk colour, .bmk-h-N / .bmk-v-N (belts) and .pmk-h-N /
   .pmk-v-N (pipes) swap a chevron span's pattern for the
   24px digit tile of that Mk and set its size to match
   (24x12 horizontal, 12x24 vertical); repeat and position
   stay with the base .chevs / .chevs-v rules in the
   stylesheet. Belts also get .bmk-l-N / .bmk-u-N, the
   leftward and upward tile variants (the balancer's return
   loop is the only leftward / upward flow in the app).
   The pipe selectors repeat their class so they outrank the
   stylesheet's pipe defaults (.mani-track.pipe .mani-bar and
   friends paint pipe bars blue on their own); the injected
   sheet is appended last, so the repeated class wins. The
   belt fill repeats its class the same way: a terminal
   collection bar (.bus-plan .term-bar) carries a two-class
   gray default that a single .bbg-N lost to, so the output
   collection and its drop into the tag drew gray while
   every other Mk.1 bar drew its pale yellow */
(function injectBeltStyle() {
  if (!BELT_STYLE.enabled) return;
  var css = "", mk;
  for (mk = 1; mk <= 6; mk++) {
    css += ".bbg-" + mk + ".bbg-" + mk + ".bbg-" + mk + "{background:" + BELT_STYLE.bg[mk] + "}"
      + ".chevs.bmk-h-" + mk + "{background-image:url(\"" + flowPatternUri(mk, false, BELT_STYLE.ink[mk]) + "\");background-size:24px 12px}"
      + ".chevs-v.bmk-v-" + mk + "{background-image:url(\"" + flowPatternUri(mk, true, BELT_STYLE.ink[mk]) + "\");background-size:12px 24px}"
      + ".chevs.bmk-l-" + mk + "{background-image:url(\"" + flowPatternUri(mk, "l", BELT_STYLE.ink[mk]) + "\");background-size:24px 12px}"
      + ".chevs-v.bmk-u-" + mk + "{background-image:url(\"" + flowPatternUri(mk, "u", BELT_STYLE.ink[mk]) + "\");background-size:12px 24px}";
  }
  for (mk = 1; mk <= 2; mk++) {
    css += ".pbg-" + mk + ".pbg-" + mk + ".pbg-" + mk + "{background:" + PIPE_STYLE.bg[mk] + "}"
      + ".chevs.pmk-h-" + mk + ".pmk-h-" + mk + ".pmk-h-" + mk + "{background-image:url(\"" + flowPatternUri(mk, false, PIPE_STYLE.ink[mk]) + "\");background-size:24px 12px}"
      + ".chevs-v.pmk-v-" + mk + ".pmk-v-" + mk + ".pmk-v-" + mk + "{background-image:url(\"" + flowPatternUri(mk, true, PIPE_STYLE.ink[mk]) + "\");background-size:12px 24px}"
      /* the item buses merge leftward into the gutter and can
         run upward (a byproduct returning upstream), pipes
         included, so the pipe family gets the same leftward /
         upward tiles the belts already had */
      + ".chevs.pmk-l-" + mk + ".pmk-l-" + mk + ".pmk-l-" + mk + "{background-image:url(\"" + flowPatternUri(mk, "l", PIPE_STYLE.ink[mk]) + "\");background-size:24px 12px}"
      + ".chevs-v.pmk-u-" + mk + ".pmk-u-" + mk + ".pmk-u-" + mk + "{background-image:url(\"" + flowPatternUri(mk, "u", PIPE_STYLE.ink[mk]) + "\");background-size:12px 24px}";
  }
  var el = document.createElement("style");
  el.textContent = css;
  document.head.appendChild(el);
})();
/* class fragment that fills one bar with its Mk colour (belt
   or pipe family); "" for an unknown Mk, and whenever the
   scheme is off — the bar then keeps the stylesheet's default
   gray / blue */
function beltBgClass(mk, fluid) {
  if (!mk || !BELT_STYLE.enabled) return "";
  return fluid ? " pbg-" + mk : " bbg-" + mk;
}
