import test from "node:test";
import assert from "node:assert/strict";

import charts, {
  TYPES,
  TYPE_IDS,
  PALETTES,
  STUDIO_LIGHT,
  STUDIO_DARK,
  draw,
  typeIcon,
  stateHtml,
  serialize,
  toPng,
  niceTicks,
  hideTip,
  _internals,
  getEngine,
} from "../src/shared/charts.js";

const EXPECTED_TYPES = [
  "bar",
  "hbar",
  "stacked",
  "stacked100",
  "combo",
  "line",
  "area",
  "waterfall",
  "pie",
  "donut",
  "treemap",
  "funnel",
  "histogram",
  "box",
  "heatmap",
  "scatter",
  "bubble",
  "radar",
  "gauge",
  "sankey",
];

test("ESM wrapper imports the vendored engine without a DOM and exports its API", () => {
  assert.ok(globalThis.StudioCharts, "vendor registers globalThis.StudioCharts");
  assert.equal(getEngine(), globalThis.StudioCharts);
  assert.equal(typeof draw, "function");
  assert.equal(typeof typeIcon, "function");
  assert.equal(typeof stateHtml, "function");
  assert.equal(typeof serialize, "function");
  assert.equal(typeof toPng, "function");
  assert.equal(typeof niceTicks, "function");
  assert.equal(typeof hideTip, "function");
  assert.equal(charts.draw, draw);
  assert.equal(charts.getEngine(), globalThis.StudioCharts);
});

test("chart metadata stays at 20 types and 9 palettes", () => {
  assert.deepEqual(TYPE_IDS, EXPECTED_TYPES);
  assert.deepEqual(TYPES.map((type) => type.id), EXPECTED_TYPES);
  assert.equal(TYPES.length, 20);
  assert.equal(TYPES.find((type) => type.id === "bar").label, "Column");
  assert.equal(TYPES.find((type) => type.id === "hbar").label, "Bar");
  for (const type of TYPES) {
    assert.ok(type.label && type.group && type.hint);
    const icon = typeIcon(type.id);
    assert.match(icon, /^<svg class="ico chart-type-ico"/);
  }

  assert.equal(PALETTES.length, 9);
  assert.equal(PALETTES[0].id, "");
  assert.equal(PALETTES[0].colors, null);
  assert.deepEqual(PALETTES.map((palette) => palette.id), [
    "",
    "powerbi",
    "tableau",
    "ocean",
    "sunset",
    "forest",
    "berry",
    "pastel",
    "mono",
  ]);
  assert.equal(STUDIO_LIGHT.length, 8);
  assert.equal(STUDIO_DARK.length, 8);
});

test("pure chart helpers remain available and unchanged", () => {
  assert.deepEqual(niceTicks(0, 97, 5), {
    min: 0,
    max: 100,
    step: 20,
    ticks: [0, 20, 40, 60, 80, 100],
  });
  assert.equal(_internals.quantile([1, 2, 3, 4, 5], 0.5), 3);
  assert.equal(_internals.quantile([1, 2, 3, 4], 0.25), 1.75);
  const line = _internals.linePath(
    [{ x: 0, y: 0 }, { x: 1, y: 1 }, null, { x: 3, y: 3 }, { x: 4, y: 4 }],
    false
  );
  assert.equal((line.match(/M/g) || []).length, 2);
  assert.equal(_internals.formatter({ valueFormat: "currency" }).axis(1_500_000), "$1.5M");
  assert.equal(_internals.formatter({ valueFormat: "percent" }).axis(42), "42%");
  assert.equal(stateHtml("empty", "Nothing to plot", "Choose a measure"), stateHtml("empty", "Nothing to plot", "Choose a measure"));
  assert.match(stateHtml("empty", "Nothing", "Message"), /^<div class="chart-state empty">/);
});

test("options.theme supplies concrete colours without touching document CSS variables", () => {
  const palette = ["#101010", "#202020", "#303030"];
  const theme = _internals.readTheme(false, {
    dark: true,
    text0: "#f0f0f0",
    text1: "#d0d0d0",
    text2: "#a0a0a0",
    bg: "#010203",
    surface: "#040506",
    border: "#070809",
    pos: "#00aa00",
    neg: "#cc0000",
    warn: "#dd9900",
    total: "#0055ff",
    chart: palette,
  });
  assert.equal(theme.dark, true);
  assert.equal(theme.text0, "#f0f0f0");
  assert.equal(theme.text1, "#d0d0d0");
  assert.equal(theme.text2, "#a0a0a0");
  assert.equal(theme.bg, "#010203");
  assert.equal(theme.surface, "#040506");
  assert.equal(theme.border, "#070809");
  assert.equal(theme.pos, "#00aa00");
  assert.equal(theme.neg, "#cc0000");
  assert.equal(theme.warn, "#dd9900");
  assert.equal(theme.total, "#0055ff");
  assert.deepEqual(theme.chart, palette);
  assert.deepEqual(_internals.paletteColors("", 5, false, theme), [
    "#101010",
    "#202020",
    "#303030",
    "#101010",
    "#202020",
  ]);

  // Explicit built-in palettes still take precedence over the theme's Studio palette.
  assert.equal(_internals.paletteColors("tableau", 1, false, theme)[0], "#4e79a7");

  const partial = _internals.readTheme(false, { dark: true, bg: "#000000" });
  assert.equal(partial.bg, "#000000");
  assert.equal(partial.text0, "#fafafa", "missing colours fall back to the built-in dark theme");
  assert.deepEqual(partial.chart, STUDIO_DARK);

  const shorthand = _internals.readTheme(false, {
    bg: "#111111",
    text: "#eeeeee",
    border: "#333333",
    chart: ["#123456"],
  });
  assert.equal(shorthand.bg, "#111111");
  assert.equal(shorthand.text0, "#eeeeee");
  assert.equal(shorthand.border, "#333333");
  assert.deepEqual(shorthand.chart, ["#123456"]);

  const light = _internals.readTheme(true);
  assert.equal(light.dark, false);
  assert.deepEqual(light.chart, STUDIO_LIGHT);
  assert.deepEqual(_internals.paletteColors("", 3, true, light), [
    STUDIO_LIGHT[0],
    STUDIO_LIGHT[1],
    STUDIO_LIGHT[2],
  ]);
});

test("chart metadata is immutable enough for pickers and callers can pin theme data", () => {
  const snapshot = TYPES.map((type) => ({ ...type }));
  const palette = ["#111111", "#222222"];
  const theme = _internals.normalizeProvidedTheme({ dark: false, chart: palette });
  assert.deepEqual(theme.chart, palette);
  assert.notEqual(theme.chart, palette, "theme palette is copied");
  assert.deepEqual(TYPES, snapshot);
});
