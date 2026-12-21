"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const w = require("../EarningsWidget.js");
const { yahooPage, stockAnalysisData, CONSENT_PAGE } = require("./fixtures.js");

const ts = (y, mo, d, h, mi) => Date.UTC(y, mo - 1, d, h, mi) / 1000;

// ── Ticker-Liste ────────────────────────────────────────────────────

test("parseTickers: Widget-Parameter überschreibt die Standardliste", () => {
  assert.deepEqual(w.parseTickers(" aapl, msft ;sap.de  nvda,aapl ", ["X"]), ["AAPL", "MSFT", "SAP.DE", "NVDA"]);
});

test("parseTickers: leerer Parameter → Standardliste", () => {
  assert.deepEqual(w.parseTickers("", ["AAPL", "MSFT"]), ["AAPL", "MSFT"]);
  assert.deepEqual(w.parseTickers(null, ["AAPL"]), ["AAPL"]);
  assert.deepEqual(w.parseTickers("   ", ["AAPL"]), ["AAPL"]);
});

// ── Datum & Countdown ──────────────────────────────────────────────

test("daysBetween zählt Kalendertage, auch über die Zeitumstellung", () => {
  assert.equal(w.daysBetween("2026-12-21", "2026-12-21"), 0);
  assert.equal(w.daysBetween("2026-12-21", "2027-01-28"), 38);
  assert.equal(w.daysBetween("2027-03-27", "2027-03-29"), 2);
  assert.equal(w.daysBetween("2027-01-02", "2027-01-01"), -1);
});

test("urgency: ≤1 Tag dringend, ≤7 Tage bald", () => {
  assert.equal(w.urgency(0), "imminent");
  assert.equal(w.urgency(1), "imminent");
  assert.equal(w.urgency(7), "soon");
  assert.equal(w.urgency(8), "later");
  assert.equal(w.urgency(null), "unknown");
  assert.equal(w.urgency(10, 14), "soon");
});

test("localISODate nutzt das lokale Datum", () => {
  assert.equal(w.localISODate(new Date(2027, 0, 5, 23, 59)), "2027-01-05");
});

// ── Zeitzonen ──────────────────────────────────────────────────────

test("zonedParts: Berliner Zeit inkl. Sommerzeit", () => {
  assert.equal(w.zonedParts(ts(2027, 1, 21, 21, 0), "Europe/Berlin").time, "22:00"); // MEZ
  assert.equal(w.zonedParts(ts(2027, 7, 29, 20, 0), "Europe/Berlin").time, "22:00"); // MESZ
  assert.equal(w.zonedParts(ts(2027, 1, 21, 21, 0), "America/New_York").time, "16:00");
});

test("releaseTime: US-Schlussglocke in den Wochen mit verschobener Zeitumstellung", () => {
  const amc = (y, mo, d, utcHour) => ({ symbol: "AAPL", estimated: false, date: "x", releaseTs: ts(y, mo, d, utcHour, 0) });
  // Normal (beide Winterzeit): 16:00 New York = 22:00 Berlin
  assert.deepEqual(w.releaseTime(amc(2027, 1, 21, 21)), { time: "22:00", approx: true });
  // März: USA schon Sommerzeit (14.3.), Europa noch nicht (28.3.) → 21:00
  assert.deepEqual(w.releaseTime(amc(2027, 3, 18, 20)), { time: "21:00", approx: true });
  // Sommer (beide Sommerzeit) → 22:00
  assert.deepEqual(w.releaseTime(amc(2027, 7, 29, 20)), { time: "22:00", approx: true });
  // Okt/Nov: Europa schon Winterzeit (31.10.), USA noch nicht (7.11.) → 21:00
  assert.deepEqual(w.releaseTime(amc(2027, 11, 3, 20)), { time: "21:00", approx: true });
});

test("releaseTime: exakte Uhrzeit, Schätzungen und Nicht-US-Ticker", () => {
  const jpm = { symbol: "JPM", estimated: false, date: "2027-01-14", releaseTs: ts(2027, 1, 14, 13, 30) };
  assert.deepEqual(w.releaseTime(jpm), { time: "14:30", approx: false });
  assert.equal(w.releaseTime({ symbol: "AAPL", estimated: true, date: "2027-01-28", releaseTs: ts(2027, 1, 28, 21, 0) }), null);
  assert.equal(w.releaseTime({ symbol: "AAPL", estimated: false, date: "2027-01-28", releaseTs: null }), null);
  assert.deepEqual(w.releaseTime({ symbol: "SAP.DE", estimated: false, date: "2027-01-28", releaseTs: ts(2027, 1, 28, 21, 5) }), { time: "22:05", approx: true });
});
// ── Yahoo ──────────────────────────────────────────────────────────

test("extractYahooEarnings: bestätigter Termin mit Uhrzeit", () => {
  const html = yahooPage("JPM", { earningsDate: [ts(2027, 1, 14, 13, 30)], isEstimate: false, longName: "JPMorgan Chase & Co.", shortName: "JPMorgan" });
  const e = w.extractYahooEarnings(html, "JPM");
  assert.equal(e.name, "JPMorgan Chase");
  assert.equal(e.date, "2027-01-14");
  assert.equal(e.estimated, false);
  assert.equal(e.releaseTs, ts(2027, 1, 14, 13, 30));
  assert.equal(e.source, "yahoo");
});

test("extractYahooEarnings: Schätzung ohne Uhrzeit, frühestes Datum einer Spanne", () => {
  const html = yahooPage("AAPL", { earningsDate: [ts(2027, 2, 2, 21, 0), ts(2027, 1, 28, 21, 0)], isEstimate: true, longName: "Apple Inc." });
  const e = w.extractYahooEarnings(html, "AAPL");
  assert.equal(e.name, "Apple");
  assert.equal(e.date, "2027-01-28");
  assert.equal(e.estimated, true);
  assert.equal(e.releaseTs, null);
});

test("extractYahooEarnings: späte US-Meldung fällt in Berlin auf den Folgetag", () => {
  // 18:30 New York = 00:30 Berlin am nächsten Tag
  const html = yahooPage("XYZ", { earningsDate: [ts(2027, 2, 4, 23, 30)], isEstimate: false, longName: "XYZ Corp." });
  const e = w.extractYahooEarnings(html, "XYZ");
  assert.equal(e.date, "2027-02-05");
  assert.deepEqual(w.releaseTime(e), { time: "00:30", approx: false });
});

test("extractYahooEarnings: ETF ohne Earnings → Datum null", () => {
  const e = w.extractYahooEarnings(yahooPage("SPY", { shortName: "SPDR S&P 500", quoteType: "ETF" }), "SPY");
  assert.equal(e.date, null);
  assert.equal(e.estimated, null);
});

test("extractYahooEarnings: Consent-/fremde Seite → null", () => {
  assert.equal(w.extractYahooEarnings(CONSENT_PAGE, "AAPL"), null);
  assert.equal(w.extractYahooEarnings("", "AAPL"), null);
  assert.equal(w.extractYahooEarnings(undefined, "AAPL"), null);
});

// ── StockAnalysis ──────────────────────────────────────────────────

test("extractStockAnalysisEarnings: geschätzt / bestätigt", () => {
  const est = w.extractStockAnalysisEarnings(stockAnalysisData(), "AAPL");
  assert.deepEqual(
    { name: est.name, date: est.date, estimated: est.estimated, source: est.source },
    { name: "Apple", date: "2027-01-28", estimated: true, source: "stockanalysis" },
  );
  const conf = w.extractStockAnalysisEarnings(stockAnalysisData({ name: "JPMorgan Chase", earningsDate: "Jan 14, 2027", label: "Earnings Date" }), "JPM");
  assert.equal(conf.date, "2027-01-14");
  assert.equal(conf.estimated, false);
});

test("extractStockAnalysisEarnings: kaputtes JSON → null", () => {
  assert.equal(w.extractStockAnalysisEarnings("<html>", "AAPL"), null);
  assert.equal(w.extractStockAnalysisEarnings(JSON.stringify({ nodes: [] }), "AAPL"), null);
});

test("parseEnglishDate", () => {
  assert.equal(w.parseEnglishDate("Jan 28, 2027"), "2027-01-28");
  assert.equal(w.parseEnglishDate("Sep 3, 2027"), "2027-09-03");
  assert.equal(w.parseEnglishDate("n/a"), null);
});

test("cleanCompanyName", () => {
  assert.equal(w.cleanCompanyName("Apple Inc."), "Apple");
  assert.equal(w.cleanCompanyName("Microsoft Corporation"), "Microsoft");
  assert.equal(w.cleanCompanyName("SAP SE"), "SAP");
  assert.equal(w.cleanCompanyName("NVIDIA  Corporation "), "NVIDIA");
  assert.equal(w.cleanCompanyName(undefined), "");
});

// ── Abruf mit Fallback ─────────────────────────────────────────────

function fakeFetch(routes) {
  const calls = [];
  const fn = async (url) => {
    calls.push(url);
    for (const [prefix, res] of routes) {
      if (url.startsWith(prefix)) {
        if (res instanceof Error) throw res;
        return res;
      }
    }
    return { status: 404, body: "" };
  };
  fn.calls = calls;
  return fn;
}

test("fetchEarnings: Yahoo liefert → kein Fallback", async () => {
  const f = fakeFetch([["https://de.finance.yahoo.com/quote/AAPL/", { status: 200, body: yahooPage("AAPL", { earningsDate: [ts(2027, 1, 28, 21, 0)], isEstimate: true, longName: "Apple Inc." }) }]]);
  const e = await w.fetchEarnings("AAPL", f);
  assert.equal(e.source, "yahoo");
  assert.equal(f.calls.length, 1);
});

test("fetchEarnings: Yahoo zeigt Consent-Seite → StockAnalysis", async () => {
  const f = fakeFetch([
    ["https://finance.yahoo.com/", { status: 200, body: CONSENT_PAGE }],
    ["https://de.finance.yahoo.com/", { status: 200, body: CONSENT_PAGE }],
    ["https://stockanalysis.com/stocks/brk.b/__data.json", { status: 200, body: stockAnalysisData({ name: "Berkshire Hathaway" }) }],
  ]);
  const e = await w.fetchEarnings("BRK-B", f);
  assert.equal(e.source, "stockanalysis");
  assert.equal(e.name, "Berkshire Hathaway");
});

// Echte Antworten von stockanalysis.com für unbekannte Ticker: HTTP 200 mit
// SvelteKit-Fehlerknoten (US) bzw. Weiterleitung zur Symbolsuche (Börsen).
const SA_UNKNOWN_US = JSON.stringify({
  type: "data",
  nodes: [
    { type: "data", data: [{ session: 1 }, null], uses: {}, slash: "always" },
    { type: "error", error: { message: "not found" }, status: 404 },
    { type: "error", error: { message: "not found" }, status: 404 },
  ],
});
const SA_UNKNOWN_EXCHANGE = JSON.stringify({ type: "redirect", location: "/symbol-lookup/?q=ZZZQX" });

test("fetchEarnings: unbekannter Ticker → notFound statt Fehler", async () => {
  const f = fakeFetch([
    ["https://stockanalysis.com/stocks/", { status: 200, body: SA_UNKNOWN_US }],
    ["https://stockanalysis.com/quote/", { status: 200, body: SA_UNKNOWN_EXCHANGE }],
  ]);
  assert.equal((await w.fetchEarnings("XXXXQ", f)).notFound, true);
  assert.equal((await w.fetchEarnings("FOO.DE", f)).notFound, true);
});

// finance.yahoo.com leitet manche unbekannte Ticker (z. B. APPL) per 302 zur
// Symbolsuche weiter; nach der Weiterleitung kommt HTTP 200 mit dieser Seite.
const YAHOO_LOOKUP_PAGE =
  '<!DOCTYPE html><html><head><title>Symbol Lookup from Yahoo Finance</title>' +
  '<link rel="canonical" href="https://finance.yahoo.com/lookup/"></head><body>Symbols similar to APPL</body></html>';

test("fetchEarnings: Yahoo leitet unbekannten Ticker zur Symbolsuche → notFound", async () => {
  const f = fakeFetch([
    ["https://finance.yahoo.com/", { status: 200, body: YAHOO_LOOKUP_PAGE }],
    ["https://stockanalysis.com/stocks/", { status: 200, body: SA_UNKNOWN_US }],
    ["https://stockanalysis.com/quote/", { status: 200, body: SA_UNKNOWN_EXCHANGE }],
  ]);
  assert.equal((await w.fetchEarnings("APPL", f)).notFound, true);
  assert.equal((await w.fetchEarnings("ZZZQX.DE", f)).notFound, true);
});

test("fetchEarnings: StockAnalysis ohne Termin, aber kein 404-Knoten → Fehler statt notFound", async () => {
  const f = fakeFetch([["https://stockanalysis.com/stocks/", { status: 200, body: JSON.stringify({ type: "data", nodes: [] }) }]]);
  await assert.rejects(() => w.fetchEarnings("XXXXQ", f), /Keine Daten/);
});

test("fetchEarnings: Netzwerkfehler → wirft (Cache übernimmt)", async () => {
  const f = fakeFetch([["https://", new Error("offline")]]);
  await assert.rejects(() => w.fetchEarnings("AAPL", f), /offline/);
});

test("fetchEarnings: Consent-Seite auf de.finance → finance.yahoo.com, US-Termin behält die Uhrzeit", async () => {
  const f = fakeFetch([
    ["https://de.finance.yahoo.com/", { status: 200, body: CONSENT_PAGE }],
    ["https://finance.yahoo.com/quote/JPM/", { status: 200, body: yahooPage("JPM", { earningsDate: [ts(2027, 1, 14, 13, 30)], isEstimate: false, longName: "JPMorgan Chase & Co." }) }],
  ]);
  const e = await w.fetchEarnings("JPM", f);
  assert.equal(e.source, "yahoo");
  assert.equal(e.releaseTs, ts(2027, 1, 14, 13, 30));
  assert.equal(w.rowCaption(e), "DO · 14:30 UHR");
  assert.deepEqual(f.calls, ["https://de.finance.yahoo.com/quote/JPM/", "https://finance.yahoo.com/quote/JPM/"]);
});

test("fetchEarnings: SAP.DE, ein Yahoo-Host hinter Consent-Seite → anderer Host mit Uhrzeit", async () => {
  const f = fakeFetch([
    ["https://de.finance.yahoo.com/", { status: 200, body: CONSENT_PAGE }],
    ["https://finance.yahoo.com/quote/SAP.DE/", { status: 200, body: yahooPage("SAP.DE", { earningsDate: [1801130400], isEstimate: false, longName: "SAP SE" }) }],
  ]);
  const e = await w.fetchEarnings("SAP.DE", f);
  assert.equal(e.name, "SAP");
  assert.equal(e.date, "2027-01-28");
  assert.equal(e.releaseTs, 1801130400);
  assert.equal(w.rowCaption(e), "DO · CA. 11:00 UHR");
});

test("fetchEarnings: SAP.DE ohne Yahoo → StockAnalysis (Xetra), Datum ohne Uhrzeit", async () => {
  const f = fakeFetch([
    ["https://finance.yahoo.com/", { status: 200, body: CONSENT_PAGE }],
    ["https://de.finance.yahoo.com/", { status: 500, body: "" }],
    ["https://stockanalysis.com/quote/etr/SAP/__data.json", { status: 200, body: stockAnalysisData({ name: "SAP", earningsDate: "Jan 28, 2027", label: "Earnings Date" }) }],
  ]);
  const e = await w.fetchEarnings("SAP.DE", f);
  assert.equal(e.source, "stockanalysis");
  assert.equal(e.date, "2027-01-28");
  assert.equal(e.estimated, false);
  assert.equal(e.releaseTs, null);
  assert.equal(w.rowCaption(e), "DO · ZEIT OFFEN");
});

test("stockAnalysisDataURL: US-Ticker und geprüfte Börsen, sonst null", () => {
  assert.equal(w.stockAnalysisDataURL("BRK-B"), "https://stockanalysis.com/stocks/brk.b/__data.json");
  assert.equal(w.stockAnalysisDataURL("SIE.F"), "https://stockanalysis.com/quote/etr/SIE/__data.json");
  assert.equal(w.stockAnalysisDataURL("SHEL.L"), "https://stockanalysis.com/quote/lon/SHEL/__data.json");
  assert.equal(w.stockAnalysisDataURL("MC.PA"), "https://stockanalysis.com/quote/epa/MC/__data.json");
  assert.equal(w.stockAnalysisDataURL("ASML.AS"), "https://stockanalysis.com/quote/ams/ASML/__data.json");
  assert.equal(w.stockAnalysisDataURL("NESN.SW"), "https://stockanalysis.com/quote/swx/NESN/__data.json");
  assert.equal(w.stockAnalysisDataURL("ENI.MI"), "https://stockanalysis.com/quote/bit/ENI/__data.json");
  assert.equal(w.stockAnalysisDataURL("RY.TO"), "https://stockanalysis.com/quote/tsx/RY/__data.json");
  assert.equal(w.stockAnalysisDataURL("7203.T"), null);
});

test("fetchEarnings: Börse ohne Fallback, alle Quellen gestört → Fehler bzw. notFound", async () => {
  const f = fakeFetch([["https://", { status: 500, body: "" }]]);
  await assert.rejects(() => w.fetchEarnings("7203.T", f));
  assert.deepEqual(f.calls, ["https://de.finance.yahoo.com/quote/7203.T/", "https://finance.yahoo.com/quote/7203.T/"]);
  const nf = fakeFetch([]);
  assert.equal((await w.fetchEarnings("7203.T", nf)).notFound, true);
  assert.deepEqual(nf.calls, ["https://de.finance.yahoo.com/quote/7203.T/"]);
});

// ── Cache ──────────────────────────────────────────────────────────

test("loadAll: Fehler nutzt letzten guten Stand (stale), sonst Fehler-Eintrag", async () => {
  const cache = { version: 1, bySymbol: { MSFT: { symbol: "MSFT", name: "Microsoft", date: "2027-01-27", estimated: true, fetchedAt: 1000 } } };
  const f = fakeFetch([
    ["https://de.finance.yahoo.com/quote/AAPL/", { status: 200, body: yahooPage("AAPL", { earningsDate: [ts(2027, 1, 28, 21, 0)], isEstimate: true, longName: "Apple Inc." }) }],
    ["https://", new Error("offline")],
  ]);
  const { entries, cache: next } = await w.loadAll(["AAPL", "MSFT", "NVDA"], f, cache, 13 * 3600 * 1000);
  const [aapl, msft, nvda] = entries;
  assert.equal(aapl.stale, false);
  assert.equal(aapl.fetchedAt, 13 * 3600 * 1000);
  assert.equal(msft.stale, true);
  assert.equal(msft.fetchedAt, 1000);
  assert.equal(msft.date, "2027-01-27");
  assert.equal(nvda.error, true);
  assert.equal(next.bySymbol.AAPL.date, "2027-01-28");
  assert.equal(next.bySymbol.MSFT.fetchedAt, 1000);
  assert.equal(next.bySymbol.NVDA, undefined);
});

// Echte Rate-Limit-Antwort von Yahoo (HTTP 429, Text "Too Many Requests").
const RATE_LIMITED = { status: 429, body: "Too Many Requests" };

test("fetchEarnings: Rate-Limit (429) → ein zweiter Versuch nach Pause", async () => {
  let n = 0;
  const page = yahooPage("MSFT", { earningsDate: [ts(2027, 1, 27, 21, 0)], isEstimate: true, longName: "Microsoft Corporation" });
  const calls = [];
  const f = async (url) => {
    calls.push(url);
    return n++ === 0 ? RATE_LIMITED : { status: 200, body: page };
  };
  const sleeps = [];
  const e = await w.fetchEarnings("MSFT", f, async (ms) => sleeps.push(ms));
  assert.equal(e.date, "2027-01-27");
  assert.deepEqual(sleeps, [1500]);
  assert.deepEqual(calls, ["https://de.finance.yahoo.com/quote/MSFT/", "https://de.finance.yahoo.com/quote/MSFT/"]);
});

test("fetchEarnings: kein zweiter Versuch bei Consent-Seite oder 404", async () => {
  const sleeps = [];
  const f = fakeFetch([
    ["https://de.finance.yahoo.com/", { status: 200, body: CONSENT_PAGE }],
    ["https://finance.yahoo.com/quote/MSFT/", { status: 200, body: yahooPage("MSFT", { earningsDate: [ts(2027, 1, 27, 21, 0)], isEstimate: true }) }],
  ]);
  await w.fetchEarnings("MSFT", f, async (ms) => sleeps.push(ms));
  assert.deepEqual(sleeps, []);
  assert.equal(w.isRetryable(404), false);
  assert.equal(w.isRetryable(200), false);
  assert.equal(w.isRetryable(429), true);
  assert.equal(w.isRetryable(503), true);
  assert.equal(w.isRetryable(null), false);
});

test("fetchEarnings: 429 auf de.finance (auch nach dem zweiten Versuch) → finance.yahoo.com übersprungen", async () => {
  const sleeps = [];
  const f = fakeFetch([
    ["https://de.finance.yahoo.com/", RATE_LIMITED],
    ["https://finance.yahoo.com/", { status: 200, body: yahooPage("MSFT", { earningsDate: [ts(2027, 1, 27, 21, 0)], isEstimate: true }) }],
    ["https://stockanalysis.com/stocks/msft/__data.json", { status: 200, body: stockAnalysisData({ name: "Microsoft" }) }],
  ]);
  const e = await w.fetchEarnings("MSFT", f, async (ms) => sleeps.push(ms));
  assert.equal(e.source, "stockanalysis");
  assert.deepEqual(sleeps, [1500]);
  assert.deepEqual(f.calls, [
    "https://de.finance.yahoo.com/quote/MSFT/",
    "https://de.finance.yahoo.com/quote/MSFT/",
    "https://stockanalysis.com/stocks/msft/__data.json",
  ]);
});

test("fetchEarnings: 429 auf de.finance, zweiter Versuch scheitert anders → finance.yahoo.com trotzdem übersprungen", async () => {
  const calls = [];
  const deResponses = [RATE_LIMITED, new Error("timeout")];
  const f = async (url) => {
    calls.push(url);
    if (url.startsWith("https://de.finance.yahoo.com/")) {
      const res = deResponses.shift();
      if (res instanceof Error) throw res;
      return res;
    }
    if (url.startsWith("https://stockanalysis.com/stocks/msft/")) return { status: 200, body: stockAnalysisData({ name: "Microsoft" }) };
    return { status: 200, body: yahooPage("MSFT", { earningsDate: [ts(2027, 1, 27, 21, 0)], isEstimate: true }) };
  };
  const e = await w.fetchEarnings("MSFT", f, async () => {});
  assert.equal(e.source, "stockanalysis");
  assert.deepEqual(calls, [
    "https://de.finance.yahoo.com/quote/MSFT/",
    "https://de.finance.yahoo.com/quote/MSFT/",
    "https://stockanalysis.com/stocks/msft/__data.json",
  ]);
});

test("fetchEarnings: Netzwerkfehler → kein zweiter Versuch, keine Pause, nächste Quelle", async () => {
  const sleeps = [];
  const f = fakeFetch([
    ["https://de.finance.yahoo.com/", new Error("timeout")],
    ["https://finance.yahoo.com/quote/MSFT/", { status: 200, body: yahooPage("MSFT", { earningsDate: [ts(2027, 1, 27, 21, 0)], isEstimate: true }) }],
  ]);
  const e = await w.fetchEarnings("MSFT", f, async (ms) => sleeps.push(ms));
  assert.equal(e.date, "2027-01-27");
  assert.deepEqual(sleeps, []);
  assert.deepEqual(f.calls, ["https://de.finance.yahoo.com/quote/MSFT/", "https://finance.yahoo.com/quote/MSFT/"]);

  const sleepsOffline = [];
  const offline = fakeFetch([["https://", new Error("offline")]]);
  await assert.rejects(() => w.fetchEarnings("AAPL", offline, async (ms) => sleepsOffline.push(ms)), /offline/);
  assert.deepEqual(sleepsOffline, []);
  assert.equal(offline.calls.length, 3);
});

test("loadAll: frische Cache-Einträge werden ohne Abruf verwendet", async () => {
  const now = Date.UTC(2027, 0, 10, 12, 0);
  const cache = {
    version: 1,
    bySymbol: {
      MSFT: { symbol: "MSFT", name: "Microsoft", date: "2027-01-27", estimated: true, fetchedAt: now - 3600 * 1000 },
      AMZN: { symbol: "AMZN", name: "Amazon", date: "2027-02-04", estimated: true, fetchedAt: now - 13 * 3600 * 1000 },
      CCL: { symbol: "CCL", name: "Carnival", date: "2027-01-05", estimated: false, fetchedAt: now - 3600 * 1000 },
    },
  };
  const f = fakeFetch([
    ["https://de.finance.yahoo.com/quote/AMZN/", { status: 200, body: yahooPage("AMZN", { earningsDate: [ts(2027, 2, 4, 21, 0)], isEstimate: true, longName: "Amazon.com, Inc." }) }],
    ["https://de.finance.yahoo.com/quote/CCL/", { status: 200, body: yahooPage("CCL", { earningsDate: [ts(2027, 3, 26, 12, 0)], isEstimate: true, longName: "Carnival Corporation" }) }],
  ]);
  const { entries } = await w.loadAll(["MSFT", "AMZN", "CCL"], f, cache, now);
  // MSFT frisch → kein Abruf; AMZN zu alt; CCL-Termin schon vorbei → neu laden.
  assert.deepEqual(f.calls, ["https://de.finance.yahoo.com/quote/AMZN/", "https://de.finance.yahoo.com/quote/CCL/"]);
  assert.deepEqual(entries.map((e) => [e.symbol, e.stale, e.fetchedAt]), [
    ["MSFT", false, now - 3600 * 1000],
    ["AMZN", false, now],
    ["CCL", false, now],
  ]);
  assert.equal(entries[2].date, "2027-03-26");
});

// ── Statuszeile ────────────────────────────────────────────────────

test("statusLabel: Zeitstempel, einzelne fehlende Ticker, offline", () => {
  const now = new Date(2027, 0, 13, 15, 0);
  const t = now.getTime();
  const ok = (symbol) => ({ symbol, date: "2027-01-27", stale: false, fetchedAt: t });
  // Alles geladen, auch ein Ticker ohne Termin (frischer Börsengang) ist kein Fehler.
  assert.deepEqual(w.statusLabel([ok("MSFT"), { symbol: "ANT", date: null, stale: false, fetchedAt: t }], t, now), { warn: false, text: "15:00" });
  // Ein Ticker gescheitert (aus Cache) → nur dieser wird genannt.
  const staleMsft = { symbol: "MSFT", date: "2027-01-27", stale: true, fetchedAt: new Date(2027, 0, 11, 9, 5).getTime() };
  assert.deepEqual(w.statusLabel([staleMsft, ok("GOOG")], t, now), { warn: true, text: "MSFT FEHLT" });
  assert.deepEqual(w.statusLabel([staleMsft, { symbol: "APP", error: true }, ok("GOOG")], t, now), { warn: true, text: "MSFT, APP FEHLEN" });
  const failedMany = ["A", "B", "C"].map((symbol) => ({ symbol, error: true }));
  assert.deepEqual(w.statusLabel([...failedMany, ok("GOOG")], t, now), { warn: true, text: "3 TICKER FEHLEN" });
  // Gar nichts frisch geladen.
  assert.deepEqual(w.statusLabel([staleMsft], t, now), { warn: true, text: "OFFLINE · STAND MO 09:05" });
  assert.deepEqual(w.statusLabel([{ symbol: "MSFT", error: true }], t, now), { warn: true, text: "OFFLINE" });
});

test("cleanCompanyName: PBC", () => {
  assert.equal(w.cleanCompanyName("Anthropic, PBC"), "Anthropic");
});

test("mapLimit begrenzt die Parallelität und behält die Reihenfolge", async () => {
  let active = 0;
  let peak = 0;
  const out = await w.mapLimit([1, 2, 3, 4, 5, 6, 7], 3, async (x) => {
    active++;
    peak = Math.max(peak, active);
    await new Promise((r) => setTimeout(r, 5));
    active--;
    return x * 2;
  });
  assert.deepEqual(out, [2, 4, 6, 8, 10, 12, 14]);
  assert.ok(peak <= 3);
});

// ── Sortierung ─────────────────────────────────────────────────────

test("sortEntries: nächster Termin zuerst, offene/vergangene zuletzt", () => {
  const sorted = w.sortEntries(
    [
      { symbol: "NVDA", date: "2027-02-24" },
      { symbol: "ZZZ", date: null },
      { symbol: "CCL", date: "2026-12-18" }, // schon vorbei
      { symbol: "MSFT", date: "2027-01-27" },
      { symbol: "AAPL", date: "2027-01-27" },
      { symbol: "TODAY", date: "2026-12-21" },
    ],
    "2026-12-21",
  );
  assert.deepEqual(sorted.map((e) => e.symbol), ["TODAY", "AAPL", "MSFT", "NVDA", "CCL", "ZZZ"]);
  assert.deepEqual(sorted.map((e) => e.days), [0, 37, 37, 65, null, null]);
  assert.equal(sorted[4].date, null);
});

test("sortEntries: am selben Tag zuerst die frühere Uhrzeit, ohne Uhrzeit danach", () => {
  const sorted = w.sortEntries(
    [
      { symbol: "AAPL", date: "2027-01-28", estimated: false, releaseTs: ts(2027, 1, 28, 21, 0) },
      { symbol: "ABC", date: "2027-01-28", estimated: true, releaseTs: null },
      { symbol: "MSFT", date: "2027-01-28", estimated: false, releaseTs: ts(2027, 1, 28, 12, 30) },
      { symbol: "NVDA", date: "2027-01-27" },
    ],
    "2026-12-21",
  );
  assert.deepEqual(sorted.map((e) => e.symbol), ["NVDA", "MSFT", "AAPL", "ABC"]);
});

// ── Aktualisierung ─────────────────────────────────────────────────

test("nextRefreshDate: alle paar Stunden, aber kurz nach Mitternacht für den Countdown", () => {
  const morning = new Date(2027, 0, 10, 9, 0);
  assert.equal(w.nextRefreshDate(morning, 4).getTime(), new Date(2027, 0, 10, 13, 0).getTime());
  const late = new Date(2027, 0, 10, 22, 30);
  assert.equal(w.nextRefreshDate(late, 4).getTime(), new Date(2027, 0, 11, 0, 5).getTime());
});

test("formatStamp: Uhrzeit, bei älterem Stand mit Wochentag", () => {
  const now = new Date(2027, 0, 13, 15, 0); // Mi
  assert.equal(w.formatStamp(new Date(2027, 0, 13, 9, 5).getTime(), now), "09:05");
  assert.equal(w.formatStamp(new Date(2027, 0, 11, 9, 5).getTime(), now), "Mo 09:05");
});

// ── Punktmatrix-Schrift ─────────────────────────────────────────────

test("Glyphen-Tabelle: jedes Zeichen 7 Zeilen, gleich breit, nur # und .", () => {
  for (const [ch, rows] of Object.entries(w.DOT_GLYPHS)) {
    assert.equal(rows.length, 7, `${ch}: Zeilen`);
    for (const r of rows) {
      assert.equal(r.length, rows[0].length, `${ch}: Breite`);
      assert.match(r, /^[#.]+$/, `${ch}: Zeichen`);
    }
  }
  for (const ch of "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÜ.:-~ ") assert.ok(w.DOT_GLYPHS[ch], `fehlt: ${ch}`);
});

test("normalizeDotText: Großbuchstaben, ß, unbekannte Zeichen", () => {
  assert.equal(w.normalizeDotText("mär"), "MÄR");
  assert.equal(w.normalizeDotText("Straße"), "STRASSE");
  assert.equal(w.normalizeDotText("A€B"), "A?B");
  assert.equal(w.normalizeDotText(null), "");
});

test("layoutDotText: Breiten, Abstände und Punkte", () => {
  const one = w.layoutDotText("1");
  assert.equal(one.cols, 5);
  assert.equal(one.rows, 7);
  assert.equal(one.dots.length, 10);
  // "1.1": 5 + 1 Abstand + 1 (Punkt) + 1 Abstand + 5
  const l = w.layoutDotText("1.1");
  assert.equal(l.cols, 13);
  assert.deepEqual(l.dots.filter(([x]) => x === 6), [[6, 6]]);
  assert.ok(l.dots.every(([x, y]) => x >= 0 && x < l.cols && y >= 0 && y < 7));
  assert.deepEqual(w.layoutDotText(""), { cols: 0, rows: 7, dots: [] });
});

test("dotTextSize / fitPitch", () => {
  assert.deepEqual(w.dotTextSize("MSFT", 2), { width: 46, height: 14 });
  assert.equal(w.fitPitch("MSFT", 100, 2), 2);
  assert.equal(w.fitPitch("MSFT", 23, 3), 1);
  assert.ok(w.dotTextSize("GOOGL.DE", w.fitPitch("GOOGL.DE", 88, 1.9)).width <= 88);
});

test("dotDate: deutsche Monatskürzel", () => {
  assert.equal(w.dotDate("2027-01-28"), "28 JAN");
  assert.equal(w.dotDate("2027-03-04"), "4 MÄR");
  assert.equal(w.dotDate("2027-10-29"), "29 OKT");
  assert.equal(w.dotDate(null), "--");
});

test("countdownParts", () => {
  assert.deepEqual(w.countdownParts(0), { big: "HEUTE", small: "" });
  assert.deepEqual(w.countdownParts(1), { big: "MORGEN", small: "" });
  assert.deepEqual(w.countdownParts(38), { big: "38", small: "TAGE" });
  assert.deepEqual(w.countdownParts(null), { big: "--", small: "OFFEN" });
});

test("rowCaption: Wochentag und Uhrzeit in deutscher Zeit", () => {
  assert.equal(w.rowCaption({ symbol: "JPM", date: "2027-01-14", estimated: false, releaseTs: ts(2027, 1, 14, 13, 30) }), "DO · 14:30 UHR");
  assert.equal(w.rowCaption({ symbol: "NFLX", date: "2027-01-21", estimated: false, releaseTs: ts(2027, 1, 21, 21, 0) }), "DO · CA. 22:00 UHR");
  assert.equal(w.rowCaption({ symbol: "XYZ", date: "2027-03-18", estimated: false, releaseTs: ts(2027, 3, 18, 20, 0) }), "DO · CA. 21:00 UHR");
  assert.equal(w.rowCaption({ symbol: "AAPL", date: "2027-01-28", estimated: true }), "DO · GESCHÄTZT");
  assert.equal(w.rowCaption({ symbol: "JPM", date: "2027-01-14", estimated: false, releaseTs: null }), "DO · ZEIT OFFEN");
  assert.equal(w.rowCaption({ symbol: "SPY", date: null }), "TERMIN OFFEN");
  assert.equal(w.rowCaption({ symbol: "X", date: null, notFound: true }), "TICKER UNBEKANNT");
  assert.equal(w.rowCaption({ symbol: "X", date: null, error: true }), "KEINE DATEN");
});
