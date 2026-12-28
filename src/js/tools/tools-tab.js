function renderToolsAll() {
  toolsDirty = false;
  renderTools();
  renderBalSettings();
  renderBalOutput();
  renderPowSettings();
  renderPowOutput();
  renderGen();
  renderFloor();
  renderFpSaveList();
}
/* the label stagger is estimated from the plate width, so a
   resize re-renders the diagram (debounced) — its geometry
   itself is pure coordinate arithmetic and never measured */
var balResizeTimer = null;
window.addEventListener("resize", function () {
  if (currentTab !== "tools") return;
  if (balResizeTimer) clearTimeout(balResizeTimer);
  balResizeTimer = setTimeout(renderBalOutput, 150);
});
