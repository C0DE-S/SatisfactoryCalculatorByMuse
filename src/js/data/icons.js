var ICON_DATA = {
  /* @icons icons */
};
function iconImg(id, alt) {
  return '<img src="' + (ICON_DATA[id] || "data:,") + '" alt="' + esc(alt) + '" loading="lazy" />';
}
