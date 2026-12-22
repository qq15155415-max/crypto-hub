/* Binds the three risk calculators. Depends on js/futures-risk.js. */
(function () {
  "use strict";
  var FR = window.FuturesRisk;
  if (!FR) return;

  function $(id) { return document.getElementById(id); }

  function num(id) {
    var el = $(id);
    if (!el) return NaN;
    var v = parseFloat(el.value);
    return isFinite(v) ? v : NaN;
  }

  function fmt(n, d) {
    if (!isFinite(n)) return "—";
    return n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  }

  function fmtQty(n) {
    if (!isFinite(n)) return "—";
    var d = n >= 100 ? 2 : n >= 1 ? 4 : 8;
    return n.toLocaleString("en-US", { maximumFractionDigits: d });
  }

  function fmtPx(n) {
    if (!isFinite(n)) return "—";
    var a = Math.abs(n);
    var d = a >= 1000 ? 2 : a >= 1 ? 4 : 8;
    return n.toLocaleString("en-US", { maximumFractionDigits: d });
  }

  function fmtMoney(n) {
    if (!isFinite(n)) return "—";
    var a = Math.abs(n);
    var d = a === 0 || a >= 1 ? 2 : a >= 0.01 ? 4 : 6;
    return n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: d }) + " USDT";
  }

  function setPair(id, zh, en) {
    var el = $(id);
    if (!el) return;
    var z = el.querySelector("[data-zh]");
    var e = el.querySelector("[data-en]");
    if (z) z.textContent = zh;
    if (e) e.textContent = en;
  }

  function showMsg(id, zh, en) {
    var el = $(id);
    if (!el) return;
    el.hidden = !(zh || en);
    setPair(id, zh || "", en || "");
  }

  function setText(id, text) {
    var el = $(id);
    if (el) el.textContent = text;
  }

  function markInvalid(ids, on) {
    ids.forEach(function (id) {
      var el = $(id);
      if (el) el.setAttribute("aria-invalid", on ? "true" : "false");
    });
  }

  var tabs = [
    { id: "position-size", btn: "tab-btn-position" },
    { id: "liquidation-price", btn: "tab-btn-liq" },
    { id: "funding-rate", btn: "tab-btn-funding" }
  ];

  function selectTab(id) {
    for (var i = 0; i < tabs.length; i++) {
      var on = tabs[i].id === id;
      var panel = $(tabs[i].id);
      var btn = $(tabs[i].btn);
      if (panel) panel.hidden = !on;
      if (btn) {
        btn.setAttribute("aria-selected", on ? "true" : "false");
        btn.tabIndex = on ? 0 : -1;
      }
    }
  }

  function currentTab() {
    for (var i = 0; i < tabs.length; i++) {
      var btn = $(tabs[i].btn);
      if (btn && btn.getAttribute("aria-selected") === "true") return i;
    }
    return 0;
  }

  tabs.forEach(function (tab) {
    var btn = $(tab.btn);
    if (!btn) return;
    btn.addEventListener("click", function () {
      selectTab(tab.id);
      if (history.replaceState) history.replaceState(null, "", "#" + tab.id);
    });
  });

  var tablist = $("risk-tabs");
  if (tablist) {
    tablist.addEventListener("keydown", function (e) {
      var i = currentTab();
      var next = i;
      if (e.key === "ArrowRight") next = (i + 1) % tabs.length;
      else if (e.key === "ArrowLeft") next = (i + tabs.length - 1) % tabs.length;
      else if (e.key === "Home") next = 0;
      else if (e.key === "End") next = tabs.length - 1;
      else return;
      e.preventDefault();
      selectTab(tabs[next].id);
      if (history.replaceState) history.replaceState(null, "", "#" + tabs[next].id);
      var b = $(tabs[next].btn);
      if (b) b.focus();
    });
  }

  function applyHash() {
    var h = (location.hash || "").replace(/^#/, "");
    for (var i = 0; i < tabs.length; i++) {
      if (tabs[i].id === h) {
        selectTab(h);
        var section = $("risk-calculators");
        if (section && section.scrollIntoView) section.scrollIntoView();
        return;
      }
    }
  }
  window.addEventListener("hashchange", applyHash);
  applyHash();

  var liqSide = "long";
  var seg = document.querySelectorAll("#liq-side button");
  for (var s = 0; s < seg.length; s++) {
    seg[s].addEventListener("click", function () {
      liqSide = this.getAttribute("data-side") === "short" ? "short" : "long";
      for (var k = 0; k < seg.length; k++) {
        seg[k].setAttribute("aria-pressed", seg[k] === this ? "true" : "false");
      }
      calcLiq();
    });
  }

  var POS_OUT = ["p-risk-amt", "p-notional", "p-qty", "p-margin", "p-stopdist", "p-t15", "p-t2", "p-t3"];

  function clearPos() {
    POS_OUT.forEach(function (id) { setText(id, "—"); });
    var badge = $("p-dir");
    if (badge) badge.className = "dir-badge";
    setPair("p-dir", "—", "—");
  }

  function calcPos() {
    var res = FR.positionSize({
      balance: num("p-balance"),
      riskPct: num("p-risk"),
      entry: num("p-entry"),
      stop: num("p-stop"),
      leverage: num("p-lev")
    });
    if (!res.ok) {
      clearPos();
      markInvalid(["p-entry", "p-stop"], res.error === "entry_eq_stop");
      if (res.error === "entry_eq_stop") {
        showMsg("p-err", "進場價不可等於停損價，無法計算倉位與 R 倍數。", "Entry cannot equal the stop-loss, so position size and R targets cannot be calculated.");
      } else {
        showMsg("p-err", "請輸入大於 0 的帳戶餘額、風險 %、進場價、停損價，以及大於等於 1 的槓桿。", "Enter an account balance, risk %, entry and stop above 0, and leverage of at least 1.");
      }
      showMsg("p-warn", "", "");
      return;
    }
    markInvalid(["p-entry", "p-stop"], false);
    showMsg("p-err", "", "");
    var warns = [];
    if (res.marginExceedsBalance) {
      warns.push(["所需保證金超過帳戶餘額，請降低風險 % 或提高槓桿。", "Required margin is above the account balance. Lower the risk % or raise leverage."]);
    }
    if (res.stopBeyondApproxLiq) {
      warns.push(["停損距離已大於約 100÷槓桿 %，逐倉時可能先強平才碰到停損。", "Stop distance is wider than about 100÷leverage %. On isolated margin, liquidation can hit before the stop."]);
    }
    if (num("p-risk") > 5) {
      warns.push(["單筆風險超過 5%，多數風控習慣把單筆控制在 1–2%。", "Risk per trade is above 5%. A common risk cap is 1–2% per trade."]);
    }
    if (res.targets.some(function (t) { return !(t.price > 0); })) {
      warns.push(["有目標價小於或等於 0，無法在現貨計價下成交。", "A target price is at or below 0 and cannot be traded."]);
    }
    showMsg(
      "p-warn",
      warns.map(function (w) { return w[0]; }).join(" · "),
      warns.map(function (w) { return w[1]; }).join(" · ")
    );
    var badge = $("p-dir");
    if (badge) badge.className = "dir-badge " + res.side;
    setPair("p-dir", res.side === "long" ? "▲ 做多" : "▼ 做空", res.side === "long" ? "▲ Long" : "▼ Short");
    setText("p-risk-amt", fmt(res.riskAmount, 2));
    setText("p-notional", fmt(res.notional, 2));
    setText("p-qty", fmtQty(res.quantity));
    setText("p-margin", fmt(res.margin, 2));
    setText("p-stopdist", fmt(res.stopDistancePct, 2) + "%");
    setText("p-t15", fmtPx(res.targets[0].price));
    setText("p-t2", fmtPx(res.targets[1].price));
    setText("p-t3", fmtPx(res.targets[2].price));
  }

  function calcLiq() {
    var mmrEl = $("l-mmr");
    var mmrRaw = mmrEl ? mmrEl.value.trim() : "";
    var mmr = mmrRaw === "" ? 0.4 : parseFloat(mmrRaw);
    var res = FR.liquidationPrice({ side: liqSide, entry: num("l-entry"), leverage: num("l-lev"), mmrPct: mmr });
    if (!res.ok) {
      setText("l-price", "—");
      setText("l-dist", "—");
      var badge = $("l-dir");
      if (badge) badge.className = "dir-badge";
      setPair("l-dir", "—", "—");
      setPair("l-sideword", "—", "—");
      if (res.error === "mmr_ge_imr") {
        showMsg("l-err", "維持保證金率必須小於 100÷槓桿（初始保證金率），否則此模型下開倉即不足維持保證金。", "Maintenance margin must be below 100÷leverage (the initial margin rate). Otherwise this model treats the position as already under-margined.");
      } else {
        showMsg("l-err", "請選擇方向，並輸入大於 0 的進場價、大於等於 1 的槓桿，以及大於等於 0 的維持保證金率。", "Choose a direction, then enter an entry above 0, leverage of at least 1, and a maintenance margin rate of at least 0.");
      }
      return;
    }
    showMsg("l-err", "", "");
    var badgeOk = $("l-dir");
    if (badgeOk) badgeOk.className = "dir-badge " + res.side;
    setPair("l-dir", res.side === "long" ? "▲ 做多" : "▼ 做空", res.side === "long" ? "▲ Long" : "▼ Short");
    setPair("l-sideword", res.side === "long" ? "低於進場" : "高於進場", res.side === "long" ? "below entry" : "above entry");
    setText("l-price", fmtPx(res.price));
    setText("l-dist", fmt(res.distancePct, 2) + "%");
  }

  function paintFlow(payer) {
    if (payer === "long") {
      setPair("f-payer", "多單", "Long");
      setPair("f-receiver", "空單", "Short");
      setPair("f-flow", "資金費率為正：多單支付給空單（Long pays Short）。", "Positive funding rate: longs pay shorts (Long pays Short).");
    } else if (payer === "short") {
      setPair("f-payer", "空單", "Short");
      setPair("f-receiver", "多單", "Long");
      setPair("f-flow", "資金費率為負：空單支付給多單（Short pays Long）。", "Negative funding rate: shorts pay longs (Short pays Long).");
    } else {
      setPair("f-payer", "無", "None");
      setPair("f-receiver", "無", "None");
      setPair("f-flow", "資金費率為 0：多單與空單都不支付。", "Funding rate is 0: neither longs nor shorts pay.");
    }
  }

  function calcFund() {
    var res = FR.fundingCost({ notional: num("f-notional"), ratePct: num("f-rate"), days: num("f-days") });
    var flow = $("f-flow");
    if (!res.ok) {
      setText("f-8h", "—");
      setText("f-day", "—");
      setText("f-total", "—");
      ["f-8h", "f-day", "f-total"].forEach(function (id) {
        var el = $(id);
        if (el && el.parentElement) el.parentElement.className = "out";
      });
      setPair("f-payer", "—", "—");
      setPair("f-receiver", "—", "—");
      showMsg("f-err", "請輸入大於 0 的倉位名義價值與持有天數。資金費率可為正、負或 0。", "Enter a position size and holding time above 0. The funding rate may be positive, negative or zero.");
      if (flow) flow.hidden = true;
      return;
    }
    showMsg("f-err", "", "");
    if (flow) flow.hidden = false;
    setText("f-8h", fmtMoney(res.absPer8h));
    setText("f-day", fmtMoney(res.absDaily));
    setText("f-total", fmtMoney(res.absTotal));
    ["f-8h", "f-day", "f-total"].forEach(function (id) {
      var el = $(id);
      if (!el || !el.parentElement) return;
      el.parentElement.className = id === "f-total" && res.payer !== "none" ? "out hl" : "out";
    });
    paintFlow(res.payer);
  }

  function bind(id, fn) {
    var el = $(id);
    if (!el) return;
    el.addEventListener("input", fn);
    el.addEventListener("change", fn);
  }

  ["p-balance", "p-risk", "p-entry", "p-stop", "p-lev"].forEach(function (id) { bind(id, calcPos); });
  ["l-entry", "l-lev", "l-mmr"].forEach(function (id) { bind(id, calcLiq); });
  ["f-notional", "f-rate", "f-days"].forEach(function (id) { bind(id, calcFund); });
  ["p-form", "l-form", "f-form"].forEach(function (id) {
    var form = $(id);
    if (form) form.addEventListener("submit", function (e) { e.preventDefault(); });
  });

  calcPos();
  calcLiq();
  calcFund();
})();
