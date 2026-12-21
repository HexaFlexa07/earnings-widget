# earnings-widget

iPhone-Widget für die App [Scriptable](https://scriptable.app): zeigt die **drei nächsten Quartalszahlen-Termine** deiner Aktien, jeweils mit Firma, Datum, Uhrzeit (deutsche Zeit) und Countdown. Gebaut für die **mittlere Widget-Größe**: volle Breite, zwei App-Reihen hoch, passend für die freie Fläche über dem Dock.

Der Look ist schwarz-weiß, mit Punktmatrix-Schrift und einem einzigen roten Punkt als Signal (inspiriert vom Design von Nothing):

```
NÄCHSTE QUARTALSZAHLEN                       14:05

MSFT            27 JAN                  ● MORGEN
MICROSOFT       MI · 22:00 UHR

AAPL            28 JAN                         2
APPLE           DO · GESCHÄTZT              TAGE

GOOGL           2 FEB                          7
ALPHABET        DI · CA. 22:00 UHR          TAGE
```

(Großbuchstaben in der ersten Zeile jedes Eintrags = Punktmatrix. Darunter steht kleine Monospace-Schrift in Grau. Der Punkt bei „MORGEN“ ist rot.)

- **Punktmatrix:** Ticker, Datum und Countdown sind als runde Punkte gezeichnet. Die Schrift steckt als kleine 5×7-Bitmap im Skript, es muss also **keine Schrift installiert** werden. Die Punkte werden in Bildschirmauflösung gezeichnet und sind dadurch scharf.
- **Sortiert:** Oben steht der nächste Termin. Ticker ohne bekannten Termin rutschen ans Ende.
- **Countdown:** „HEUTE“ und „MORGEN“ bekommen einen roten Punkt. Termine in den nächsten 7 Tagen sind weiß, spätere grau.
- **Uhrzeit in deutscher Zeit (Europe/Berlin)**, z. B. „DO · 22:00 UHR“. Die Umrechnung beachtet Sommer- und Winterzeit, auch in den Wochen im März und Oktober/November, in denen die USA und Europa nicht gleichzeitig umstellen. Liefert die Quelle nur „nach Börsenschluss“ (16:00 New York), steht dort „CA. 22:00 UHR“ (in diesen Wochen „CA. 21:00 UHR“).
- **Bestätigt oder geschätzt:** Bei geschätzten Terminen steht „GESCHÄTZT“ statt einer Uhrzeit.
- **Lesbar in jedem Modus:** Der schwarze Hintergrund mit weißer Schrift bleibt auch im hellen Modus schwarz. Im getönten oder klaren Home-Bildschirm-Modus bleibt die helle Schrift lesbar.
- **Antippen** öffnet die Yahoo-Finance-Seite der Aktie.

## Installation

1. **Scriptable installieren:** kostenlos im App Store („Scriptable“ von Simon B. Støvring).
2. **Neues Skript anlegen:** Scriptable öffnen und oben rechts auf **＋** tippen. Oben auf den Titel tippen und das Skript z. B. **Earnings** nennen.
3. **Code einfügen:** Den kompletten Inhalt von [`EarningsWidget.js`](EarningsWidget.js) kopieren (auf GitHub: Datei öffnen, dann „Copy raw file“) und in das leere Skript einfügen.
4. **Deine Aktien eintragen:** Ganz oben im Skript steht die Liste:
   ```js
   const TICKERS = ["AAPL", "MSFT", "NVDA", "AMZN", "GOOGL"];
   ```
   Ersetze die Beispiele durch deine Ticker (siehe [Ticker-Schreibweise](#ticker-schreibweise)). Dann auf **Fertig** tippen.
5. **Testlauf:** Das Skript in Scriptable antippen. Es lädt die Daten und zeigt eine Vorschau des Widgets.
6. **Widget hinzufügen:** Auf dem Home-Bildschirm lange auf eine freie Stelle drücken, dann oben links **Bearbeiten → Widget hinzufügen** wählen. **Scriptable** suchen und die **mittlere Größe** (breit, zwei Reihen hoch) auswählen. Das Widget in die freie Lücke über dem Dock ziehen.
7. **Widget einrichten:** Lange auf das neue Widget drücken und **Widget bearbeiten** wählen:
   - **Script:** *Earnings* auswählen.
   - **When Interacting:** egal. Das Widget öffnet beim Antippen ohnehin die Yahoo-Seite der Aktie.
   - **Parameter:** optional, siehe unten.

## Aktien ändern

Es gibt zwei Wege:

- **Im Code:** die Liste `TICKERS` oben im Skript bearbeiten (siehe Schritt 4).
- **Ohne Code, über den Widget-Parameter:** Widget lange drücken, **Widget bearbeiten** wählen und bei **Parameter** die Ticker mit Komma getrennt eintragen, z. B. `AAPL, MSFT, SAP.DE`. Ist der Parameter gesetzt, ersetzt er die Liste im Code. Ist er leer, gilt wieder die Liste im Code. So kannst du auch mehrere Widgets mit unterschiedlichen Listen haben.

### Ticker-Schreibweise

Es gilt die Schreibweise von [Yahoo Finance](https://finance.yahoo.com):

| Aktie | Ticker |
|---|---|
| US-Aktien | `AAPL`, `MSFT`, `NVDA` |
| Berkshire Class B | `BRK-B` |
| Deutsche Aktien (Xetra) | `SAP.DE`, `SIE.DE`, `ALV.DE` |
| London, Paris, Amsterdam … | `SHEL.L`, `MC.PA`, `ASML.AS` |

Bei einem falschen Ticker zeigt das Widget „Ticker unbekannt“.

## Größe

Das Widget gibt es nur in der **mittleren Größe**: die 3 nächsten Termine mit Firma, Datum, Uhrzeit und Countdown. Wählst du eine andere Größe (klein, groß, extragroß) oder legst es auf den Sperrbildschirm, zeigt es nur den Hinweis „BITTE MITTLERE GRÖSSE WÄHLEN“. Ein Sperrbildschirm-Widget gibt es bewusst nicht.

## Datenquelle, Aktualisierung, Offline

- **Datenquelle:** [Yahoo Finance](https://finance.yahoo.com). Das Widget liest den Termin aus der normalen Kursseite, zuerst auf [de.finance.yahoo.com](https://de.finance.yahoo.com). Diese Seite hat dieselben Daten und ist nur halb so groß. Liefert sie nichts, versucht das Widget finance.yahoo.com. Es braucht **keinen API-Schlüssel, kein Konto und keinen Server**. Von einem deutschen Anschluss aus kam bei Tests keine Cookie-Zustimmungsseite. Klappt keine Yahoo-Seite, nimmt das Widget ersatzweise [StockAnalysis](https://stockanalysis.com), dann nur mit Datum und bestätigt/geschätzt, ohne Uhrzeit. Das geht für US-Aktien und für Ticker mit den Endungen `.DE`, `.F` (Xetra), `.L` (London), `.PA` (Paris), `.AS` (Amsterdam), `.SW` (Schweiz), `.MI` (Mailand) und `.TO` (Toronto).
- **Schonend abrufen:** Ein Termin wird höchstens alle 12 Stunden neu geladen (`CACHE_MAX_AGE_HOURS`). Ist er inzwischen vorbei, lädt das Widget sofort neu. Höchstens 2 Seiten werden gleichzeitig geladen. Nur bei „Too Many Requests“ (HTTP 429) oder Serverfehlern gibt es nach 1,5 Sekunden einen zweiten Versuch; nach 429 von Yahoo wird der zweite Yahoo-Host übersprungen. Netzwerkfehler und Zeitüberschreitungen werden nicht wiederholt: Das Widget probiert ohne Pause die nächste Quelle und zeigt sonst den gespeicherten Stand.
- **Uhrzeit:** Sie erscheint nur bei bestätigten Terminen und kommt nur von Yahoo. Sie kann auch die Zeit der Telefonkonferenz sein statt die der Veröffentlichung. Bei Nicht-US-Aktien steht immer „CA.“ vor der Zeit.
- **Aktualisierung:** Das Widget bittet iOS etwa alle 4 Stunden und kurz nach Mitternacht (für den Countdown) um ein Update. Wann iOS wirklich aktualisiert, entscheidet das System. Ändern kannst du das oben im Skript mit `REFRESH_HOURS`.
- **Statuszeile oben rechts:**
  - **Uhrzeit** (z. B. „14:05“): Alle Termine sind aktuell, jeder höchstens 12 Stunden alt (`CACHE_MAX_AGE_HOURS`). Ein Ticker ohne Termin, z. B. nach einem frischen Börsengang, zählt nicht als Fehler. Er steht mit „TERMIN OFFEN“ am Ende der Liste.
  - **Roter Punkt und „MSFT FEHLT“** (oder „3 TICKER FEHLEN“): Einzelne Ticker konnten nicht geladen werden. Für sie zeigt das Widget den zuletzt gespeicherten Stand, falls es einen gibt.
  - **Roter Punkt und „OFFLINE · STAND MO 14:05“:** Gar nichts konnte frisch geladen werden. Das Widget zeigt den gespeicherten Stand von diesem Zeitpunkt.
- **Inoffiziell:** Yahoo bietet diese Daten nicht offiziell für Apps an. Ändert Yahoo seine Seite, kann der Abruf ausfallen. Dann greift der Ersatz bzw. der gespeicherte Stand, und das Skript muss angepasst werden.

## Entwicklung & Tests

Die Logik (Datenabruf und Auswertung, Zeitzonen, Datumsrechnung, Sortierung, Cache, Punktmatrix-Schrift) steckt in einfachen Funktionen. Sie lässt sich mit Node testen, ohne iPhone und ohne Netzwerk:

```sh
npm test
# oder: node --test test/earnings.test.js test/render.test.js
```

Dafür braucht es Node.js ab Version 20, aber keine weiteren Pakete.

- `test/earnings.test.js`: Unit-Tests für das Auslesen der Yahoo- und StockAnalysis-Daten, den Fallback, Wiederholung bei Rate-Limit, Wiederverwendung des Caches, die Statuszeile, Sommer-/Winterzeit, die deutschen Datumsangaben, den Countdown, die Sortierung, den Offline-Cache sowie die Glyphen-Tabelle und das Punkt-Layout der Punktmatrix-Schrift.
- `test/render.test.js`: startet das komplette Skript mit nachgebauten Scriptable-APIs (`test/scriptable-mock.js`). Der Test findet Tippfehler und Laufzeitfehler, liest die gezeichneten Punkte als Text zurück und prüft, was im Widget landet.

**Nicht testbar ohne iPhone:** wie das Widget tatsächlich aussieht (Abstände, Größen, Punktdichte, getönter Modus). Das lässt sich nur auf dem Gerät prüfen.
