/**
 * Pure helpers for interactive dashboard filters.
 *
 * A dashboard may declare:
 *   filters: [{ id, field, label, allLabel, values: [...] }]
 * and persist the current selection as:
 *   filterState: { [field]: selectedValue } // empty string / missing = all
 *
 * Filters are evaluated against the rows already cached for each widget's
 * query. A filter whose field is absent from a widget result is ignored for
 * that widget, so a single filter bar can serve charts, pivots and KPIs built
 * from different datasets.
 */

function text(value) {
  if (value == null) return "";
  return String(value);
}

/** Keep only well-formed filter definitions and de-duplicate option values. */
export function normalizeDashboardFilters(defs) {
  const list = Array.isArray(defs) ? defs : [];
  const seen = new Set();
  const out = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const field = text(item.field).trim();
    if (!field || seen.has(field)) continue;
    const rawValues = Array.isArray(item.values) ? item.values : [];
    const values = [];
    const valueSeen = new Set();
    for (const raw of rawValues) {
      if (raw == null) continue;
      const value = text(raw);
      if (value === "") continue;
      if (valueSeen.has(value)) continue;
      valueSeen.add(value);
      values.push(value);
    }
    if (!values.length) continue;
    seen.add(field);
    out.push({
      id: text(item.id || field),
      field,
      label: text(item.label || field),
      allLabel: text(item.allLabel || ""),
      values,
    });
  }
  return out;
}

/** Active selections (value non-empty and present in the filter's options). */
export function activeDashboardFilters(defs, filterState) {
  const state = filterState && typeof filterState === "object" ? filterState : {};
  const out = [];
  for (const filter of normalizeDashboardFilters(defs)) {
    const raw = state[filter.field];
    if (raw == null || raw === "") continue;
    const value = text(raw);
    if (!filter.values.includes(value)) continue;
    out.push({ ...filter, value });
  }
  return out;
}

export function activeDashboardFilterCount(defs, filterState) {
  return activeDashboardFilters(defs, filterState).length;
}

/**
 * Return a shallow copy of the result with rows matching every active filter
 * that applies to this result's columns. With no applicable selection the
 * original result is returned unchanged (no clone, no extra work).
 */
export function filterResultByDashboard(result, defs, filterState) {
  if (!result || !Array.isArray(result.rows) || !Array.isArray(result.columns)) return result;
  const active = activeDashboardFilters(defs, filterState);
  if (!active.length) return result;
  const checks = [];
  for (const filter of active) {
    const index = result.columns.indexOf(filter.field);
    if (index >= 0) checks.push({ index, value: filter.value });
  }
  if (!checks.length) return result;
  const rows = result.rows.filter((row) => {
    if (!Array.isArray(row)) return false;
    for (const check of checks) {
      if (text(row[check.index]) !== check.value) return false;
    }
    return true;
  });
  return { ...result, rows };
}

/** Human-readable summary of active filters, e.g. "产品线: 健康险 · 区域: 华东". */
export function dashboardFilterSummary(defs, filterState) {
  return activeDashboardFilters(defs, filterState)
    .map((filter) => `${filter.label}: ${filter.value}`)
    .join(" · ");
}

export default {
  normalizeDashboardFilters,
  activeDashboardFilters,
  activeDashboardFilterCount,
  filterResultByDashboard,
  dashboardFilterSummary,
};
