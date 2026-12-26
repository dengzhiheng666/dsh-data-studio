/**
 * Pure analytics helpers shared by SQL visuals, Pivot Table, Pivot Chart,
 * Dashboard widgets, Analysis exhibits and Automation.
 *
 * The functions in this module never read `window`, `document`, or KFW's
 * global `runtime`/`state`. Callers pass query results, pivot tables and
 * optional label functions explicitly. The pivot/filter/aggregation rules
 * mirror studio.js so existing saved definitions keep their meaning.
 */

import { toNum } from "./format.js";

export const AGGREGATIONS = ["sum", "avg", "count", "min", "max", "countDistinct"];

export const DEFAULT_AGG_LABELS = {
  sum: "Sum",
  avg: "Avg",
  count: "Count",
  min: "Min",
  max: "Max",
  countDistinct: "Distinct",
};

function aggLabel(agg, options) {
  if (options && typeof options.aggLabel === "function") return options.aggLabel(agg);
  return DEFAULT_AGG_LABELS[agg] || agg;
}

function fieldLabel(name, options) {
  if (options && typeof options.fieldLabel === "function") return options.fieldLabel(name);
  return name;
}

function uniqueStrings(values) {
  return Array.from(new Set((values || []).filter(Boolean)));
}

/**
 * Infer a display/aggregation kind from a column name and database type.
 * Returns "num", "date", or "text". Mirrors KFW's inferFieldKind exactly.
 */
export function inferFieldKind(name, type) {
  const t = String(type || "").toLowerCase();
  if (/int|dec|num|real|double|float|money|numeric/.test(t)) return "num";
  if (/date|time|timestamp/.test(t)) return "date";
  if (!t) {
    const lower = String(name || "").toLowerCase();
    if (/(revenue|amount|sales|price|cost|units|qty|quantity|count|total|margin|profit|rate|score|age)/.test(lower)) {
      return "num";
    }
  }
  return "text";
}

/**
 * Infer kinds for an entire query result. When a non-numeric declared column
 * has at least one non-empty value and all its first 40 sampled values parse
 * as numbers (excluding names ending in "id"), it is treated as numeric.
 */
export function columnKindMap(result) {
  const map = {};
  if (!result) return map;
  (result.columns || []).forEach((col, i) => {
    map[col] = inferFieldKind(col, (result.columnTypes || [])[i] || "");
    if (map[col] !== "num") {
      const sample = (result.rows || [])
        .slice(0, 40)
        .map((row) => row[i])
        .filter((value) => value != null && value !== "");
      if (sample.length && sample.every((value) => toNum(value) != null) && !/id$/i.test(col)) {
        map[col] = "num";
      }
    }
  });
  return map;
}

/**
 * Aggregate a set of raw cell values.
 * - count counts every incoming item, including null/undefined.
 * - countDistinct counts distinct string representations.
 * - all other aggregations use parsed numeric values and return 0 when none
 *   are numeric (including avg, matching KFW's client-side aggregation).
 */
export function aggregateValues(values, agg) {
  const list = Array.isArray(values) ? values : [];
  if (agg === "count") return list.length;
  if (agg === "countDistinct") return new Set(list.map((value) => String(value))).size;
  const nums = list.map(toNum).filter((value) => value != null);
  if (!nums.length) return 0;
  if (agg === "sum") return nums.reduce((a, b) => a + b, 0);
  if (agg === "avg") return nums.reduce((a, b) => a + b, 0) / nums.length;
  if (agg === "min") return Math.min.apply(null, nums);
  if (agg === "max") return Math.max.apply(null, nums);
  return nums.reduce((a, b) => a + b, 0);
}

/**
 * Evaluate one Pivot Table filter. Comparisons are case-insensitive for
 * strings, numeric comparisons require both sides to parse as numbers, and a
 * missing field is treated as a non-match constraint (returns true).
 */
export function pivotFilterMatches(row, columns, filter) {
  const idx = columns.indexOf(filter.field);
  if (idx < 0) return true;
  const cell = row[idx];
  const op = filter.op || "contains";
  if (op === "notEmpty") return cell != null && String(cell).trim() !== "";
  if (op === "isEmpty") return cell == null || String(cell).trim() === "";
  const a = cell == null ? "" : String(cell);
  const b = filter.value == null ? "" : String(filter.value);
  if (op === "equals") return a.toLowerCase() === b.toLowerCase();
  if (op === "notEquals") return a.toLowerCase() !== b.toLowerCase();
  if (op === "contains") return a.toLowerCase().includes(b.toLowerCase());
  const an = toNum(cell);
  const bn = toNum(b);
  if (an == null || bn == null) return false;
  if (op === "gt") return an > bn;
  if (op === "gte") return an >= bn;
  if (op === "lt") return an < bn;
  if (op === "lte") return an <= bn;
  return true;
}

/**
 * Compute a Pivot Table from an explicit query result.
 *
 * @param {object} pivot - `{rows, columns, values, filters, sort}`; saved
 *   values may also contain display fields such as name/numberFormat, which
 *   are ignored here.
 * @param {object} result - `{columns:string[], rows:any[][]}`.
 * @param {{fieldLabel?: (name:string)=>string, aggLabel?: (agg:string)=>string}} [options]
 *   Optional display/locale callbacks. Without them the output matches the
 *   English KFW labels. Calculation is independent of labels.
 * @returns {object|null} `null` when result.columns is absent. A valid result
 *   without a usable measure returns the KFW empty shape.
 */
export function computePivotData(pivot, result, options = {}) {
  if (!result || !result.columns) return null;
  const def = pivot || {};
  const columns = result.columns || [];
  const rows = result.rows || [];
  const rowFields = (def.rows || []).filter((field) => columns.includes(field));
  const colFields = (def.columns || []).filter((field) => columns.includes(field));
  const values = (def.values || []).filter((spec) => spec && columns.includes(spec.field));
  if (!values.length) {
    return {
      rowLabels: [],
      measureCols: [],
      rows: [],
      grandTotals: [],
      meta: { rawRows: rows.length, shownRows: 0 },
    };
  }
  const indices = {
    rows: rowFields.map((field) => columns.indexOf(field)),
    cols: colFields.map((field) => columns.indexOf(field)),
    values: values.map((spec) => columns.indexOf(spec.field)),
  };
  const filters = def.filters || [];
  const filtered = rows.filter((row) => filters.every((filter) => pivotFilterMatches(row, columns, filter)));
  const rowMap = new Map();
  const colMap = new Map();
  const grand = values.map(() => []);
  const colBuckets = new Map();

  filtered.forEach((row) => {
    const rowVals = indices.rows.map((i) => row[i]);
    const colVals = indices.cols.map((i) => row[i]);
    const rowKey = JSON.stringify(rowVals);
    const colKey = JSON.stringify(colVals);
    if (!rowMap.has(rowKey)) {
      rowMap.set(rowKey, {
        key: rowKey,
        labels: rowVals,
        cells: new Map(),
        allValues: values.map(() => []),
      });
    }
    if (!colMap.has(colKey)) colMap.set(colKey, { key: colKey, labels: colVals });
    if (!colBuckets.has(colKey)) colBuckets.set(colKey, values.map(() => []));
    const colBucket = colBuckets.get(colKey);
    const rowItem = rowMap.get(rowKey);
    values.forEach((spec, vi) => {
      const raw = row[indices.values[vi]];
      rowItem.allValues[vi].push(raw);
      grand[vi].push(raw);
      colBucket[vi].push(raw);
      const cellKey = colKey + "|" + vi;
      if (!rowItem.cells.has(cellKey)) rowItem.cells.set(cellKey, []);
      rowItem.cells.get(cellKey).push(raw);
    });
  });

  const colGroups = Array.from(colMap.values());
  if (!colGroups.length) colGroups.push({ key: "[]", labels: [] });
  const columnTotals = [];
  colGroups.forEach((cg) => {
    const buckets = colBuckets.get(cg.key) || values.map(() => []);
    values.forEach((spec, vi) => columnTotals.push(aggregateValues(buckets[vi] || [], spec.agg || "sum")));
  });
  const measureCols = [];
  const multiValue = values.length > 1;
  colGroups.forEach((cg) => {
    values.forEach((spec, vi) => {
      const agg = spec.agg || "sum";
      let label = aggLabel(agg, options) + " of " + fieldLabel(spec.field, options);
      if (colGroups.length > 1 || colFields.length) {
        const colLabel = cg.labels.length ? cg.labels.join(" · ") : "Total";
        label = multiValue
          ? aggLabel(agg, options) + " " + fieldLabel(spec.field, options) + " · " + colLabel
          : colLabel + " · " + aggLabel(agg, options) + " " + fieldLabel(spec.field, options);
      }
      measureCols.push({
        label,
        colKey: cg.key,
        valueSpec: spec,
        vi,
        colLabels: cg.labels,
        agg,
      });
    });
  });

  const outRows = Array.from(rowMap.values()).map((rowItem) => {
    const cells = measureCols.map((mc) =>
      aggregateValues(rowItem.cells.get(mc.colKey + "|" + mc.vi) || [], mc.agg)
    );
    const rowTotals = values.map((spec, vi) => aggregateValues(rowItem.allValues[vi] || [], spec.agg || "sum"));
    return { labels: rowItem.labels, cells, rowTotals, sortValue: cells[0] };
  });

  // Sorting: row dimension or a measure column.
  const sort = def.sort || { by: "row", index: 0, dir: "asc" };
  const dir = sort.dir === "desc" ? -1 : 1;
  if (sort.by === "value" && measureCols[sort.index]) {
    outRows.sort((a, b) => {
      const diff = (toNum(a.cells[sort.index]) || 0) - (toNum(b.cells[sort.index]) || 0);
      return diff ? dir * diff : 0;
    });
  } else {
    const rowIndex = Math.min(sort.index || 0, Math.max(0, rowFields.length - 1));
    outRows.sort((a, b) => {
      const av = a.labels[rowIndex];
      const bv = b.labels[rowIndex];
      const an = toNum(av);
      const bn = toNum(bv);
      if (an != null && bn != null) return dir * (an - bn);
      return dir * String(av == null ? "" : av).localeCompare(
        String(bv == null ? "" : bv),
        undefined,
        { numeric: true }
      );
    });
  }
  const grandTotals = values.map((spec, vi) => aggregateValues(grand[vi], spec.agg || "sum"));
  return {
    rowFields,
    colFields,
    values,
    measureCols,
    rowLabels: rowFields,
    rows: outRows,
    grandTotals,
    columnTotals,
    colGroups,
    meta: {
      rawRows: rows.length,
      filteredRows: filtered.length,
      groups: outRows.length,
      cells: outRows.length * measureCols.length,
    },
  };
}

/**
 * Aggregate a flat query result into the chart engine's data shape.
 * Categories are kept in first-seen order and capped at 100. Series names are
 * collected from all rows in first-seen order and capped at 10. Missing
 * buckets are aggregated as empty arrays, exactly as KFW does.
 *
 * @param {object} result - `{columns:string[], rows:any[][]}`.
 * @param {string} xField
 * @param {string} yField
 * @param {string} agg
 * @param {string} [seriesField]
 * @param {{fieldLabel?: (name:string)=>string}} [options]
 * @returns {{categories:string[],series:{name:string,values:number[]}[],metadata:object}}
 */
export function buildAggregatedData(result, xField, yField, agg, seriesField, options = {}) {
  const columns = (result && result.columns) || [];
  const rows = (result && result.rows) || [];
  const xIndex = columns.indexOf(xField);
  const yIndex = columns.indexOf(yField);
  const sIndex = seriesField ? columns.indexOf(seriesField) : -1;
  if (xIndex < 0 || yIndex < 0) return { categories: [], series: [], metadata: {} };
  const groups = new Map();
  rows.forEach((row) => {
    const cat = row[xIndex] == null ? "(blank)" : String(row[xIndex]);
    const series = sIndex >= 0 ? (row[sIndex] == null ? "(blank)" : String(row[sIndex])) : yField;
    if (!groups.has(cat)) groups.set(cat, new Map());
    const bucket = groups.get(cat);
    if (!bucket.has(series)) bucket.set(series, []);
    bucket.get(series).push(row[yIndex]);
  });
  const categories = Array.from(groups.keys()).slice(0, 100);
  const seriesNames = uniqueStrings(
    rows.map((row) => (sIndex >= 0 ? (row[sIndex] == null ? "(blank)" : String(row[sIndex])) : yField))
  ).slice(0, 10);
  const series = seriesNames.map((name) => ({
    name: sIndex >= 0 ? name : fieldLabel(name, options),
    values: categories.map((cat) => aggregateValues((groups.get(cat) || new Map()).get(name) || [], agg)),
  }));
  return { categories, series, metadata: { xField, yField, agg } };
}

/**
 * Build a chart's data from explicit context.
 *
 * - If `chart.pivotId` is truthy (KFW's linked-pivot mode), `pivotTable` must
 *   be passed (a computePivotData result). A missing table returns the
 *   "missing pivot" empty shape; an empty table returns `{metadata:{empty:true}}`.
 * - Otherwise `result` is used as the chart's own query dataset.
 * - `chart.measure` filters linked-pivot measures by displayed label.
 * - `fieldLabel` and `totalLabel` allow the client to localize names without
 *   changing the calculation. Defaults preserve KFW's English labels.
 *
 * @param {object} chart
 * @param {{result?: object|null, pivotTable?: object|null, fieldLabel?: Function, totalLabel?: string}} [context]
 */
export function chartDataForView(chart, context = {}) {
  const ctx = context || {};
  if (!chart) return { categories: [], series: [], metadata: {} };
  if (chart.pivotId) {
    const table = ctx.pivotTable;
    if (table == null) return { categories: [], series: [], metadata: {} };
    if (!table.rows || !table.rows.length || !table.measureCols || !table.measureCols.length) {
      return { categories: [], series: [], metadata: { empty: true } };
    }
    const totalLabel = ctx.totalLabel == null ? "Total" : ctx.totalLabel;
    const categories = table.rows.map((row) =>
      row.labels && row.labels.length ? row.labels.join(" · ") : totalLabel
    );
    const seriesCols = table.measureCols.filter((measure) => !chart.measure || measure.label === chart.measure);
    return {
      categories,
      series: seriesCols.map((measure) => ({
        name: measure.label,
        values: table.rows.map((row) => row.cells[table.measureCols.indexOf(measure)]),
      })),
      metadata: { rows: table.rows.length, measures: seriesCols.length },
    };
  }
  const result = ctx.result;
  if (!result) return { categories: [], series: [], metadata: {} };
  const data = buildAggregatedData(result, chart.x, chart.value, chart.agg, chart.series, {
    fieldLabel: ctx.fieldLabel,
  });
  data.metadata.rows = (result.rows || []).length;
  return data;
}
