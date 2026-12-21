"use strict";
// Rauchtest der Darstellung mit nachgebauten Scriptable-APIs: findet Tippfehler,
// falsche API-Aufrufe und Laufzeitfehler und liest Texte und Punktmatrix zurück.
// Wie es wirklich aussieht, zeigt nur das iPhone.
const test = require("node:test");
const assert = require("node:assert/strict");
const { runWidget, collectText, collectDotTexts } = require("./scriptable-mock.js");
const { yahooPage } = require("./fixtures.js");
const w = require("../EarningsWidget.js");

const DAY = 86400;
const nowS = Math.floor(Date.now() / 1000);
const isoIn = (days) => w.localISODate(new Date(Date.now() + days * DAY * 1000));
// Termine relativ zu "jetzt", damit der Test nicht veraltet. Mittag New York,
// damit das Datum in Berlin und lokal nicht kippt.
const noonNY = (days) => Date.UTC(...isoIn(days).split("-").map((v, i) => (i === 1 ? v - 1 : +v)), 17, 0) / 1000;
const PAGES = {
  AAPL: yahooPage("AAPL", { earningsDate: [noonNY(20)], isEstimate: true, longName: "Apple Inc." }),
  MSFT: yahooPage("MSFT", { earningsDate: [noonNY(1)], isEstimate: false, longName: "Microsoft Corporation" }),
  NVDA: yahooPage("NVDA", { earningsDate: [noonNY(40)], isEstimate: true, longName: "NVIDIA Corporation" }),
  AMZN: yahooPage("AMZN", { earningsDate: [noonNY(30)], isEstimate: true, longName: "Amazon.com, Inc." }),
  GOOGL: yahooPage("GOOGL", { earningsDate: [noonNY(5)], isEstimate: false, longName: "Alphabet Inc." }),
  SPY: yahooPage("SPY", { shortName: "SPDR S&P 500 ETF", quoteType: "ETF" }),
};
const SYMBOLS = Object.keys(PAGES);
const CANDIDATES = [
  ...SYMBOLS,
  ...[1, 5, 20, 25, 30, 40].map((d) => w.dotDate(isoIn(d))),
  "HEUTE", "MORGEN", "5", "20", "30", "40", "--",
];

function online(url) {
  const m = url.match(/finance\.yahoo\.com\/quote\/([^/]+)\//);
  if (m && PAGES[decodeURIComponent(m[1])]) return { status: 200, body: PAGES[decodeURIComponent(m[1])] };
  return { status: 404, body: "" };
}

test("rendert medium ohne Fehler", async () => {
  const { widget, error } = await runWidget({ family: "medium", routes: online });
  assert.equal(error, undefined);
  assert.ok(widget, "kein Widget gesetzt");
  assert.ok(widget.refreshAfterDate instanceof Date);
  assert.equal(widget.backgroundColor.hex, "#000000");
  const dots = collectDotTexts(widget, w.layoutDotText, CANDIDATES);
  assert.ok(!dots.includes("<?>"), `unlesbarer Punkttext: ${dots.join(", ")}`);
  assert.ok(dots.includes("MSFT"), `nächster Termin (MSFT) fehlt: ${dots.join(", ")}`);
});

for (const family of ["small", "large", "extraLarge", "accessoryRectangular", "accessoryInline", "accessoryCircular"]) {
  test(`${family}: nur Hinweis auf die mittlere Größe, kein Absturz`, async () => {
    const requested = [];
    const files = {};
    const { widget, error } = await runWidget({ family, routes: (url) => (requested.push(url), online(url)), files });
    assert.equal(error, undefined);
    assert.equal(widget.backgroundColor.hex, "#000000");
    assert.deepEqual(collectText(widget), ["BITTE MITTLERE GRÖSSE WÄHLEN"]);
    assert.deepEqual(requested, [], "Hinweis braucht keine Netzwerkabrufe");
    assert.deepEqual(files, {}, "Hinweis schreibt keinen Cache");
    assert.deepEqual(collectDotTexts(widget, w.layoutDotText, CANDIDATES), []);
  });
}

test("medium: genau die drei nächsten Termine, als Punktmatrix", async () => {
  const { widget } = await runWidget({ family: "medium", routes: online });
  const dots = collectDotTexts(widget, w.layoutDotText, CANDIDATES);
  assert.deepEqual(dots, [
    "MSFT", w.dotDate(isoIn(1)), "MORGEN",
    "GOOGL", w.dotDate(isoIn(5)), "5",
    "AAPL", w.dotDate(isoIn(20)), "20",
  ]);
  const text = collectText(widget);
  assert.ok(text.includes("NÄCHSTE QUARTALSZAHLEN"));
  assert.ok(text.includes("MICROSOFT"));
  assert.ok(text.some((t) => /^(MO|DI|MI|DO|FR|SA|SO) · \d{2}:\d{2} UHR$/.test(t)), `Uhrzeit fehlt: ${text.join(", ")}`);
  assert.ok(text.some((t) => /· GESCHÄTZT$/.test(t)));
});

test("medium: roter Punkt nur für heute/morgen", async () => {
  const { widget } = await runWidget({ family: "medium", routes: online });
  const reds = [];
  (function walk(n) {
    if (n.kind === "WidgetStack" && n.backgroundColor && n.backgroundColor.hex === "#E5262D") reds.push(n);
    if (n.kind === "ListWidget" || n.kind === "WidgetStack") n.children.forEach(walk);
  })(widget);
  assert.equal(reds.length, 1);
});

test("medium: auch bei vielen Tickern nur die drei nächsten", async () => {
  const { widget } = await runWidget({ family: "medium", widgetParameter: SYMBOLS.join(","), routes: online });
  const dots = collectDotTexts(widget, w.layoutDotText, CANDIDATES);
  assert.deepEqual(dots.filter((d) => SYMBOLS.includes(d)), ["MSFT", "GOOGL", "AAPL"]);
  const text = collectText(widget);
  for (const sym of ["AMZN", "NVDA", "SPY"]) assert.ok(!text.includes(sym), `${sym} sollte fehlen`);
});

test("Widget-Parameter ersetzt die Ticker-Liste", async () => {
  const { widget } = await runWidget({ family: "medium", widgetParameter: "nvda", routes: online });
  assert.deepEqual(collectDotTexts(widget, w.layoutDotText, CANDIDATES).filter((d) => SYMBOLS.includes(d)), ["NVDA"]);
});

/** Cache künstlich altern lassen, damit der nächste Lauf neu lädt. */
function ageCache(files, hours) {
  const path = "/docs/earnings-widget-cache.json";
  const cache = JSON.parse(files[path]);
  for (const e of Object.values(cache.bySymbol)) e.fetchedAt -= hours * 3600 * 1000;
  files[path] = JSON.stringify(cache);
}

test("offline: zeigt letzten Stand aus dem Cache mit Hinweis", async () => {
  const files = {};
  await runWidget({ family: "medium", routes: online, files });
  assert.ok(files["/docs/earnings-widget-cache.json"], "Cache wurde nicht geschrieben");
  ageCache(files, 13);
  const { widget, timers } = await runWidget({ family: "medium", routes: () => new Error("offline"), files });
  const text = collectText(widget);
  assert.ok(text.some((t) => t.startsWith("OFFLINE · STAND ")), `kein Offline-Hinweis in ${text.join(", ")}`);
  assert.equal(timers, 0, "offline darf nicht pausieren");
  assert.ok(collectDotTexts(widget, w.layoutDotText, CANDIDATES).includes("MSFT"));
});

test("frischer Cache: kein Netzabruf, normaler Zeitstempel", async () => {
  const files = {};
  await runWidget({ family: "medium", routes: online, files });
  const { widget } = await runWidget({ family: "medium", routes: () => new Error("offline"), files });
  const text = collectText(widget);
  assert.ok(text.some((t) => /^\d{2}:\d{2}$/.test(t)), `kein Zeitstempel in ${text.join(", ")}`);
  assert.ok(!text.some((t) => t.includes("OFFLINE") || t.includes("FEHLT")));
});

test("ein Ticker scheitert: Hinweis nennt nur diesen, kein 'offline'", async () => {
  const routes = (url) => (url.includes("/AMZN/") ? new Error("timeout") : online(url));
  const { widget } = await runWidget({ family: "medium", widgetParameter: "MSFT,GOOGL,AMZN,SPY", routes });
  const text = collectText(widget);
  assert.ok(text.includes("AMZN FEHLT"), text.join(", "));
  assert.ok(!text.some((t) => t.includes("OFFLINE")));
});

test("offline ohne Cache: kein Absturz", async () => {
  const { widget, error } = await runWidget({ family: "medium", routes: () => new Error("offline") });
  assert.equal(error, undefined);
  assert.ok(collectText(widget).includes("OFFLINE"));
});

test("in der App (nicht als Widget) wird eine Vorschau gezeigt", async () => {
  const { widget } = await runWidget({ family: null, runsInWidget: false, routes: online });
  assert.equal(widget.presented, "Medium");
  assert.ok(collectDotTexts(widget, w.layoutDotText, CANDIDATES).includes("MSFT"));
});
