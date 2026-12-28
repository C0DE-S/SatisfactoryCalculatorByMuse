function renderToolsAll() {
  toolsDirty = false;
  renderTools();
  if (balState.tool === "balancer") renderBalPlan(true);
  renderBalSettings();
  renderBalOutput();
  renderPowSettings();
  renderPowOutput();
  renderGen();
  renderFloor();
  renderFpSaveList();
}
/* the tools whose figures follow the calc tab's plan */
function renderToolOfPlan() {
  if (balState.tool === "balancer") renderBalPlan(true);
  if (balState.tool === "gen") renderGen();
  if (balState.tool === "floor") fpSyncStale();
  if (balState.tool === "power") { renderPowSettings(); renderPowOutput(); }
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
