"use strict";
// Minimal, strict mock of the Scriptable APIs the widget uses.
// Unknown methods (typos) therefore show up in tests. It does not check visuals.
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const FONT_METHODS = [
  "systemFont", "ultraLightSystemFont", "thinSystemFont", "lightSystemFont", "regularSystemFont",
  "mediumSystemFont", "semiboldSystemFont", "boldSystemFont", "heavySystemFont", "blackSystemFont",
  "italicSystemFont", "ultraLightRoundedSystemFont", "thinRoundedSystemFont", "lightRoundedSystemFont",
  "regularRoundedSystemFont", "mediumRoundedSystemFont", "semiboldRoundedSystemFont", "boldRoundedSystemFont",
  "heavyRoundedSystemFont", "blackRoundedSystemFont", "ultraLightMonospacedSystemFont", "thinMonospacedSystemFont",
  "lightMonospacedSystemFont", "regularMonospacedSystemFont", "mediumMonospacedSystemFont", "semiboldMonospacedSystemFont",
  "boldMonospacedSystemFont", "heavyMonospacedSystemFont", "blackMonospacedSystemFont",
];

class Color {
  constructor(hex, alpha) {
    if (!/^#?[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(hex)) throw new Error(`Invalid color ${hex}`);
    this.hex = hex;
    this.alpha = alpha;
  }
  static dynamic(light, dark) {
    if (!(light instanceof Color) || !(dark instanceof Color)) throw new TypeError("Color.dynamic needs Colors");
    return Object.assign(new Color(light.hex), { dark });
  }
}

class Size { constructor(w, h) { this.width = w; this.height = h; } }
class Point { constructor(x, y) { this.x = x; this.y = y; } }
class LinearGradient { constructor() { this.colors = []; this.locations = []; } }
class Rect {
  constructor(x, y, w, h) {
    if ([x, y, w, h].some((v) => typeof v !== "number" || !isFinite(v))) throw new TypeError("Rect needs numbers");
    Object.assign(this, { x, y, width: w, height: h });
  }
}

/** Drawing surface: remembers the drawn dots so tests can read the text back. */
function makeDrawContext() {
  const ellipses = [];
  let fill = null;
  return sealed({
    kind: "DrawContext", size: null, opaque: true, respectScreenScale: false,
    setFillColor(c) { if (!(c instanceof Color)) throw new TypeError("setFillColor needs Color"); fill = c; },
    fillEllipse(r) { if (!(r instanceof Rect)) throw new TypeError("fillEllipse needs Rect"); ellipses.push({ rect: r, color: fill && fill.hex }); },
    getImage() {
      if (!(this.size instanceof Size)) throw new Error("DrawContext.size missing");
      return { __image: true, size: this.size, ellipses: ellipses.slice() };
    },
  });
}

function sealed(obj) {
  return new Proxy(obj, {
    set(target, prop, value) {
      if (!(prop in target)) throw new Error(`Unknown property ${String(prop)} on ${target.kind}`);
      target[prop] = value;
      return true;
    },
    get(target, prop) {
      if (typeof prop === "string" && !(prop in target) && prop !== "then" && prop !== "toJSON") throw new Error(`Unknown property ${prop} on ${target.kind}`);
      return target[prop];
    },
  });
}

function makeText(text) {
  if (typeof text !== "string") throw new TypeError(`addText expects a string, got ${typeof text}`);
  return sealed({
    kind: "WidgetText", text, font: null, textColor: null, lineLimit: 0, minimumScaleFactor: 1, textOpacity: 1, url: null,
    shadowColor: null, shadowRadius: 0, shadowOffset: null,
    leftAlignText() {}, centerAlignText() {}, rightAlignText() {},
  });
}

function makeStack(kind = "WidgetStack") {
  const s = {
    kind, children: [], backgroundColor: null, backgroundImage: null, backgroundGradient: null, size: null, cornerRadius: 0,
    borderWidth: 0, borderColor: null, url: null, spacing: 0,
    addText(t) { const x = makeText(t); this.children.push(x); return x; },
    addDate() { throw new Error("not used"); },
    addImage(img) {
      if (!img || !img.__image) throw new TypeError("addImage needs an Image");
      const x = sealed({ kind: "WidgetImage", image: img, imageSize: null, tintColor: null, url: null, cornerRadius: 0, imageOpacity: 1, resizable: true, containerRelativeShape: false, applyFittingContentMode() {}, applyFillingContentMode() {}, leftAlignImage() {}, centerAlignImage() {}, rightAlignImage() {} });
      this.children.push(x);
      return x;
    },
    addSpacer(n) { this.children.push({ kind: "spacer", n }); return {}; },
    addStack() { const x = makeStack(); this.children.push(x); return x; },
    setPadding(t, l, b, r) { if ([t, l, b, r].some((v) => typeof v !== "number")) throw new TypeError("setPadding"); },
    useDefaultPadding() {},
    layoutHorizontally() {}, layoutVertically() {},
    topAlignContent() {}, centerAlignContent() {}, bottomAlignContent() {},
  };
  return sealed(s);
}

function makeWidget() {
  const w = makeStack("ListWidget");
  // ListWidget-specific
  const extra = { refreshAfterDate: null, addAccessoryWidgetBackground: false, presented: null };
  const target = w;
  for (const [k, v] of Object.entries(extra)) Reflect.defineProperty(target, k, { value: v, writable: true, enumerable: true, configurable: true });
  for (const fam of ["Small", "Medium", "Large", "ExtraLarge", "AccessoryRectangular", "AccessoryInline", "AccessoryCircular"]) {
    Reflect.defineProperty(target, `present${fam}`, { value: async function () { this.presented = fam; }, enumerable: true });
  }
  return w;
}

/**
 * Reads drawn dot text back: compares the dots of each image with
 * layoutDotText(candidate). Returns the texts found (in order).
 */
function collectDotTexts(node, layoutDotText, candidates, out = []) {
  if (!node) return out;
  if (node.kind === "WidgetImage" && node.image && node.image.ellipses) {
    const pitch = node.image.size.height / 7;
    const key = node.image.ellipses.map(({ rect }) => `${Math.round(rect.x / pitch)},${Math.round(rect.y / pitch)}`).sort().join(" ");
    const hit = candidates.find((c) => layoutDotText(c).dots.map(([x, y]) => `${x},${y}`).sort().join(" ") === key);
    out.push(hit === undefined ? "<?>" : hit);
  }
  if (node.kind === "ListWidget" || node.kind === "WidgetStack") for (const c of node.children) collectDotTexts(c, layoutDotText, candidates, out);
  return out;
}

/** All texts of a widget (depth-first). */
function collectText(node, out = []) {
  if (!node) return out;
  if (node.kind === "WidgetText") out.push(node.text);
  if (node.kind === "ListWidget" || node.kind === "WidgetStack") for (const c of node.children) collectText(c, out);
  return out;
}

/**
 * Runs a widget script (default EarningsWidget.js) like Scriptable: with
 * widget family, parameter, fake network (routes: url → {status, body} | Error)
 * and file system.
 */
function runWidget({ family, widgetParameter = null, routes = () => ({ status: 404, body: "" }), files = {}, runsInWidget = true, script = "EarningsWidget.js" }) {
  const code = fs.readFileSync(path.join(__dirname, "..", script), "utf8");
  return new Promise((resolve, reject) => {
    let widget = null;
    const ListWidget = function () { const w = makeWidget(); created.push(w); return w; };
    const created = [];
    let timers = 0;
    const sandbox = {
      console: { log() {}, warn() {}, error: (e) => { sandbox.__error = e; } },
      Intl, Date, Math, JSON, Promise,
      Timer: { schedule: (ms, repeats, cb) => { if (typeof ms !== "number" || typeof cb !== "function") throw new TypeError("Timer.schedule"); timers++; setTimeout(cb, 0); return {}; } },
      args: { widgetParameter },
      config: { runsInWidget, widgetFamily: family },
      ListWidget, Color, Size, Point, LinearGradient, Rect,
      DrawContext: function () { return makeDrawContext(); },
      Font: Object.fromEntries(FONT_METHODS.map((m) => [m, (size) => ({ font: m, size })])),
      SFSymbol: { named: (name) => ({ name, image: { __image: true, name }, applyFont() {}, applyLightWeight() {}, applySemiboldWeight() {} }) },
      Request: class {
        constructor(url) { this.url = url; this.headers = {}; this.timeoutInterval = 60; this.response = null; }
        async loadString() {
          const res = routes(this.url);
          if (res instanceof Error) throw res;
          this.response = { statusCode: res.status };
          return res.body;
        }
      },
      FileManager: {
        local: () => ({
          documentsDirectory: () => "/docs",
          joinPath: (a, b) => `${a}/${b}`,
          fileExists: (p) => p in files,
          readString: (p) => files[p],
          writeString: (p, s) => { files[p] = s; },
        }),
      },
      Script: {
        setWidget(w) { widget = w; },
        complete() { resolve({ widget: widget || created[0], files, error: sandbox.__error, timers }); },
      },
    };
    try {
      vm.runInNewContext(code, sandbox, { filename: script });
    } catch (e) {
      reject(e);
    }
    setTimeout(() => reject(new Error("Script.complete() was not called")), 5000);
  });
}

module.exports = { runWidget, collectText, collectDotTexts };
