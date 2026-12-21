"use strict";
// Rendering smoke test with mocked Scriptable APIs: finds typos, wrong API
// calls and runtime errors, and reads back texts and the dot matrix.
// What it really looks like only the iPhone shows.
const test = require("node:test");
const assert = require("node:assert/strict");
const { runWidget, collectText, collectDotTexts } = require("./scriptable-mock.js");
const { yahooPage } = require("./fixtures.js");
const w = require("../EarningsWidget.js");

const DAY = 86400;
const nowS = Math.floor(Date.now() / 1000);
const isoIn = (days) => w.localISODate(new Date(Date.now() + days * DAY * 1000));
// Dates relative to "now" so the test does not go stale. Estimates are
// New York calendar days, confirmed dates count in the host (device) time
// zone, so each sits at noon in its zone and never flips.
const ymd = (days) => isoIn(days).split("-").map(Number);
const noonNY = (days) => { const [y, m, d] = ymd(days); return Date.UTC(y, m - 1, d, 17) / 1000; };
const noonLocal = (days) => { const [y, m, d] = ymd(days); return new Date(y, m - 1, d, 12).getTime() / 1000; };
const PAGES = {
  AAPL: yahooPage("AAPL", { earningsDate: [noonNY(20)], isEstimate: true, longName: "Apple Inc." }),
  MSFT: yahooPage("MSFT", { earningsDate: [noonLocal(1)], isEstimate: false, longName: "Microsoft Corporation" }),
  NVDA: yahooPage("NVDA", { earningsDate: [noonNY(40)], isEstimate: true, longName: "NVIDIA Corporation" }),
  AMZN: yahooPage("AMZN", { earningsDate: [noonNY(30)], isEstimate: true, longName: "Amazon.com, Inc." }),
  GOOGL: yahooPage("GOOGL", { earningsDate: [noonLocal(5)], isEstimate: false, longName: "Alphabet Inc." }),
  SPY: yahooPage("SPY", { shortName: "SPDR S&P 500 ETF", quoteType: "ETF" }),
};
const SYMBOLS = Object.keys(PAGES);
const CANDIDATES = [
  ...SYMBOLS,
  ...[1, 5, 20, 25, 30, 40].map((d) => w.dotDate(isoIn(d))),
  "TODAY", "TOMORROW", "5", "20", "30", "40", "--",
];

function online(url) {
  const m = url.match(/finance\.yahoo\.com\/quote\/([^/]+)\//);
  if (m && PAGES[decodeURIComponent(m[1])]) return { status: 200, body: PAGES[decodeURIComponent(m[1])] };
  return { status: 404, body: "" };
}

test("renders medium without errors", async () => {
  const { widget, error } = await runWidget({ family: "medium", routes: online });
  assert.equal(error, undefined);
  assert.ok(widget, "no widget set");
  assert.ok(widget.refreshAfterDate instanceof Date);
  assert.equal(widget.backgroundColor.hex, "#000000");
  const dots = collectDotTexts(widget, w.layoutDotText, CANDIDATES);
  assert.ok(!dots.includes("<?>"), `unreadable dot text: ${dots.join(", ")}`);
  assert.ok(dots.includes("MSFT"), `next date (MSFT) missing: ${dots.join(", ")}`);
});

for (const family of ["small", "large", "extraLarge", "accessoryRectangular", "accessoryInline", "accessoryCircular"]) {
  test(`${family}: only a hint to use the medium size, no crash`, async () => {
    const requested = [];
    const files = {};
    const { widget, error } = await runWidget({ family, routes: (url) => (requested.push(url), online(url)), files });
    assert.equal(error, undefined);
    assert.equal(widget.backgroundColor.hex, "#000000");
    assert.deepEqual(collectText(widget), ["PLEASE CHOOSE MEDIUM SIZE"]);
    assert.deepEqual(requested, [], "hint needs no network fetches");
    assert.deepEqual(files, {}, "hint writes no cache");
    assert.deepEqual(collectDotTexts(widget, w.layoutDotText, CANDIDATES), []);
  });
}

test("medium: exactly the next three dates, as dot matrix", async () => {
  const { widget } = await runWidget({ family: "medium", routes: online });
  const dots = collectDotTexts(widget, w.layoutDotText, CANDIDATES);
  assert.deepEqual(dots, [
    "MSFT", w.dotDate(isoIn(1)), "TOMORROW",
    "GOOGL", w.dotDate(isoIn(5)), "5",
    "AAPL", w.dotDate(isoIn(20)), "20",
  ]);
  const text = collectText(widget);
  assert.ok(text.includes("NEXT EARNINGS"));
  assert.ok(text.includes("MICROSOFT"));
  assert.ok(text.some((t) => /^(MON|TUE|WED|THU|FRI|SAT|SUN) · ~?\d{1,2}:\d{2} (AM|PM)$/.test(t)), `time missing: ${text.join(", ")}`);
  assert.ok(text.some((t) => /· ESTIMATED$/.test(t)));
});

test("medium: red dot only for today/tomorrow", async () => {
  const { widget } = await runWidget({ family: "medium", routes: online });
  const reds = [];
  (function walk(n) {
    if (n.kind === "WidgetStack" && n.backgroundColor && n.backgroundColor.hex === "#E5262D") reds.push(n);
    if (n.kind === "ListWidget" || n.kind === "WidgetStack") n.children.forEach(walk);
  })(widget);
  assert.equal(reds.length, 1);
});

test("medium: only the next three even with many tickers", async () => {
  const { widget } = await runWidget({ family: "medium", widgetParameter: SYMBOLS.join(","), routes: online });
  const dots = collectDotTexts(widget, w.layoutDotText, CANDIDATES);
  assert.deepEqual(dots.filter((d) => SYMBOLS.includes(d)), ["MSFT", "GOOGL", "AAPL"]);
  const text = collectText(widget);
  for (const sym of ["AMZN", "NVDA", "SPY"]) assert.ok(!text.includes(sym), `${sym} should be missing`);
});

test("widget parameter replaces the ticker list", async () => {
  const { widget } = await runWidget({ family: "medium", widgetParameter: "nvda", routes: online });
  assert.deepEqual(collectDotTexts(widget, w.layoutDotText, CANDIDATES).filter((d) => SYMBOLS.includes(d)), ["NVDA"]);
});

/** Artificially age the cache so the next run reloads. */
function ageCache(files, hours) {
  const path = "/docs/earnings-widget-cache.json";
  const cache = JSON.parse(files[path]);
  for (const e of Object.values(cache.bySymbol)) e.fetchedAt -= hours * 3600 * 1000;
  files[path] = JSON.stringify(cache);
}

test("offline: shows last state from the cache with a hint", async () => {
  const files = {};
  await runWidget({ family: "medium", routes: online, files });
  assert.ok(files["/docs/earnings-widget-cache.json"], "cache was not written");
  ageCache(files, 13);
  const { widget, timers } = await runWidget({ family: "medium", routes: () => new Error("offline"), files });
  const text = collectText(widget);
  assert.ok(text.some((t) => t.startsWith("OFFLINE · AS OF ")), `no offline hint in ${text.join(", ")}`);
  assert.equal(timers, 0, "offline must not pause");
  assert.ok(collectDotTexts(widget, w.layoutDotText, CANDIDATES).includes("MSFT"));
});

test("fresh cache: no network fetch, normal timestamp", async () => {
  const files = {};
  await runWidget({ family: "medium", routes: online, files });
  const { widget } = await runWidget({ family: "medium", routes: () => new Error("offline"), files });
  const text = collectText(widget);
  assert.ok(text.some((t) => /^\d{1,2}:\d{2} (AM|PM)$/.test(t)), `no timestamp in ${text.join(", ")}`);
  assert.ok(!text.some((t) => t.includes("OFFLINE") || t.includes("MISSING")));
});

test("one ticker fails: hint names only that one, no 'offline'", async () => {
  const routes = (url) => (url.includes("/AMZN/") ? new Error("timeout") : online(url));
  const { widget } = await runWidget({ family: "medium", widgetParameter: "MSFT,GOOGL,AMZN,SPY", routes });
  const text = collectText(widget);
  assert.ok(text.includes("AMZN MISSING"), text.join(", "));
  assert.ok(!text.some((t) => t.includes("OFFLINE")));
});

test("offline without cache: no crash", async () => {
  const { widget, error } = await runWidget({ family: "medium", routes: () => new Error("offline") });
  assert.equal(error, undefined);
  assert.ok(collectText(widget).includes("OFFLINE"));
});

test("in the app (not as a widget) a preview is shown", async () => {
  const { widget } = await runWidget({ family: null, runsInWidget: false, routes: online });
  assert.equal(widget.presented, "Medium");
  assert.ok(collectDotTexts(widget, w.layoutDotText, CANDIDATES).includes("MSFT"));
});
