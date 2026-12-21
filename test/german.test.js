"use strict";
// German script (EarningsWidget-DE.js): German labels, 24-hour times and
// German dates, with the same logic and cache as the English script.
const test = require("node:test");
const assert = require("node:assert/strict");
const de = require("../EarningsWidget-DE.js");
const { runWidget, collectText, collectDotTexts } = require("./scriptable-mock.js");
const { yahooPage } = require("./fixtures.js");

const ts = (y, mo, d, h, mi) => Date.UTC(y, mo - 1, d, h, mi) / 1000;
const BER = "Europe/Berlin";
const NY = "America/New_York";
const LA = "America/Los_Angeles";
const SCRIPT = "EarningsWidget-DE.js";

// ── Strings and formatting ─────────────────────────────────────────

test("DE releaseTime: 24-hour clock in the local time zone, incl. offset DST weeks", () => {
  const amc = (y, mo, d, utcHour) => ({ symbol: "AAPL", estimated: false, date: "x", releaseTs: ts(y, mo, d, utcHour, 0) });
  const at = (e) => [BER, NY, LA].map((tz) => de.releaseTime(e, tz).time);
  assert.deepEqual(at(amc(2027, 1, 21, 21)), ["22:00", "16:00", "13:00"]);
  assert.deepEqual(at(amc(2027, 3, 18, 20)), ["21:00", "16:00", "13:00"]);
  assert.deepEqual(at(amc(2027, 7, 29, 20)), ["22:00", "16:00", "13:00"]);
  assert.deepEqual(at(amc(2027, 11, 3, 20)), ["21:00", "16:00", "13:00"]);
  const jpm = { symbol: "JPM", estimated: false, date: "2027-01-14", releaseTs: ts(2027, 1, 14, 13, 30) };
  assert.deepEqual(de.releaseTime(jpm, BER), { time: "14:30", approx: false });
  assert.deepEqual(de.releaseTime(jpm, LA), { time: "05:30", approx: false });
  assert.deepEqual(de.releaseTime({ symbol: "SAP.DE", estimated: false, date: "2027-01-28", releaseTs: ts(2027, 1, 28, 21, 5) }, BER), { time: "22:05", approx: true });
});

test("DE rowCaption: German weekday, UHR, CA. and status words", () => {
  const nflx = { symbol: "NFLX", date: "2027-01-21", estimated: false, releaseTs: ts(2027, 1, 21, 21, 0) };
  assert.equal(de.rowCaption({ symbol: "JPM", date: "2027-01-14", estimated: false, releaseTs: ts(2027, 1, 14, 13, 30) }, BER), "DO · 14:30 UHR");
  assert.equal(de.rowCaption(nflx, BER), "DO · CA. 22:00 UHR");
  assert.equal(de.rowCaption(nflx, NY), "DO · CA. 16:00 UHR");
  // Late US release: Friday in Tokyo, weekday follows the local zone.
  assert.equal(de.rowCaption(nflx, "Asia/Tokyo"), "FR · CA. 06:00 UHR");
  assert.equal(de.rowCaption({ symbol: "AAPL", date: "2027-01-27", estimated: true }), "MI · GESCHÄTZT");
  assert.equal(de.rowCaption({ symbol: "JPM", date: "2027-01-14", estimated: false, releaseTs: null }), "DO · ZEIT OFFEN");
  assert.equal(de.rowCaption({ symbol: "SPY", date: null }), "TERMIN OFFEN");
  assert.equal(de.rowCaption({ symbol: "X", date: null, notFound: true }), "TICKER UNBEKANNT");
  assert.equal(de.rowCaption({ symbol: "X", date: null, error: true }), "KEINE DATEN");
});

test("DE dotDate: day before month, German month abbreviations", () => {
  assert.equal(de.dotDate("2027-01-27"), "27 JAN");
  assert.equal(de.dotDate("2027-03-04"), "4 MÄR");
  assert.equal(de.dotDate("2027-05-12"), "12 MAI");
  assert.equal(de.dotDate("2027-10-29"), "29 OKT");
  assert.equal(de.dotDate("2027-12-01"), "1 DEZ");
  assert.equal(de.dotDate(null), "--");
});

test("DE countdownParts", () => {
  assert.deepEqual(de.countdownParts(0), { big: "HEUTE", small: "" });
  assert.deepEqual(de.countdownParts(1), { big: "MORGEN", small: "" });
  assert.deepEqual(de.countdownParts(38), { big: "38", small: "TAGE" });
  assert.deepEqual(de.countdownParts(null), { big: "--", small: "OFFEN" });
});

test("DE formatStamp and statusLabel", () => {
  const now = new Date(2027, 0, 13, 15, 0); // Wed
  const t = now.getTime();
  assert.equal(de.formatStamp(new Date(2027, 0, 13, 9, 5).getTime(), now), "09:05");
  assert.equal(de.formatStamp(new Date(2027, 0, 11, 9, 5).getTime(), now), "Mo 09:05");
  const ok = (symbol) => ({ symbol, date: "2027-01-27", stale: false, fetchedAt: t });
  assert.deepEqual(de.statusLabel([ok("MSFT")], t, now), { warn: false, text: "15:00" });
  const staleMsft = { symbol: "MSFT", date: "2027-01-27", stale: true, fetchedAt: new Date(2027, 0, 11, 9, 5).getTime() };
  assert.deepEqual(de.statusLabel([staleMsft, ok("GOOG")], t, now), { warn: true, text: "MSFT FEHLT" });
  assert.deepEqual(de.statusLabel([staleMsft, { symbol: "APP", error: true }, ok("GOOG")], t, now), { warn: true, text: "MSFT, APP FEHLEN" });
  const failedMany = ["A", "B", "C"].map((symbol) => ({ symbol, error: true }));
  assert.deepEqual(de.statusLabel([...failedMany, ok("GOOG")], t, now), { warn: true, text: "3 TICKER FEHLEN" });
  assert.deepEqual(de.statusLabel([staleMsft], t, now), { warn: true, text: "OFFLINE · STAND MO 09:05" });
  assert.deepEqual(de.statusLabel([{ symbol: "MSFT", error: true }], t, now), { warn: true, text: "OFFLINE" });
});

// ── Rendering with mocked Scriptable ───────────────────────────────

const DAY = 86400;
const isoIn = (days) => de.localISODate(new Date(Date.now() + days * DAY * 1000));
const ymd = (days) => isoIn(days).split("-").map(Number);
const noonNY = (days) => { const [y, m, d] = ymd(days); return Date.UTC(y, m - 1, d, 17) / 1000; };
const noonLocal = (days) => { const [y, m, d] = ymd(days); return new Date(y, m - 1, d, 12).getTime() / 1000; };
const PAGES = {
  AAPL: yahooPage("AAPL", { earningsDate: [noonNY(20)], isEstimate: true, longName: "Apple Inc." }),
  MSFT: yahooPage("MSFT", { earningsDate: [noonLocal(1)], isEstimate: false, longName: "Microsoft Corporation" }),
  NVDA: yahooPage("NVDA", { earningsDate: [noonNY(40)], isEstimate: true, longName: "NVIDIA Corporation" }),
  AMZN: yahooPage("AMZN", { earningsDate: [noonNY(30)], isEstimate: true, longName: "Amazon.com, Inc." }),
  GOOGL: yahooPage("GOOGL", { earningsDate: [noonLocal(5)], isEstimate: false, longName: "Alphabet Inc." }),
};
const CANDIDATES = [
  ...Object.keys(PAGES),
  ...[1, 5, 20, 30, 40].map((d) => de.dotDate(isoIn(d))),
  "HEUTE", "MORGEN", "5", "20", "30", "40", "--",
];
function online(url) {
  const m = url.match(/finance\.yahoo\.com\/quote\/([^/]+)\//);
  if (m && PAGES[decodeURIComponent(m[1])]) return { status: 200, body: PAGES[decodeURIComponent(m[1])] };
  return { status: 404, body: "" };
}

test("DE medium: German header, dot dates, countdown and captions", async () => {
  const { widget, error } = await runWidget({ family: "medium", routes: online, script: SCRIPT });
  assert.equal(error, undefined);
  assert.deepEqual(collectDotTexts(widget, de.layoutDotText, CANDIDATES), [
    "MSFT", de.dotDate(isoIn(1)), "MORGEN",
    "GOOGL", de.dotDate(isoIn(5)), "5",
    "AAPL", de.dotDate(isoIn(20)), "20",
  ]);
  const text = collectText(widget);
  assert.ok(text.includes("NÄCHSTE QUARTALSZAHLEN"));
  assert.ok(text.includes("TAGE"));
  assert.ok(text.some((t) => /^(MO|DI|MI|DO|FR|SA|SO) · (CA\. )?\d{2}:\d{2} UHR$/.test(t)), `time missing: ${text.join(", ")}`);
  assert.ok(text.some((t) => /· GESCHÄTZT$/.test(t)));
  assert.ok(text.some((t) => /^\d{2}:\d{2}$/.test(t)), `no timestamp in ${text.join(", ")}`);
});

test("DE other sizes: German hint only", async () => {
  const { widget } = await runWidget({ family: "small", routes: online, script: SCRIPT });
  assert.deepEqual(collectText(widget), ["BITTE MITTLERE GRÖSSE WÄHLEN"]);
});

test("DE offline without cache", async () => {
  const { widget, error } = await runWidget({ family: "medium", routes: () => new Error("offline"), script: SCRIPT });
  assert.equal(error, undefined);
  assert.ok(collectText(widget).includes("OFFLINE"));
});

test("cache is shared: each script uses the other's fresh cache without fetching", async () => {
  for (const [first, second] of [["EarningsWidget.js", SCRIPT], [SCRIPT, "EarningsWidget.js"]]) {
    const files = {};
    await runWidget({ family: "medium", routes: online, files, script: first });
    assert.deepEqual(Object.keys(files), ["/docs/earnings-widget-cache.json"]);
    const requested = [];
    const { widget } = await runWidget({ family: "medium", routes: (url) => (requested.push(url), new Error("offline")), files, script: second });
    assert.deepEqual(requested, [], `${second} refetched despite ${first}'s fresh cache`);
    const text = collectText(widget);
    assert.ok(!text.some((t) => t.includes("OFFLINE")), text.join(", "));
  }
});
