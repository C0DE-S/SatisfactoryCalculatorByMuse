/* ================= floor plan: as a picture =================
   Every floor under the other in one PNG, to build from with
   the game open or to show to somebody. Drawn from the plan
   and not from the screen: whole, at one size, whatever part
   the view is zoomed to */
var FP_IMG = { bg: "#17191d", floor: "#101114", ink: "#f2f5f8", muted: "#9aa3ad", in: "#ff9a4a", out: "#7ed67e", fluid: "#5fb0e0",
  font: '"Hiragino Sans", "Noto Sans JP", "Yu Gothic UI", sans-serif' };
/* pixels to a metre: names stay readable, and the whole keeps
   within what a phone's browser can draw */
function fpImageScale(f, levels) {
  return Math.min(16, Math.sqrt(12e6 / (64 * f.cols * f.rows * levels)), 7000 / (8 * f.rows * levels));
}
function fpImageIcons(ids) {
  return Promise.all(ids.map(function (id) {
    return new Promise(function (done) {
      if (!ICON_DATA[id]) { done([id, null]); return; }
      var img = new Image();
      img.onload = function () { done([id, img]); };
      img.onerror = function () { done([id, null]); };
      img.src = ICON_DATA[id];
    });
  })).then(function (list) {
    var by = Object.create(null);
    list.forEach(function (e) { by[e[0]] = e[1]; });
    return by;
  });
}
function fpDrawFloor(g, f, items, s, icons) {
  var w = 8 * f.cols * s, h = 8 * f.rows * s, i;
  function font(px, bold) { g.font = (bold ? "700 " : "") + px + "px " + FP_IMG.font; }
  function cut(text, room) {
    if (g.measureText(text).width <= room) return text;
    while (text && g.measureText(text + "…").width > room) text = text.slice(0, -1);
    return text ? text + "…" : "";
  }
  g.fillStyle = FP_IMG.floor;
  g.fillRect(0, 0, w, h);
  for (i = 0; i <= Math.max(f.cols, f.rows); i++) {
    g.strokeStyle = i % 10 ? "rgba(154,163,173,.28)" : "rgba(242,245,248,.7)";
    g.lineWidth = i % 10 ? 1 : 2;
    g.beginPath();
    if (i <= f.cols) { g.moveTo(8 * i * s, 0); g.lineTo(8 * i * s, h); }
    if (i <= f.rows) { g.moveTo(0, 8 * i * s); g.lineTo(w, 8 * i * s); }
    g.stroke();
  }
  items.forEach(function (it) {
    var m = fpMach(it.t, it), mw = 8 * m.w * s, md = 8 * m.d * s, mark = Math.min(1.7 * s, mw * 0.28);
    g.save();
    g.translate(it.x * s, it.y * s);
    g.rotate(it.r * Math.PI / 4);
    g.fillStyle = "#23262c";
    g.fillRect(-mw / 2, -md / 2, mw, md);
    g.globalAlpha = 0.34;
    g.fillStyle = m.c;
    g.fillRect(-mw / 2, -md / 2, mw, md);
    g.globalAlpha = 1;
    g.lineWidth = 1.5;
    g.strokeStyle = m.c;
    g.strokeRect(-mw / 2 + 0.75, -md / 2 + 0.75, mw - 1.5, md - 1.5);
    fpPorts(m).forEach(function (p) {
      var x = p.edge === "left" ? -mw / 2 + mark / 2 : p.edge === "right" ? mw / 2 - mark / 2 : (p.at - 0.5) * mw;
      var y = p.edge === "back" ? -md / 2 + mark / 2 : p.edge === "front" ? md / 2 - mark / 2 : (p.at - 0.5) * md;
      /* the triangle points the way the goods flow */
      var turn = { back: 0, front: 2, left: 3, right: 1 }[p.edge] + (p.dir === "in" ? 0 : 2);
      g.save();
      g.translate(x, y);
      g.fillStyle = p.dir === "in" ? FP_IMG.in : p.dir === "out" ? FP_IMG.out : FP_IMG.fluid;
      g.beginPath();
      if (p.kind === "pipe") g.arc(0, 0, mark / 2, 0, 7); else g.rect(-mark / 2, -mark / 2, mark, mark);
      g.fill();
      g.fillStyle = FP_IMG.floor;
      g.rotate(turn * Math.PI / 2);
      g.beginPath();
      if (p.dir === "both") {
        [1, -1].forEach(function (up) {
          g.moveTo(0, up * mark * 0.36); g.lineTo(-mark * 0.22, up * mark * 0.05); g.lineTo(mark * 0.22, up * mark * 0.05);
        });
      } else { g.moveTo(0, mark * 0.3); g.lineTo(-mark * 0.28, -mark * 0.2); g.lineTo(mark * 0.28, -mark * 0.2); }
      g.fill();
      g.restore();
    });
    g.rotate(-it.r * Math.PI / 4); /* names stay upright */
    var turned = it.r % 4 === 2, room = (turned ? md : mw) - 6, tall = (turned ? mw : md) - 2 * mark - 4;
    var icon = it.p && icons[it.p], px = Math.max(9, Math.min(15, s)), size = Math.min(room, 2.2 * px, tall);
    font(px, true);
    g.fillStyle = FP_IMG.ink; g.textAlign = "center"; g.textBaseline = "middle";
    var named = g.measureText(m.ja).width <= room && tall >= px * 1.3;
    if (icon) {
      var both = named && tall >= size + px * 1.3;
      g.drawImage(icon, -size / 2, both ? -(size + px * 1.3) / 2 : -size / 2, size, size);
      if (both) g.fillText(m.ja, 0, size / 2 + 1);
    } else g.fillText(named ? m.ja : m.g || "", 0, 0);
    g.restore();
  });
  /* what each run makes, over it */
  var runs = fpRuns(items), cap = Math.max(10, Math.min(15, 1.35 * s));
  g.textAlign = "left"; g.textBaseline = "alphabetic";
  runs.forEach(function (run) {
    var end = runs.reduce(function (x, o) { return o.l > run.l && Math.abs(o.t - run.t) < 4 ? Math.min(x, o.l) : x; }, 8 * f.cols);
    var made = f.make.find(function (m) { return m.t === run.it.t && m.p === run.it.p; });
    var room = (end - run.l) * s - 6, y = Math.max(cap, run.t * s - 4);
    var count = (run.n > 1 ? " ×" + run.n : ""), clock = made && made.c ? " " + fmt(made.c * 100) + "%" : "";
    font(cap, true);
    g.fillStyle = FP_IMG.ink;
    if (g.measureText(ITEMS[run.it.p].ja + count + clock).width > room) clock = "";
    g.fillText(cut(ITEMS[run.it.p].ja, room - g.measureText(count).width) + count + clock, run.l * s + 2, y);
  });
}
async function fpImage(name) {
  var f = balState.floor, ids = Object.create(null), n = 0;
  var levels = f.floors.map(function (fl, i) { return { no: i + 1, items: fl.items }; })
    .filter(function (l) { return l.items.length; });
  levels.forEach(function (l) {
    l.items.forEach(function (it) { if (it.p) ids[it.p] = true; if (it.t !== "blocked") n++; });
  });
  var icons = await fpImageIcons(Object.keys(ids));
  var s = fpImageScale(f, levels.length), pad = 24, head = 60, gap = levels.length > 1 ? 40 : 0;
  var w = Math.max(8 * f.cols * s, 480), h = 8 * f.rows * s;
  var cv = document.createElement("canvas");
  cv.width = Math.round(w + 2 * pad);
  cv.height = Math.round(head + levels.length * (h + gap) + pad);
  var g = cv.getContext("2d");
  g.fillStyle = FP_IMG.bg;
  g.fillRect(0, 0, cv.width, cv.height);
  g.textBaseline = "alphabetic";
  g.fillStyle = FP_IMG.ink;
  g.font = "700 20px " + FP_IMG.font;
  g.fillText(name, pad, 30, w);
  g.fillStyle = FP_IMG.muted;
  g.font = "13px " + FP_IMG.font;
  g.fillText("土台 " + f.cols + "×" + f.rows + "（1マス8m） ・ 機械 " + n + "台 ・ 橙：入口　緑：出口", pad, 50, w);
  levels.forEach(function (l, i) {
    var top = head + i * (h + gap);
    if (gap) {
      g.fillStyle = FP_IMG.in;
      g.font = "700 18px " + FP_IMG.font;
      g.fillText(l.no + "F", pad, top + 28);
    }
    g.save();
    g.translate(pad, top + gap);
    fpDrawFloor(g, f, l.items, s, icons);
    g.restore();
  });
  return new Promise(function (done, fail) {
    cv.toBlob(function (b) { if (b) done(b); else fail(new Error("png")); }, "image/png");
  });
}
(function initFloorImage() {
  var btn = document.getElementById("fp-image");
  if (!btn) return;
  btn.addEventListener("click", async function () {
    if (!balState.floor.floors.some(function (fl) { return fl.items.length; })) {
      fpSaveStatus("機械を置くと画像にできます。");
      return;
    }
    var name = document.getElementById("fp-save-name").value.trim() || fpDefaultName(), blob;
    btn.disabled = true;
    try { blob = await fpImage(name); }
    catch (e) { fpSaveStatus("画像を作れませんでした。"); return; }
    finally { btn.disabled = false; }
    var file = name.replace(/[\\/:*?"<>|]/g, "_") + ".png";
    /* a phone's own sheet has 「画像を保存」 and the chat apps */
    var pic = typeof File === "function" && new File([blob], file, { type: "image/png" });
    if (pic && navigator.canShare && navigator.canShare({ files: [pic] }) && matchMedia("(pointer: coarse)").matches) {
      try { await navigator.share({ files: [pic] }); return; }
      catch (e) { if (e && e.name === "AbortError") return; }
    }
    downloadBlob(blob, file);
    fpSaveStatus("画像「" + file + "」を保存しました。");
  });
})();
