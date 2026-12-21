"use strict";
// One source, two scripts: the committed scripts must match the build output,
// and every dot-matrix text of both languages must exist in the dot font.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { generate, buildAll, TARGETS } = require("../build.js");
const en = require("../EarningsWidget.js");
const de = require("../EarningsWidget-DE.js");

test("committed scripts are up to date with src/EarningsWidget.js (run `npm run build`)", () => {
  for (const out of buildAll()) {
    assert.equal(fs.readFileSync(out.path, "utf8"), out.content, `${out.file} is out of date: run \`npm run build\``);
  }
});

test("build: one script per language, differing only in LANGUAGE", () => {
  assert.deepEqual(TARGETS.map((t) => [t.language, t.file]), [["en", "EarningsWidget.js"], ["de", "EarningsWidget-DE.js"]]);
  assert.equal(en.LANGUAGE, "en");
  assert.equal(de.LANGUAGE, "de");
  const [a, b] = buildAll().map((o) => o.content.split("\n"));
  assert.equal(a.length, b.length);
  const diff = a.map((line, i) => [line, b[i]]).filter(([x, y]) => x !== y);
  assert.deepEqual(diff, [['const LANGUAGE = "en";', 'const LANGUAGE = "de";']]);
});

test("build: scripts start with the Scriptable header and are self-contained", () => {
  for (const out of buildAll()) {
    assert.ok(out.content.startsWith("// Variables used by Scriptable."), `${out.file}: header must be at the very top`);
    assert.doesNotMatch(out.content, /\brequire\(/, `${out.file} must not require other files`);
  }
});

test("build: refuses a source without exactly one LANGUAGE line", () => {
  assert.throws(() => generate("const X = 1;\n", "de"), /exactly one LANGUAGE line/);
  assert.throws(() => generate('const LANGUAGE = "en";\nconst LANGUAGE = "en";\n', "de"), /found 2/);
});

test("both languages have the same table keys", () => {
  assert.deepEqual(Object.keys(en.LOCALES.de).sort(), Object.keys(en.LOCALES.en).sort());
  assert.deepEqual(Object.keys(en.LOCALES.de.countdown).sort(), Object.keys(en.LOCALES.en.countdown).sort());
  for (const lang of ["en", "de"]) {
    assert.equal(en.LOCALES[lang].weekdays.length, 7);
    assert.equal(en.LOCALES[lang].months.length, 12);
  }
});

test("dot font has every glyph both languages draw (incl. Ä Ö Ü)", () => {
  for (const w of [en, de]) {
    const L = w.LOCALES[w.LANGUAGE];
    const texts = [...L.months, ...Object.values(L.countdown), "--"];
    for (let m = 1; m <= 12; m++) texts.push(w.dotDate(`2027-${String(m).padStart(2, "0")}-28`));
    for (let d = 0; d <= 400; d++) texts.push(w.countdownParts(d).big);
    for (const t of texts) {
      for (const ch of Array.from(t)) assert.ok(w.DOT_GLYPHS[ch], `${w.LANGUAGE}: no glyph for "${ch}" in "${t}"`);
      assert.doesNotMatch(w.normalizeDotText(t), /\?/, `${w.LANGUAGE}: "${t}" not drawable`);
    }
  }
  for (const ch of "ÄÖÜ") assert.ok(de.DOT_GLYPHS[ch], `missing: ${ch}`);
  assert.equal(de.dotDate("2027-03-04"), "4 MÄR");
});
