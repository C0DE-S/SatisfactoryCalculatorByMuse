/* ---------- shortage diagnosis ----------
   Why the current conditions cannot make the target, or
   what prerequisite the calculation is short of, classified
   per item so the panel names the actual reason instead of
   one lumped "cannot specify": a MAM research not yet done
   (the research, its tree and its unfinished prerequisites,
   read from the same progress state the progress tab
   edits), a node resource left unspecified, a specified
   supply that falls short (need / capacity / shortfall,
   from targetCheck), a supply that has no node
   specification at all (hand-gathered, external),
   and — for a plan that does compute — the prerequisites
   it uses beyond the current progress (an unresearched
   recipe included by the setting, an alternate above the
   tier / not yet acquired / behind unfinished research, a
   miner Mk above the tier), in the layout prerequisites'
   wording so the two panels never disagree. A standard
   recipe itself is not tier-gated in the calculation, so
   no tier line is invented for it. */
function mamPrereqNames(name) {
  var node = MAM_BY_NAME[name];
  if (!node) return [];
  var pre = String(node.prereq || "");
  if (pre.indexOf("なし") === 0) return [];
  var cleaned = pre.replace(/（[^）]*）/g, "");
  return cleaned.split("／").map(function (s) {
    s = s.trim();
    return MAM_BY_NAME[s] ? s
      : (MAM_BY_NAME[s + " Research"] ? s + " Research" : null);
  }).filter(Boolean);
}
/* one research line: the item, the research and its tree,
   then the unfinished prerequisites — a single chain is
   walked to its root, alternatives are named as a choice
   (any one of them) and only while none is done */
function researchShortageLine(itemId) {
  var name = BASE_RESEARCH[itemId];
  var node = MAM_BY_NAME[name];
  var line = ITEMS[itemId].ja + "：MAM研究『" + mamNodeJa(name) + "』"
    + (node ? "（" + mamTreeJa(node.tree) + "）" : "") + "が未完了です";
  var chain = [], seen = {}, cur = name, alt = null;
  while (true) {
    var pres = mamPrereqNames(cur);
    if (!pres.length) break;
    if (pres.some(function (p) { return researchNameDone(p); })) break;
    if (pres.length > 1) { alt = pres; break; }
    if (seen[pres[0]]) break;
    seen[pres[0]] = true;
    chain.push(pres[0]);
    cur = pres[0];
  }
  if (chain.length) {
    line += "。前提研究"
      + chain.map(function (p) { return "『" + mamNodeJa(p) + "』"; }).join("")
      + "も未完了です";
  }
  if (alt) {
    line += "。前提研究は"
      + alt.map(function (p) { return "『" + mamNodeJa(p) + "』"; }).join("")
      + "のいずれかが必要です";
  }
  return line + "。";
}
/* why one forbidden raw input cannot be used in node-limit
   mode, in the order the solver met them */
function forbiddenReasonLines(ids) {
  return (ids || []).map(function (id) {
    var it = ITEMS[id], kind = nodeKind(id);
    if (BASE_RESEARCH[id] && !researchNameDone(BASE_RESEARCH[id])
        && !state.useUnresearchedAlt) {
      return researchShortageLine(id);
    }
    if (it.manual) {
      return it.ja + "：手動供給のため、ノード限界モードでは使えません。";
    }
    if (it.external) {
      return it.ja + "：外部供給のため、ノード限界モードでは使えません。";
    }
    if (kind && !nodeSpec[id]) {
      return it.ja + "：ノードが未指定です。ノード指定で供給を指定してください。";
    }
    return it.ja + "：レシピが使えないため、外部供給として扱われます。";
  });
}
/* the unspecified node resources that hold a target at 0 or short */
function missingNodeIds(prio) {
  if (!prio) return [];
  var ids = {};
  prio.short.concat(prio.apportion ? prio.apportion.zero : [], [{ forbidden: prio.nonForbidden }])
    .forEach(function (x) { (x.forbidden || []).forEach(function (id) { ids[id] = true; }); });
  return Object.keys(ids).filter(function (id) { return nodeKind(id) && !nodeSpec[id]; });
}
/* one note per recipe loop in a result. A loop none of whose
   items comes from anywhere else stands still until someone
   puts the first items in by hand, so that is said */
function loopNotes(res) {
  var needs = {};
  res.rows.forEach(function (r) {
    var need = needs[r.itemId] = needs[r.itemId] || { in: {}, out: 1 };
    Object.keys(r.inputs).forEach(function (k) { need.in[k] = 1; });
  });
  /* canisters that only go round: filled with water, and handed
     back where the fuel is taken out */
  var canisters = res.rows.some(function (r) { return r.by && r.by.empty_canister; })
    && !res.rows.some(function (r) { return r.itemId === "empty_canister"; })
    ? [ITEMS.empty_canister.ja + "は、開封した充填機から戻して使い回します。最初の稼働時だけ" + ITEMS.empty_canister.ja + "を手で投入してください。"] : [];
  return recipeLoops(Object.keys(needs), function (id) { return needs[id] || null; }).map(function (loop) {
    var names = loop.map(function (id) { return ITEMS[id].ja; });
    var fed = res.raws.some(function (r) {
      return loop.indexOf(r.id) >= 0;
    }) || res.rows.some(function (r) {
      return (loop.indexOf(r.itemId) >= 0
          && !loop.some(function (id) { return id in r.inputs; }))
        || (r.by && loop.some(function (id) { return id in r.by; }));
    });
    return names.join("と") + "は、互いを材料にする循環レシピで作ります。"
      + (fed ? "" : "循環の外からの供給がないため、最初の稼働時だけ" + names.join("か") + "を手で投入してください。");
  }).concat(canisters);
}
function shortageListHtml(lines) {
  if (!lines.length) return "";
  return '<div class="guide"><ul>'
    + lines.map(function (l) { return "<li>" + esc(l) + "</li>"; }).join("")
    + "</ul></div>" + tierFixHtml(lines);
}
/* one press for what the list asks: the tier that unlocks
   every building and recipe in it */
function tierNeeded(lines) {
  var need = 0;
  lines.forEach(function (l) {
    var m = /：ティア(\d)で解放$/.exec(l);
    if (m) need = Math.max(need, +m[1]);
  });
  return state.useTierAlt || need <= state.tier ? 0 : need;
}
function tierFixHtml(lines) {
  var need = tierNeeded(lines);
  if (!need) return "";
  return '<p class="mode-switch"><button class="default-rate-btn" type="button" data-tier-to="' + need
    + '">現在のティアを' + need + "にする</button></p>";
}
/* ... and for resources with no node yet: one ordinary node of
   each, to be corrected in the node panel afterwards */
function nodeFixIds(plan) {
  if (plan.modeEff !== "limit" && state.mode !== "limit") return [];
  var ids = plan.limitDiag ? plan.res.raws.map(function (r) { return r.id; })
    : missingNodeIds(plan.priorityInfo);
  return ids.filter(function (id) { return nodeKind(id) && !nodeSpec[id]; });
}
function addPlainNodes(ids) {
  var cond = { tier: state.tier, useTierAlt: state.useTierAlt };
  ids.forEach(function (id) {
    var rates = nodeRates(id, cond);
    nodeSpec[id] = nodeKind(id) === "water" ? { count: 1, flow: rates.count }
      : { pure: 0, normal: 1, impure: 0, flow: rates.normal };
  });
}
/* while the nodes are still the first visit's example, they
   follow the item that is picked: one ordinary node of each
   resource it takes. Returns the ones that came in */
function sampleNodesFollow() {
  if (!sampleNode || state.mode !== "limit") return [];
  var ids = nodeFixIds(computePlan());
  addPlainNodes(ids);
  var plan = computePlan(), used = plan.res.raws.map(function (r) { return r.id; });
  if (plan.rate > 0) Object.keys(nodeSpec).forEach(function (id) { if (used.indexOf(id) < 0) delete nodeSpec[id]; });
  return ids;
}
function nodeFixHtml(ids) {
  if (!ids.length) return "";
  return '<button class="default-rate-btn node-fix" type="button" data-node-fix="' + ids.join(",") + '">'
    + esc(namesText(ids)) + "のノードを1つ" + (ids.length > 1 ? "ずつ" : "") + "使う</button>";
}
/* typed numbers that the specified nodes cannot give: one press
   turns the question round, to the nodes those numbers need. Not
   beside a target left to 自動, which only the nodes can decide */
function needNodesHtml(plan) {
  var prio = plan.priorityInfo;
  if (!prio || !prio.short.length || nodeFixIds(plan).length || !targetList().every(isPriorityRow)) return "";
  var t = targetList()[0];
  return '<button class="default-rate-btn node-fix" type="button" data-need-nodes>'
    + (targetList().length > 1 ? "決めた数" : fmtFine(t.rate) + " " + unit(t.id)) + "に必要なノードを計算する</button>";
}
function needNodes() {
  historyCommitPending();
  state.mode = "target";
  dropSampleNode();
  var freed = [];
  /* lifting one limit can show the next */
  for (var check; (check = computePlan().targetCheck) && !check.reachable;) {
    var ids = check.shortages.map(function (sh) { return sh.id; }).filter(function (id) { return nodeSpec[id]; });
    if (!ids.length) break;
    ids.forEach(function (id) { delete nodeSpec[id]; freed.push(id); });
  }
  saveState(); syncModeUI(); renderTargetRows(); renderSoon();
  showToast((freed.length ? namesText(freed) + "のノードは、指定をはずして" : "ノードは、")
    + "必要な数を自動で出すようにしました（計算モード「目標生産数」）。", true);
}
function namesText(ids) {
  return ids.slice(0, 3).map(function (id) { return ITEMS[id].ja; }).join("・")
    + (ids.length > 3 ? "など" + ids.length + "種" : "");
}
document.getElementById("tab-calc").addEventListener("click", function (e) {
  var b = e.target.closest("[data-tier-to],[data-node-fix],[data-node-free],[data-research-any],[data-research-go],[data-need-nodes]");
  if (!b) return;
  if (b.hasAttribute("data-need-nodes")) { needNodes(); return; }
  if (b.hasAttribute("data-research-go")) { switchTab("alt"); document.getElementById("progsw-mam").click(); return; }
  if (b.hasAttribute("data-research-any")) {
    historyCommitPending();
    state.useUnresearchedAlt = true;
    renderDepthPanel();
    var came = sampleNodesFollow();
    saveState();
    renderSoon();
    showToast("条件設定の「未研究のレシピを含める」をONにしました。"
      + (came.length ? namesText(came) + "のノードも入れました。" : ""), true);
    return;
  }
  if (b.hasAttribute("data-tier-to")) { commitTier(+b.getAttribute("data-tier-to")); return; }
  if (b.hasAttribute("data-node-free")) {
    var free = b.getAttribute("data-node-free").split(",");
    free.forEach(function (id) { delete nodeSpec[id]; });
    saveState();
    renderSoon();
    showToast(namesText(free) + "は、必要な分だけ使う「自動」にしました。", true);
    return;
  }
  var ids = b.getAttribute("data-node-fix").split(",");
  sampleNode = false;
  addPlainNodes(ids);
  saveState();
  renderSoon();
  showToast(namesText(ids) + "を、純度「中」のノード1つ分にしました。「ノード指定」で実際の数に直せます。", true);
});
/* the prerequisites a computing plan is short of: a
   research-gated item taken as an external raw input
   (research unfinished, setting off), one produced under
   the include-unresearched setting, and the alternates /
   miner the plan uses beyond the current tier, acquired
   list and research — the layout prerequisites' lines,
   collected from what this plan uses. Empty in the normal
   case, so no panel stands in the way */
function planShortageLines(plan) {
  /* the list's order matches the layout prerequisites:
     tier unlocks youngest tier first, then MAM research,
     then the hard-drive (alternate) unlocks */
  var tierLines = [], researchLines = [], acqLines = [], seenResearch = {};
  var rawIds = {}, rowIds = {};
  plan.res.raws.forEach(function (r) { rawIds[r.id] = true; });
  plan.res.rows.forEach(function (r) { rowIds[r.itemId || r.id] = true; });
  Object.keys(BASE_RESEARCH).forEach(function (itemId) {
    var name = BASE_RESEARCH[itemId];
    if (researchNameDone(name) || seenResearch[name]) return;
    if ((rawIds[itemId] && !state.useUnresearchedAlt)
        || (rowIds[itemId] && state.useUnresearchedAlt)) {
      seenResearch[name] = true;
      researchLines.push(researchShortageLine(itemId));
    }
  });
  var usedAlts = {};
  plan.res.rows.forEach(function (r) { if (r.altId) usedAlts[r.altId] = true; });
  Object.keys(usedAlts).forEach(function (altId) {
    var a = ALT_BY_ID[altId];
    if (!a) return;
    var t = ALT_TIER[altId];
    if (t != null && t > state.tier) {
      tierLines.push({ tier: t, text: (a.std ? "『" : "代替『") + a.ja + "』：ティア" + t + "で解放" });
    }
    if (!altOwned(altId)) {
      acqLines.push("ハードドライブで代替『" + a.ja + "』の解放が必要です。");
    }
    (ALT_ROUTES[altId] || []).forEach(function (r) {
      if (r.r && !researchNameDone(r.r) && !seenResearch[r.r]) {
        seenResearch[r.r] = true;
        var node = MAM_BY_NAME[r.r];
        researchLines.push("代替『" + a.ja + "』：MAM研究『" + mamNodeJa(r.r) + "』"
          + (node ? "（" + mamTreeJa(node.tree) + "）" : "") + "が未完了です。");
      }
    });
  });
  /* production machines the plan rides on, judged like the
     extractors below: used, and unlocking above the current
     tier setting */
  var usedMachines = {};
  plan.res.rows.forEach(function (r) { if (r.machine) usedMachines[r.machine] = true; });
  Object.keys(MACHINES).forEach(function (mk) {
    var mc = MACHINES[mk];
    if (usedMachines[mk] && mc.tier > state.tier) {
      tierLines.push({ tier: mc.tier, text: mc.ja + "：ティア" + mc.tier + "で解放" });
    }
  });
  /* the target's own standard recipe, when its milestone
     unlocks above the current tier setting */
  targetList().forEach(function (tt) {
    if (!(tt.rate > 0)) return;
    var recipeTier = RECIPE_TIER[tt.id];
    if (recipeTier != null && recipeTier > state.tier
        && plan.res.rows.some(function (r) { return !r.altId && (r.itemId || r.id) === tt.id; })) {
      tierLines.push({ tier: recipeTier,
        text: "レシピ『" + ITEMS[tt.id].ja + "』：ティア" + recipeTier + "で解放" });
    }
  });
  /* a plan that actually overclocks under the
     include-unresearched setting needs the MAM unlock,
     as the layout prerequisites already name it */
  if (!ocResearchDone() && plan.res.rows.some(function (r) { return r.clock > 1 + 1e-9; })) {
    researchLines.push("MAM研究『生産のオーバークロック』（パワー・スラッグ）が未完了です。");
  }
  var miner = minerFor({ tier: state.tier, useTierAlt: state.useTierAlt });
  var usesMiner = plan.res.raws.some(function (r) {
    return nodeKind(r.id) === "miner";
  });
  if (usesMiner && miner.tier > state.tier) {
    tierLines.push({ tier: miner.tier,
      text: "採鉱機 Mk." + miner.mk + "：ティア" + miner.tier + "で解放" });
  }
  /* the other extractors the plan rides on, judged like
     the alternates above: used, and unlocking above the
     current tier setting, whatever the include toggle
     says (the toggle only moves the miner Mk and the
     transport caps, never these buildings) */
  EXTRACTOR_TIER.forEach(function (e) {
    var used = plan.res.raws.some(function (r) {
      return nodeKind(r.id) === e.kind;
    });
    if (used && e.tier > state.tier) {
      tierLines.push({ tier: e.tier, text: e.ja + "：ティア" + e.tier + "で解放" });
    }
  });
  tierLines.sort(function (a, b) { return a.tier - b.tier; });
  return tierLines.map(function (x) { return x.text; })
    .concat(researchLines)
    .concat(acqLines);
}
/* specified resources the chain consumes whose edited node
   counts supply nothing: in node-limit mode that is a real
   limit of 0, not an unspecified resource, so it needs its
   own shortage line naming every such resource (the echo
   names only the first bottleneck) */
function zeroSupplyLines(res) {
  var supply = specifiedNodeSupply();
  if (!supply || !res) return [];
  var out = [];
  res.raws.forEach(function (r) {
    if (r.rate > 1e-9 && r.id in supply && !(supply[r.id] > 0)) {
      out.push(ITEMS[r.id].ja + "：指定したノードの供給が 0 "
        + unit(r.id) + "です。ノード指定で流量を増やしてください。");
    }
  });
  return out;
}
/* refRes is the chain's composition at the search scale,
   kept for a rate-0 plan whose own rows and raws are empty:
   the prerequisite lines read it so tier / research /
   alternate shortages do not vanish with the rate */
function shortagePanelHtml(plan, refRes) {
  var zero = zeroSupplyLines(refRes || plan.res);
  var lines = zero.concat(planShortageLines(refRes ? { res: refRes } : plan));
  if (!lines.length) return "";
  return '<div class="limit-diag"><strong>'
    + (zero.length
      ? "指定したノードの供給が0のため、生産できません。"
      : "不足している前提があります。")
    + "</strong>" + shortageListHtml(lines) + "</div>";
}
/* the node-limit diagnosis: the echo line's short form and
   the panel that names what is missing, reason by reason */
function limitDiagText(plan) {
  if (plan.limitDiag === "no-spec") {
    /* with nothing specified every resource is unspecified,
       so only the reasons specifying cannot fix are listed:
       unfinished research and supplies with no node
       specification */
    var hard = (plan.limitForbidden || []).filter(function (id) {
      var kind = nodeKind(id);
      return (BASE_RESEARCH[id] && !researchNameDone(BASE_RESEARCH[id])
          && !state.useUnresearchedAlt)
        || ITEMS[id].manual || ITEMS[id].external;
    });
    var use = namesText(nodeFixIds(plan));
    return { echo: use ? use + "のノードが未指定" : "使う資源を指定してください",
      body: "<strong>使う資源を指定してください" + (use ? "（" + esc(use) + "）" : "") + "。</strong>"
        + "ノード限界モードでは、指定した資源だけで作ります。"
        + "ノード指定で供給流量を指定すると、その供給が上限になります。"
        + shortageListHtml(forbiddenReasonLines(hard)
            .concat(planShortageLines(plan).filter(function (l) {
              return forbiddenReasonLines(hard).indexOf(l) === -1;
            }))) };
  }
  var ids = plan.limitForbidden || [];
  var hasResearch = ids.some(function (id) {
    return BASE_RESEARCH[id] && !researchNameDone(BASE_RESEARCH[id])
      && !state.useUnresearchedAlt;
  });
  var hasUnspecifiable = ids.some(function (id) {
    return ITEMS[id].manual || ITEMS[id].external;
  });
  var reasonLines = forbiddenReasonLines(ids)
    .concat(zeroSupplyLines(plan.res));
  /* prerequisites the plan uses beyond the current
     progress (an unresearched recipe included by the
     setting, an alternate above the tier) ride along,
     minus the lines already named as forbidden reasons */
  planShortageLines(plan).forEach(function (l) {
    if (reasonLines.indexOf(l) === -1) reasonLines.push(l);
  });
  var body = "<strong>指定した資源だけでは作れません。</strong>"
    + shortageListHtml(reasonLines);
  if (hasResearch) {
    body += '<p class="mode-switch"><button class="default-rate-btn" type="button" data-research-any>研究の前でも計算する</button> '
      + '<button class="default-rate-btn" type="button" data-research-go>進捗タブで研究を完了にする</button></p>';
  }
  if (hasUnspecifiable) {
    body += "ノード指定ができないものは、目標生産数モードでは自動で賄えます。";
  }
  var lack = !hasResearch && !hasUnspecifiable && namesText(nodeFixIds(plan));
  return { echo: lack ? lack + "のノードが未指定" : "指定した資源だけでは作れません", body: body };
}
/* target mode's reachability in the echo line's short form:
   reachable from the specified nodes, not using them, or
   unreachable with the reachable ceiling — the shortfall
   panel below the echo carries the per-resource figures */
/* "ローター 5 個/分・モーター 2 個/分" at a plan rate */
function targetsRateText(rate, demands) {
  return targetList().filter(function (t) {
      return t.rate > 0
        || (state.mode === "limit" && !isPriorityRow(t));
    })
    .map(function (t) {
      return ITEMS[t.id].ja + " " + fmtFine(demands
          ? (demands[t.id] || 0) : targetRateAt(t.id, rate))
        + " " + unit(t.id);
    }).join("・");
}
function targetsEchoHtml(rate, demands) {
  return targetList().filter(function (t) {
      return t.rate > 0
        || (state.mode === "limit" && !isPriorityRow(t));
    })
    .map(function (t) {
      return '<span class="lt-row">' + iconImg(t.id, ITEMS[t.id].ja)
        + '<strong class="lt-name">' + esc(ITEMS[t.id].ja) + "</strong>"
        + (isPriorityRow(t) && state.mode === "limit"
          ? '<span class="src-tag">優先</span>' : "")
        + '<strong class="lt-rate num">' + fmtFine(demands
            ? (demands[t.id] || 0) : targetRateAt(t.id, rate))
        + " " + unit(t.id) + "</strong></span>";
    }).join("");
}
/* per-row result rates in the target list: text-only
   updates, never a row rebuild, so rate typing keeps
   focus. A rate-0 row is out of the calculation and
   shows no result */
function updateTargetResults(demands, rate) {
  lastTargetResults = { demands: demands, rate: rate };
  if (!targetRowsEl) return;
  var list = targetList();
  targetRowsEl.querySelectorAll(".target-row").forEach(function (rowEl, idx) {
    var span = rowEl.querySelector(".target-result");
    if (!span) return;
    var t = list[idx];
    if (!t || !(t.rate > 0
        || (state.mode === "limit" && !isPriorityRow(t)))) {
      span.hidden = true; span.textContent = ""; return;
    }
    var v = demands ? (demands[t.id] || 0) : targetRateAt(t.id, rate);
    var typed = isPriorityRow(t) || state.mode !== "limit";
    /* the typed number stands beside it already: said again
       only where the result is another one */
    span.hidden = typed && fmtFine(v) === fmtFine(t.rate);
    /* beside a typed number its unit is there already, and a phone
       has no room for it twice */
    span.innerHTML = "→ " + fmtFine(v) + '<span class="u"> ' + unit(t.id) + "</span>";
    span.classList.toggle("typed", typed);
    span.classList.toggle("zero", !(v > 1e-9));
    var base = typed
      ? t.rate : targetWeight(t);
    span.classList.toggle("diff",
      v > 1e-9 && Math.abs(v - base) > 1e-9 * Math.max(1, base));
  });
}
/* the priority diagnosis panel: which priority target fell
   short of its typed rate and by how much, what runs at 0
   because of it, and why the unchecked side stands at 0
   when it does. Prerequisite shortages ride along in the
   existing panel's construction */
/* the summary line's short form for a ratio-searched plan:
   what was searched, and which specified resources bind */
function apportionSummaryText(prio) {
  var binding = prio.apportion.binding;
  return "チェックなし目標は残り資源で最大化"
    + (binding.length
      ? "・ボトルネック：" + binding.map(function (b) {
          return ITEMS[b.id].ja + " 容量 " + fmt(b.supply)
            + " " + unit(b.id);
        }).join("／")
      : "");
}
function priorityPanelHtml(plan, refRes) {
  var prio = plan.priorityInfo;
  if (!prio) return "";
  var lines = [];
  prio.short.forEach(function (sh) {
    var line = "優先目標『" + ITEMS[sh.id].ja + "』：設定 "
      + fmtFine(sh.typed) + " " + unit(sh.id) + "に対して "
      + fmtFine(sh.actual) + " " + unit(sh.id)
      + "までしか確保できません（" + fmtFine(sh.short) + " "
      + unit(sh.id) + "不足）。";
    if (sh.bottleneck)
      line += "ボトルネック：" + ITEMS[sh.bottleneck.id].ja
        + " 容量 " + fmt(sh.bottleneck.supply) + " "
        + unit(sh.bottleneck.id) + "。";
    lines.push(line);
    (sh.forbidden || []).forEach(function (id) {
      forbiddenReasonLines([id]).forEach(function (l) {
        if (lines.indexOf(l) === -1) lines.push(l);
      });
    });
  });
  if (prio.apportion) {
    prio.apportion.zero.forEach(function (z) {
      lines.push("チェックなし目標『"
        + ITEMS[z.id].ja + "』：生産できません。");
      (z.forbidden || []).forEach(function (id) {
        forbiddenReasonLines([id]).forEach(function (l) {
          if (lines.indexOf(l) === -1) lines.push(l);
        });
      });
      (z.zeroSupply || []).forEach(function (id) {
        var l = ITEMS[id].ja + "：指定したノードの供給が 0 "
          + unit(id) + "です。ノード指定で流量を増やしてください。";
        if (lines.indexOf(l) === -1) lines.push(l);
      });
    });
  }
  var unchecked = targetList().filter(function (t) {
    return !isPriorityRow(t) && targetWeight(t) > 0;
  });
  if (!prio.apportion && unchecked.length && prio.q === 0) {
    unchecked.forEach(function (t) {
      lines.push("チェックなし目標『" + ITEMS[t.id].ja
        + "』：残った資源では生産できません。");
    });
    (prio.nonForbidden || []).forEach(function (id) {
      forbiddenReasonLines([id]).forEach(function (l) {
        if (lines.indexOf(l) === -1) lines.push(l);
      });
    });
    if (!prio.nonForbidden.length && prio.bottleneck
        && !prio.short.length)
      lines.push("ボトルネック：" + ITEMS[prio.bottleneck.id].ja
        + " 容量 " + fmt(prio.bottleneck.supply) + " "
        + unit(prio.bottleneck.id) + "。");
  }
  if (prio.unbounded)
    lines.push("チェックなし目標は指定した資源を消費しないため、"
      + "難度の数だけ生産するものとして計算しています。");
  zeroSupplyLines(refRes || plan.compositionRes || plan.res)
    .forEach(function (l) {
      if (lines.indexOf(l) === -1) lines.push(l);
    });
  planShortageLines(refRes ? { res: refRes }
    : plan.compositionRes ? { res: plan.compositionRes } : plan)
    .forEach(function (l) {
      if (lines.indexOf(l) === -1) lines.push(l);
    });
  if (!lines.length) return "";
  return '<div class="limit-diag"><strong>'
    + (prio.short.length
      ? "優先目標を確保できません。"
      : prio.apportion && prio.apportion.zero.length
        ? "生産できない目標があります。"
        : unchecked.length && prio.q === 0
          ? "チェックなし目標は生産できません。"
          : "不足している前提があります。")
    + "</strong>" + shortageListHtml(lines) + needNodesHtml(plan) + "</div>";
}
function targetCheckEcho(plan) {
  var check = plan.targetCheck;
  if (!check) return "";
  if (!check.consumed) return "指定した資源は未使用";
  if (check.reachable) return "指定ノードで達成可能";
  return "指定ノードでは達成不可・到達上限 "
    + (targetList().filter(function (t) { return t.rate > 0; }).length > 1
      ? targetsRateText(check.limitRate)
      : fmtFine(check.limitRate) + " " + unit(state.target));
}
/* the unreachable panel: the ceiling, its bottleneck and
   every specified resource that falls short at the target
   (need / capacity / shortfall), then any prerequisite
   the plan is short of, in the node-limit diagnosis
   panel's construction. The tree still generates, at the
   reachable rate */
function targetShortHtml(plan) {
  var check = plan.targetCheck;
  if (!check || check.reachable) return "";
  var lines = check.shortages.map(function (sh) {
    return ITEMS[sh.id].ja + "：" + fmt(sh.short) + " " + unit(sh.id)
      + "不足（必要 " + fmt(sh.need) + "／容量 " + fmt(sh.supply)
      + " " + unit(sh.id) + "）";
  }).concat(planShortageLines(
    plan.compositionRes ? { res: plan.compositionRes } : plan));
  var multi = targetList().filter(function (t) { return t.rate > 0; }).length > 1;
  var free = check.shortages.map(function (sh) { return sh.id; }).filter(function (id) { return nodeSpec[id]; });
  return '<div class="limit-diag"><strong>指定したノードでは目標 '
    + (multi ? esc(targetsRateText(state.rate))
      : fmtFine(state.rate) + " " + unit(state.target))
    + " を達成できません。</strong>"
    + "到達できる上限は "
    + (multi ? esc(targetsRateText(check.limitRate))
      : fmtFine(check.limitRate) + " " + unit(state.target))
    + "（ボトルネック："
    + esc(ITEMS[check.bottleneck].ja) + " 容量 " + fmt(check.supply)
    + " " + unit(check.bottleneck) + "）です。"
    + shortageListHtml(lines)
    + "生産ツリーは到達上限の範囲で生成します。"
    + (free.length ? '<p class="mode-switch"><button class="default-rate-btn" type="button" data-node-free="' + free.join(",") + '">'
      + esc(namesText(free)) + "の上限をなくして目標どおり作る</button></p>" : "") + "</div>";
}
/* the generate button, disabled while there is nothing to
   generate: a diagnosis with nothing specified, or a rate
   of 0 at a depth whose search already ran. At an exact
   depth a forbidden / zero-rate small result can still be
   searched properly, so the button stays live there. */
function genEnabled(plan) {
  var exact = searchDepth === "mid" || searchDepth === "large" || searchDepth === "max";
  return plan.rate > 0 || (exact && plan.limitDiag !== "no-spec");
}
function genButtonHtml(plan) {
  var enabled = genEnabled(plan);
  return '<button class="gen-btn" id="btn-gen" type="button"'
    + (enabled ? "" : " disabled") + ">生産ツリーを生成</button>";
}
function bindGenButton() {
  var gb = document.getElementById("btn-gen");
  if (gb) gb.addEventListener("click", function () { startGeneration(); });
}
/* the pinned result bar: the first target's rate (and how many
   more there are) over the power and machine count */
function calcBarTitle(plan) {
  var list = targetList(), t = list[0];
  var rate = plan.demands ? plan.demands[t.id] || 0 : targetRateAt(t.id, plan.rate);
  return ITEMS[t.id].ja + " " + fmtFine(rate) + " " + unit(t.id)
    + (list.length > 1 ? " ほか" + (list.length - 1) + "件" : "");
}
/* what stands in the way of building it, in a few words: the panel
   that lists it is out of sight on a phone */
function calcBarWarn(plan) {
  var lines = planShortageLines(plan.compositionRes ? { res: plan.compositionRes } : plan);
  var need = tierNeeded(lines);
  return need ? "ティア" + need + "が必要" : lines.length ? "未解放のものがあります" : "";
}
function setCalcBar(title, sub, enabled, warn) {
  document.getElementById("calc-bar-title").textContent = title;
  document.getElementById("calc-bar-warn").textContent = warn ? "⚠ " + warn : "";
  document.getElementById("calc-bar-sub").textContent = sub;
  document.getElementById("calc-bar-gen").disabled = !enabled;
  /* the layout tab before its first layout: the same from there */
  var here = document.getElementById("btn-gen-here");
  if (here) {
    here.hidden = !enabled;
    here.textContent = title + " の配置図を作る";
  }
  syncCalcBar();
}
/* shown until the result's own generate button is on screen.
   On a wide screen that button is not displayed, so the bar stays */
function syncCalcBar() {
  var gb = document.getElementById("btn-gen");
  var r = gb && gb.getBoundingClientRect();
  document.getElementById("calc-bar").hidden =
    !!r && r.height > 0 && r.top >= 0 && r.bottom <= window.innerHeight;
}
window.addEventListener("scroll", syncCalcBar, { passive: true });
window.addEventListener("resize", syncCalcBar);
["calc-bar-gen", "btn-gen-here"].forEach(function (id) {
  document.getElementById(id).addEventListener("click", function () { startGeneration(); });
});
document.getElementById("calc-bar-info").addEventListener("click", function () {
  var res = document.getElementById("calc-result"), side = document.getElementById("calc-side-scroll");
  /* on a wide screen only the column scrolls, not the page */
  if (getComputedStyle(side).overflowY === "auto")
    side.scrollTo({ top: res.offsetTop - side.offsetTop, behavior: "smooth" });
  else res.scrollIntoView({ behavior: "smooth", block: "start" });
});
/* the node specification panel at the top of the calc
   tab: filled on every render branch (empty rate,
   diagnosis, normal plan) so nodes can be specified
   before any target computes */
var lastNodeRaws = [];
function renderNodePanel(displayRaws, cond) {
  if (!nodePanelEl) return;
  lastNodeRaws = displayRaws;
  /* the rebuilt panel hands focus to the same control, so
     repeated presses by keyboard go on. A text box only gets
     it back after Enter: on leaving it, focus is on its way
     elsewhere */
  var act = document.activeElement, sel = null, typed = null;
  if (act && nodePanelEl.contains(act)) {
    /* a number half typed when a delayed calculation lands */
    if (act.value !== undefined && act.value !== act.defaultValue && act.tagName === "INPUT") typed = act.value;
    if (act.id) sel = "#" + act.id;
    ["data-flow-add", "data-flow-sub", "data-flow-input", "data-node-reset"].forEach(function (k) {
      if (act.hasAttribute(k) && (k !== "data-flow-input" || nodeFocusKeep || typed !== null))
        sel = "[" + k + '="' + act.getAttribute(k) + '"]';
    });
  }
  nodePanelEl.innerHTML = resourceSectionHtml(displayRaws, cond);
  bindResourceCells(displayRaws, cond);
  var next = sel && nodePanelEl.querySelector(sel);
  /* the control is gone (the last node taken off, the reset
     used): the same resource's box or first button */
  if (sel && !next && act.getAttribute) {
    var id = (act.getAttribute("data-flow-sub") || act.getAttribute("data-node-reset") || "").split(":")[0];
    if (id) next = nodePanelEl.querySelector('[data-flow-add^="' + id + ':"]');
  }
  if (next) {
    if (typed !== null) next.value = typed;
    next.focus({ preventScroll: true });
  }
}
/* render() for the calc tab's own controls. It waits
   - while a mouse button or tap is down: leaving a text box
     by pressing a button fires the box's change first, and a
     redraw there would replace the button before its click;
   - for a paint and a short pause when the last calculation
     was slow, so that the press shows at once and a run of
     presses is calculated only once.
   The state itself is already saved either way. */
var RENDER_SLOW_MS = 250;
var lastRenderMs = 0, renderTimer = null;
var pressHeld = false, renderAfterPress = false;
function renderSoon() {
  if (!pressHeld && lastRenderMs < RENDER_SLOW_MS) { render(); return; }
  saveState();
  if (pressHeld) { renderAfterPress = true; return; }
  renderNodePanel(lastNodeRaws, { tier: state.tier, useTierAlt: state.useTierAlt });
  renderDepthPanel();
  document.getElementById("calc-result").classList.add("busy");
  document.getElementById("calc-busy").textContent = "計算中…";
  document.getElementById("calc-bar-title").textContent = "計算中…";
  clearTimeout(renderTimer);
  renderTimer = setTimeout(render, 300);
}
function releasePress() {
  pressHeld = false;
  if (renderAfterPress) { renderAfterPress = false; renderSoon(); }
}
var releaseTimer = null;
document.addEventListener("mousedown", function () {
  /* a release still waiting belongs to the press before */
  clearTimeout(releaseTimer);
  pressHeld = true;
}, true);
/* the click comes right after the mouseup, before the timer */
window.addEventListener("mouseup", function () {
  clearTimeout(releaseTimer);
  releaseTimer = setTimeout(releasePress, 0);
}, true);
window.addEventListener("dragend", releasePress, true);
window.addEventListener("blur", releasePress);
/* no target has a number to calculate from */
function noRateYet() {
  return state.mode !== "limit" ? !(state.rate > 0)
    : targetList().every(function (t) { return isPriorityRow(t) && !(t.rate > 0); });
}
