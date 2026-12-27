import test from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_REPORT_THEME,
  REPORT_THEME_IDS,
  REPORT_THEMES,
  analysisMarkdown,
  buildReportJson,
  buildReportVisualModels,
  buildStandaloneHtml,
  formatReportDate,
  getReportTheme,
  orderedCitations,
  reportChartQueryId,
  reportMarkdownHtml,
  reportThemeStyle,
  reportThemeSwatchStyle,
  sanitizeFilename,
} from "../src/shared/report.js";
import { REPORT_CSS } from "../src/client/report/report-styles.js";

const tr = (key, vars) => {
  const base = {
    analysis: "Analysis",
    section: "Section",
    sectionEmpty: "Not written yet.",
    reportVisualsTitle: "Report visuals",
    reportExhibitsKicker: "Visual evidence",
    reportCitationsKicker: "Sources",
    citationsTitle: "Citations",
    citationsHint: "References",
    untitledSource: "Untitled source",
    citationQuery: "Query",
    knowledgeSrcText: "Text",
    knowledgeSrcDemo: "Demo",
    knowledgeSrcFile: "File",
    knowledgeSrcUrl: "URL",
    total: "Total",
    noSectionsBody: "No sections",
    reportTheme_ivory: "Ivory Executive",
    reportTheme_navy: "Deep Navy",
    reportTheme_mist: "Mist Blueprint",
    reportTheme_midnight: "Midnight Brief",
  }[key] ?? key;
  let out = base;
  if (vars) for (const [name, value] of Object.entries(vars)) out = out.split(`{${name}}`).join(String(value));
  return out;
};

test("four report themes exist with distinct, complete palettes", () => {
  assert.deepEqual(REPORT_THEME_IDS, ["ivory", "navy", "mist", "midnight"]);
  assert.equal(DEFAULT_REPORT_THEME, "ivory");
  assert.equal(REPORT_THEMES.length, 4);
  assert.equal(new Set(REPORT_THEMES.map((theme) => theme.id)).size, 4);
  assert.equal(getReportTheme("missing").id, "ivory");
  assert.equal(getReportTheme("midnight").isDark, true);
  for (const theme of REPORT_THEMES) {
    assert.match(theme.nameKey, /^reportTheme_/);
    assert.match(theme.descKey, /^reportTheme_.*Desc$/);
    for (const key of ["page", "panel", "ink", "accent", "accent2", "coverBg", "coverSolid", "coverInk", "headingFont", "bodyFont", "docHeadingFont", "docBodyFont"]) {
      assert.ok(theme[key], `${theme.id}.${key} is defined`);
    }
    assert.match(theme.swatch, /linear-gradient/);
    assert.match(reportThemeSwatchStyle(theme).backgroundImage, /linear-gradient/);
  }
  assert.notEqual(getReportTheme("ivory").page, getReportTheme("midnight").page);
  assert.notEqual(getReportTheme("navy").accent, getReportTheme("mist").accent);
});

test("theme style exposes paper variables and DSH chart overrides", () => {
  for (const theme of REPORT_THEMES) {
    const style = reportThemeStyle(theme.id);
    assert.equal(style["--rp-page"], theme.page);
    assert.equal(style["--rp-accent"], theme.accent);
    assert.equal(style["--dsw-alias-bg-base"], theme.chartBg);
    assert.equal(style["--dsw-alias-label-primary"], theme.chartInk);
    assert.equal(style.colorScheme, theme.isDark ? "dark" : "light");
  }
});

test("light report themes keep small muted labels above 4.5:1 contrast", () => {
  const luminance = (hex) => {
    const [r, g, b] = [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16) / 255)
      .map((channel) => (channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a, b) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  for (const id of ["ivory", "navy", "mist"]) {
    const theme = getReportTheme(id);
    for (const surface of ["page", "panel", "panel2"]) {
      const ratio = contrast(theme.muted, theme[surface]);
      assert.ok(ratio >= 4.5, `${id}.muted on ${surface} is ${ratio.toFixed(2)}:1`);
    }
  }
});

test("standalone report CSS is self-contained for the export paper", () => {
  assert.ok(REPORT_CSS.length > 6000);
  assert.match(REPORT_CSS, /\.kds-report-paper\s*\{/);
  assert.match(REPORT_CSS, /\[data-report-theme="midnight"\]/);
  assert.match(REPORT_CSS, /\.kds-rp-cover/);
  assert.match(REPORT_CSS, /\.kds-rp-citations/);
  assert.doesNotMatch(REPORT_CSS, /color-mix\(/);
  assert.doesNotMatch(REPORT_CSS, /display:\s*grid/);
});

test("citations are numbered, ordered and anchored with an optional prefix", () => {
  const citations = [{ title: "First" }, { number: 2, title: "Second" }];
  const ordered = orderedCitations(citations);
  assert.deepEqual(ordered.map((item) => item.number), [1, 2]);
  assert.equal(ordered[1].title, "Second");
  const html = reportMarkdownHtml("Value [2], missing [9], **bold**.", [{ number: 2, title: "Source" }], "kds-export-");
  assert.match(html, /href="#kds-export-kds-citation-2"/);
  assert.match(html, /<sup class="kds-citation-ref">/);
  assert.match(html, /\[9\]/);
  assert.match(html, /<strong>bold<\/strong>/);
  assert.doesNotMatch(reportMarkdownHtml('<script>alert(1)</script> [1]', [{ number: 1 }]), /<script>/);
});

test("markdown and JSON exports include theme, exhibits and citations", () => {
  const analysis = {
    id: "a1",
    name: "Board review",
    goal: "Explain the quarter",
    queryId: "q1",
    sections: [{ id: "s1", title: "Summary", prompt: "brief", content: "Revenue grew **12%** [1]." }],
    citations: [{ number: 1, title: "Metrics handbook", source: "Internal", sourceType: "text", snippet: "Definitions." }],
    attachments: [{ type: "chart", id: "c1" }],
  };
  const md = analysisMarkdown(analysis, tr, { visuals: [{ title: "Revenue", typeLabel: "bar" }] });
  assert.match(md, /^# Board review/);
  assert.match(md, /## Report visuals/);
  assert.match(md, /\*\*Revenue\*\* \(bar\)/);
  assert.match(md, /## Summary/);
  assert.match(md, /\[1\] \*\*Metrics handbook\*\*/);

  const json = buildReportJson({
    analysis,
    theme: "navy",
    tr,
    lang: "en",
    preparedAt: "2026-12-27T00:00:00.000Z",
    models: [{ chart: { id: "c1", title: "Revenue", type: "bar" }, queryId: "q1" }],
    datasetName: "Sales",
  });
  assert.equal(json.format, "dsh-data-studio-analysis-report");
  assert.equal(json.reportTheme, "navy");
  assert.equal(json.reportThemeName, "Deep Navy");
  assert.equal(json.report.title, "Board review");
  assert.equal(json.report.datasetName, "Sales");
  assert.equal(json.report.sections.length, 1);
  assert.equal(json.report.sections[0].index, 1);
  assert.equal(json.report.sections[0].brief, "brief");
  assert.equal(json.report.citations.length, 1);
  assert.equal(json.report.visuals[0].title, "Revenue");
  assert.equal(json.analysis.id, "a1");
});

test("standalone HTML escapes its title and embeds theme CSS plus print rules", () => {
  const html = buildStandaloneHtml({
    title: "<script>Alert</script> & Co",
    paperHtml: '<article class="kds-report-paper">Body</article>',
    css: REPORT_CSS,
    lang: "zh",
    theme: "mist",
    preparedAt: "2026-12-27T00:00:00.000Z",
  });
  assert.match(html, /^<!doctype html>/);
  assert.match(html, /<html lang="zh-CN">/);
  assert.match(html, /&lt;script&gt;Alert&lt;\/script&gt; &amp; Co/);
  assert.doesNotMatch(html, /<script>Alert<\/script>/);
  assert.match(html, /@page \{ size: A4 portrait;/);
  assert.match(html, /data-report-theme="mist"/);
  assert.match(html, /\.kds-report-paper/);
});

test("filenames and dates are export-safe", () => {
  assert.equal(sanitizeFilename('Q1/Q2: "Board" *report*?'), "Q1 Q2 Board report");
  assert.equal(sanitizeFilename("   "), "analysis-report");
  assert.equal(sanitizeFilename("..."), "analysis-report");
  assert.match(sanitizeFilename("年度/经营：复盘"), /年度 经营：复盘/);
  assert.match(formatReportDate("zh", "2026-12-27T00:00:00.000Z"), /2026/);
  assert.match(formatReportDate("en", "not-a-date"), /\d{4}/);
});

test("report visual models aggregate without DOM and expose loading/error states", () => {
  const analysis = {
    id: "a1",
    queryId: "fallback",
    attachments: [{ type: "chart", id: "c1" }, { type: "chart", id: "c2" }, { type: "chart", id: "missing" }],
  };
  const charts = [
    { id: "c1", name: "Revenue", type: "bar", queryId: "q1", x: "month", value: "sales", agg: "sum" },
    { id: "c2", name: "Pivot chart", type: "bar", pivotId: "p1", x: "", value: "", agg: "sum" },
  ];
  const pivots = [{ id: "p1", queryId: "q2", rows: ["region"], columns: [], values: [{ field: "sales", agg: "sum" }] }];
  const results = new Map([
    ["q1", { columns: ["month", "sales"], rows: [["Jan", 10], ["Feb", 20], ["Jan", 5]] }],
    ["q2", { columns: ["region", "sales"], rows: [["East", 4], ["West", 6]] }],
  ]);
  const models = buildReportVisualModels({ analysis, charts, pivots, results, tr, errors: {} });
  assert.equal(models.length, 2);
  assert.equal(reportChartQueryId(charts[0], pivots, analysis.queryId), "q1");
  assert.equal(reportChartQueryId(charts[1], pivots, analysis.queryId), "q2");
  assert.equal(models[0].hasData, true);
  assert.equal(models[0].loading, false);
  assert.deepEqual(models[0].data.categories, ["Jan", "Feb"]);
  assert.deepEqual(models[0].data.series[0].values, [15, 20]);
  assert.equal(models[1].pivot.id, "p1");
  assert.equal(models[1].hasData, true);

  const loading = buildReportVisualModels({ analysis: { attachments: [{ type: "chart", id: "c1" }] }, charts: [charts[0]], results: new Map(), tr });
  assert.equal(loading[0].loading, true);
  assert.equal(loading[0].hasData, false);
  const failed = buildReportVisualModels({ analysis: { attachments: [{ type: "chart", id: "c1" }] }, charts: [charts[0]], results, tr, errors: { q1: "boom" } });
  assert.equal(failed[0].error, "boom");
  assert.equal(failed[0].loading, false);
});
