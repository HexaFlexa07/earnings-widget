#!/usr/bin/env node
"use strict";
// Generates the ready-to-copy Scriptable scripts from the single source
// src/EarningsWidget.js: one self-contained file per language. Only the
// LANGUAGE constant differs. Run `npm run build` after editing the source;
// test/build.test.js fails when a committed script is out of date.
const fs = require("node:fs");
const path = require("node:path");

const SOURCE = path.join(__dirname, "src", "EarningsWidget.js");
const TARGETS = [
  { language: "en", file: "EarningsWidget.js" },
  { language: "de", file: "EarningsWidget-DE.js" },
];
const LANGUAGE_LINE = /^const LANGUAGE = "[a-z]+";$/m;

/** Source text → script text for `language`. */
function generate(source, language) {
  const matches = source.match(new RegExp(LANGUAGE_LINE.source, "gm")) || [];
  if (matches.length !== 1) throw new Error(`Expected exactly one LANGUAGE line in the source, found ${matches.length}`);
  return source.replace(LANGUAGE_LINE, `const LANGUAGE = "${language}";`);
}

/** All generated scripts: [{file, path, content}]. */
function buildAll() {
  const source = fs.readFileSync(SOURCE, "utf8");
  return TARGETS.map(({ language, file }) => ({ file, path: path.join(__dirname, file), content: generate(source, language) }));
}

if (require.main === module) {
  for (const out of buildAll()) {
    fs.writeFileSync(out.path, out.content);
    console.log(`wrote ${out.file}`);
  }
}

module.exports = { generate, buildAll, TARGETS };
