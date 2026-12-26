/**
 * Workspace state normalization and legacy KFW compatibility.
 *
 * The Data Studio backend treats saved assets as mostly opaque JSON. The
 * helpers here deliberately preserve unknown top-level and nested fields so
 * newer UI fields survive a save/load round trip. Only the declared collection
 * fields are coerced to arrays, and credentials are removed by stripSecrets().
 */

import { StudioError } from "./errors.js";
import { stripSecrets } from "./secrets.js";

export const STUDIO_STATE_VERSION = 1;

export const STATE_ARRAY_KEYS = Object.freeze([
  "sources", "queries", "pivots", "charts", "dashboards", "analyses",
  "analysesTemplates", "automations", "sqlReferences", "queryProposals", "resultReferences", "cellReferences", "elementReferences",
]);

export function isPlainObject(value) {
  if (!value || typeof value !== "object") return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** Create the default KFW-compatible empty state. */
export function createDefaultState() {
  return {
    version: STUDIO_STATE_VERSION,
    sources: [],
    queries: [],
    pivots: [],
    charts: [],
    dashboards: [],
    analyses: [],
    analysesTemplates: [],
    automations: [],
    sqlReferences: [],
    queryProposals: [],
    resultReferences: [],
    cellReferences: [],
    elementReferences: [],
    settings: {},
    ui: {},
  };
}

function cloneValue(value) {
  if (value === undefined) return undefined;
  try {
    return structuredClone(value);
  } catch {
    // State should be JSON-like, but tolerate odd custom values in legacy data.
    return JSON.parse(JSON.stringify(value));
  }
}

/**
 * Normalize an arbitrary state-like object while retaining unknown fields.
 * Input is never mutated.
 *
 * Legacy KFW saves wrote `ui` via `settingsUi`; when `ui` is absent/empty and
 * `settingsUi` is a plain object, it is exposed as `ui` too.
 */
export function normalizeState(raw, options = {}) {
  const { legacy = true } = options || {};
  const input = isPlainObject(raw) ? cloneValue(raw) : {};
  const state = { ...createDefaultState(), ...input };

  for (const key of STATE_ARRAY_KEYS) {
    state[key] = Array.isArray(input[key]) ? input[key] : [];
  }
  state.settings = isPlainObject(input.settings) ? input.settings : {};
  state.ui = isPlainObject(input.ui) ? input.ui : {};
  if (legacy && isPlainObject(input.settingsUi)
      && Object.keys(state.ui).length === 0) {
    state.ui = cloneValue(input.settingsUi);
  }
  if (input.version === undefined || input.version === null) {
    state.version = STUDIO_STATE_VERSION;
  } else {
    state.version = input.version;
  }
  return state;
}

/** Normalize and remove credentials recursively. */
export function sanitizeState(raw, options = {}) {
  return stripSecrets(normalizeState(raw, options));
}

/**
 * Import/load helper for old KFW studio.json payloads. It keeps unknown fields,
 * maps legacy settingsUi -> ui and strips credentials.
 */
export function importLegacyState(raw) {
  return sanitizeState(raw, { legacy: true });
}

/**
 * A demo state must never be persisted over a real workspace. The UI uses
 * `ui.demo: true`; the additional flags make the guard useful to other loaders.
 */
export function isDemoState(state) {
  if (!state || typeof state !== "object") return false;
  return (isPlainObject(state.ui) && state.ui.demo === true)
    || state.__demo === true
    || state.demoMode === true
    || (isPlainObject(state.settings) && state.settings.demo === true);
}

/**
 * Throw if a state is a read-only demo payload.
 * Explicit `allowDemo` is only for tests/offline tooling, never normal saves.
 */
export function assertStateWritable(state, options = {}) {
  const { allowDemo = false } = options || {};
  if (!allowDemo && isDemoState(state)) {
    throw new StudioError(
      "This is an in-memory demo workspace and cannot overwrite the saved workspace.",
      { kind: "validation" },
    );
  }
  return state;
}

/** Explicitly mark a state object as an in-memory demo. */
export function markDemoState(state, lang) {
  if (!isPlainObject(state)) return state;
  const next = normalizeState(state);
  next.ui = { ...next.ui, demo: true };
  if (lang) next.ui.lang = String(lang);
  next.__demo = true;
  return next;
}

export default {
  normalizeState,
  sanitizeState,
  importLegacyState,
  createDefaultState,
  isDemoState,
  assertStateWritable,
};
