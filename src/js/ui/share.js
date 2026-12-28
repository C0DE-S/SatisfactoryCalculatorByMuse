/* ---- share code: the conditions + generated layout, embedded
   in the code itself (gzip + base64url when available).
   No server: a short random token alone could not restore
   anything on another device, so the code carries the data.
   Payload is the depot tree payload (targets / priority /
   alt map / generation conditions / clock marker) plus the
   calc conditions, so loading it reproduces the same layout. */
function sharePayload() {
  var payload = { v: 1, cond: apiConditions() };
  if (layoutSnapshot) payload.tree = treePayload(defaultTreeName() || "共有");
  return payload;
}
function b64urlEncode(bytes) {
  var bin = "";
  bytes.forEach(function (b) { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function b64urlDecode(text) {
  var bin = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(bin, function (ch) { return ch.charCodeAt(0); });
}
async function shareCodeEncode(payload) {
  var json = JSON.stringify(payload);
  if (window.CompressionStream) {
    try {
      var stream = new Blob([json]).stream()
        .pipeThrough(new CompressionStream("gzip"));
      var buf = await new Response(stream).arrayBuffer();
      return "SAT1G." + b64urlEncode(new Uint8Array(buf));
    } catch (e) { /* fall through to the plain form */ }
  }
  return "SAT1." + apiEncode(payload);
}
/* the code inside whatever was pasted: a link, quotes or other
   text around it, line breaks a chat app put in */
function shareCodeFind(text) {
  var pick = function (v) { return (/SAT1G?\.[A-Za-z0-9_-]+/.exec(v) || [""])[0]; };
  var found = [pick(text), pick(text.replace(/\s+/g, ""))];
  return found[0] === found[1] ? found.slice(1) : found;
}
async function shareCodeDecode(code) {
  var text = (code || "").trim();
  if (text.indexOf("SAT1G.") === 0) {
    if (!window.DecompressionStream) throw new Error("gzip未対応");
    var stream = new Blob([b64urlDecode(text.slice(6))]).stream()
      .pipeThrough(new DecompressionStream("gzip"));
    return JSON.parse(await new Response(stream).text());
  }
  if (text.indexOf("SAT1.") === 0) return apiDecode(text.slice(5));
  throw new Error("形式不明");
}
async function shareCodeLoad(code) {
  return sharePayloadApply(await shareCodeDecode(code));
}
/* throws without having changed anything */
function sharePayloadCheck(payload) {
  if (!payload || payload.v !== 1 || !(payload.tree || payload.cond || payload.floor)) throw new Error("形式不明");
  if (payload.floor && !(typeof payload.floor === "object" && Array.isArray(payload.floor.floors))) throw new Error("配置形式不正");
  if (payload.tree && !validSnapshot(treeToSnapshot(payload.tree))) throw new Error("ツリー形式不正");
  return payload;
}
function sharePayloadApply(payload) {
  sharePayloadCheck(payload);
  if (payload.floor) {
    balState.tool = "floor";
    applyFpPlan(payload, savedText(payload.name, ""));
    switchTab("tools");
    renderTools();
    return "floor";
  }
  if (payload.tree) {
    var snap = treeToSnapshot(payload.tree);
    if (payload.cond) apiApplyConditions(payload.cond);
    applyTreeSnapshot(snap);
    return "layout";
  }
  if (payload.cond && apiApplyConditions(payload.cond)) {
    switchTab("calc");
    return "conditions";
  }
  throw new Error("形式不明");
}
window.SatCalc.shareCode = function () { return shareCodeEncode(sharePayload()); };
window.SatCalc.loadCode = shareCodeLoad;
/* a link opens it at once; a page opened as a file has no
   address to send, so there it is the bare code */
async function shareUrl(payload) {
  var code = await shareCodeEncode(payload);
  return /^http/.test(location.protocol) ? location.origin + location.pathname + "#s=" + code : code;
}
window.SatCalc.shareCodeUrl = function () { return shareUrl(sharePayload()); };
/* to the phone's own share sheet, or the clipboard. say() gets
   the outcome, and show() the link when neither worked */
async function shareOut(payload, say, show) {
  var url;
  try { url = await shareUrl(payload); } catch (e) { say("共有リンクを作れませんでした。"); return; }
  if (navigator.share && matchMedia("(pointer: coarse)").matches && /^http/.test(url)) {
    try { await navigator.share({ url: url }); say("共有リンクを渡しました。"); return; }
    catch (e) { if (e && e.name === "AbortError") { say(""); return; } }
  }
  try { await navigator.clipboard.writeText(url); say("共有リンクをコピーしました。送った相手が開くと、同じ内容が出ます。"); }
  catch (e) { say("自動ではコピーできませんでした。欄のリンクを選択してコピーしてください。"); show(url); }
}
(function initShareCode() {
  var input = document.getElementById("share-code-input");
  var status = document.getElementById("share-code-status");
  var copyBtn = document.getElementById("share-code-copy");
  var loadBtn = document.getElementById("share-code-load");
  function say(msg) { if (status) status.textContent = msg; }
  /* read, then ask before replacing a layout: it is not in the
     undo history */
  async function openShared(text) {
    var payload = null, found = shareCodeFind(text);
    for (var i = 0; i < found.length && !payload; i++) {
      try { payload = sharePayloadCheck(await shareCodeDecode(found[i])); } catch (e) { payload = null; }
    }
    if (!payload) {
      var msg = found[found.length - 1]
        ? "このリンクは読み込めません。途中で切れていないか確認して、全体を貼り付けてください。"
        : "共有リンクが見つかりません。受け取ったリンクの全体を貼り付けてください。";
      say(msg);
      if (currentTab !== "depot") showToast(msg);
      return;
    }
    var apply = function () {
      try { sharePayloadApply(payload); }
      catch (e) { say("このリンクは読み込めません。"); return; }
      input.value = "";
      say("共有された内容を読み込みました。");
      showToast("共有された内容を読み込みました。");
    };
    var floor = !!payload.floor;
    if (floor ? !balState.floor.floors.some(function (fl) { return fl.items.length; }) : !layoutSnapshot) { apply(); return; }
    showConfirm({
      title: "共有された内容の読み込み",
      bodyHtml: floor
        ? "道具タブの配置レイアウトが、共有された内容に置き換わります。<br>残しておきたい場合は、先に配置レイアウトの「この配置を保存」で保存してください。"
        : "今の計算条件と配置図は、共有された内容に置き換わります。<br>残しておきたい場合は、先に配置タブで保存してください。",
      yesLabel: "読み込む",
      onYes: apply
    });
  }
  if (copyBtn) copyBtn.addEventListener("click", function () {
    shareOut(sharePayload(), say, function (url) { input.value = url; input.focus(); input.select(); });
  });
  if (loadBtn) loadBtn.addEventListener("click", async function () {
    var code = input ? input.value : "";
    if (!code.trim()) { say("受け取ったリンクを貼り付けてください。"); return; }
    openShared(code);
  });
  /* a pasted link opens by itself; the button is for text typed
     or left in the box */
  if (input) {
    input.addEventListener("paste", function () {
      setTimeout(function () { if (shareCodeFind(input.value).pop()) openShared(input.value); }, 0);
    });
    input.addEventListener("keydown", function (e) {
      if (e.key !== "Enter" || e.isComposing) return;
      e.preventDefault();
      loadBtn.click();
    });
  }
  /* a #s= link carries a share code */
  var m = /[#&]s=(SAT1G?\.[A-Za-z0-9_-]+)/.exec(location.hash || "");
  if (m) {
    openShared(m[1]);
    try {
      history.replaceState(null, "", location.pathname + location.search);
    } catch (e) { /* file:// may refuse */ }
  }
})();
/* a #c= link applies its conditions once, over the restored
   state; the hash is then cleared so a reload does not
   re-apply it over later edits */
(function applyHashConditions() {
  var m = /[#&]c=([A-Za-z0-9_-]+)/.exec(location.hash || "");
  if (!m) return;
  try {
    var c = apiDecode(m[1]);
    var open = function () {
      if (!apiApplyConditions(c)) return;
      switchTab("calc");
      if (c.gen) startGeneration();
    };
    /* a link must not delete the acquired list unasked */
    var gone = c && Array.isArray(c.alt)
      ? Object.keys(altAcquired).filter(function (id) { return c.alt.indexOf(id) === -1; }) : [];
    if (!gone.length) open();
    else showConfirm({
      title: "獲得リストを置き換えますか",
      bodyHtml: "このリンクには代替レシピの獲得リストが入っています。<br>置き換えると、登録済みの" + gone.length + "件が未獲得に戻ります。",
      yesLabel: "置き換える", noLabel: "今の獲得リストを残す", cancelLabel: "リンクの条件を使わない",
      onYes: open,
      onNo: function () { delete c.alt; open(); }
    });
  } catch (e) { /* a malformed link changes nothing */ }
  try {
    history.replaceState(null, "", location.pathname + location.search);
  } catch (e) { /* file:// may refuse; the link still applied */ }
})();
