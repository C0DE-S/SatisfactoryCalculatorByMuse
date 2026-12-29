/* ================= GitHub save =================
   Optional backup to a private data repository through the
   GitHub Contents API. The connection info (owner/repo plus a
   fine-grained token scoped to that repository's Contents)
   lives in its own localStorage key; the token itself can be
   kept in sessionStorage instead, so that it is gone once the
   page is closed. While it is not configured, no request is
   ever made and the app behaves exactly as before; a failure
   never blocks the local behaviour. Four kinds of data go
   out:
   - alts.json: the acquired-alternate list, auto-saved —
     debounced 3 seconds after the last change and flushed
     when the page is hidden or closed.
   - research.json: the finished MAM research, the same way.
     It is a file of its own because versions from before it
     existed rewrite alts.json with the alternates alone.
   - settings.json: the calculation conditions (target, rate,
     mode, clock cap, tier, node counts), auto-saved the same
     way whenever they change. The three 「含める」 switches
     stay in the browser save only and the search depth is
     never saved, so neither is in this file (older alts.json
     files carried the use-unacquired switch; it is ignored
     on read and no longer written).
   - trees/<name>.json: one named layout snapshot per file.
   Nothing is lost when several devices are used:
   - the two lists are merged item by item (three-way,
     against the list this device last saw on GitHub), both
     on load and when a save meets a newer remote file;
   - the conditions are one unit, so the newer change wins;
     on the first connection, where there is no shared
     history to judge by, the person chooses;
   - whether a local change is still waiting is stored, so a
     change made offline goes up on a later load;
   - a remote file that cannot be read is never overwritten.
   GitHub rejects parallel writes to one branch, so every
   write goes through one queue. */
var GH_KEY = "satisfactory-calculator-github-v1";
var GH_SESSION_KEY = "satisfactory-calculator-github-token-session";
var ghConfig = { repo: "", token: "", keepToken: true };
/* bumped when the connection changes, so that an answer from
   the previous repository is dropped */
var ghEpoch = 0;
/* a list synced item by item: <name>.json holds its ids under
   `field`; known() is what this version can have in it.
   base: the list last seen on GitHub (null = never); rev counts
   local changes, so one made during a save is not taken as sent */
function ghSyncedList(name, field, what, known, get, set, redraw) {
  return { name: name, field: field, what: what, known: known, get: get, set: set, redraw: redraw,
    sha: null, updatedAt: "", base: null, dirty: false, rev: 0, timer: null };
}
var ghAlts = ghSyncedList("alts", "alt", "獲得リスト", function () { return ALT_IDS; },
  function () { return altAcquired; }, function (v) { altAcquired = v; }, function () { renderAlt(); });
var ghResearch = ghSyncedList("research", "research", "MAM研究", function () { return MAM_IDS; },
  function () { return researchDone; }, function (v) { researchDone = v; }, function () { renderMam(); });
var ghLists = [ghAlts, ghResearch];
function ghReadListState(l, s) {
  if (typeof s[l.name + "Sha"] === "string") l.sha = s[l.name + "Sha"];
  if (typeof s[l.name + "UpdatedAt"] === "string") l.updatedAt = s[l.name + "UpdatedAt"];
  if (Array.isArray(s[l.name + "Base"])) l.base = s[l.name + "Base"].filter(function (id) { return typeof id === "string"; });
  l.dirty = s[l.name + "Dirty"] === true;
}
var ghSettingsSha = null;
var ghSettingsUpdatedAt = "";
var ghSettingsDirty = null; /* null: saved before the flag existed */
var ghSettingsOtherDirty = false; /* another tab's conditions are waiting */
var ghSettingsHold = false; /* waiting for the person's choice */
var ghTreeSha = {};
function ghReadSaved() {
  try {
    var ghSaved = JSON.parse(localStorage.getItem(GH_KEY) || "null");
    if (!ghSaved || typeof ghSaved !== "object") return;
    if (typeof ghSaved.repo === "string") ghConfig.repo = ghSaved.repo;
    if (typeof ghSaved.token === "string") ghConfig.token = ghSaved.token;
    ghConfig.keepToken = ghSaved.keepToken !== false;
    if (!ghConfig.keepToken) ghConfig.token = sessionStorage.getItem(GH_SESSION_KEY) || "";
    ghLists.forEach(function (l) { ghReadListState(l, ghSaved); });
    if (typeof ghSaved.settingsSha === "string") ghSettingsSha = ghSaved.settingsSha;
    if (typeof ghSaved.settingsUpdatedAt === "string") ghSettingsUpdatedAt = ghSaved.settingsUpdatedAt;
    if (typeof ghSaved.settingsDirty === "boolean") ghSettingsDirty = ghSaved.settingsDirty;
  } catch (e) { /* storage unavailable: GitHub save stays off */ }
}
ghReadSaved();
function ghPersist() {
  if (!ghConfig) return; /* saveState can run before this section */
  try {
    var data = {
      repo: ghConfig.repo, token: ghConfig.keepToken ? ghConfig.token : "",
      keepToken: ghConfig.keepToken,
      settingsSha: ghSettingsSha, settingsUpdatedAt: ghSettingsUpdatedAt,
      settingsDirty: ghSettingsOtherDirty || (ghSettingsDirty === null ? undefined : ghSettingsDirty)
    };
    ghLists.forEach(function (l) {
      data[l.name + "Sha"] = l.sha;
      data[l.name + "UpdatedAt"] = l.updatedAt;
      data[l.name + "Base"] = l.base || undefined;
      data[l.name + "Dirty"] = l.dirty;
    });
    localStorage.setItem(GH_KEY, JSON.stringify(data));
  } catch (e) { /* ignore */ }
  try {
    if (!ghConfig.keepToken && ghConfig.token) sessionStorage.setItem(GH_SESSION_KEY, ghConfig.token);
    else sessionStorage.removeItem(GH_SESSION_KEY);
  } catch (e) { /* ignore */ }
}
/* forget what was known about the previous repository */
function ghResetSyncState() {
  ghEpoch++;
  ghLists.forEach(function (l) { l.sha = null; l.base = null; l.dirty = false; });
  ghSettingsSha = null; ghSettingsDirty = false; ghSettingsOtherDirty = false; ghSettingsHold = false;
  ghTreeSha = {}; ghTreeOps = []; ghTreeIndex = null;
  ghFloorSha = {}; ghFloorIndex = null;
}
function ghConfigured() {
  return !!ghConfig && /^[^\/\s]+\/[^\/\s]+$/.test(ghConfig.repo) && !!ghConfig.token;
}
function ghStatus(msg) {
  var el = document.getElementById("gh-status");
  if (el) el.textContent = msg;
}
function ghErrorText(err) {
  var s = err && err.status;
  if (err && err.code === "badremote") return "GitHub上のファイルを読み取れません。上書きを避けるため、同期を止めています";
  if (s === 401) return "トークンが無効か、期限が切れています";
  if (s === 403 || s === 429) return "トークンの権限が足りないか、GitHubの利用回数の上限に達しています";
  if (s === 404) return "リポジトリが見つからないか、トークンに権限がありません";
  if (s === 409 || s === 422) return "ほかの端末の保存と重なりました";
  if (s) return "GitHubがエラーを返しました（" + s + "）";
  return "GitHubに接続できません";
}
/* a sync that stops working must not go unnoticed: the note
   also shows above the saved trees, outside the folded panel */
var ghSyncAlert = ""; /* what failed */
function ghSyncFailed(what, err) {
  var msg = what + "を同期できませんでした。" + ghErrorText(err) + "。変更はこの端末に保存されています。";
  ghStatus(msg);
  depotStatus(msg);
  if (!ghSyncAlert && currentTab !== "depot") showToast(what + "をGitHubに同期できませんでした。くわしくは倉庫タブを見てください。");
  ghSyncAlert = what;
}
function ghSyncOk(what) {
  ghStatus(what + "をGitHubに保存しました（" + new Date().toLocaleTimeString("ja-JP") + "）");
  /* another file getting through does not end this one's alert */
  if (ghSyncAlert === what) { ghSyncAlert = ""; depotStatus(""); }
}
function ghRepoUrl(repo) {
  return "https://api.github.com/repos/" + repo.split("/").map(function (s) { return encodeURIComponent(s); }).join("/");
}
function ghUrl(path) {
  return ghRepoUrl(ghConfig.repo) + "/contents/" + path.split("/").map(function (s) { return encodeURIComponent(s); }).join("/");
}
function ghHeaders(extra, token) {
  var h = { "Authorization": "Bearer " + (token || ghConfig.token), "Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
  if (extra) for (var k in extra) h[k] = extra[k];
  return h;
}
function ghB64Encode(str) { return btoa(unescape(encodeURIComponent(str))); }
function ghB64Decode(b64) { return decodeURIComponent(escape(atob(String(b64).replace(/\s/g, "")))); }
/* one hanging request must not hold up the queue for good */
function ghFetch(url, opts) {
  var ctl = typeof AbortController === "undefined" ? null : new AbortController();
  var timer = ctl && setTimeout(function () { ctl.abort(); }, 30000);
  if (ctl) opts.signal = ctl.signal;
  return fetch(url, opts).then(function (res) {
    if (res.status === 404 && !opts.method) return null;
    if (!res.ok) { var err = new Error("gh"); err.status = res.status; throw err; }
    return res.json();
  }).then(function (v) { clearTimeout(timer); return v; },
    function (e) { clearTimeout(timer); throw e; });
}
function ghGet(path) {
  /* no-store: the Contents API sends Cache-Control max-age=60,
     so a cached GET would show the pre-rename/delete list (and
     stale SHAs) for up to a minute after a write. */
  return ghFetch(ghUrl(path), { headers: ghHeaders(), cache: "no-store" });
}
function ghPutNow(path, obj, sha, keepalive) {
  var body = { message: "satisfactory-calculator: update " + path, content: ghB64Encode(JSON.stringify(obj, null, 2)) };
  if (sha) body.sha = sha;
  return ghFetch(ghUrl(path), {
    method: "PUT", headers: ghHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(body), keepalive: !!keepalive
  });
}
var ghQueue = Promise.resolve();
/* run a job after every earlier write has finished; a job left
   over from a previous connection is dropped */
function ghEnqueue(job) {
  var epoch = ghEpoch;
  var run = ghQueue.then(function () {
    if (epoch !== ghEpoch) throw new Error("gh: connection changed");
    return job();
  });
  ghQueue = run.catch(function () { /* reported by the caller */ });
  return run;
}
function ghPut(path, obj, sha) {
  return ghEnqueue(function () { return ghPutNow(path, obj, sha, false); });
}
function ghDelete(path, sha) {
  return ghEnqueue(function () {
    return ghFetch(ghUrl(path), {
      method: "DELETE", headers: ghHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ message: "satisfactory-calculator: delete " + path, sha: sha })
    });
  });
}
/* save a named file the person was asked about. sha is the
   version they agreed to replace (null: a new name). If the
   file has changed since, it is not overwritten: the error
   carries code "changed" and the current sha to ask again. */
function ghPutNamed(path, payload, sha) {
  return ghPut(path, payload, sha).catch(function (err) {
    if (!err || (err.status !== 409 && err.status !== 422)) throw err;
    return ghGet(path).then(function (cur) {
      var curSha = cur ? cur.sha : null;
      if (cur && curSha !== (sha || null)) {
        var e = new Error("gh"); e.code = "changed"; e.sha = curSha; throw e;
      }
      /* only the branch had moved, or the file is gone */
      return ghPut(path, payload, curSha);
    });
  });
}
function ghReadJson(cur) {
  var v = null;
  try { v = JSON.parse(ghB64Decode(cur.content || "")); } catch (e) { v = null; }
  if (!v || typeof v !== "object" || Array.isArray(v)) {
    var err = new Error("gh"); err.code = "badremote"; throw err;
  }
  return v;
}
function ghConflict(err) { return !!err && (err.status === 409 || err.status === 422); }

/* ---- acquired-list and research auto-sync ---- */
function markAltChanged() { ghMarkList(ghAlts); }
function markResearchChanged() { ghMarkList(ghResearch); }
function ghMarkList(l) {
  l.updatedAt = new Date().toISOString();
  l.dirty = true;
  l.rev++;
  ghPersist();
  ghScheduleListSync(l);
}
function ghScheduleListSync(l) {
  if (!ghConfigured()) return;
  if (l.timer) clearTimeout(l.timer);
  l.timer = setTimeout(function () { l.timer = null; ghEnqueueListSync(l, false); }, 3000);
}
function ghEnqueueListSync(l, keepalive) {
  if (!ghConfigured() || !l.dirty) return;
  var epoch = ghEpoch;
  ghEnqueue(function () { return ghSyncList(l, keepalive, 0); }).catch(function (err) {
    if (epoch === ghEpoch) ghSyncFailed(l.what, err);
  });
}
/* what this device would write. An id this version does not
   know (saved by a newer version) is carried along untouched */
function ghListIds(l) {
  var have = l.get(), known = l.known();
  return Object.keys(have).filter(function (id) { return have[id]; })
    .concat((l.base || []).filter(function (id) { return !known[id]; })).sort();
}
/* fold the remote list in: what was added or removed here since
   the last sync is applied on top of it. With no earlier sync
   there is nothing to tell a removal from "never had it", so
   both lists are kept. */
function ghMergeList(l, cur) {
  if (!cur) { l.sha = null; l.dirty = true; ghPersist(); return; }
  var remote = ghReadJson(cur)[l.field], known = l.known();
  if (!Array.isArray(remote)) { var err = new Error("gh"); err.code = "badremote"; throw err; }
  remote = remote.filter(function (id) { return typeof id === "string"; });
  var before = ghListIds(l);
  /* saved before the base was kept: an unmoved file is the base */
  var base = l.base || (cur.sha === l.sha ? remote : null);
  var pending = l.dirty || !l.base;
  var has = function (list, id) { return list.indexOf(id) !== -1; };
  var next = {};
  remote.forEach(function (id) {
    if (!pending || !base || !has(base, id) || has(before, id) || !known[id]) next[id] = true;
  });
  if (pending) before.forEach(function (id) {
    if (known[id] && (!base || !has(base, id))) next[id] = true;
  });
  var merged = {};
  Object.keys(next).forEach(function (id) { if (known[id]) merged[id] = true; });
  l.set(merged);
  l.sha = cur.sha;
  l.base = remote;
  var after = ghListIds(l);
  l.dirty = after.join("\n") !== remote.slice().sort().join("\n");
  ghPersist();
  if (Object.keys(merged).sort().join("\n") === before.filter(function (id) { return known[id]; }).join("\n")) return;
  /* a remote pull is not a user edit: re-baseline the undo
     history. Earlier steps hold the list from before the merge,
     and undoing to one would delete the other device's items */
  settingsSyncGuard = true;
  try { saveState(); } finally { settingsSyncGuard = false; }
  historyUndoStack = [];
  l.redraw();
  render();
  ghStatus("GitHubの" + l.what + "を取り込みました。");
}
function ghSyncList(l, keepalive, attempt) {
  if (!l.dirty) return Promise.resolve();
  if (!l.updatedAt) l.updatedAt = new Date().toISOString();
  var epoch = ghEpoch, rev = l.rev, list = ghListIds(l);
  var file = { version: 1, updatedAt: l.updatedAt };
  file[l.field] = list;
  return ghPutNow(l.name + ".json", file, l.sha, keepalive).then(function (res) {
    if (epoch !== ghEpoch) return;
    l.sha = res.content.sha;
    l.base = list;
    l.dirty = rev !== l.rev;
    ghPersist();
    ghSyncOk(l.what);
  }, function (err) {
    if (epoch !== ghEpoch) return;
    if (!ghConflict(err) || attempt >= 3) throw err;
    return ghGet(l.name + ".json").then(function (cur) {
      if (epoch !== ghEpoch) return;
      ghMergeList(l, cur);
      return ghSyncList(l, keepalive, attempt + 1);
    });
  });
}

/* ---- conditions auto-sync (settings.json) ----
   The synced conditions are the calculation inputs only:
   target, rate, mode, clock cap, tier and the edited node
   counts. The three 「含める」 switches stay in the browser
   save and the search depth is never saved, so neither can
   trigger an upload: saveState() calls
   noteSettingsMaybeChanged() after every change, and only a
   payload that actually differs from the last known one
   marks the file dirty. The browser save is written first
   either way, so an unconfigured, offline or failing
   connection simply leaves the device copy in charge and the
   stored dirty flag set for the next change, reconnection or
   load. */
var ghSettingsTimer = null;
function settingsPayload() {
  /* node counts in sorted key order, so the change check
     below compares content, not insertion order */
  var spec = normNodeSpec(nodeSpec), sorted = {};
  Object.keys(spec).sort().forEach(function (id) { sorted[id] = spec[id]; });
  return {
    target: state.target, rate: state.rate, rateText: state.rateText || undefined,
    targets: targetsPayload(), mode: state.mode,
    ocCap: state.ocCap, flowUnit: state.flowUnit, tier: state.tier,
    nodeMaximize: state.nodeMaximize, recipeMix: state.recipeMix, nodeSpec: sorted
  };
}
function settingsKey() { return JSON.stringify(settingsPayload()); }
/* the payload as last loaded / applied / changed on this
   device; seeded from the restored local state, so the
   first renders after load upload nothing */
var ghSettingsBaseline = settingsKey();
function noteSettingsMaybeChanged() {
  if (settingsSyncGuard) return;
  var key = settingsKey();
  if (ghSettingsBaseline === undefined) { ghSettingsBaseline = key; return; }
  if (key === ghSettingsBaseline) return;
  ghSettingsBaseline = key;
  ghSettingsUpdatedAt = new Date().toISOString();
  ghSettingsDirty = true;
  ghPersist();
  ghScheduleSettingsSync();
}
function ghScheduleSettingsSync() {
  if (!ghConfigured()) return;
  if (ghSettingsTimer) clearTimeout(ghSettingsTimer);
  ghSettingsTimer = setTimeout(function () { ghSettingsTimer = null; ghEnqueueSettingsSync(false); }, 3000);
}
function ghEnqueueSettingsSync(keepalive) {
  if (!ghConfigured() || !ghSettingsDirty || ghSettingsHold) return;
  var epoch = ghEpoch;
  ghEnqueue(function () { return ghSyncSettings(keepalive, 0); }).catch(function (err) {
    if (epoch === ghEpoch) ghSyncFailed("条件設定", err);
  });
}
/* compare with the remote file and decide which side stands */
function ghFoldSettings(cur) {
  if (!cur) {
    ghSettingsSha = null;
    if (!ghSettingsUpdatedAt) ghSettingsUpdatedAt = new Date().toISOString();
    ghSettingsDirty = true;
    ghPersist();
    return;
  }
  var remote = ghReadJson(cur);
  var remoteAt = typeof remote.updatedAt === "string" ? remote.updatedAt : "";
  var content = Object.assign({}, remote);
  delete content.version; delete content.updatedAt;
  if (JSON.stringify(content) === settingsKey()) {
    ghSettingsSha = cur.sha;
    ghSettingsUpdatedAt = remoteAt || ghSettingsUpdatedAt;
    ghSettingsDirty = false;
    ghPersist();
    return;
  }
  var dirty = ghSettingsDirty === null ? ghSettingsUpdatedAt > remoteAt : ghSettingsDirty;
  if (!ghSettingsSha && ghSettingsUpdatedAt) {
    ghSettingsHold = true;
    ghAskSettings(remote, cur.sha, remoteAt);
    return;
  }
  if (dirty && (cur.sha === ghSettingsSha || ghSettingsUpdatedAt > remoteAt)) {
    ghSettingsSha = cur.sha;
    ghSettingsDirty = true;
    ghPersist();
    return;
  }
  if (cur.sha === ghSettingsSha) { ghSettingsDirty = false; return; }
  ghTakeSettings(remote, cur.sha, remoteAt);
}
function ghTakeSettings(remote, sha, remoteAt) {
  ghSettingsSha = sha;
  ghSettingsUpdatedAt = remoteAt || ghSettingsUpdatedAt;
  ghSettingsDirty = false;
  ghPersist();
  applyRemoteSettings(remote);
  ghStatus("GitHubの条件設定を取り込みました。");
}
/* first connection with different conditions on each side */
function ghAskSettings(remote, sha, remoteAt) {
  var epoch = ghEpoch;
  var modal = document.getElementById("confirm-modal");
  if (modal && !modal.hidden) {
    setTimeout(function () { if (epoch === ghEpoch) ghAskSettings(remote, sha, remoteAt); }, 1000);
    return;
  }
  var line = function (label, c, at) {
    var list = normTargets(c.targets) || [{ id: c.target }];
    var item = ITEMS[list[0].id];
    var d = new Date(at);
    return "<br>" + label + "：" + (item ? esc(item.ja) : "不明な品目")
      + (list.length > 1 ? " 他" + (list.length - 1) + "件" : "")
      + (typeof c.tier === "number" ? " ・ ティア" + c.tier : "")
      + (isNaN(d.getTime()) ? "" : "（" + esc(d.toLocaleString("ja-JP")) + "）");
  };
  showConfirm({
    title: "どちらの条件設定を使いますか",
    bodyHtml: "GitHubとこの端末で条件設定が異なります。選ばなかった方は置き換わります。"
      + line("GitHub", remote, remoteAt) + line("この端末", settingsPayload(), ghSettingsUpdatedAt),
    yesLabel: "GitHubを使う", noLabel: "この端末を使う", cancelLabel: "あとで決める",
    onYes: function () {
      if (epoch !== ghEpoch) return;
      ghSettingsHold = false;
      ghTakeSettings(remote, sha, remoteAt);
    },
    onNo: function () {
      if (epoch !== ghEpoch) return;
      ghSettingsHold = false;
      ghSettingsSha = sha;
      ghSettingsUpdatedAt = new Date().toISOString();
      ghSettingsDirty = true;
      ghPersist();
      ghEnqueueSettingsSync(false);
    },
    onCancel: function () {
      if (epoch === ghEpoch) ghStatus("条件設定の同期は保留中です。次に開いたときに確認します。");
    }
  });
}
function ghSyncSettings(keepalive, attempt) {
  if (!ghSettingsDirty || ghSettingsHold) return Promise.resolve();
  if (!ghSettingsUpdatedAt) ghSettingsUpdatedAt = new Date().toISOString();
  var epoch = ghEpoch, key = settingsKey();
  var payload = settingsPayload();
  payload.version = 1;
  payload.updatedAt = ghSettingsUpdatedAt;
  return ghPutNow("settings.json", payload, ghSettingsSha, keepalive).then(function (res) {
    if (epoch !== ghEpoch) return;
    ghSettingsSha = res.content.sha;
    ghSettingsOtherDirty = false;
    ghSettingsDirty = key !== settingsKey();
    ghPersist();
    ghSyncOk("条件設定");
  }, function (err) {
    if (epoch !== ghEpoch) return;
    if (!ghConflict(err) || attempt >= 3) throw err;
    return ghGet("settings.json").then(function (cur) {
      if (epoch !== ghEpoch) return;
      ghFoldSettings(cur);
      return ghSyncSettings(keepalive, attempt + 1);
    });
  });
}
/* fold a remote settings.json into the current state, with
   the same per-field validation as the browser save; fields
   that are missing or invalid keep their local value. The
   「含める」 switches and the depth are not in the file and
   are left exactly as they are on this device. */
function applyRemoteSettings(remote) {
  settingsSyncGuard = true;
  try {
  if (isTargetId(remote.target)) state.target = remote.target;
  if (typeof remote.rate === "number" && isFinite(remote.rate) && remote.rate >= 0) {
    state.rate = clampRateValue(remote.rate, true);
    state.rateText = state.rate === remote.rate
      ? validRateText(remote.rateText, remote.rate) : null;
  }
  state.targets = normTargets(remote.targets, true)
    || [{ id: state.target, rate: state.rate, rateText: state.rateText }];
  syncTargetMirror();
  activeTargetIdx = 0;
  pendingAddTarget = false;
  if (remote.mode === "target" || remote.mode === "limit") state.mode = remote.mode;
  if ([1, 1.5, 2, 2.5].indexOf(remote.ocCap) !== -1) state.ocCap = remote.ocCap;
  if (typeof remote.tier === "number" && isFinite(remote.tier)) state.tier = Math.min(9, Math.max(1, Math.floor(remote.tier)));
  if (typeof remote.nodeMaximize === "boolean") state.nodeMaximize = remote.nodeMaximize;
  if (typeof remote.recipeMix === "boolean") state.recipeMix = remote.recipeMix;
  if (remote.nodeSpec && typeof remote.nodeSpec === "object") { nodeSpec = normNodeSpec(remote.nodeSpec); sampleNode = false; }
  renderTargetRows();
  syncPickerPressed();
  /* open the targets' tier groups, as a fresh load does */
  tierRecs.forEach(function (rec, i) {
    rec.open = TIERS[i].items.some(function (id) {
      return targetList().some(function (t) { return t.id === id; });
    });
    rec.head.setAttribute("aria-expanded", rec.open ? "true" : "false");
    rec.body.hidden = !rec.open;
  });
  ghSettingsBaseline = settingsKey();
  saveState();
  renderAlt();
  render();
  } finally { settingsSyncGuard = false; }
}
function ghFlushSync() {
  ghLists.forEach(function (l) {
    if (l.timer) { clearTimeout(l.timer); l.timer = null; }
    ghEnqueueListSync(l, true);
  });
  if (ghSettingsTimer) { clearTimeout(ghSettingsTimer); ghSettingsTimer = null; }
  ghEnqueueSettingsSync(true);
}
document.addEventListener("visibilitychange", function () {
  if (document.visibilityState === "hidden") ghFlushSync();
});
window.addEventListener("pagehide", ghFlushSync);
/* back online: read again if the load could not, and send
   whatever is still waiting */
window.addEventListener("online", function () {
  if (!ghConfigured()) return;
  if (!ghStartupDone) { ghStartupSync(); return; }
  ghLists.forEach(function (l) { ghEnqueueListSync(l, false); });
  ghEnqueueSettingsSync(false);
});
/* another tab synced or has something waiting: this tab writes
   the same record, so it must not put its older view back */
function ghAdoptSyncState(s) {
  adoptStoredSave();
  ghLists.forEach(function (l) {
    ghReadListState(l, s);
    if (l.base) l.dirty = ghListIds(l).join("\n") !== l.base.slice().sort().join("\n");
  });
  if (typeof s.settingsSha === "string") ghSettingsSha = s.settingsSha;
  ghSettingsOtherDirty = s.settingsDirty === true && !ghSettingsDirty;
  if (!ghSettingsDirty && typeof s.settingsUpdatedAt === "string") ghSettingsUpdatedAt = s.settingsUpdatedAt;
}
/* the connection was changed or removed in another tab: follow
   it, so that this tab does not write the old token back */
window.addEventListener("storage", function (e) {
  if (e.key !== GH_KEY) return;
  var s = null;
  try { s = JSON.parse(e.newValue || "null"); } catch (err) { s = null; }
  s = s || { repo: "", token: "" };
  var keep = s.keepToken !== false;
  if (s.repo === ghConfig.repo && keep === ghConfig.keepToken
      && (!keep || s.token === ghConfig.token)) { ghAdoptSyncState(s); return; }
  ghResetSyncState();
  ghConfig = { repo: "", token: "", keepToken: true };
  ghReadSaved();
  ghFillConfigForm();
  ghStatus("接続設定が別のタブで変更されました。");
  ghLoadTreeList();
  ghLoadFloorList();
});
/* on load, the files are read and folded in, then whatever
   this device still has to send goes up. It runs inside the
   write queue, so a save of this page cannot land between the
   read and the decision. */
var ghStartupDone = false;
function ghStartupSync() {
  if (!ghConfigured()) return;
  var epoch = ghEpoch;
  var failed = false;
  var step = function (what, path, fold, send) {
    return ghEnqueue(function () {
      return ghGet(path).then(function (cur) {
        if (epoch !== ghEpoch) return;
        fold(cur);
        return send(false, 0);
      });
    }).catch(function (err) {
      if (epoch !== ghEpoch) return;
      failed = true;
      ghSyncFailed(what, err);
    });
  };
  ghLists.forEach(function (l) {
    step(l.what, l.name + ".json", function (cur) { ghMergeList(l, cur); },
      function (keepalive, attempt) { return ghSyncList(l, keepalive, attempt); });
  });
  step("条件設定", "settings.json", ghFoldSettings, ghSyncSettings).then(function () {
    if (epoch === ghEpoch) ghStartupDone = !failed;
  });
  ghLoadTreeList();
  ghLoadFloorList();
}
