/* ================= UI ================= */
/* The current inputs and the generated layout are kept in the
   browser (localStorage), so reopening or reloading the page
   restores them instead of resetting to the defaults. The
   calculation conditions among them (target, rate, mode,
   clock cap, tier, node counts — not the three 「含める」
   switches, which stay on this device, and not the search
   depth, which is never saved) are also synced to the
   private data repository when GitHub is connected; see the
   GitHub save section. The browser copy remains the fallback
   whenever the repository is unreachable. */
var SAVE_KEY = "satisfactory-calculator-v1";
/* a save that cannot be read is moved aside under this suffix
   before anything can write over it; the notice at the top
   offers it as a file (see renderStoreNotice) */
var BROKEN_SUFFIX = "-broken";
function parseStored(raw) {
  var v = null;
  try { v = JSON.parse(raw || "null"); } catch (e) { v = null; }
  return v && typeof v === "object" && !Array.isArray(v) ? v : null;
}
function readStored(key) {
  var raw = null;
  try { raw = localStorage.getItem(key); } catch (e) { return null; }
  var v = parseStored(raw);
  if (!v && raw && raw !== "null") {
    try {
      localStorage.setItem(key + BROKEN_SUFFIX, raw);
      localStorage.removeItem(key);
    } catch (e) { /* no room for the copy: leave the original */ }
  }
  return v;
}
/* saves by name: no prototype, so that names such as
   "constructor" or "__proto__" are ordinary names */
function namedStore(v) { return Object.assign(Object.create(null), v); }
/* another tab may have saved or deleted since this one read the
   list: take the stored list again before changing it */
function rereadNamed(key, current) {
  try { return namedStore(parseStored(localStorage.getItem(key))); }
  catch (e) { return current; }
}
