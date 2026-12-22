/* Pure futures risk math for the static GitHub Pages calculators.
   No DOM, no network. Loaded in the browser as a classic script and in Node via require().

   Position size (fixed fractional):
     riskAmount = balance * riskPct / 100
     coin qty   = riskAmount / |entry - stop|
     notional   = coin qty * entry
     margin     = notional / leverage
     long  R    = entry + R * |entry - stop|
     short R    = entry - R * |entry - stop|
     Stop below entry is long; stop above entry is short.

   Isolated linear (USDT-M) liquidation estimate. Fees, funding and tiered
   maintenance amounts are excluded:
     IMR = 1 / leverage
     MMR = mmrPct / 100
     long  = entry * (1 - IMR + MMR)
     short = entry * (1 + IMR - MMR)

   Funding, settled every 8 hours (3 times per day):
     per8h = notional * ratePct / 100
     positive rate => longs pay shorts
     negative rate => shorts pay longs
     daily = per8h * 3
     total = daily * days
*/
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.FuturesRisk = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  function finite(n) {
    return typeof n === "number" && isFinite(n);
  }

  function positionSize(input) {
    var balance = Number(input && input.balance);
    var riskPct = Number(input && input.riskPct);
    var entry = Number(input && input.entry);
    var stop = Number(input && input.stop);
    var leverage = Number(input && input.leverage);
    if (!finite(balance) || !finite(riskPct) || !finite(entry) || !finite(stop) || !finite(leverage)) {
      return { ok: false, error: "invalid" };
    }
    if (!(balance > 0) || !(riskPct > 0) || !(entry > 0) || !(stop > 0) || !(leverage >= 1)) {
      return { ok: false, error: "invalid" };
    }
    if (entry === stop) return { ok: false, error: "entry_eq_stop" };

    var side = stop < entry ? "long" : "short";
    var riskAmount = balance * (riskPct / 100);
    var stopAbs = Math.abs(entry - stop);
    var stopDistancePct = (stopAbs / entry) * 100;
    var quantity = riskAmount / stopAbs;
    var notional = quantity * entry;
    var margin = notional / leverage;
    var multiples = [1.5, 2, 3];
    var targets = multiples.map(function (r) {
      return { r: r, price: side === "long" ? entry + r * stopAbs : entry - r * stopAbs };
    });

    return {
      ok: true,
      side: side,
      riskAmount: riskAmount,
      notional: notional,
      quantity: quantity,
      margin: margin,
      stopAbs: stopAbs,
      stopDistancePct: stopDistancePct,
      targets: targets,
      marginExceedsBalance: margin > balance + 1e-9,
      stopBeyondApproxLiq: stopDistancePct + 1e-9 >= 100 / leverage
    };
  }

  function liquidationPrice(input) {
    var side = input && input.side;
    var entry = Number(input && input.entry);
    var leverage = Number(input && input.leverage);
    var mmrGiven = input ? input.mmrPct : undefined;
    var mmrPct = mmrGiven === undefined || mmrGiven === null || mmrGiven === "" ? 0.4 : Number(mmrGiven);
    if (side !== "long" && side !== "short") return { ok: false, error: "invalid" };
    if (!finite(entry) || !finite(leverage) || !finite(mmrPct)) return { ok: false, error: "invalid" };
    if (!(entry > 0) || !(leverage >= 1) || !(mmrPct >= 0)) return { ok: false, error: "invalid" };

    var mmr = mmrPct / 100;
    var imr = 1 / leverage;
    if (mmr >= imr) return { ok: false, error: "mmr_ge_imr" };

    var price = side === "long" ? entry * (1 - imr + mmr) : entry * (1 + imr - mmr);
    if (!finite(price) || price < 0) return { ok: false, error: "non_positive" };
    var distancePct = Math.abs(price - entry) / entry * 100;
    return { ok: true, side: side, price: price, distancePct: distancePct, mmrPct: mmrPct };
  }

  function fundingCost(input) {
    var notional = Number(input && input.notional);
    var ratePct = Number(input && input.ratePct);
    var days = Number(input && input.days);
    if (!finite(notional) || !finite(ratePct) || !finite(days)) return { ok: false, error: "invalid" };
    if (!(notional > 0) || !(days > 0)) return { ok: false, error: "invalid" };

    var per8h = notional * (ratePct / 100);
    var daily = per8h * 3;
    var total = daily * days;
    var payer = ratePct > 0 ? "long" : ratePct < 0 ? "short" : "none";
    return {
      ok: true,
      per8h: per8h,
      daily: daily,
      total: total,
      absPer8h: Math.abs(per8h),
      absDaily: Math.abs(daily),
      absTotal: Math.abs(total),
      payer: payer,
      periods: days * 3
    };
  }

  return {
    positionSize: positionSize,
    liquidationPrice: liquidationPrice,
    fundingCost: fundingCost
  };
});
