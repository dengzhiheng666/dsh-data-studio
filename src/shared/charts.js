/**
 * ESM wrapper around the vendored KFW SVG chart engine.
 *
 * Importing this module runs vendor/studio_charts.js, which registers
 * `globalThis.StudioCharts` in browsers and Node. The wrapper keeps chart
 * metadata and pure helpers importable without a DOM; only draw(), serialize()
 * and toPng() touch browser APIs when actually called.
 *
 * Theme contract for `draw(host, data, config, { theme })`:
 *   {
 *     dark?: boolean,
 *     text0: string,   // primary text
 *     text1: string,   // secondary text
 *     text2: string,   // axis / muted text
 *     bg: string,      // plot background (also strokes gaps between series)
 *     surface: string, // flat base for heatmaps
 *     border?: string, // accepted for host parity; not used by SVG marks
 *     pos: string,     // positive / success
 *     neg: string,     // negative / error
 *     warn: string,
 *     total: string,   // waterfall total / emphasis
 *     chart: string[]  // default Studio data-series palette, cycled by the engine
 *   }
 *
 * Values must be concrete CSS colours (hex/rgb/rgba/hsl); DSH's alias tokens
 * should be resolved with getComputedStyle before calling draw. Passing a
 * theme prevents all reads of KFW's document-root variables. If `chart` is
 * omitted, the engine uses the built-in light/dark Studio palette. Named
 * built-in palettes (Corporate, Tableau, etc.) still win when selected.
 * Shorthand `text`/`textPrimary`, `textSecondary`, `textMuted`/`textTertiary`,
 * `background`, `borderColor`, `positive`/`success`, `negative`/`error`,
 * `warning`, `accent`, `chartPalette`/`palette` (array) are accepted aliases.
 */

import "../../vendor/studio_charts.js";

const engine = globalThis.StudioCharts;
if (!engine) throw new Error("The vendored StudioCharts engine did not register.");

/** @typedef {{dark?: boolean, text0?: string, text1?: string, text2?: string, bg?: string, surface?: string, border?: string, pos?: string, neg?: string, warn?: string, total?: string, chart?: string[]}} ChartTheme */

/**
 * Render a chart into `host`.
 * @param {HTMLElement} host - dedicated, React-childless chart container.
 * @param {{categories: Array<string|number|null>, series: Array<{name: string, values: Array<number|string|null>}>}} data
 * @param {object} config - KFW chart config (type, palette, labels, legend, formats, ...).
 * @param {{height?: number, zoom?: boolean, afterDraw?: (svg: SVGSVGElement) => void, theme?: ChartTheme}} [options]
 * @returns {SVGSVGElement|null}
 */
export function draw(host, data, config, options) {
  return engine.draw(host, data, config, options);
}

/** Inline SVG icon for a chart type id. */
export function typeIcon(id) {
  return engine.typeIcon(id);
}

/** HTML string for a consistent empty/loading/error chart state. */
export function stateHtml(kind, title, message, extraHtml) {
  return engine.stateHtml(kind, title, message, extraHtml);
}

/** Serialize an SVG chart to standalone XML, removing interactive overlays. */
export function serialize(svg, options) {
  return engine.serialize(svg, options);
}

/** Rasterize an SVG chart to a PNG Blob (browser only, default scale 2). */
export function toPng(svg, options) {
  return engine.toPng(svg, options);
}

/** Round axis ticks used by the chart engine. */
export function niceTicks(min, max, count) {
  return engine.niceTicks(min, max, count);
}

/** Hide the engine's shared tooltip (call on chart unmount). */
export function hideTip() {
  return engine.hideTip();
}

export const TYPES = engine.TYPES;
export const TYPE_IDS = engine.TYPE_IDS;
export const PALETTES = engine.PALETTES;
export const STUDIO_LIGHT = engine.STUDIO_LIGHT;
export const STUDIO_DARK = engine.STUDIO_DARK;
export const _internals = engine._internals;

/** Escape hatch for advanced use; prefer the named exports above. */
export function getEngine() {
  return engine;
}

const studioCharts = {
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
};

export default studioCharts;
