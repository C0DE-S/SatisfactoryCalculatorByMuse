render();
/* restore a layout generated before the page was closed / reloaded:
   regenerate it from its saved inputs, with the overrides pinned
   to the snapshot's saved alt map so the same layout comes back
   exactly (snapshots saved before alt maps were kept have none
   and simply re-run the deterministic search), then put the
   current inputs back for the calc tab */
try {
  if (layoutSnapshot && localStorage.getItem(LAYOUT_BIG_KEY)) {
    layoutSnapshot = null;
    localStorage.removeItem(LAYOUT_BIG_KEY);
    settingsSyncGuard = true;
    saveState();
    settingsSyncGuard = false;
    showToast("前回の配置は台数が多く、表示の途中でページが閉じたため、復元しませんでした。");
  }
} catch (e) { /* no storage */ }
if (layoutSnapshot) {
  /* the snapshot's conditions are swapped in only for the
     regeneration; they are not a user change, so the
     repository sync must not pick them up */
  settingsSyncGuard = true;
  var keep = { target: state.target, rate: state.rate, rateText: state.rateText, targets: JSON.parse(JSON.stringify(state.targets)), mode: state.mode, ocCap: state.ocCap, flowUnit: state.flowUnit, useUnresearchedAlt: state.useUnresearchedAlt, nodeMaximize: state.nodeMaximize, useUnacquiredAlt: state.useUnacquiredAlt };
  state.target = layoutSnapshot.target; state.rate = layoutSnapshot.rate; state.rateText = layoutSnapshot.rateText || null;
  state.targets = normTargets(layoutSnapshot.targets)
    || [{ id: state.target, rate: state.rate, rateText: state.rateText }];
  syncTargetMirror();
  state.mode = layoutSnapshot.mode || "target";
  state.ocCap = layoutSnapshot.ocCap || 1;
  state.flowUnit = FLOW_UNIT;
  state.useUnresearchedAlt = layoutSnapshot.useUnresearchedAlt === true;
  state.nodeMaximize = layoutSnapshot.nodeMaximize === true;
  var keepMix = state.recipeMix;
  if (typeof layoutSnapshot.recipeMix === "boolean") state.recipeMix = layoutSnapshot.recipeMix;
  state.useUnacquiredAlt = !!layoutSnapshot.useUnacquiredAlt;
  /* power-generation fields in old snapshots are ignored */
  if (layoutSnapshot.altMap) {
    var pin = ovrFromAltMap(layoutSnapshot.altMap);
    layoutOvrPin = pin;
  }
  /* the belt / pipe caps come back with the layout too: the
     snapshot's generation tier / toggle, pinned for the
     regeneration (snapshots from before the condition was
     recorded restore uncapped, as they were generated) */
  layoutTransportPin = transportCondFrom(layoutSnapshot);
  /* the extraction step comes back with the node counts the
     layout was generated with (snapshots from before they were
     recorded read as automatic); the calc tab's own edited
     counts are left as they are */
  layoutNodePin = layoutSnapshot.nodeSpec ? normNodeSpec(layoutSnapshot.nodeSpec) : {};
  layoutNodeEditedPin = layoutSnapshot.nodeSpecEdited ? normNodeSpec(layoutSnapshot.nodeSpecEdited) : {};
  layoutClockPin = clockPinForMarker(layoutSnapshot.clockGrid);
  layoutCapPin = [1, 1.5, 2, 2.5].indexOf(layoutSnapshot.clockCap) !== -1
    ? layoutSnapshot.clockCap : null;
  layoutLegacyTargetPin = layoutSnapshot.targetCap !== true;
  layoutLegacyWastePin = layoutSnapshot.byproducts !== true;
  pinAllocation(layoutSnapshot);
  /* a snapshot that cannot be regenerated must not stop the
     whole page on every load */
  try { generateLayout(); }
  catch (e) { layoutSnapshot = null; showToast("前回の配置を復元できませんでした。計算タブから生成し直してください。"); }
  layoutLegacyTargetPin = false;
  layoutLegacyWastePin = false;
  clearAllocationPin();
  layoutOvrPin = null;
  layoutTransportPin = null;
  layoutNodePin = null;
  layoutNodeEditedPin = null;
  layoutClockPin = null;
  layoutCapPin = null;
  state.target = keep.target; state.rate = keep.rate; state.rateText = keep.rateText; state.targets = keep.targets; state.mode = keep.mode; state.ocCap = keep.ocCap; state.flowUnit = keep.flowUnit; state.useUnresearchedAlt = keep.useUnresearchedAlt;
  state.nodeMaximize = keep.nodeMaximize;
  state.recipeMix = keepMix;
  state.useUnacquiredAlt = keep.useUnacquiredAlt;
  render();
  settingsSyncGuard = false;
  if (savedTab === "layout" || savedTab === "alt" || savedTab === "depot" || savedTab === "tools") switchTab(savedTab);
} else if (savedTab === "alt" || savedTab === "depot" || savedTab === "tools") {
  switchTab(savedTab);
}
/* GitHub sync runs last and only when configured: newer
   remote alts.json / settings.json are folded in over the
   restored local state */
ghStartupSync();
renderStoreNotice();
window.addEventListener("storage", function (e) {
  if (e.key === SAVE_KEY && e.newValue) adoptStoredSave();
  if (e.key === LOCAL_TREES_KEY) { localTrees = rereadNamed(LOCAL_TREES_KEY, localTrees); renderDepotList(); }
  if (e.key === LOCAL_FLOORPLANS_KEY) { localFloorPlans = rereadNamed(LOCAL_FLOORPLANS_KEY, localFloorPlans); renderFpSaveList(); }
});
/* a page the browser had suspended got no storage events */
document.addEventListener("visibilitychange", function () {
  if (document.visibilityState === "visible") adoptStoredSave();
});
window.addEventListener("pageshow", function (e) { if (e.persisted) adoptStoredSave(); });
