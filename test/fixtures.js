"use strict";
// Test data in the format of the real sources (shortened, values made up or as of Dec 2026).

/**
 * Yahoo quote page: SvelteKit embeds the quoteSummary response as
 * <script type="application/json" data-sveltekit-fetched …>; "body" is
 * a JSON string inside the JSON.
 */
function yahooPage(symbol, { earningsDate, isEstimate, longName, shortName, quoteType = "EQUITY" } = {}) {
  const result = { price: { maxAge: 1, longName, shortName, quoteType } };
  if (earningsDate) {
    result.calendarEvents = {
      maxAge: 1,
      earnings: {
        earningsDate: earningsDate.map((raw) => ({ raw, fmt: fmtNewYork(raw) })),
        earningsCallDate: [],
        isEarningsDateEstimate: isEstimate,
      },
    };
  }
  const body = JSON.stringify({ quoteSummary: { result: [result], error: null } });
  const outer = JSON.stringify({ status: 200, statusText: "OK", headers: {}, body });
  return [
    "<!doctype html><html><head><title>Yahoo</title></head><body>",
    '<script type="application/json" data-sveltekit-fetched data-url="https://query1.finance.yahoo.com/v7/finance/spark?symbols=X&amp;range=1d" data-ttl="1">{"status":200,"statusText":"OK","headers":{},"body":"{}"}</script>',
    `<script type="application/json" data-sveltekit-fetched data-url="https://query1.finance.yahoo.com/v10/finance/quoteSummary/${symbol}?formatted=true&amp;modules=calendarEvents%2Cprice&amp;lang=en-US" data-hash="abc123" data-ttl="1">${outer}</script>`,
    "</body></html>",
  ].join("\n");
}

function fmtNewYork(raw) {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(raw * 1000));
  return p; // en-CA → YYYY-MM-DD
}

/** StockAnalysis __data.json (SvelteKit "devalue": objects point into the data array by index). */
function stockAnalysisData({ name = "Apple", earningsDate = "Jan 28, 2027", label = "Est. Earnings" } = {}) {
  return JSON.stringify({
    type: "data",
    nodes: [
      { type: "data", data: [{ session: 1 }, null], uses: {} },
      { type: "data", data: [{ info: 1 }, { symbol: 2, name: 3, nameFull: 4 }, "AAPL", name, `${name} Inc.`], uses: {} },
      { type: "data", data: [{ marketCap: 1, earningsDate: 2, earningsDateLabel: 3 }, "4.91T", earningsDate, label], uses: {} },
    ],
  });
}

const CONSENT_PAGE = '<!doctype html><html><body><form action="https://consent.yahoo.com/v2/collectConsent">Bevor Sie weitergehen</form></body></html>';

module.exports = { yahooPage, stockAnalysisData, CONSENT_PAGE };
