import test from "node:test";
import assert from "node:assert/strict";

import {
  EM_DASH,
  toNum,
  fmtNumber,
  fmtCompact,
  fmtCurrency,
  formatPivotValue,
  formatKpiValue,
  csvCell,
  escapeHtml,
  esc,
  markdownInline,
  markdownTableToHtml,
  markdownToHtml,
  renderMarkdown,
} from "../src/shared/format.js";

test("toNum parses KFW display values", () => {
  assert.equal(toNum(12.5), 12.5);
  assert.equal(toNum(true), 1);
  assert.equal(toNum(false), 0);
  assert.equal(toNum("$1,200.50"), 1200.5);
  assert.equal(toNum(" 42% "), 42);
  assert.equal(toNum("-1,200.5"), -1200.5);
  assert.equal(toNum(""), null);
  assert.equal(toNum("   "), null);
  assert.equal(toNum("abc"), null);
  assert.equal(toNum(null), null);
  assert.equal(toNum(Infinity), null);
});

test("number, percent, compact and currency formatters follow KFW conventions", () => {
  assert.equal(EM_DASH, "—");
  assert.equal(fmtNumber(null), EM_DASH);
  assert.equal(fmtNumber("—"), "—");
  assert.equal(fmtNumber("abc"), "abc");
  assert.equal(fmtNumber("1,234.5", "number", "en-US"), "1,234.5");
  assert.equal(fmtNumber(0.42, "percent", "en-US"), "42%");
  assert.equal(
    fmtNumber(12345, "compact", "en-US"),
    new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 }).format(12345)
  );

  assert.equal(fmtCompact(999, "en-US"), "999");
  assert.equal(fmtCompact(1234, "en-US"), "1.2K");
  assert.equal(fmtCompact(1_000_000, "en-US"), "1M");
  assert.equal(fmtCompact(-1_500_000_000, "en-US"), "-1.5B");
  assert.equal(fmtCompact(null), "");
  assert.equal(fmtCompact("abc"), "abc");

  assert.equal(fmtCurrency(1234.5, { currency: "¥", decimals: 1, locale: "en-US" }), "¥1,234.5");
  assert.equal(fmtCurrency("1234.5", { currency: "$", decimals: 2, locale: "en-US" }), "$1,234.50");
  assert.equal(fmtCurrency(null), EM_DASH);
  assert.equal(fmtCurrency("abc"), "abc");
});

test("formatPivotValue keeps pivot/table percentage and auto rules", () => {
  assert.equal(formatPivotValue(null, "auto"), EM_DASH);
  assert.equal(formatPivotValue("abc", "auto"), "abc");
  assert.equal(formatPivotValue(12.5, "percent", { agg: "sum" }, "en-US"), "12.5%");
  assert.equal(formatPivotValue(0.125, "percent", { agg: "avg" }, "en-US"), "12.5%");
  assert.equal(formatPivotValue(1234, "compact", {}, "en-US"), "1.2K");
  assert.equal(formatPivotValue(1234.5, "number", {}, "en-US"), "1,234.5");
  assert.equal(formatPivotValue(4.2, "auto", { agg: "sum" }, "en-US"), "4.2");
  assert.equal(formatPivotValue(12.6, "auto", { agg: "sum" }, "en-US"), "13");
  assert.equal(formatPivotValue(1234.5, "auto", { agg: "count" }, "en-US"), "1,234.5");
});

test("formatKpiValue supports formats, decimals, prefix/suffix and currency", () => {
  assert.equal(formatKpiValue(null, {}), EM_DASH);
  assert.equal(formatKpiValue("abc", {}), "abc");
  assert.equal(formatKpiValue(42.5, { format: "percent", decimals: 1 }, "en-US"), "42.5%");
  assert.equal(formatKpiValue(1234.5, { format: "currency", currency: "$", decimals: 2 }, "en-US"), "$1,234.50");
  assert.equal(
    formatKpiValue(1234.5, { format: "number", decimals: 1, prefix: "约 ", suffix: " 元" }, "en-US"),
    "约 1,234.5 元"
  );
  assert.equal(formatKpiValue(1_500_000, { format: "compact" }, "en-US"), "1.5M");
  assert.equal(formatKpiValue(1234.5, { format: "auto", decimals: 1 }, "en-US"), "1,234.5");
  assert.equal(formatKpiValue(4.2, { format: "auto" }, "en-US"), "4.2");
});

test("csvCell neutralises spreadsheet formulas while preserving numeric negatives", () => {
  assert.equal(csvCell(null), "");
  assert.equal(csvCell(undefined), "");
  assert.equal(csvCell("plain"), "plain");
  assert.equal(csvCell(123), "123");
  assert.equal(csvCell(false), "false");
  assert.equal(csvCell("a,b"), '"a,b"');
  assert.equal(csvCell('a"b'), '"a""b"');
  assert.equal(csvCell("line1\nline2"), '"line1\nline2"');
  assert.equal(csvCell("=1+1"), "'=1+1");
  assert.equal(csvCell("+SUM(A1)"), "'+SUM(A1)");
  assert.equal(csvCell("@cmd"), "'@cmd");
  assert.equal(csvCell("-cmd"), "'-cmd");
  assert.equal(csvCell("-123.45"), "-123.45");
  assert.equal(csvCell("\tfoo"), "'\tfoo");
  assert.equal(csvCell("=SUM(1,2)"), '"\'=SUM(1,2)"');
});

test("markdown renderer escapes raw HTML and blocks non-http links", () => {
  assert.equal(esc, escapeHtml);
  assert.equal(escapeHtml(`<a href="x">'&`), "&lt;a href=&quot;x&quot;&gt;&#39;&amp;");

  const raw = markdownInline('<img src=x onerror="alert(1)">');
  assert.ok(!raw.includes("<img"));
  assert.match(raw, /^&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;$/);

  const jsLink = markdownInline("[bad](javascript:alert(1))");
  assert.ok(!jsLink.includes("<a "));
  assert.match(jsLink, /javascript:alert\(1\)/);

  const link = markdownInline("[ok](https://example.com/?a=1&b=2)");
  assert.equal(
    link,
    '<a href="https://example.com/?a=1&amp;b=2" target="_blank" rel="noopener">ok</a>'
  );
  assert.equal(markdownInline("**bold** and *em* and `x < y`"), "<strong>bold</strong> and <em>em</em> and <code>x &lt; y</code>");

  const html = markdownToHtml("<script>alert(1)</script>\n\n[bad](javascript:alert(1))");
  assert.ok(!html.includes("<script"));
  assert.ok(!html.includes("<a "));
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
});

test("markdownToHtml renders the documented block subset, including fenced code", () => {
  const md = [
    "# Heading",
    "",
    "- one",
    "- two",
    "",
    "1. first",
    "2. second",
    "",
    "> quote",
    "",
    "| Name | Value |",
    "| --- | --- |",
    "| <b>x</b> | **1** |",
    "",
    "---",
    "",
    "```js",
    "const x = <tag>;",
    "```",
  ].join("\n");
  const html = markdownToHtml(md);
  assert.match(html, /<h1>Heading<\/h1>/);
  assert.match(html, /<ul><li>one<\/li><li>two<\/li><\/ul>/);
  assert.match(html, /<ol><li>first<\/li><li>second<\/li><\/ol>/);
  assert.match(html, /<blockquote>quote<\/blockquote>/);
  assert.match(html, /<table><thead><tr><th>Name<\/th><th>Value<\/th><\/tr><\/thead>/);
  assert.match(html, /<td>&lt;b&gt;x&lt;\/b&gt;<\/td><td><strong>1<\/strong><\/td>/);
  assert.match(html, /<hr>/);
  assert.match(html, /<pre><code>const x = &lt;tag&gt;;\n<\/code><\/pre>/);
  assert.ok(!html.includes("@@CODE"), "fence placeholders must not leak into output");
  assert.equal(renderMarkdown, markdownToHtml);
  assert.equal(markdownToHtml(""), "");
  assert.equal(markdownTableToHtml(["only header"]), "");
});
