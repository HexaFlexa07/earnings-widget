// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: deep-gray; icon-glyph: calendar-alt;

/*
 * Earnings widget for Scriptable (iOS)
 * Shows the next three earnings dates of a fixed list of stocks,
 * with the time in the device's local time zone. Black and white, dot-matrix font.
 * Made for the medium widget size on the home screen.
 *
 * Data source: Yahoo Finance (quote page, no API key; first
 * de.finance.yahoo.com, then finance.yahoo.com), fallback: StockAnalysis.com for US tickers and
 * some European/Canadian exchanges. No server, no key needed.
 */

// ═══════════════════════════════════════════════════════════════════
//  YOUR STOCKS – enter the tickers here (Yahoo notation)
//  Examples: "AAPL", "MSFT", "SAP.DE" (Xetra), "BRK-B"
//  Alternatively enter them as the widget parameter: AAPL, MSFT, NVDA
// ═══════════════════════════════════════════════════════════════════
const TICKERS = ["AAPL", "MSFT", "NVDA", "AMZN", "GOOGL"];

// How often the widget should fetch new data (hours). iOS ultimately
// decides on its own when to refresh – this is only a request.
const REFRESH_HOURS = 4;

// Countdowns within this many days are white, later ones gray.
const HIGHLIGHT_DAYS = 7;

// ───────────────────────────────────────────────────────────────────
//  Nothing below this line needs to be changed.
// ───────────────────────────────────────────────────────────────────

const USER_AGENT =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 " +
  "(KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const CACHE_FILE = "earnings-widget-cache.json";
const FETCH_CONCURRENCY = 2;
// Reuse stored dates for this long instead of reloading every ticker each
// time (dates rarely change; spares Yahoo's rate limit).
const CACHE_MAX_AGE_HOURS = 12;
// On 429/5xx retry once after a short pause (not on network errors).
const RETRY_DELAY_MS = 1500;

// Language of this copy. The build (build.js) generates EarningsWidget.js
// with "en" and EarningsWidget-DE.js with "de" from src/EarningsWidget.js.
const LANGUAGE = "de";

const WEEKDAYS_EN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// Everything the widget shows that depends on the language. Dot-matrix texts
// (months, countdown) may only use characters from DOT_GLYPHS.
const LOCALES = {
  en: {
    title: "NEXT EARNINGS",
    noTickers: "NO TICKERS SET",
    chooseMedium: "PLEASE CHOOSE MEDIUM SIZE",
    weekdays: WEEKDAYS_EN,
    months: MONTHS_EN.map((m) => m.toUpperCase()),
    /** Day and month abbreviation → dot-matrix date: "JAN 28" (US order). */
    dotDate: (day, month) => `${month} ${day}`,
    /** 14, 30 → "2:30 PM" (US 12-hour clock). */
    time: (hour, minute) => formatTime12(hour, minute),
    /** Time below the date: "~4:00 PM" when approximate. */
    releaseTime: (time, approx) => `${approx ? "~" : ""}${time}`,
    estimated: "ESTIMATED",
    timeTbd: "TIME TBD",
    dateTbd: "DATE TBD",
    unknownTicker: "UNKNOWN TICKER",
    noData: "NO DATA",
    countdown: { tbd: "TBD", today: "TODAY", tomorrow: "TOMORROW", days: "DAYS" },
    offline: "OFFLINE",
    asOf: "AS OF",
    missing: (symbols) => `${symbols.join(", ")} MISSING`,
    manyMissing: (count) => `${count} TICKERS MISSING`,
    error: "Error",
  },
  de: {
    title: "NÄCHSTE QUARTALSZAHLEN",
    noTickers: "KEINE TICKER EINGETRAGEN",
    chooseMedium: "BITTE MITTLERE GRÖSSE WÄHLEN",
    weekdays: ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"],
    months: ["JAN", "FEB", "MÄR", "APR", "MAI", "JUN", "JUL", "AUG", "SEP", "OKT", "NOV", "DEZ"],
    /** Day and month abbreviation → dot-matrix date: "28 JAN" (German order). */
    dotDate: (day, month) => `${day} ${month}`,
    /** 14, 30 → "14:30" (24-hour clock). */
    time: (hour, minute) => `${pad2(hour)}:${pad2(minute)}`,
    /** Time below the date: "14:30 UHR", "CA. 22:00 UHR" when approximate. */
    releaseTime: (time, approx) => `${approx ? "CA. " : ""}${time} UHR`,
    estimated: "GESCHÄTZT",
    timeTbd: "ZEIT OFFEN",
    dateTbd: "TERMIN OFFEN",
    unknownTicker: "TICKER UNBEKANNT",
    noData: "KEINE DATEN",
    countdown: { tbd: "OFFEN", today: "HEUTE", tomorrow: "MORGEN", days: "TAGE" },
    offline: "OFFLINE",
    asOf: "STAND",
    missing: (symbols) => `${symbols.join(", ")} ${symbols.length === 1 ? "FEHLT" : "FEHLEN"}`,
    manyMissing: (count) => `${count} TICKER FEHLEN`,
    error: "Fehler",
  },
};
const L = LOCALES[LANGUAGE];

// ═══════════════════════════════════════════════════════════════════
//  Pure functions (no Scriptable APIs, testable with Node)
// ═══════════════════════════════════════════════════════════════════

/** Tickers from the widget parameter ("aapl, msft") or the default list. */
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

/** Local calendar date as "YYYY-MM-DD". */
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

/** Whole calendar days from `fromISO` to `toISO` (negative = past). */
function daysBetween(fromISO, toISO) {
  return Math.round((isoToUTC(toISO) - isoToUTC(fromISO)) / 86400000);
}

/** Urgency for coloring. */
function urgency(days, highlightDays) {
  const limit = highlightDays === undefined ? HIGHLIGHT_DAYS : highlightDays;
  if (days === null || days === undefined || days < 0) return "unknown";
  if (days <= 1) return "imminent";
  if (days <= limit) return "soon";
  return "later";
}

/** The iPhone's current time zone (IANA name, e.g. "America/New_York"). */
function deviceTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch (e) {
    return "UTC";
  }
}

/** 14, 30 → "2:30 PM" (US 12-hour clock). */
function formatTime12(hour, minute) {
  const h = hour % 12 === 0 ? 12 : hour % 12;
  return `${h}:${pad2(minute)} ${hour < 12 ? "AM" : "PM"}`;
}

/** Date and time of a Unix timestamp in a time zone (including DST). */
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
 * Release time in the given time zone (default: the device's), in the
 * language's clock format (EN: "2:30 PM", DE: "14:30").
 * Only for confirmed dates with a timestamp; otherwise null.
 * approx = true when Yahoo probably only means "after market close"
 * (placeholder 16:00 New York) or it is not a US ticker.
 */
function releaseTime(entry, timeZone) {
  if (!entry || entry.estimated !== false || typeof entry.releaseTs !== "number") return null;
  const local = zonedParts(entry.releaseTs, timeZone || deviceTimeZone());
  let approx = !isUSTicker(entry.symbol);
  if (!approx) {
    const ny = zonedParts(entry.releaseTs, "America/New_York");
    approx = ny.hour === 16 && ny.minute === 0;
  }
  return { time: L.time(local.hour, local.minute), approx };
}

// ── Dot-matrix font (own 5×7 bitmap, no font file needed) ──
// Each row of a glyph: "#" = dot, "." = empty. Width is free per glyph.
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

/** Upper case, ß → SS, unknown characters → "?". */
function normalizeDotText(text) {
  return Array.from(String(text == null ? "" : text).replace(/ß/g, "SS").toUpperCase())
    .map((ch) => (DOT_GLYPHS[ch] ? ch : "?"))
    .join("");
}

/**
 * Text → dot grid. Returns the width in columns (1 empty column between
 * glyphs), the height (7) and the list of set dots [x, y].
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

/** Size of the dot image in points (pt) at the given dot pitch. */
function dotTextSize(text, pitch) {
  const { cols, rows } = layoutDotText(text);
  return { width: cols * pitch, height: rows * pitch };
}

/** Dot pitch so that `text` is at most `maxWidth` pt wide. */
function fitPitch(text, maxWidth, pitch) {
  const { cols } = layoutDotText(text);
  if (cols === 0) return pitch;
  return Math.min(pitch, Math.floor((maxWidth / cols) * 100) / 100);
}

/** "2027-01-28" → "JAN 28" (EN) / "28 JAN" (DE), for the dot matrix. */
function dotDate(iso) {
  if (!isISODate(iso)) return "--";
  const d = new Date(isoToUTC(iso));
  return L.dotDate(d.getUTCDate(), L.months[d.getUTCMonth()]);
}

/** Countdown for the dot matrix: big (dots) + small (label). */
function countdownParts(days) {
  if (days === null || days === undefined || days < 0) return { big: "--", small: L.countdown.tbd };
  if (days === 0) return { big: L.countdown.today, small: "" };
  if (days === 1) return { big: L.countdown.tomorrow, small: "" };
  return { big: String(days), small: L.countdown.days };
}

/**
 * Small line below the date: "THU · 4:30 PM", "THU · ~4:00 PM", "THU · ESTIMATED" …
 * (DE: "DO · 22:30 UHR", "DO · CA. 22:00 UHR", "DO · GESCHÄTZT" …)
 */
function rowCaption(entry, timeZone) {
  if (entry.notFound) return L.unknownTicker;
  if (entry.error) return L.noData;
  if (!entry.date) return L.dateTbd;
  const rt = releaseTime(entry, timeZone);
  // With a confirmed time, the weekday is the one in the local time zone.
  const iso = rt ? zonedParts(entry.releaseTs, timeZone || deviceTimeZone()).iso : entry.date;
  const wd = L.weekdays[new Date(isoToUTC(iso)).getUTCDay()].toUpperCase();
  if (entry.estimated) return `${wd} · ${L.estimated}`;
  if (!rt) return `${wd} · ${L.timeTbd}`;
  return `${wd} · ${L.releaseTime(rt.time, rt.approx)}`;
}

/** Tickers without an exchange suffix (".DE", ".L" …) count as US tickers. */
function isUSTicker(symbol) {
  return !symbol.includes(".");
}

/** "Apple Inc." → "Apple", extra whitespace removed. */
function cleanCompanyName(name) {
  if (typeof name !== "string") return "";
  let n = name.replace(/\s+/g, " ").trim();
  const suffix =
    /[,\s]+(Inc\.?|Incorporated|Corporation|Corp\.?|Company|Co\.?|Ltd\.?|Limited|plc|PLC|AG|SE|N\.V\.|NV|S\.A\.|SA|PBC|Holdings?|Group|Class [A-C])$/;
  for (let i = 0; i < 3 && suffix.test(n); i++) n = n.replace(suffix, "").replace(/[\s,&]+$/, "").trim();
  return n || name.trim();
}

function unescapeHtmlAttr(s) {
  return s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}

/** Calendar day of a Yahoo date object ({raw, fmt}). */
function yahooDateISO(obj) {
  if (!obj) return null;
  if (isISODate(obj.fmt)) return obj.fmt;
  if (typeof obj.raw === "number") {
    // Without fmt: day in New York (UTC-5 is enough for the date boundary).
    return new Date(obj.raw * 1000 - 5 * 3600 * 1000).toISOString().slice(0, 10);
  }
  return null;
}

/**
 * Reads the embedded quoteSummary block from a Yahoo quote page
 * (https://finance.yahoo.com/quote/XYZ/ or de.finance.yahoo.com). Returns null when the
 * page does not contain the data (e.g. consent page, layout change).
 */
function extractYahooEarnings(html, symbol, timeZone) {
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
    // Time only for confirmed dates; estimates carry placeholder times.
    const confirmedTs = first && estimated === false && typeof first.raw === "number" ? first.raw : null;
    return {
      symbol,
      name,
      // With a confirmed time, the calendar day in the local time zone counts.
      date: first ? (confirmedTs !== null ? zonedParts(confirmedTs, timeZone || deviceTimeZone()).iso : first.iso) : null,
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
 * Reads the date and "confirmed/estimated" from StockAnalysis' SvelteKit JSON
 * (https://stockanalysis.com/stocks/xyz/__data.json or
 * https://stockanalysis.com/quote/etr/SAP/__data.json).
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
  // The company name is in a different node than the date.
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

/**
 * StockAnalysis answers unknown tickers with HTTP 200: US pages with a
 * SvelteKit error node (status 404), exchange pages with a redirect to the
 * symbol lookup. Both count as 404.
 */
function stockAnalysisNotFound(json) {
  let doc;
  try {
    doc = JSON.parse(json);
  } catch (e) {
    return false;
  }
  if (!doc || typeof doc !== "object") return false;
  if (doc.type === "redirect") return /^\/symbol-lookup\b/.test(String(doc.location || ""));
  const nodes = Array.isArray(doc.nodes) ? doc.nodes : [];
  return nodes.some((n) => n && n.type === "error" && n.status === 404);
}

/**
 * finance.yahoo.com redirects some unknown tickers via 302 to the symbol
 * lookup; after the redirect comes HTTP 200. That counts as 404.
 */
function yahooNotFound(html) {
  return typeof html === "string" && /<link rel="canonical" href="https:\/\/[a-z.]*finance\.yahoo\.com\/lookup\//.test(html);
}

function yahooQuoteURL(symbol, host = "finance.yahoo.com") {
  return `https://${host}/quote/${encodeURIComponent(symbol)}/`;
}

// Yahoo suffix → StockAnalysis exchange code (verified exchanges only).
const STOCKANALYSIS_EXCHANGES = { DE: "etr", F: "etr", L: "lon", PA: "epa", AS: "ams", SW: "swx", MI: "bit", TO: "tsx" };

/** StockAnalysis data URL, or null when the exchange is not covered. */
function stockAnalysisDataURL(symbol) {
  if (isUSTicker(symbol)) {
    return `https://stockanalysis.com/stocks/${encodeURIComponent(symbol.toLowerCase().replace(/-/g, "."))}/__data.json`;
  }
  const dot = symbol.lastIndexOf(".");
  const exchange = STOCKANALYSIS_EXCHANGES[symbol.slice(dot + 1).toUpperCase()];
  if (!exchange) return null;
  return `https://stockanalysis.com/quote/${exchange}/${encodeURIComponent(symbol.slice(0, dot).toUpperCase())}/__data.json`;
}

/** Is a second attempt worth it? (rate limit, server error) */
function isRetryable(status) {
  return status === 429 || (typeof status === "number" && status >= 500);
}

/**
 * Fetches the next date for a ticker: de.finance.yahoo.com (half the size
 * of the .com page, same data), then finance.yahoo.com, then
 * StockAnalysis (if the exchange is covered). Each source gets a second
 * attempt after `sleep(RETRY_DELAY_MS)` on 429/5xx; network errors and
 * timeouts move on to the next source without a pause. After a 429 from
 * de.finance.yahoo.com, finance.yahoo.com is skipped.
 * fetchText(url) → Promise<{status, body}>; sleep(ms) → Promise
 * Throws when no source returns data; {notFound: true} when all report 404.
 */
async function fetchEarnings(symbol, fetchText, sleep) {
  const statuses = [];
  let firstError = null;
  let rateLimited = false;
  async function once(url, extract, isNotFound) {
    try {
      const res = await fetchText(url);
      const status = res.status === 200 && isNotFound && isNotFound(res.body) ? 404 : res.status;
      if (status === 429) rateLimited = true;
      return { status, entry: res.status === 200 ? extract(res.body, symbol) : null };
    } catch (e) {
      firstError = firstError || e;
      return { status: null, entry: null };
    }
  }
  async function attempt(url, extract, isNotFound) {
    let r = await once(url, extract, isNotFound);
    if (!r.entry && isRetryable(r.status) && sleep) {
      await sleep(RETRY_DELAY_MS);
      r = await once(url, extract, isNotFound);
    }
    statuses.push(r.status);
    return r.entry;
  }

  let entry = await attempt(yahooQuoteURL(symbol, "de.finance.yahoo.com"), extractYahooEarnings, yahooNotFound);
  if (!entry && statuses[0] !== 404 && !rateLimited) entry = await attempt(yahooQuoteURL(symbol), extractYahooEarnings, yahooNotFound);
  const saURL = stockAnalysisDataURL(symbol);
  if (!entry && saURL) entry = await attempt(saURL, extractStockAnalysisEarnings, stockAnalysisNotFound);
  if (entry) return entry;

  if (statuses.every((s) => s === 404)) {
    return { symbol, name: "", date: null, estimated: null, notFound: true, source: null };
  }
  throw firstError || new Error(`No data for ${symbol} (HTTP ${statuses.join("/")})`);
}

/** Like Promise.all over items, but at most `limit` at a time. */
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
 * Combines fresh results with the cache.
 * results: [{symbol, ok, entry?, reused?}] – failures are replaced by the
 * last good answer (stale: true); reused = the cache was fresh enough.
 * Returns the new entries + the new cache.
 */
function mergeWithCache(results, cache, nowMs) {
  const bySymbol = Object.assign({}, (cache && cache.bySymbol) || {});
  const entries = results.map((r) => {
    if (r.reused) return Object.assign({}, bySymbol[r.symbol], { stale: false });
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

/** May the stored entry be used without a new fetch? */
function isCacheFresh(cached, nowMs, maxAgeHours) {
  const maxAge = (maxAgeHours === undefined ? CACHE_MAX_AGE_HOURS : maxAgeHours) * 3600 * 1000;
  if (!cached || typeof cached.fetchedAt !== "number" || nowMs - cached.fetchedAt >= maxAge) return false;
  // A date that has passed in the meantime needs the next one: reload.
  return !(isISODate(cached.date) && cached.date < localISODate(new Date(nowMs)));
}

/**
 * Loads all tickers (in parallel, limited), uses fresh cache entries without
 * fetching and falls back to the cache per ticker when the fetch fails.
 * opts: {sleep, maxAgeHours}
 */
async function loadAll(symbols, fetchText, cache, nowMs, opts) {
  const o = opts || {};
  const bySymbol = (cache && cache.bySymbol) || {};
  const results = await mapLimit(symbols, FETCH_CONCURRENCY, async (symbol) => {
    if (isCacheFresh(bySymbol[symbol], nowMs, o.maxAgeHours)) return { symbol, reused: true };
    try {
      return { symbol, ok: true, entry: await fetchEarnings(symbol, fetchText, o.sleep) };
    } catch (e) {
      return { symbol, ok: false, error: String((e && e.message) || e) };
    }
  });
  return mergeWithCache(results, cache, nowMs);
}

/**
 * Adds the days until the date (relative to todayISO, a date in `timeZone`).
 * With a confirmed release time the calendar day is recomputed in `timeZone`
 * (cached entries may come from another zone). Past dates count as "TBD"
 * (the next one is not known yet).
 */
function prepareEntry(entry, todayISO, timeZone) {
  let date = entry.date;
  if (entry.estimated === false && typeof entry.releaseTs === "number") {
    date = zonedParts(entry.releaseTs, timeZone || deviceTimeZone()).iso;
  }
  let days = isISODate(date) ? daysBetween(todayISO, date) : null;
  if (days !== null && days < 0) {
    days = null;
    date = null;
  }
  return Object.assign({}, entry, { date, days });
}

/** Sorting: next date first, same day by time (without time after), unknown last. */
function sortEntries(entries, todayISO, timeZone) {
  const releaseOrder = (e) => (typeof e.releaseTs === "number" ? e.releaseTs : Infinity);
  return entries
    .map((e) => prepareEntry(e, todayISO, timeZone))
    .sort((a, b) => {
      if (a.days === null && b.days === null) return a.symbol.localeCompare(b.symbol);
      if (a.days === null) return 1;
      if (b.days === null) return -1;
      return a.days - b.days || releaseOrder(a) - releaseOrder(b) || a.symbol.localeCompare(b.symbol);
    });
}

/** Next refresh: in REFRESH_HOURS, at the latest shortly after midnight (countdown). */
function nextRefreshDate(now, hours) {
  const h = hours === undefined ? REFRESH_HOURS : hours;
  const inHours = new Date(now.getTime() + h * 3600 * 1000);
  const afterMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 5, 0);
  return inHours < afterMidnight ? inHours : afterMidnight;
}

/** "2:05 PM", or "Mon 2:05 PM" when not from today (DE: "14:05", "Mo 14:05"). */
function formatStamp(ms, now) {
  const d = new Date(ms);
  const time = L.time(d.getHours(), d.getMinutes());
  return localISODate(d) === localISODate(now) ? time : `${L.weekdays[d.getDay()]} ${time}`;
}

/**
 * Header on the right: timestamp when everything loaded; "MSFT MISSING" or
 * "3 TICKERS MISSING" (DE: "MSFT FEHLT", "3 TICKER FEHLEN") when single fetches failed (data possibly from the
 * cache); "OFFLINE" only when nothing at all could be loaded fresh.
 * Tickers without a date (e.g. fresh IPOs) are not an error.
 */
function statusLabel(entries, nowMs, now) {
  const failed = entries.filter((e) => e.stale || e.error);
  if (failed.length === 0) return { warn: false, text: formatStamp(nowMs, now) };
  if (failed.length === entries.length) {
    const cached = failed.filter((e) => typeof e.fetchedAt === "number");
    if (cached.length === 0) return { warn: true, text: L.offline };
    const oldest = Math.min(...cached.map((e) => e.fetchedAt));
    return { warn: true, text: `${L.offline} · ${L.asOf} ${formatStamp(oldest, now).toUpperCase()}` };
  }
  if (failed.length <= 2) return { warn: true, text: L.missing(failed.map((e) => e.symbol)) };
  return { warn: true, text: L.manyMissing(failed.length) };
}

// ═══════════════════════════════════════════════════════════════════
//  Scriptable: network, cache, rendering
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

function scriptableSleep(ms) {
  return new Promise((resolve) => Timer.schedule(ms, false, resolve));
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
    console.warn(`Cache not readable: ${e}`);
  }
  return { version: 1, bySymbol: {} };
}

function writeCache(cache) {
  try {
    FileManager.local().writeString(cachePath(), JSON.stringify(cache));
  } catch (e) {
    console.warn(`Cache not writable: ${e}`);
  }
}

// ── Look: black/white with dot matrix, one red signal (Nothing-inspired) ──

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

/** Draws text as round dots (at screen resolution, so sharp at @3x). */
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

/** Adds dot text; shrinks the dot pitch if maxWidth would otherwise be exceeded. */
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

/** Color of the countdown dots: near = white, far/TBD = gray. */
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
  if (state.warn) {
    addRedDot(row, 5);
    row.addSpacer(4);
    addText(row, state.text, mono(10), INK.dim);
  } else {
    addText(row, state.text, mono(10), INK.faint);
  }
}

// ── Medium: the next three dates ────────────────────────────────────

function addFeaturedRow(widget, entry, o) {
  const row = widget.addStack();
  row.layoutHorizontally();
  row.centerAlignContent();
  row.url = yahooQuoteURL(entry.symbol);

  // Ticker + company name
  const left = row.addStack();
  left.layoutVertically();
  left.size = new Size(o.leftWidth, 0);
  addDots(left, entry.symbol, o.pitch, INK.fg, o.leftWidth);
  left.addSpacer(o.gap);
  addText(left, entry.name ? entry.name.toUpperCase() : " ", mono(o.caption), INK.dim);
  row.addSpacer(8);

  // Date (dots) + weekday/time in the local time zone
  const mid = row.addStack();
  mid.layoutVertically();
  addDots(mid, entry.date ? dotDate(entry.date) : "--", o.pitch, entry.date ? INK.fg : INK.dim);
  mid.addSpacer(o.gap);
  addText(mid, rowCaption(entry, deviceTimeZone()), mono(o.caption), INK.dim);
  row.addSpacer();

  // Countdown, right-aligned; red dot for today/tomorrow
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

function buildList(widget, entries, state) {
  widget.setPadding(12, 16, 11, 16);
  addHeader(widget, state, L.title);
  widget.addSpacer(8);

  const o = { pitch: 1.9, countPitch: 2.2, caption: 9, gap: 3, leftWidth: 88, rightWidth: 84 };
  const featured = entries.slice(0, 3);

  if (featured.length === 0) addText(widget, L.noTickers, mono(11), INK.dim);
  featured.forEach((entry, i) => {
    if (i > 0) widget.addSpacer(7);
    addFeaturedRow(widget, entry, o);
  });
  widget.addSpacer();
  if (featured[0]) widget.url = yahooQuoteURL(featured[0].symbol);
}

// ── Main ───────────────────────────────────────────────────────────

async function main() {
  const now = new Date();
  const family = (config.runsInWidget && config.widgetFamily) || "medium";
  const widget = new ListWidget();
  widget.refreshAfterDate = nextRefreshDate(now);
  widget.backgroundColor = ink(INK.bg);

  if (family === "medium") {
    const symbols = parseTickers(args.widgetParameter, TICKERS);
    const { entries: raw, cache: newCache } = await loadAll(symbols, scriptableFetch, readCache(), now.getTime(), { sleep: scriptableSleep });
    writeCache(newCache);

    const entries = sortEntries(raw, localISODate(now), deviceTimeZone());
    buildList(widget, entries, statusLabel(entries, now.getTime(), now));
  } else {
    addText(widget, L.chooseMedium, mono(10), INK.fg).lineLimit = 3;
  }

  if (config.runsInWidget) {
    Script.setWidget(widget);
  } else {
    await widget.presentMedium();
  }
  Script.complete();
}

// Export for tests (Node). Scriptable also has `module` – harmless.
if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    LANGUAGE,
    LOCALES,
    parseTickers,
    localISODate,
    daysBetween,
    urgency,
    zonedParts,
    deviceTimeZone,
    formatTime12,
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
    isRetryable,
    isCacheFresh,
    loadAll,
    prepareEntry,
    sortEntries,
    nextRefreshDate,
    formatStamp,
    statusLabel,
  };
}

// Only run in Scriptable, not when imported in Node.
if (typeof Script !== "undefined" && typeof config !== "undefined") {
  main().catch((e) => {
    console.error(e);
    const w = new ListWidget();
    w.addText(`${L.error}: ${e.message}`).font = Font.systemFont(11);
    if (config.runsInWidget) Script.setWidget(w);
    Script.complete();
  });
}
