// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: deep-gray; icon-glyph: calendar-alt;

/*
 * Earnings-Widget für Scriptable (iOS)
 * Zeigt die drei nächsten Quartalszahlen-Termine einer festen Aktienliste,
 * mit Uhrzeit in deutscher Zeit. Schwarz-weiß, Punktmatrix-Schrift.
 * Gedacht für die mittlere Widget-Größe auf dem Home-Bildschirm.
 *
 * Datenquelle: Yahoo Finance (Kursseite, ohne API-Key), Fallback für
 * US-Ticker: StockAnalysis.com. Kein Server, kein Schlüssel nötig.
 */

// ═══════════════════════════════════════════════════════════════════
//  DEINE AKTIEN – hier die Ticker eintragen (Yahoo-Schreibweise)
//  Beispiele: "AAPL", "MSFT", "SAP.DE" (Xetra), "BRK-B"
//  Alternativ im Widget als Parameter eintragen: AAPL, MSFT, NVDA
// ═══════════════════════════════════════════════════════════════════
const TICKERS = ["AAPL", "MSFT", "NVDA", "AMZN", "GOOGL"];

// Wie oft das Widget neue Daten holen soll (Stunden). iOS entscheidet
// letztlich selbst, wann es aktualisiert – das ist nur der Wunsch.
const REFRESH_HOURS = 4;

// Countdowns innerhalb so vieler Tage sind weiß, spätere grau.
const HIGHLIGHT_DAYS = 7;

// ───────────────────────────────────────────────────────────────────
//  Ab hier muss nichts mehr angepasst werden.
// ───────────────────────────────────────────────────────────────────

const USER_AGENT =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 " +
  "(KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const CACHE_FILE = "earnings-widget-cache.json";
const FETCH_CONCURRENCY = 3;

const WEEKDAYS_DE = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
const MONTHS_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// ═══════════════════════════════════════════════════════════════════
//  Reine Funktionen (ohne Scriptable-APIs, mit Node testbar)
// ═══════════════════════════════════════════════════════════════════

/** Ticker aus Widget-Parameter ("aapl, msft") oder Standardliste. */
function parseTickers(param, defaults) {
  const source = typeof param === "string" && param.trim() !== "" ? param.split(/[,;\s]+/) : defaults || [];
  const seen = new Set();
  const out = [];
  for (const raw of source) {
    const t = String(raw).trim().toUpperCase();
    if (t && !seen.has(t)) {
      seen.add(t);
      out.push(t);
    }
  }
  return out;
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

/** Lokales Kalenderdatum als "YYYY-MM-DD". */
function localISODate(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function isISODate(s) {
  return typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
}

function isoToUTC(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

/** Ganze Kalendertage von `fromISO` bis `toISO` (negativ = Vergangenheit). */
function daysBetween(fromISO, toISO) {
  return Math.round((isoToUTC(toISO) - isoToUTC(fromISO)) / 86400000);
}

/** Dringlichkeit für die Farbgebung. */
function urgency(days, highlightDays) {
  const limit = highlightDays === undefined ? HIGHLIGHT_DAYS : highlightDays;
  if (days === null || days === undefined || days < 0) return "unknown";
  if (days <= 1) return "imminent";
  if (days <= limit) return "soon";
  return "later";
}

/** Datum und Uhrzeit eines Unix-Zeitstempels in einer Zeitzone (inkl. Sommerzeit). */
function zonedParts(unixSeconds, timeZone) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(unixSeconds * 1000));
  const get = (type) => Number((parts.find((p) => p.type === type) || {}).value);
  const hour = get("hour") % 24;
  const minute = get("minute");
  return {
    iso: `${get("year")}-${pad2(get("month"))}-${pad2(get("day"))}`,
    hour,
    minute,
    time: `${pad2(hour)}:${pad2(minute)}`,
  };
}

/**
 * Veröffentlichungszeit in deutscher Zeit (Europe/Berlin).
 * Nur bei bestätigten Terminen mit Zeitstempel; sonst null.
 * approx = true, wenn Yahoo vermutlich nur "nach Börsenschluss" meint
 * (Platzhalter 16:00 New York) oder es kein US-Ticker ist.
 */
function releaseTime(entry) {
  if (!entry || entry.estimated !== false || typeof entry.releaseTs !== "number") return null;
  const de = zonedParts(entry.releaseTs, "Europe/Berlin");
  let approx = !isUSTicker(entry.symbol);
  if (!approx) {
    const ny = zonedParts(entry.releaseTs, "America/New_York");
    approx = ny.hour === 16 && ny.minute === 0;
  }
  return { time: de.time, approx };
}

// ── Punktmatrix-Schrift (eigene 5×7-Bitmap, keine Schriftdatei nötig) ──
// Jede Zeile eines Zeichens: "#" = Punkt, "." = leer. Breite je Zeichen frei.
const DOT_ROWS = 7;
const DOT_GLYPHS = {
  "0": [".###.", "#...#", "#..##", "#.#.#", "##..#", "#...#", ".###."],
  "1": ["..#..", ".##..", "..#..", "..#..", "..#..", "..#..", ".###."],
  "2": [".###.", "#...#", "....#", "...#.", "..#..", ".#...", "#####"],
  "3": ["#####", "...#.", "..#..", "...#.", "....#", "#...#", ".###."],
  "4": ["...#.", "..##.", ".#.#.", "#..#.", "#####", "...#.", "...#."],
  "5": ["#####", "#....", "####.", "....#", "....#", "#...#", ".###."],
  "6": ["..##.", ".#...", "#....", "####.", "#...#", "#...#", ".###."],
  "7": ["#####", "....#", "...#.", "..#..", ".#...", ".#...", ".#..."],
  "8": [".###.", "#...#", "#...#", ".###.", "#...#", "#...#", ".###."],
  "9": [".###.", "#...#", "#...#", ".####", "....#", "...#.", ".##.."],
  A: [".###.", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  B: ["####.", "#...#", "#...#", "####.", "#...#", "#...#", "####."],
  C: [".###.", "#...#", "#....", "#....", "#....", "#...#", ".###."],
  D: ["###..", "#..#.", "#...#", "#...#", "#...#", "#..#.", "###.."],
  E: ["#####", "#....", "#....", "####.", "#....", "#....", "#####"],
  F: ["#####", "#....", "#....", "####.", "#....", "#....", "#...."],
  G: [".###.", "#...#", "#....", "#.###", "#...#", "#...#", ".####"],
  H: ["#...#", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  I: ["###", ".#.", ".#.", ".#.", ".#.", ".#.", "###"],
  J: ["..###", "...#.", "...#.", "...#.", "...#.", "#..#.", ".##.."],
  K: ["#...#", "#..#.", "#.#..", "##...", "#.#..", "#..#.", "#...#"],
  L: ["#....", "#....", "#....", "#....", "#....", "#....", "#####"],
  M: ["#...#", "##.##", "#.#.#", "#.#.#", "#...#", "#...#", "#...#"],
  N: ["#...#", "#...#", "##..#", "#.#.#", "#..##", "#...#", "#...#"],
  O: [".###.", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  P: ["####.", "#...#", "#...#", "####.", "#....", "#....", "#...."],
  Q: [".###.", "#...#", "#...#", "#...#", "#.#.#", "#..#.", ".##.#"],
  R: ["####.", "#...#", "#...#", "####.", "#.#..", "#..#.", "#...#"],
  S: [".####", "#....", "#....", ".###.", "....#", "....#", "####."],
  T: ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "..#.."],
  U: ["#...#", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  V: ["#...#", "#...#", "#...#", "#...#", "#...#", ".#.#.", "..#.."],
  W: ["#...#", "#...#", "#...#", "#.#.#", "#.#.#", "#.#.#", ".#.#."],
  X: ["#...#", "#...#", ".#.#.", "..#..", ".#.#.", "#...#", "#...#"],
  Y: ["#...#", "#...#", ".#.#.", "..#..", "..#..", "..#..", "..#.."],
  Z: ["#####", "....#", "...#.", "..#..", ".#...", "#....", "#####"],
  Ä: [".#.#.", ".....", ".###.", "#...#", "#####", "#...#", "#...#"],
  Ö: [".#.#.", ".....", ".###.", "#...#", "#...#", "#...#", ".###."],
  Ü: [".#.#.", ".....", "#...#", "#...#", "#...#", "#...#", ".###."],
  ".": [".", ".", ".", ".", ".", ".", "#"],
  ",": ["..", "..", "..", "..", "..", ".#", "#."],
  ":": [".", ".", "#", ".", "#", ".", "."],
  "-": ["...", "...", "...", "###", "...", "...", "..."],
  "+": [".....", "..#..", "..#..", "#####", "..#..", "..#..", "....."],
  "/": ["....#", "....#", "...#.", "..#..", ".#...", "#....", "#...."],
  "~": [".....", ".....", ".#...", "#.#.#", "...#.", ".....", "....."],
  "?": [".###.", "#...#", "....#", "...#.", "..#..", ".....", "..#.."],
  " ": ["...", "...", "...", "...", "...", "...", "..."],
};

/** Großschreibung, ß → SS, unbekannte Zeichen → "?". */
function normalizeDotText(text) {
  return Array.from(String(text == null ? "" : text).replace(/ß/g, "SS").toUpperCase())
    .map((ch) => (DOT_GLYPHS[ch] ? ch : "?"))
    .join("");
}

/**
 * Text → Punktraster. Liefert Breite in Spalten (1 Leerspalte zwischen
 * Zeichen), Höhe (7) und die Liste der gesetzten Punkte [x, y].
 */
function layoutDotText(text) {
  const chars = Array.from(normalizeDotText(text));
  const dots = [];
  let x = 0;
  chars.forEach((ch, i) => {
    const glyph = DOT_GLYPHS[ch];
    const width = glyph[0].length;
    glyph.forEach((row, y) => {
      for (let c = 0; c < width; c++) if (row[c] === "#") dots.push([x + c, y]);
    });
    x += width + (i < chars.length - 1 ? 1 : 0);
  });
  return { cols: x, rows: DOT_ROWS, dots };
}

/** Größe des Punktbilds in Punkten (pt) bei gegebenem Punktabstand. */
function dotTextSize(text, pitch) {
  const { cols, rows } = layoutDotText(text);
  return { width: cols * pitch, height: rows * pitch };
}

/** Punktabstand, damit `text` höchstens `maxWidth` pt breit wird. */
function fitPitch(text, maxWidth, pitch) {
  const { cols } = layoutDotText(text);
  if (cols === 0) return pitch;
  return Math.min(pitch, Math.floor((maxWidth / cols) * 100) / 100);
}

const MONTHS_DOT = ["JAN", "FEB", "MÄR", "APR", "MAI", "JUN", "JUL", "AUG", "SEP", "OKT", "NOV", "DEZ"];

/** "2027-01-28" → "28 JAN" (für die Punktmatrix). */
function dotDate(iso) {
  if (!isISODate(iso)) return "--";
  const d = new Date(isoToUTC(iso));
  return `${d.getUTCDate()} ${MONTHS_DOT[d.getUTCMonth()]}`;
}

/** Countdown für die Punktmatrix: groß (Punkte) + klein (Beschriftung). */
function countdownParts(days) {
  if (days === null || days === undefined || days < 0) return { big: "--", small: "OFFEN" };
  if (days === 0) return { big: "HEUTE", small: "" };
  if (days === 1) return { big: "MORGEN", small: "" };
  return { big: String(days), small: "TAGE" };
}

/** Kleine Zeile unter dem Datum: "DO · 22:00 UHR", "DO · GESCHÄTZT" … */
function rowCaption(entry) {
  if (entry.notFound) return "TICKER UNBEKANNT";
  if (entry.error) return "KEINE DATEN";
  if (!entry.date) return "TERMIN OFFEN";
  const wd = WEEKDAYS_DE[new Date(isoToUTC(entry.date)).getUTCDay()].toUpperCase();
  if (entry.estimated) return `${wd} · GESCHÄTZT`;
  const rt = releaseTime(entry);
  if (!rt) return `${wd} · ZEIT OFFEN`;
  return `${wd} · ${rt.approx ? "CA. " : ""}${rt.time} UHR`;
}


/** Ticker ohne Börsen-Suffix (".DE", ".L" …) gelten als US-Ticker. */
function isUSTicker(symbol) {
  return !symbol.includes(".");
}

/** "Apple Inc." → "Apple", überflüssige Leerzeichen weg. */
function cleanCompanyName(name) {
  if (typeof name !== "string") return "";
  let n = name.replace(/\s+/g, " ").trim();
  const suffix =
    /[,\s]+(Inc\.?|Incorporated|Corporation|Corp\.?|Company|Co\.?|Ltd\.?|Limited|plc|PLC|AG|SE|N\.V\.|NV|S\.A\.|SA|Holdings?|Group|Class [A-C])$/;
  for (let i = 0; i < 3 && suffix.test(n); i++) n = n.replace(suffix, "").replace(/[\s,&]+$/, "").trim();
  return n || name.trim();
}

function unescapeHtmlAttr(s) {
  return s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}

/** Kalendertag eines Yahoo-Datumsobjekts ({raw, fmt}). */
function yahooDateISO(obj) {
  if (!obj) return null;
  if (isISODate(obj.fmt)) return obj.fmt;
  if (typeof obj.raw === "number") {
    // Ohne fmt: Tag in New York (UTC-5 reicht für die Datumsgrenze).
    return new Date(obj.raw * 1000 - 5 * 3600 * 1000).toISOString().slice(0, 10);
  }
  return null;
}

/**
 * Liest den eingebetteten quoteSummary-Block aus einer Yahoo-Kursseite
 * (https://finance.yahoo.com/quote/XYZ/). Gibt null zurück, wenn die
 * Seite die Daten nicht enthält (z. B. Consent-Seite, Layout-Änderung).
 */
function extractYahooEarnings(html, symbol) {
  if (typeof html !== "string") return null;
  const re = /<script type="application\/json" data-sveltekit-fetched data-url="([^"]*)"[^>]*>([\s\S]*?)<\/script>/g;
  let m;
  while ((m = re.exec(html))) {
    const url = unescapeHtmlAttr(m[1]);
    if (!url.includes("/quoteSummary/")) continue;
    let result;
    try {
      const outer = JSON.parse(m[2]);
      const body = typeof outer.body === "string" ? JSON.parse(outer.body) : outer.body;
      result = body && body.quoteSummary && body.quoteSummary.result && body.quoteSummary.result[0];
    } catch (e) {
      continue;
    }
    if (!result) continue;
    const price = result.price || {};
    const name = cleanCompanyName(price.longName || price.shortName || "");
    const earnings = result.calendarEvents && result.calendarEvents.earnings;
    const dates = (earnings && Array.isArray(earnings.earningsDate) ? earnings.earningsDate : [])
      .map((d) => ({ iso: yahooDateISO(d), raw: d && d.raw }))
      .filter((d) => d.iso)
      .sort((a, b) => (a.iso < b.iso ? -1 : a.iso > b.iso ? 1 : 0));
    const estimated = earnings && typeof earnings.isEarningsDateEstimate === "boolean" ? earnings.isEarningsDateEstimate : null;
    const first = dates[0] || null;
    // Uhrzeit nur bei bestätigten Terminen; Schätzungen tragen Platzhalterzeiten.
    const confirmedTs = first && estimated === false && typeof first.raw === "number" ? first.raw : null;
    return {
      symbol,
      name,
      // Bei bestätigter Uhrzeit zählt der Kalendertag in deutscher Zeit.
      date: first ? (confirmedTs !== null ? zonedParts(confirmedTs, "Europe/Berlin").iso : first.iso) : null,
      estimated: first ? estimated : null,
      releaseTs: confirmedTs,
      source: "yahoo",
    };
  }
  return null;
}

/** "Jan 28, 2027" → "2027-01-28" */
function parseEnglishDate(text) {
  if (typeof text !== "string") return null;
  const m = text.match(/([A-Z][a-z]{2})[a-z]*\.? (\d{1,2}), (\d{4})/);
  if (!m) return null;
  const month = MONTHS_EN.indexOf(m[1]);
  if (month < 0) return null;
  return `${m[3]}-${pad2(month + 1)}-${pad2(Number(m[2]))}`;
}

/**
 * Liest Datum und "bestätigt/geschätzt" aus StockAnalysis' SvelteKit-JSON
 * (https://stockanalysis.com/stocks/xyz/__data.json).
 */
function extractStockAnalysisEarnings(json, symbol) {
  let doc = json;
  if (typeof json === "string") {
    try {
      doc = JSON.parse(json);
    } catch (e) {
      return null;
    }
  }
  const nodes = doc && Array.isArray(doc.nodes) ? doc.nodes : [];
  const isObj = (o) => o && typeof o === "object" && !Array.isArray(o);
  // Firmenname steht in einem anderen Knoten als das Datum.
  let name = "";
  for (const node of nodes) {
    const data = node && Array.isArray(node.data) ? node.data : null;
    const info = data && data.find((o) => isObj(o) && "nameFull" in o);
    if (info) {
      const n = typeof info.name === "number" ? data[info.name] : info.name;
      if (typeof n === "string") name = n;
      break;
    }
  }
  for (const node of nodes) {
    const data = node && Array.isArray(node.data) ? node.data : null;
    if (!data) continue;
    const holder = data.find((o) => isObj(o) && "earningsDate" in o);
    if (!holder) continue;
    const resolve = (key) => (typeof holder[key] === "number" ? data[holder[key]] : holder[key]);
    const dateText = resolve("earningsDate");
    const label = String(resolve("earningsDateLabel") || "");
    const date = parseEnglishDate(dateText);
    let estimated = null;
    if (/est/i.test(label)) estimated = true;
    else if (/earnings date/i.test(label)) estimated = false;
    return {
      symbol,
      name: cleanCompanyName(name),
      date,
      estimated: date ? estimated : null,
      releaseTs: null,
      source: "stockanalysis",
    };
  }
  return null;
}

function yahooQuoteURL(symbol) {
  return `https://finance.yahoo.com/quote/${encodeURIComponent(symbol)}/`;
}

function stockAnalysisDataURL(symbol) {
  return `https://stockanalysis.com/stocks/${encodeURIComponent(symbol.toLowerCase().replace(/-/g, "."))}/__data.json`;
}

/**
 * Holt den nächsten Termin für einen Ticker.
 * fetchText(url) → Promise<{status, body}>
 * Wirft bei Netzwerkfehlern; liefert {notFound: true}, wenn es den Ticker nicht gibt.
 */
async function fetchEarnings(symbol, fetchText) {
  let yahooStatus = null;
  let yahooError = null;
  try {
    const res = await fetchText(yahooQuoteURL(symbol));
    yahooStatus = res.status;
    if (res.status === 200) {
      const entry = extractYahooEarnings(res.body, symbol);
      if (entry) return entry;
    }
  } catch (e) {
    yahooError = e;
  }

  if (isUSTicker(symbol)) {
    try {
      const res = await fetchText(stockAnalysisDataURL(symbol));
      if (res.status === 200) {
        const entry = extractStockAnalysisEarnings(res.body, symbol);
        if (entry) return entry;
      }
      if (res.status === 404 && yahooStatus === 404) {
        return { symbol, name: "", date: null, estimated: null, notFound: true, source: null };
      }
    } catch (e) {
      // fällt unten durch
    }
  } else if (yahooStatus === 404) {
    return { symbol, name: "", date: null, estimated: null, notFound: true, source: null };
  }

  throw yahooError || new Error(`Keine Daten für ${symbol} (HTTP ${yahooStatus})`);
}

/** Wie Promise.all über items, aber höchstens `limit` gleichzeitig. */
async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  }
  const workers = [];
  for (let i = 0; i < Math.min(limit, items.length); i++) workers.push(worker());
  await Promise.all(workers);
  return results;
}

/**
 * Kombiniert frische Ergebnisse mit dem Cache.
 * results: [{symbol, ok, entry?}] – Fehlschläge werden durch die letzte
 * gute Antwort ersetzt (stale: true). Gibt neue Einträge + neuen Cache zurück.
 */
function mergeWithCache(results, cache, nowMs) {
  const bySymbol = Object.assign({}, (cache && cache.bySymbol) || {});
  const entries = results.map((r) => {
    if (r.ok) {
      const entry = Object.assign({}, r.entry, { fetchedAt: nowMs, stale: false });
      bySymbol[r.symbol] = entry;
      return entry;
    }
    const cached = bySymbol[r.symbol];
    if (cached) return Object.assign({}, cached, { stale: true });
    return { symbol: r.symbol, name: "", date: null, estimated: null, error: true, stale: false };
  });
  return { entries, cache: { version: 1, bySymbol } };
}

/** Lädt alle Ticker (parallel, begrenzt) und fällt pro Ticker auf den Cache zurück. */
async function loadAll(symbols, fetchText, cache, nowMs) {
  const results = await mapLimit(symbols, FETCH_CONCURRENCY, async (symbol) => {
    try {
      return { symbol, ok: true, entry: await fetchEarnings(symbol, fetchText) };
    } catch (e) {
      return { symbol, ok: false, error: String((e && e.message) || e) };
    }
  });
  return mergeWithCache(results, cache, nowMs);
}

/**
 * Ergänzt Tage bis zum Termin (relativ zu todayISO). Vergangene Termine
 * gelten als "offen" (der nächste ist noch nicht bekannt).
 */
function prepareEntry(entry, todayISO) {
  let days = isISODate(entry.date) ? daysBetween(todayISO, entry.date) : null;
  let date = entry.date;
  if (days !== null && days < 0) {
    days = null;
    date = null;
  }
  return Object.assign({}, entry, { date, days });
}

/** Sortierung: nächster Termin zuerst, unbekannte zuletzt (alphabetisch). */
function sortEntries(entries, todayISO) {
  return entries
    .map((e) => prepareEntry(e, todayISO))
    .sort((a, b) => {
      if (a.days === null && b.days === null) return a.symbol.localeCompare(b.symbol);
      if (a.days === null) return 1;
      if (b.days === null) return -1;
      return a.days - b.days || a.symbol.localeCompare(b.symbol);
    });
}

/** Nächste Aktualisierung: in REFRESH_HOURS, spätestens kurz nach Mitternacht (Countdown). */
function nextRefreshDate(now, hours) {
  const h = hours === undefined ? REFRESH_HOURS : hours;
  const inHours = new Date(now.getTime() + h * 3600 * 1000);
  const afterMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 5, 0);
  return inHours < afterMidnight ? inHours : afterMidnight;
}

/** "14:05" bzw. "Mo 14:05", wenn nicht von heute. */
function formatStamp(ms, now) {
  const d = new Date(ms);
  const time = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  return localISODate(d) === localISODate(now) ? time : `${WEEKDAYS_DE[d.getDay()]} ${time}`;
}

// ═══════════════════════════════════════════════════════════════════
//  Scriptable: Netzwerk, Cache, Darstellung
// ═══════════════════════════════════════════════════════════════════

async function scriptableFetch(url) {
  const req = new Request(url);
  req.headers = {
    "User-Agent": USER_AGENT,
    Accept: "text/html,application/json;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
  };
  req.timeoutInterval = 15;
  const body = await req.loadString();
  return { status: req.response ? req.response.statusCode : null, body };
}

function cachePath() {
  const fm = FileManager.local();
  return fm.joinPath(fm.documentsDirectory(), CACHE_FILE);
}

function readCache() {
  try {
    const fm = FileManager.local();
    const path = cachePath();
    if (fm.fileExists(path)) return JSON.parse(fm.readString(path));
  } catch (e) {
    console.warn(`Cache nicht lesbar: ${e}`);
  }
  return { version: 1, bySymbol: {} };
}

function writeCache(cache) {
  try {
    FileManager.local().writeString(cachePath(), JSON.stringify(cache));
  } catch (e) {
    console.warn(`Cache nicht schreibbar: ${e}`);
  }
}

// ── Look: Schwarz/Weiß mit Punktmatrix, ein rotes Signal (Nothing-inspiriert) ──

const INK = {
  bg: "#000000",
  fg: "#FFFFFF",
  dim: "#8E8E93",
  faint: "#55555A",
  red: "#E5262D",
};

function ink(hex) {
  return new Color(hex);
}

function mono(size, medium) {
  return medium ? Font.mediumMonospacedSystemFont(size) : Font.regularMonospacedSystemFont(size);
}

function addText(stack, str, font, hex) {
  const t = stack.addText(str);
  t.font = font;
  t.textColor = ink(hex);
  t.lineLimit = 1;
  t.minimumScaleFactor = 0.7;
  return t;
}

const dotImages = {};

/** Zeichnet Text als runde Punkte (in Bildschirmauflösung, also @3x scharf). */
function dotImage(text, pitch, hex) {
  const key = `${text}|${pitch}|${hex}`;
  if (dotImages[key]) return dotImages[key];
  const layout = layoutDotText(text);
  const ctx = new DrawContext();
  ctx.size = new Size(Math.max(1, layout.cols * pitch), layout.rows * pitch);
  ctx.opaque = false;
  ctx.respectScreenScale = true;
  ctx.setFillColor(ink(hex));
  const d = pitch * 0.8;
  const off = (pitch - d) / 2;
  for (const [x, y] of layout.dots) ctx.fillEllipse(new Rect(x * pitch + off, y * pitch + off, d, d));
  dotImages[key] = ctx.getImage();
  return dotImages[key];
}

/** Punkttext einfügen; schrumpft den Punktabstand, falls maxWidth sonst überschritten wird. */
function addDots(stack, text, pitch, hex, maxWidth) {
  const p = maxWidth ? fitPitch(text, maxWidth, pitch) : pitch;
  const size = dotTextSize(text, p);
  const img = stack.addImage(dotImage(text, p, hex));
  img.imageSize = new Size(size.width, size.height);
  return img;
}

function addRedDot(stack, size) {
  const dot = stack.addStack();
  dot.size = new Size(size, size);
  dot.cornerRadius = size / 2;
  dot.backgroundColor = ink(INK.red);
  return dot;
}

/** Farbe der Countdown-Punkte: nah = weiß, fern/offen = grau. */
function countdownInk(days) {
  const u = urgency(days);
  return u === "imminent" || u === "soon" ? INK.fg : INK.dim;
}

function addHeader(widget, state, title) {
  const row = widget.addStack();
  row.layoutHorizontally();
  row.centerAlignContent();
  addText(row, title, mono(10, true), INK.dim);
  row.addSpacer();
  if (state.stale) {
    addRedDot(row, 5);
    row.addSpacer(4);
    addText(row, state.stamp, mono(10), INK.dim);
  } else if (state.stamp) {
    addText(row, state.stamp, mono(10), INK.faint);
  }
}

// ── Mittel (Hauptgröße) und Groß: die drei nächsten Termine ─────────

function addFeaturedRow(widget, entry, o) {
  const row = widget.addStack();
  row.layoutHorizontally();
  row.centerAlignContent();
  row.url = yahooQuoteURL(entry.symbol);

  // Ticker + Firmenname
  const left = row.addStack();
  left.layoutVertically();
  left.size = new Size(o.leftWidth, 0);
  addDots(left, entry.symbol, o.pitch, INK.fg, o.leftWidth);
  left.addSpacer(o.gap);
  addText(left, entry.name ? entry.name.toUpperCase() : " ", mono(o.caption), INK.dim);
  row.addSpacer(8);

  // Datum (Punkte) + Wochentag/Uhrzeit in deutscher Zeit
  const mid = row.addStack();
  mid.layoutVertically();
  addDots(mid, entry.date ? dotDate(entry.date) : "--", o.pitch, entry.date ? INK.fg : INK.dim);
  mid.addSpacer(o.gap);
  addText(mid, rowCaption(entry), mono(o.caption), INK.dim);
  row.addSpacer();

  // Countdown, rechtsbündig; roter Punkt für heute/morgen
  const cd = countdownParts(entry.days);
  const right = row.addStack();
  right.layoutVertically();
  right.size = new Size(o.rightWidth, 0);
  const top = right.addStack();
  top.layoutHorizontally();
  top.centerAlignContent();
  top.addSpacer();
  if (urgency(entry.days) === "imminent") {
    addRedDot(top, o.pitch * 3);
    top.addSpacer(5);
  }
  addDots(top, cd.big, o.countPitch, countdownInk(entry.days), o.rightWidth - (urgency(entry.days) === "imminent" ? o.pitch * 3 + 5 : 0));
  right.addSpacer(o.gap);
  const bottom = right.addStack();
  bottom.layoutHorizontally();
  bottom.addSpacer();
  addText(bottom, cd.small || " ", mono(o.caption), INK.dim);
}

function addCompactRow(widget, entry) {
  const row = widget.addStack();
  row.layoutHorizontally();
  row.centerAlignContent();
  row.url = yahooQuoteURL(entry.symbol);
  const sym = row.addStack();
  sym.size = new Size(72, 0);
  addText(sym, entry.symbol, mono(11, true), INK.fg);
  sym.addSpacer();
  const date = entry.date ? `${entry.estimated ? "~" : ""}${dotDate(entry.date)}` : "--";
  addText(row, date, mono(11), INK.dim);
  row.addSpacer();
  const cd = countdownParts(entry.days);
  addText(row, cd.small ? `${cd.big} ${cd.small}` : cd.big, mono(11), INK.dim);
}

function buildList(widget, entries, state, large) {
  widget.setPadding(large ? 16 : 12, 16, large ? 14 : 11, 16);
  addHeader(widget, state, large ? "EARNINGS" : "NÄCHSTE QUARTALSZAHLEN");
  widget.addSpacer(large ? 14 : 8);

  const o = large
    ? { pitch: 2.4, countPitch: 2.8, caption: 10, gap: 4, leftWidth: 104, rightWidth: 104 }
    : { pitch: 1.9, countPitch: 2.2, caption: 9, gap: 3, leftWidth: 88, rightWidth: 84 };
  const featured = entries.slice(0, 3);

  if (featured.length === 0) addText(widget, "KEINE TICKER EINGETRAGEN", mono(11), INK.dim);
  featured.forEach((entry, i) => {
    if (i > 0) widget.addSpacer(large ? 16 : 7);
    addFeaturedRow(widget, entry, o);
  });

  const rest = large ? entries.slice(3) : [];
  if (rest.length > 0) {
    widget.addSpacer(18);
    addText(widget, "DANACH", mono(9, true), INK.faint);
    widget.addSpacer(5);
    const maxRest = 6;
    rest.slice(0, maxRest).forEach((entry, i) => {
      if (i > 0) widget.addSpacer(4);
      addCompactRow(widget, entry);
    });
    if (rest.length > maxRest) {
      widget.addSpacer(4);
      addText(widget, `+${rest.length - maxRest} WEITERE`, mono(9), INK.faint);
    }
  }
  widget.addSpacer();
  if (large) addText(widget, "ZEITEN IN DEUTSCHER ZEIT", mono(8), INK.faint);
  if (featured[0]) widget.url = yahooQuoteURL(featured[0].symbol);
}

// ── Klein: der nächste Termin, darunter der übernächste ─────────────

function buildSmall(widget, entries, state) {
  widget.setPadding(14, 14, 12, 14);
  addHeader(widget, state, "EARNINGS");
  widget.addSpacer();

  const first = entries[0];
  if (!first) {
    addText(widget, "KEINE TICKER", mono(11), INK.dim);
    widget.addSpacer();
    return;
  }
  widget.url = yahooQuoteURL(first.symbol);
  addDots(widget, first.symbol, 2.6, INK.fg, 128);
  widget.addSpacer(3);
  if (first.name) addText(widget, first.name.toUpperCase(), mono(9), INK.dim);
  widget.addSpacer(8);

  const cd = countdownParts(first.days);
  const cRow = widget.addStack();
  cRow.layoutHorizontally();
  cRow.bottomAlignContent();
  if (urgency(first.days) === "imminent") {
    addRedDot(cRow, 7);
    cRow.addSpacer(5);
  }
  addDots(cRow, cd.big, 3, countdownInk(first.days), 110);
  if (cd.small) {
    cRow.addSpacer(5);
    addText(cRow, cd.small, mono(9), INK.dim);
  }
  widget.addSpacer(6);
  addDots(widget, first.date ? dotDate(first.date) : "--", 1.7, INK.fg);
  widget.addSpacer(3);
  addText(widget, rowCaption(first), mono(8), INK.dim);

  const second = entries[1];
  if (second && second.date) {
    widget.addSpacer(6);
    const s = countdownParts(second.days);
    addText(widget, `${second.symbol} · ${s.small ? `${s.big} ${s.small}` : s.big}`, mono(9), INK.faint);
  }
}

// ── Main ───────────────────────────────────────────────────────────

async function main() {
  const now = new Date();
  const symbols = parseTickers(args.widgetParameter, TICKERS);
  const cache = readCache();
  const { entries: raw, cache: newCache } = await loadAll(symbols, scriptableFetch, cache, now.getTime());
  writeCache(newCache);

  const entries = sortEntries(raw, localISODate(now));
  const staleEntries = entries.filter((e) => e.stale);
  const anyError = entries.some((e) => e.error);
  const oldest = staleEntries.reduce((min, e) => Math.min(min, e.fetchedAt || now.getTime()), now.getTime());
  const state = {
    stale: staleEntries.length > 0 || anyError,
    stamp: staleEntries.length > 0 ? `Stand ${formatStamp(oldest, now)}` : anyError ? "offline" : formatStamp(now.getTime(), now),
  };

  const family = config.widgetFamily || "medium";
  const widget = new ListWidget();
  widget.refreshAfterDate = nextRefreshDate(now);

  widget.backgroundColor = ink(INK.bg);
  if (family.startsWith("accessory")) {
    // Bewusst kein Sperrbildschirm-Widget: nur Hinweis.
    addText(widget, "NUR FÜR DEN HOME-BILDSCHIRM", mono(10), INK.fg);
  } else {
    if (family === "small") buildSmall(widget, entries, state);
    else buildList(widget, entries, state, family === "large" || family === "extraLarge");
  }

  if (config.runsInWidget) {
    Script.setWidget(widget);
  } else if (family === "small") {
    await widget.presentSmall();
  } else if (family === "large") {
    await widget.presentLarge();
  } else {
    await widget.presentMedium();
  }
  Script.complete();
}

// Export für Tests (Node). In Scriptable ist `module` ebenfalls vorhanden – harmlos.
if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    parseTickers,
    localISODate,
    daysBetween,
    urgency,
    zonedParts,
    releaseTime,
    DOT_GLYPHS,
    normalizeDotText,
    layoutDotText,
    dotTextSize,
    fitPitch,
    dotDate,
    countdownParts,
    rowCaption,
    isUSTicker,
    cleanCompanyName,
    extractYahooEarnings,
    parseEnglishDate,
    extractStockAnalysisEarnings,
    yahooQuoteURL,
    stockAnalysisDataURL,
    fetchEarnings,
    mapLimit,
    mergeWithCache,
    loadAll,
    prepareEntry,
    sortEntries,
    nextRefreshDate,
    formatStamp,
  };
}

// Nur in Scriptable starten, nicht beim Import in Node.
if (typeof Script !== "undefined" && typeof config !== "undefined") {
  main().catch((e) => {
    console.error(e);
    const w = new ListWidget();
    w.addText("Fehler: " + e.message).font = Font.systemFont(11);
    if (config.runsInWidget) Script.setWidget(w);
    Script.complete();
  });
}
