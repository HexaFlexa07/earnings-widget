# Earnings Widget for Scriptable (iOS)

A [Scriptable](https://scriptable.app) script for an iPhone home-screen widget: it shows the **next three earnings dates** of your stocks, each with company, date, time (in your local time zone) and a countdown. Built for the **medium widget size**: full width, two app rows tall, a good fit for the free space above the dock.

The look is black and white, with a dot-matrix font and a single red dot as a signal (inspired by Nothing's design):

```
NEXT EARNINGS                              2:05 PM

MSFT            JAN 27                ● TOMORROW
MICROSOFT       WED · 4:30 PM

AAPL            JAN 28                         2
APPLE           THU · ESTIMATED             DAYS

GOOGL           FEB 2                          7
ALPHABET        TUE · ~4:00 PM              DAYS
```

(Times shown for a phone set to New York time. The capital letters in the first line of each entry are dot matrix; below them is small gray monospace text. The dot next to "TOMORROW" is red.)

- **Dot matrix:** ticker, date and countdown are drawn as round dots. The font is a small 5×7 bitmap inside the script, so **no font needs to be installed**. The dots are drawn at screen resolution and stay sharp.
- **Sorted:** the next date is at the top. Tickers without a known date move to the end.
- **Countdown:** "TODAY" and "TOMORROW" get a red dot. Dates within the next 7 days are white, later ones gray. Days are counted in your local time zone.
- **Time in your local time zone**, whatever your iPhone is set to, in US 12-hour format, e.g. "THU · 4:30 PM". The conversion handles daylight saving time, including the weeks in March and October/November when the US and Europe switch on different dates. If the source only says "after market close" (4:00 PM New York), the time is shown as approximate, e.g. "~4:00 PM" in New York or "~10:00 PM" in Berlin.
- **Confirmed or estimated:** estimated dates show "ESTIMATED" instead of a time.
- **Readable in every mode:** the black background with white text stays black in light mode too. On a tinted or clear home screen the light text stays readable.
- **Tapping** opens the stock's Yahoo Finance page.

The examples in this README show the English version. There is also a German version with the same behavior.

## English or German

The repo contains two ready-to-copy scripts. Pick one; each is a single, self-contained file:

| File | Language | Example row |
|---|---|---|
| [`EarningsWidget.js`](EarningsWidget.js) | English: US 12-hour times, month before day | `JAN 27` · `WED · 4:30 PM` · `TOMORROW` |
| [`EarningsWidget-DE.js`](EarningsWidget-DE.js) | German: 24-hour times, day before month | `27 JAN` · `MI · 22:30 UHR` · `MORGEN` |

Both work identically apart from the labels and the date and time format. The German version shows e.g. "NÄCHSTE QUARTALSZAHLEN" as the title, "GESCHÄTZT" for estimated dates, "CA. 22:00 UHR" for approximate times, "HEUTE"/"MORGEN" and "TAGE" in the countdown, and "MSFT FEHLT" or "OFFLINE · STAND MO 14:05" in the status line. Both show times in your iPhone's local time zone.

You can install both side by side, e.g. as two scripts for two widgets. They share the stored data (the cache), so whichever runs second reuses what the first one loaded.

## Installation

1. **Install Scriptable:** free in the App Store ("Scriptable" by Simon B. Støvring).
2. **Add the script**, either way:
   - **Copy and paste:** open Scriptable and tap **＋** in the top right. Tap the title at the top and name the script, e.g. **Earnings**. Copy the full contents of [`EarningsWidget.js`](EarningsWidget.js) for English or [`EarningsWidget-DE.js`](EarningsWidget-DE.js) for German (on GitHub: open the file, then "Copy raw file") and paste it into the empty script.
   - **iCloud Drive:** save [`EarningsWidget.js`](EarningsWidget.js) or [`EarningsWidget-DE.js`](EarningsWidget-DE.js) (optionally renamed, e.g. `Earnings.js`) into the **Scriptable** folder in iCloud Drive (Files app → iCloud Drive → Scriptable). It then shows up in Scriptable's script list.
3. **Enter your stocks:** the list is at the very top of the script:
   ```js
   const TICKERS = ["AAPL", "MSFT", "NVDA", "AMZN", "GOOGL"];
   ```
   Replace the examples with your tickers (see [Ticker notation](#ticker-notation)). Then tap **Done**.
4. **Test run:** tap the script in Scriptable. It loads the data and shows a preview of the widget.
5. **Add the widget:** on the home screen, long-press an empty spot, then choose **Edit → Add Widget** in the top left. Search for **Scriptable** and pick the **medium size** (wide, two rows tall). Drag the widget into the free gap above the dock.
6. **Set up the widget:** long-press the new widget and choose **Edit Widget**:
   - **Script:** choose *Earnings*.
   - **When Interacting:** doesn't matter. Tapping the widget opens the stock's Yahoo page anyway.
   - **Parameter:** optional, see below.

To update to a newer version, replace the script's contents the same way, using the same language file as before. Stored data is kept.

## Changing stocks

There are two ways:

- **In the code:** edit the `TICKERS` list at the top of the script (see step 3).
- **Without code, via the widget parameter:** long-press the widget, choose **Edit Widget** and enter the tickers separated by commas under **Parameter**, e.g. `AAPL, MSFT, SAP.DE`. If the parameter is set, it replaces the list in the code. If it is empty, the list in the code applies again. This also lets you have several widgets with different lists.

### Ticker notation

Use the notation of [Yahoo Finance](https://finance.yahoo.com):

| Stock | Ticker |
|---|---|
| US stocks | `AAPL`, `MSFT`, `NVDA` |
| Berkshire Class B | `BRK-B` |
| German stocks (Xetra) | `SAP.DE`, `SIE.DE`, `ALV.DE` |
| London, Paris, Amsterdam … | `SHEL.L`, `MC.PA`, `ASML.AS` |

Non-US stocks need the exchange suffix (e.g. `.DE` for Xetra). With a wrong ticker the widget shows "UNKNOWN TICKER".

## Size

The widget only comes in the **medium size**: the next 3 dates with company, date, time and countdown. If you pick another size (small, large, extra large) or put it on the lock screen, it only shows the hint "PLEASE CHOOSE MEDIUM SIZE". There is deliberately no lock-screen widget.

## Data source, refresh, offline

- **Data source:** [Yahoo Finance](https://finance.yahoo.com). The widget reads the date from the normal quote page, first on [de.finance.yahoo.com](https://de.finance.yahoo.com). That page has the same data and is only half the size. If it returns nothing, the widget tries finance.yahoo.com. It needs **no API key, no account and no server**. No cookie consent page appeared in tests from a German connection. If no Yahoo page works, the widget falls back to [StockAnalysis](https://stockanalysis.com), which only gives the date and confirmed/estimated, without a time. That works for US stocks and for tickers ending in `.DE`, `.F` (Xetra), `.L` (London), `.PA` (Paris), `.AS` (Amsterdam), `.SW` (Switzerland), `.MI` (Milan) and `.TO` (Toronto).
- **Gentle fetching:** a date is reloaded at most every 12 hours (`CACHE_MAX_AGE_HOURS`). If it has passed in the meantime, the widget reloads right away. At most 2 pages are loaded at once. Only on "Too Many Requests" (HTTP 429) or server errors is there a second attempt after 1.5 seconds; after a 429 from Yahoo, the second Yahoo host is skipped. Network errors and timeouts are not retried: the widget tries the next source without a pause and otherwise shows the stored data.
- **Time:** it only appears for confirmed dates and only comes from Yahoo. It may be the time of the conference call rather than of the release. For non-US stocks the time is always marked approximate ("~").
- **Refresh:** the widget asks iOS for an update about every 4 hours and shortly after midnight (for the countdown). When iOS actually refreshes is up to the system. You can change the interval with `REFRESH_HOURS` at the top of the script. To force a redraw, run the script once in Scriptable, or edit the widget (e.g. re-select the script) on the home screen.
- **Status line in the top right:**
  - **Time** (e.g. "2:05 PM"): all dates are current, none older than 12 hours (`CACHE_MAX_AGE_HOURS`). A ticker without a date, e.g. after a fresh IPO, does not count as an error. It is shown with "DATE TBD" at the end of the list.
  - **Red dot and "MSFT MISSING"** (or "3 TICKERS MISSING"): single tickers could not be loaded. For them the widget shows the last stored data, if there is any.
  - **Red dot and "OFFLINE · AS OF MON 2:05 PM":** nothing could be loaded fresh. The widget shows the data stored at that time.
- **Unofficial:** Yahoo does not officially offer this data for apps. If Yahoo changes its page, fetching may fail. The fallback or the stored data then takes over, and the script needs to be adjusted.

## Development & tests

**Edit only [`src/EarningsWidget.js`](src/EarningsWidget.js).** It is the single source of both scripts. All language-dependent texts and formats live in its `LOCALES` table (`en` and `de`); everything else (fetching, time zones, cache, layout) is shared. The two scripts in the repo root are generated from it and committed, so they can be copied straight into Scriptable:

```sh
npm run build   # writes EarningsWidget.js (LANGUAGE "en") and EarningsWidget-DE.js (LANGUAGE "de")
```

The build ([`build.js`](build.js)) only sets the `LANGUAGE` constant; it has no dependencies. Commit the regenerated scripts together with the source: a test fails if they are out of date.

The logic (fetching and parsing, time zones, date math, sorting, cache, dot-matrix font) lives in plain functions. It can be tested with Node, without an iPhone and without network:

```sh
git clone https://github.com/HexaFlexa07/scriptable-earnings-widget.git
cd scriptable-earnings-widget
npm test
# or: node --test test/earnings.test.js test/render.test.js test/german.test.js test/build.test.js
```

This needs Node.js 20 or newer, but no other packages.

- `test/earnings.test.js`: unit tests of the English script for parsing the Yahoo and StockAnalysis data, the fallback, retry on rate limit, cache reuse, the status line, daylight saving time in several time zones (Berlin, New York, Los Angeles), the 12-hour times and US dates, the countdown, sorting, the offline cache, and the glyph table and dot layout of the dot-matrix font.
- `test/render.test.js`: runs the complete script against mocked Scriptable APIs (`test/scriptable-mock.js`). It catches typos and runtime errors, reads the drawn dots back as text and checks what ends up in the widget.
- `test/german.test.js`: the German script's labels, 24-hour times, German dates and status line, a mocked run of the German script, and that both scripts share the cache.
- `test/build.test.js`: the committed scripts match the build output of `src/EarningsWidget.js`, both language tables are complete, and the dot-matrix font has every character either language draws (including Ä, Ö, Ü).

**Not testable without an iPhone:** what the widget actually looks like (spacing, sizes, dot density, tinted mode). That can only be checked on the device.
