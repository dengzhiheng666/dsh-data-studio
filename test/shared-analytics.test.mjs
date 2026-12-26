import test from "node:test";
import assert from "node:assert/strict";

import {
  AGGREGATIONS,
  DEFAULT_AGG_LABELS,
  inferFieldKind,
  columnKindMap,
  aggregateValues,
  pivotFilterMatches,
  computePivotData,
  buildAggregatedData,
  chartDataForView,
} from "../src/shared/analytics.js";

const RESULT = {
  columns: ["region", "product", "channel", "sales", "units"],
  rows: [
    ["East", "A", "Online", "100", 2],
    ["East", "A", "Retail", "50", 1],
    ["East", "A", "Online", "150", 3],
    ["East", "B", "Online", "30", null],
    ["West", "A", "Online", "200", 4],
    ["West", "B", "Retail", null, 1],
    ["West", "B", "Retail", "70", 5],
    ["South", "C", "Online", "999", 9],
  ],
};

const PIVOT = {
  rows: ["region", "product"],
  columns: ["channel"],
  values: [
    { field: "sales", agg: "sum" },
    { field: "units", agg: "count" },
  ],
  filters: [{ field: "region", op: "notEquals", value: "South" }],
  sort: { by: "row", index: 0, dir: "asc" },
};

test("inferFieldKind and columnKindMap mirror KFW type inference", () => {
  assert.deepEqual(AGGREGATIONS, ["sum", "avg", "count", "min", "max", "countDistinct"]);
  assert.equal(DEFAULT_AGG_LABELS.countDistinct, "Distinct");
  assert.equal(inferFieldKind("sales", ""), "num");
  assert.equal(inferFieldKind("id", ""), "text");
  assert.equal(inferFieldKind("created_at", "TIMESTAMP"), "date");
  assert.equal(inferFieldKind("amount", "DECIMAL(18,2)"), "num");
  assert.equal(inferFieldKind("label", "VARCHAR"), "text");

  const kinds = columnKindMap({
    columns: ["id", "amount", "note", "created", "empty"],
    columnTypes: ["", "", "", "", ""],
    rows: [
      ["1", "1,200.50", "hello", "2025-01-01", null],
      ["2", "$300", "world", "2025-02-01", ""],
    ],
  });
  assert.equal(kinds.id, "text", "names ending in id stay text");
  assert.equal(kinds.amount, "num", "all-numeric sample values promote to num");
  assert.equal(kinds.note, "text");
  assert.equal(kinds.created, "text", "dates without a date type are not inferred as numeric");
  assert.equal(kinds.empty, "text", "empty samples do not promote");
  assert.deepEqual(columnKindMap(null), {});
});

test("aggregateValues matches KFW count, distinct and numeric rules", () => {
  assert.equal(aggregateValues(["10", 5, null, "bad"], "sum"), 15);
  assert.equal(aggregateValues(["10", 5, null, "bad"], "avg"), 7.5);
  assert.equal(aggregateValues(["10", 5, 0], "min"), 0);
  assert.equal(aggregateValues(["10", 5, 0], "max"), 10);
  assert.equal(aggregateValues(["10", 5, null], "count"), 3, "count includes null");
  assert.equal(aggregateValues([], "count"), 0);
  assert.equal(aggregateValues(["1", 1, null, undefined], "countDistinct"), 3, "1 and \"1\" collide, null/undefined stay distinct");
  assert.equal(aggregateValues([null, "not-a-number"], "avg"), 0, "avg falls back to 0 with no numerics");
  assert.equal(aggregateValues([], "sum"), 0);
  assert.equal(aggregateValues([4, 6], "unknown-agg"), 10, "unknown aggregation behaves as sum");
});

test("pivotFilterMatches covers string, numeric, empty and missing-column cases", () => {
  const columns = ["name", "amount", "note"];
  assert.equal(pivotFilterMatches(["East", 10, "x"], columns, { field: "name", op: "equals", value: "east" }), true);
  assert.equal(pivotFilterMatches(["East", 10, "x"], columns, { field: "name", op: "notEquals", value: "west" }), true);
  assert.equal(pivotFilterMatches(["East", 10, "x"], columns, { field: "name", op: "contains", value: "as" }), true);
  assert.equal(pivotFilterMatches(["East", 10, "x"], columns, { field: "name", op: "contains", value: "zz" }), false);
  assert.equal(pivotFilterMatches(["East", 10, "x"], columns, { field: "amount", op: "gt", value: "9" }), true);
  assert.equal(pivotFilterMatches(["East", 10, "x"], columns, { field: "amount", op: "lt", value: "10" }), false);
  assert.equal(pivotFilterMatches(["East", 10, "x"], columns, { field: "amount", op: "gte", value: "10" }), true);
  assert.equal(pivotFilterMatches(["East", 10, "x"], columns, { field: "amount", op: "lte", value: "10" }), true);
  assert.equal(pivotFilterMatches(["East", 10, "x"], columns, { field: "note", op: "isEmpty" }), false);
  assert.equal(pivotFilterMatches(["East", 10, null], columns, { field: "note", op: "isEmpty" }), true);
  assert.equal(pivotFilterMatches(["East", 10, ""], columns, { field: "note", op: "notEmpty" }), false);
  assert.equal(pivotFilterMatches(["East", 10, "x"], columns, { field: "missing", op: "equals", value: "x" }), true);
});

test("computePivotData supports multi-level rows, column groups, filters, measures and totals", () => {
  const before = JSON.stringify({ RESULT, PIVOT });
  const table = computePivotData(PIVOT, RESULT);
  assert.ok(table);
  assert.equal(JSON.stringify({ RESULT, PIVOT }), before, "must not mutate pivot or result");
  assert.deepEqual(table.rowFields, ["region", "product"]);
  assert.deepEqual(table.colFields, ["channel"]);
  assert.deepEqual(table.colGroups.map((group) => group.labels), [["Online"], ["Retail"]]);
  assert.deepEqual(
    table.measureCols.map((measure) => measure.label),
    ["Sum sales · Online", "Count units · Online", "Sum sales · Retail", "Count units · Retail"]
  );
  assert.deepEqual(
    table.rows.map((row) => [row.labels, row.cells, row.rowTotals]),
    [
      [["East", "A"], [250, 2, 50, 1], [300, 3]],
      [["East", "B"], [30, 1, 0, 0], [30, 1]],
      [["West", "A"], [200, 1, 0, 0], [200, 1]],
      [["West", "B"], [0, 0, 70, 2], [70, 2]],
    ]
  );
  // count counts non-null and null units cells alike; it is not a SUM(units).
  assert.deepEqual(table.grandTotals, [600, 7]);
  assert.deepEqual(table.columnTotals, [480, 4, 120, 3], "column totals aggregate raw rows per column group, not row averages");
  assert.deepEqual(table.meta, { rawRows: 8, filteredRows: 7, groups: 4, cells: 16 });
  assert.equal(table.rows[0].sortValue, 250);
});

test("computePivotData sorting by value, descending and label callbacks", () => {
  const byValue = computePivotData(
    { ...PIVOT, sort: { by: "value", index: 0, dir: "desc" } },
    RESULT
  );
  assert.deepEqual(byValue.rows.map((row) => row.labels), [
    ["East", "A"],
    ["West", "A"],
    ["East", "B"],
    ["West", "B"],
  ]);

  const translated = computePivotData(PIVOT, RESULT, {
    fieldLabel: (name) => name.toUpperCase(),
    aggLabel: (agg) => ({ sum: "合计", count: "计数" }[agg] || agg),
  });
  assert.equal(translated.measureCols[0].label, "合计 SALES · Online");
  assert.equal(translated.measureCols[1].label, "计数 UNITS · Online");
});

test("computePivotData preserves empty and no-measure shapes", () => {
  assert.equal(computePivotData(PIVOT, null), null);
  assert.equal(computePivotData(PIVOT, {}), null);
  assert.deepEqual(computePivotData({ ...PIVOT, values: [] }, RESULT), {
    rowLabels: [],
    measureCols: [],
    rows: [],
    grandTotals: [],
    meta: { rawRows: 8, shownRows: 0 },
  });

  const noRows = computePivotData(PIVOT, {
    columns: RESULT.columns,
    rows: [],
  });
  assert.equal(noRows.rows.length, 0);
  assert.equal(noRows.measureCols.length, 2, "single empty colGroup still yields one measure per value");
  assert.deepEqual(noRows.measureCols.map((measure) => measure.label), ["Sum sales · Total", "Count units · Total"]);
  assert.deepEqual(noRows.grandTotals, [0, 0]);

  const oneLevel = computePivotData(
    {
      rows: ["region"],
      columns: [],
      values: [{ field: "sales", agg: "avg" }],
      filters: [],
      sort: { by: "row", index: 0, dir: "asc" },
    },
    RESULT
  );
  assert.equal(oneLevel.measureCols[0].label, "Avg of sales");
  assert.deepEqual(oneLevel.rows.map((row) => row.labels[0]), ["East", "South", "West"]);
  assert.equal(oneLevel.rows.find((row) => row.labels[0] === "South").cells[0], 999);
});

test("buildAggregatedData aggregates numeric strings and missing buckets into chart series", () => {
  const data = buildAggregatedData(RESULT, "region", "sales", "sum", "product");
  assert.deepEqual(data.categories, ["East", "West", "South"]);
  assert.deepEqual(data.series.map((series) => series.name), ["A", "B", "C"]);
  assert.deepEqual(data.series[0].values, [300, 200, 0]);
  assert.deepEqual(data.series[1].values, [30, 70, 0]);
  assert.deepEqual(data.series[2].values, [0, 0, 999]);
  assert.deepEqual(data.metadata, { xField: "region", yField: "sales", agg: "sum" });

  const counted = buildAggregatedData(RESULT, "region", "sales", "count");
  assert.deepEqual(counted.categories, ["East", "West", "South"]);
  assert.deepEqual(counted.series.map((series) => series.name), ["sales"]);
  assert.deepEqual(counted.series[0].values, [4, 3, 1], "count includes the null sales cell");

  const labelled = buildAggregatedData(RESULT, "region", "sales", "sum", "", {
    fieldLabel: (name) => "地区销售额:" + name,
  });
  assert.equal(labelled.series[0].name, "地区销售额:sales");
  assert.deepEqual(buildAggregatedData(RESULT, "missing", "sales", "sum"), {
    categories: [],
    series: [],
    metadata: {},
  });
});

test("chartDataForView works for linked pivots and standalone queries", () => {
  const table = computePivotData(PIVOT, RESULT);
  const linked = chartDataForView(
    { pivotId: "p1", queryId: "q1", measure: "Sum sales · Online", type: "bar" },
    { pivotTable: table, result: RESULT }
  );
  assert.deepEqual(linked.categories, ["East · A", "East · B", "West · A", "West · B"]);
  assert.deepEqual(linked.series, [{ name: "Sum sales · Online", values: [250, 30, 200, 0] }]);
  assert.deepEqual(linked.metadata, { rows: 4, measures: 1 });

  const allMeasures = chartDataForView({ pivotId: "p1", measure: "" }, { pivotTable: table });
  assert.equal(allMeasures.series.length, 4);
  assert.equal(allMeasures.metadata.measures, 4);

  assert.deepEqual(chartDataForView({ pivotId: "p1" }, { pivotTable: null }), {
    categories: [],
    series: [],
    metadata: {},
  });
  assert.deepEqual(chartDataForView({ pivotId: "p1" }, { pivotTable: { rows: [], measureCols: [] } }), {
    categories: [],
    series: [],
    metadata: { empty: true },
  });

  const standalone = chartDataForView(
    { pivotId: "", x: "region", value: "sales", agg: "sum", series: "product" },
    { result: RESULT }
  );
  assert.equal(standalone.metadata.rows, 8);
  assert.equal(standalone.metadata.xField, "region");
  assert.deepEqual(standalone.categories, ["East", "West", "South"]);
  assert.deepEqual(chartDataForView({ pivotId: "", x: "region", value: "sales" }), {
    categories: [],
    series: [],
    metadata: {},
  });
  assert.deepEqual(chartDataForView(null, { result: RESULT }), {
    categories: [],
    series: [],
    metadata: {},
  });
});

test("empty pivot row labels use the configurable total label", () => {
  const table = {
    rows: [{ labels: [], cells: [42] }],
    measureCols: [{ label: "合计", valueSpec: { field: "sales", agg: "sum" } }],
  };
  const data = chartDataForView({ pivotId: "p1" }, { pivotTable: table, totalLabel: "总计" });
  assert.deepEqual(data.categories, ["总计"]);
  assert.deepEqual(data.series, [{ name: "合计", values: [42] }]);
  assert.deepEqual(data.metadata, { rows: 1, measures: 1 });
});
