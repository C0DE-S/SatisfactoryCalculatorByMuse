"use strict";
// 表示中の配置図を調べ、図として成り立っていない所を文章の一覧で返す。
function findProblems(page) {
  return page.evaluate(() => {
    const plan = document.getElementById("bus-plan");
    const canvas = plan.parentElement;
    // 縮小表示のままでは丸めの誤差が出るため、等倍に戻して測る。
    const zoomed = canvas.style.transform;
    canvas.style.transform = "none";
    plan.classList.add("measuring");
    const base = plan.getBoundingClientRect();
    const boxes = (selector) => [...plan.querySelectorAll(selector)].map((el) => {
      const r = el.getBoundingClientRect();
      return {
        el, l: r.left - base.left, t: r.top - base.top, r: r.right - base.left, b: r.bottom - base.top,
        name: (el.querySelector(".st-name") || el).textContent.trim().slice(0, 30)
      };
    });
    const plates = boxes(":scope > .stage");
    const belts = boxes(".bus-overlay .bus-hbar, .bus-overlay .bus-vpart");
    const inner = boxes(".stage .mbox");
    const labels = boxes(".bus-head, .bus-line-lab, .bus-lab, .bus-overlay .exit-term");
    const bars = boxes(".stage .plug-bar").filter((b) => b.r > b.l);
    const thin = boxes(".bus-overlay *, .stage [class*=mani], .stage [class*=bar], .stage [class*=run], .stage [class*=term]")
      .filter((b) => b.r > b.l && b.b > b.t && Math.min(b.r - b.l, b.b - b.t) < 24);
    const width = base.width, height = base.height;
    canvas.style.transform = zoomed;
    plan.classList.remove("measuring");

    const problems = [];
    const at = (b) => "（" + Math.round(b.l) + ", " + Math.round(b.t) + "）";
    const overlap = (a, b) => Math.min(a.r, b.r) - Math.max(a.l, b.l) > 1 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > 1;
    const eachPair = (list, what) => list.forEach((a, i) => list.slice(i + 1).forEach((b) => {
      if (overlap(a, b)) problems.push(what + "が重なっている：" + a.name + at(a) + " と " + b.name + at(b));
    }));
    eachPair(plates, "プレート");
    eachPair(labels, "ラベル");
    eachPair(inner, "機械");
    labels.forEach((l) => plates.forEach((p) => {
      if (overlap(l, p)) problems.push("ラベルがプレートに重なっている：" + l.name + at(l) + " と " + p.name);
    }));
    [...plates, ...labels, ...belts].forEach((b) => {
      if (b.l < -1 || b.t < -1 || b.r > width + 1 || b.b > height + 1) problems.push("図の外にはみ出している：" + b.name + at(b));
    });
    // ベルトの両端は、プレート・別のベルト・終端タグのどれかに触れているはず。
    const targets = [...plates, ...belts, ...labels];
    belts.forEach((b) => {
      const across = b.el.classList.contains("bus-hbar");
      const x = (b.l + b.r) / 2, y = (b.t + b.b) / 2;
      (across ? [[b.l, y], [b.r, y]] : [[x, b.t], [x, b.b]]).forEach(([px, py]) => {
        const joined = targets.some((o) => o !== b && px > o.l - 5 && px < o.r + 5 && py > o.t - 5 && py < o.b + 5);
        if (!joined) problems.push("ベルトの端がどこにもつながっていない：（" + Math.round(px) + ", " + Math.round(py) + "）");
      });
    });
    // 機械につながる短い縦のベルトの反対の端は、横のベルトか分岐・合流に触れているはず。
    bars.forEach((b) => {
      const x = (b.l + b.r) / 2, y = b.el.classList.contains("out") ? b.b : b.t;
      const joined = thin.some((o) => o.el !== b.el && !o.el.contains(b.el) && !b.el.contains(o.el)
        && x > o.l - 5 && x < o.r + 5 && y > o.t - 6 && y < o.b + 6);
      if (!joined) problems.push("機械のベルトが途中で切れている" + at(b));
    });
    return problems;
  });
}
module.exports = { findProblems };
