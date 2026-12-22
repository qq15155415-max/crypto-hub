"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const calc = require("../js/futures-risk.js");

function closeTo(actual, expected, eps) {
  assert.ok(Math.abs(actual - expected) <= (eps || 1e-9), actual + " ≉ " + expected);
}

test("long position: size, margin, stop distance and R targets", function () {
  var r = calc.positionSize({ balance: 1000, riskPct: 1, entry: 100, stop: 95, leverage: 10 });
  assert.equal(r.ok, true);
  assert.equal(r.side, "long");
  closeTo(r.riskAmount, 10);
  closeTo(r.quantity, 2);
  closeTo(r.notional, 200);
  closeTo(r.margin, 20);
  closeTo(r.stopDistancePct, 5);
  assert.deepEqual(r.targets.map(function (t) { return t.r; }), [1.5, 2, 3]);
  assert.deepEqual(r.targets.map(function (t) { return t.price; }), [107.5, 110, 115]);
  assert.equal(r.marginExceedsBalance, false);
  assert.equal(r.stopBeyondApproxLiq, false);
  closeTo(r.quantity * r.stopAbs, r.riskAmount);
});

test("short position mirrors R targets below entry", function () {
  var r = calc.positionSize({ balance: 1000, riskPct: 1, entry: 100, stop: 110, leverage: 5 });
  assert.equal(r.ok, true);
  assert.equal(r.side, "short");
  closeTo(r.riskAmount, 10);
  closeTo(r.quantity, 1);
  closeTo(r.notional, 100);
  closeTo(r.margin, 20);
  closeTo(r.stopDistancePct, 10);
  assert.deepEqual(r.targets.map(function (t) { return t.price; }), [85, 80, 70]);
});

test("doubling risk percent doubles notional and quantity", function () {
  var a = calc.positionSize({ balance: 2500, riskPct: 1, entry: 95000, stop: 94000, leverage: 10 });
  var b = calc.positionSize({ balance: 2500, riskPct: 2, entry: 95000, stop: 94000, leverage: 10 });
  closeTo(b.riskAmount, a.riskAmount * 2);
  closeTo(b.quantity, a.quantity * 2);
  closeTo(b.notional, a.notional * 2);
  closeTo(a.notional, 2375);
  closeTo(a.quantity, 0.025);
  closeTo(a.margin, 237.5);
  closeTo(a.stopDistancePct, 1000 / 95000 * 100);
  assert.deepEqual(a.targets.map(function (t) { return t.price; }), [96500, 97000, 98000]);
});

test("entry equal to stop is rejected", function () {
  var r = calc.positionSize({ balance: 1000, riskPct: 1, entry: 100, stop: 100, leverage: 10 });
  assert.deepEqual(r, { ok: false, error: "entry_eq_stop" });
});

test("position inputs must be positive and leverage at least 1", function () {
  var bad = [
    { balance: 0, riskPct: 1, entry: 100, stop: 90, leverage: 10 },
    { balance: 1000, riskPct: 0, entry: 100, stop: 90, leverage: 10 },
    { balance: 1000, riskPct: 1, entry: -1, stop: 90, leverage: 10 },
    { balance: 1000, riskPct: 1, entry: 100, stop: 90, leverage: 0.5 },
    { balance: NaN, riskPct: 1, entry: 100, stop: 90, leverage: 10 },
    { balance: 1000, riskPct: 1, entry: 100, stop: 90, leverage: Infinity }
  ];
  bad.forEach(function (input) {
    assert.equal(calc.positionSize(input).ok, false);
    assert.equal(calc.positionSize(input).error, "invalid");
  });
});

test("flags margin above balance and a stop wider than ~100/leverage", function () {
  var wide = calc.positionSize({ balance: 1000, riskPct: 50, entry: 100, stop: 99, leverage: 2 });
  assert.equal(wide.ok, true);
  assert.equal(wide.marginExceedsBalance, true);
  closeTo(wide.margin, 25000);

  var farStop = calc.positionSize({ balance: 1000, riskPct: 1, entry: 100, stop: 80, leverage: 10 });
  assert.equal(farStop.stopBeyondApproxLiq, true);
  var tight = calc.positionSize({ balance: 1000, riskPct: 1, entry: 100, stop: 95, leverage: 10 });
  assert.equal(tight.stopBeyondApproxLiq, false);
});

test("isolated liquidation: long and short at 10x with 0.4% maintenance", function () {
  var long = calc.liquidationPrice({ side: "long", entry: 100, leverage: 10, mmrPct: 0.4 });
  var short = calc.liquidationPrice({ side: "short", entry: 100, leverage: 10, mmrPct: 0.4 });
  assert.equal(long.ok, true);
  assert.equal(short.ok, true);
  closeTo(long.price, 90.4);
  closeTo(short.price, 109.6);
  closeTo(long.distancePct, 9.6);
  closeTo(short.distancePct, 9.6);
  closeTo(long.distancePct, short.distancePct);
});

test("liquidation defaults maintenance margin to 0.4% and allows zero", function () {
  var fallback = calc.liquidationPrice({ side: "long", entry: 95000, leverage: 10 });
  var explicit = calc.liquidationPrice({ side: "long", entry: 95000, leverage: 10, mmrPct: 0.4 });
  closeTo(fallback.price, explicit.price);
  closeTo(explicit.price, 95000 * (1 - 0.1 + 0.004));
  closeTo(explicit.distancePct, 9.6);

  var bankruptcy = calc.liquidationPrice({ side: "long", entry: 100, leverage: 10, mmrPct: 0 });
  closeTo(bankruptcy.price, 90);
  closeTo(bankruptcy.distancePct, 10);

  var oneX = calc.liquidationPrice({ side: "long", entry: 100, leverage: 1, mmrPct: 0 });
  closeTo(oneX.price, 0);
  closeTo(oneX.distancePct, 100);
});

test("liquidation rejects a maintenance rate at or above initial margin", function () {
  var same = calc.liquidationPrice({ side: "short", entry: 100, leverage: 10, mmrPct: 10 });
  assert.equal(same.ok, false);
  assert.equal(same.error, "mmr_ge_imr");
  var above = calc.liquidationPrice({ side: "long", entry: 100, leverage: 20, mmrPct: 5.1 });
  assert.equal(above.error, "mmr_ge_imr");
  var justUnder = calc.liquidationPrice({ side: "long", entry: 100, leverage: 10, mmrPct: 9.9 });
  assert.equal(justUnder.ok, true);
  assert.ok(justUnder.price < 100);
});

test("liquidation rejects bad direction, price, leverage and maintenance", function () {
  assert.equal(calc.liquidationPrice({ side: "both", entry: 100, leverage: 10, mmrPct: 0.4 }).error, "invalid");
  assert.equal(calc.liquidationPrice({ side: "long", entry: 0, leverage: 10, mmrPct: 0.4 }).error, "invalid");
  assert.equal(calc.liquidationPrice({ side: "short", entry: 100, leverage: 0, mmrPct: 0.4 }).error, "invalid");
  assert.equal(calc.liquidationPrice({ side: "long", entry: 100, leverage: 10, mmrPct: -0.1 }).error, "invalid");
});

test("positive funding: longs pay shorts, 3 settlements per day", function () {
  var r = calc.fundingCost({ notional: 10000, ratePct: 0.01, days: 7 });
  assert.equal(r.ok, true);
  assert.equal(r.payer, "long");
  closeTo(r.per8h, 1);
  closeTo(r.daily, 3);
  closeTo(r.total, 21);
  closeTo(r.absTotal, 21);
  closeTo(r.periods, 21);
});

test("negative funding: shorts pay longs the absolute amount", function () {
  var r = calc.fundingCost({ notional: 10000, ratePct: -0.01, days: 7 });
  assert.equal(r.payer, "short");
  closeTo(r.per8h, -1);
  closeTo(r.daily, -3);
  closeTo(r.total, -21);
  closeTo(r.absPer8h, 1);
  closeTo(r.absDaily, 3);
  closeTo(r.absTotal, 21);
});

test("zero funding and fractional holding time", function () {
  var zero = calc.fundingCost({ notional: 5000, ratePct: 0, days: 3 });
  assert.equal(zero.payer, "none");
  closeTo(zero.total, 0);
  closeTo(zero.absDaily, 0);

  var third = calc.fundingCost({ notional: 10000, ratePct: 0.01, days: 1 / 3 });
  closeTo(third.total, 1);
  closeTo(third.periods, 1);
});

test("funding rejects non-positive size or duration", function () {
  assert.equal(calc.fundingCost({ notional: 0, ratePct: 0.01, days: 1 }).error, "invalid");
  assert.equal(calc.fundingCost({ notional: 100, ratePct: 0.01, days: 0 }).error, "invalid");
  assert.equal(calc.fundingCost({ notional: -5, ratePct: 0.01, days: 1 }).error, "invalid");
  assert.equal(calc.fundingCost({ notional: 100, ratePct: NaN, days: 1 }).error, "invalid");
});

test("page keeps referrals and publishes the three calculators", function () {
  var html = fs.readFileSync(path.join(__dirname, "../index.html"), "utf8");
  assert.match(html, /1039818990/);
  assert.match(html, /id="exchanges"/);
  assert.match(html, /id="calculator"/);
  assert.match(html, /id="risk-calculators"/);
  assert.match(html, /id="position-size"/);
  assert.match(html, /id="liquidation-price"/);
  assert.match(html, /id="funding-rate"/);
  assert.match(html, /js\/futures-risk\.js/);
  assert.match(html, /https:\/\/nebularis480\.gumroad\.com\/l\/saljln/);
  assert.match(html, /https:\/\/nebularis480\.gumroad\.com\/l\/wppqd/);
  assert.match(html, /https:\/\/nebularis480\.gumroad\.com\/l\/fczygy/);
  assert.match(html, /https:\/\/github\.com\/qq15155415-max\/crypto-trading-toolkit\/blob\/main\/indicators\/MTF_EMA_VWAP_Trend_ATR_Lite\.pine/);
  assert.match(html, /https:\/\/github\.com\/qq15155415-max\/crypto-trading-toolkit/);
  assert.match(html, /MTF EMA &amp; VWAP Trend \+ ATR Risk Levels \(Lite\)/);
  assert.match(html, /https:\/\/nebularis480\.gumroad\.com\//);
  assert.match(html, /非投資建議/);
  assert.match(html, /Not financial advice/);
  assert.match(html, /educational estimate/i);
  assert.match(html, /tier, fees, and funding/);
  assert.match(html, /application\/ld\+json/);
  assert.match(html, /合約倉位與風險計算機/);
  assert.match(html, /強平價試算/);
  assert.match(html, /資金費率成本試算/);
  assert.match(html, /Position Size &amp; Risk Calculator/);
  assert.match(html, /Liquidation Price Estimator/);
  assert.match(html, /Funding Rate Cost Estimator/);
  assert.match(html, /og:title/);
  assert.match(html, /rel="canonical"/);

  var blocks = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g);
  assert.ok(blocks && blocks.length >= 1);
  blocks.forEach(function (block) {
    var json = block.replace(/^<script type="application\/ld\+json">/, "").replace(/<\/script>$/, "");
    var data = JSON.parse(json);
    assert.ok(data["@graph"] && data["@graph"].length >= 4);
  });
});
