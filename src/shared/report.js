/**
 * Shared, dependency-free helpers for Data Studio analysis reports.
 *
 * The same report model drives the live preview, the standalone HTML export
 * and the DOCX builder. Everything here is deterministic and DOM-free so it
 * can be covered by Node tests.
 */

import { chartDataForView, computePivotData } from "./analytics.js";
import { markdownToHtml } from "./format.js";

export const REPORT_THEME_IDS = ["ivory", "navy", "mist", "midnight"];
export const DEFAULT_REPORT_THEME = "ivory";

const IVORY = {
  id: "ivory",
  nameKey: "reportTheme_ivory",
  descKey: "reportTheme_ivoryDesc",
  swatch: "linear-gradient(135deg,#0e3b37 0%,#2e7368 42%,#e3bf7f 42%,#f7f2e8 100%)",
  outer: "#e5ded0",
  page: "#f4efe5",
  pagePattern:
    "radial-gradient(circle at 10% 0%, rgba(255,255,255,.68), transparent 34%), radial-gradient(circle at 92% 14%, rgba(177,123,54,.10), transparent 30%)",
  pagePatternSize: "auto",
  panel: "#fffdf8",
  panel2: "#f6efe2",
  ink: "#1e2926",
  inkSoft: "#46534e",
  muted: "#606a62",
  accent: "#145f58",
  accent2: "#b17b36",
  accentSoft: "rgba(20,95,88,.09)",
  accentLine: "rgba(20,95,88,.28)",
  line: "rgba(30,41,38,.16)",
  lineSoft: "rgba(30,41,38,.085)",
  coverBg: "linear-gradient(132deg,#0e3b37 0%,#19554f 48%,#2e7368 100%)",
  coverSolid: "#123f3a",
  coverInk: "#fff9ec",
  coverMuted: "rgba(255,249,236,.78)",
  coverAccent: "#e3bf7f",
  coverPattern:
    "radial-gradient(circle at 82% 16%, rgba(227,191,127,.34), transparent 38%), radial-gradient(circle at 6% 100%, rgba(255,255,255,.10), transparent 40%), linear-gradient(115deg, transparent 61%, rgba(255,255,255,.075) 61%, rgba(255,255,255,.075) 62%, transparent 62%)",
  headingFont: "Georgia, 'Iowan Old Style', 'Times New Roman', 'Noto Serif SC', 'Songti SC', 'SimSun', serif",
  bodyFont: "Inter, 'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', system-ui, sans-serif",
  headingWeight: 650,
  titleSize: "42px",
  kicker: "#e3bf7f",
  radius: "18px",
  coverRadius: "18px",
  shadow: "0 28px 70px rgba(44,36,20,.20), 0 3px 10px rgba(44,36,20,.08)",
  sectionNumBg: "rgba(20,95,88,.10)",
  sectionNumInk: "#145f58",
  quoteBg: "rgba(177,123,54,.09)",
  quoteBorder: "#b17b36",
  tableHead: "rgba(20,95,88,.09)",
  codeBg: "rgba(30,41,38,.065)",
  visualBorder: "rgba(30,41,38,.14)",
  visualShadow: "0 10px 26px -20px rgba(44,36,20,.42)",
  chartBg: "#fffdf8",
  chartSurface: "#f6efe2",
  chartLine: "rgba(30,41,38,.16)",
  chartInk: "#1e2926",
  chartMuted: "#5b675f",
  docHeadingFont: "Georgia",
  docBodyFont: "Calibri",
  docEastAsiaHeading: "SimSun",
  docEastAsiaBody: "Microsoft YaHei",
  isDark: false,
};

const NAVY = {
  id: "navy",
  nameKey: "reportTheme_navy",
  descKey: "reportTheme_navyDesc",
  swatch: "linear-gradient(135deg,#08162c 0%,#1c467b 52%,#e0bf7e 52%,#f5f7fb 100%)",
  outer: "#d7dfea",
  page: "#f4f7fb",
  pagePattern:
    "radial-gradient(rgba(23,58,104,.10) .8px, transparent .8px), linear-gradient(180deg, rgba(23,58,104,.04), transparent 260px)",
  pagePatternSize: "18px 18px, auto",
  panel: "#ffffff",
  panel2: "#edf2f9",
  ink: "#0f1e35",
  inkSoft: "#3d4f67",
  muted: "#56657b",
  accent: "#173a68",
  accent2: "#b78a3e",
  accentSoft: "rgba(23,58,104,.08)",
  accentLine: "rgba(23,58,104,.26)",
  line: "rgba(15,30,53,.15)",
  lineSoft: "rgba(15,30,53,.075)",
  coverBg: "linear-gradient(128deg,#071427 0%,#102d53 52%,#1e4a80 100%)",
  coverSolid: "#0a1c36",
  coverInk: "#f8f5ed",
  coverMuted: "rgba(248,245,237,.76)",
  coverAccent: "#e0bf7e",
  coverPattern:
    "radial-gradient(circle at 80% 12%, rgba(224,191,126,.34), transparent 38%), linear-gradient(120deg, transparent 56%, rgba(255,255,255,.075) 56%, rgba(255,255,255,.075) 57%, transparent 57%)",
  headingFont: "'Helvetica Neue', Arial, 'Noto Sans SC', 'Microsoft YaHei', sans-serif",
  bodyFont: "Inter, 'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', system-ui, sans-serif",
  headingWeight: 700,
  titleSize: "40px",
  kicker: "#e0bf7e",
  radius: "12px",
  coverRadius: "14px",
  shadow: "0 28px 68px rgba(14,32,58,.22), 0 3px 10px rgba(14,32,58,.10)",
  sectionNumBg: "rgba(23,58,104,.10)",
  sectionNumInk: "#173a68",
  quoteBg: "rgba(183,138,62,.09)",
  quoteBorder: "#b78a3e",
  tableHead: "rgba(23,58,104,.09)",
  codeBg: "rgba(15,30,53,.06)",
  visualBorder: "rgba(15,30,53,.13)",
  visualShadow: "0 12px 26px -20px rgba(14,32,58,.42)",
  chartBg: "#ffffff",
  chartSurface: "#edf2f9",
  chartLine: "rgba(15,30,53,.15)",
  chartInk: "#0f1e35",
  chartMuted: "#53647c",
  docHeadingFont: "Arial",
  docBodyFont: "Calibri",
  docEastAsiaHeading: "Microsoft YaHei",
  docEastAsiaBody: "Microsoft YaHei",
  isDark: false,
};

const MIST = {
  id: "mist",
  nameKey: "reportTheme_mist",
  descKey: "reportTheme_mistDesc",
  swatch: "linear-gradient(135deg,#d7e9fb 0%,#9bc5ec 48%,#1d5fb8 48%,#f2f7fd 100%)",
  outer: "#d8e5f2",
  page: "#f1f7fd",
  pagePattern:
    "linear-gradient(rgba(57,104,160,.07) 1px, transparent 1px), linear-gradient(90deg, rgba(57,104,160,.07) 1px, transparent 1px)",
  pagePatternSize: "26px 26px",
  panel: "#fbfdff",
  panel2: "#e8f2fb",
  ink: "#112a44",
  inkSoft: "#3b5874",
  muted: "#566e86",
  accent: "#1d5fb8",
  accent2: "#0f8b8d",
  accentSoft: "rgba(29,95,184,.09)",
  accentLine: "rgba(29,95,184,.26)",
  line: "rgba(17,42,68,.15)",
  lineSoft: "rgba(17,42,68,.075)",
  coverBg: "linear-gradient(135deg,#e7f3ff 0%,#c5def6 46%,#99c4eb 100%)",
  coverSolid: "#c4dcf2",
  coverInk: "#0f2a47",
  coverMuted: "rgba(15,42,71,.74)",
  coverAccent: "#1d5fb8",
  coverPattern:
    "linear-gradient(rgba(29,95,184,.10) 1px, transparent 1px), linear-gradient(90deg, rgba(29,95,184,.10) 1px, transparent 1px), radial-gradient(circle at 84% 18%, rgba(255,255,255,.85), transparent 34%)",
  headingFont: "'Helvetica Neue', Arial, 'Noto Sans SC', 'Microsoft YaHei', sans-serif",
  bodyFont: "Inter, 'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', system-ui, sans-serif",
  headingWeight: 700,
  titleSize: "40px",
  kicker: "#1d5fb8",
  radius: "18px",
  coverRadius: "18px",
  shadow: "0 28px 68px rgba(24,61,100,.18), 0 3px 10px rgba(24,61,100,.08)",
  sectionNumBg: "rgba(29,95,184,.10)",
  sectionNumInk: "#1d5fb8",
  quoteBg: "rgba(15,139,141,.08)",
  quoteBorder: "#0f8b8d",
  tableHead: "rgba(29,95,184,.09)",
  codeBg: "rgba(17,42,68,.06)",
  visualBorder: "rgba(29,95,184,.16)",
  visualShadow: "0 12px 26px -20px rgba(24,61,100,.38)",
  chartBg: "#fbfdff",
  chartSurface: "#e8f2fb",
  chartLine: "rgba(17,42,68,.15)",
  chartInk: "#112a44",
  chartMuted: "#506b84",
  docHeadingFont: "Arial",
  docBodyFont: "Calibri",
  docEastAsiaHeading: "Microsoft YaHei",
  docEastAsiaBody: "Microsoft YaHei",
  isDark: false,
};

const MIDNIGHT = {
  id: "midnight",
  nameKey: "reportTheme_midnight",
  descKey: "reportTheme_midnightDesc",
  swatch: "linear-gradient(135deg,#080d14 0%,#162c44 46%,#5eead4 46%,#a78bfa 100%)",
  outer: "#05080d",
  page: "#0c121a",
  pagePattern:
    "radial-gradient(circle at 12% 0%, rgba(94,234,212,.11), transparent 30%), radial-gradient(circle at 88% 18%, rgba(167,139,250,.10), transparent 34%)",
  pagePatternSize: "auto",
  panel: "#131c28",
  panel2: "#0f1722",
  ink: "#eaf2fb",
  inkSoft: "#b3c2d5",
  muted: "#8494aa",
  accent: "#5eead4",
  accent2: "#a78bfa",
  accentSoft: "rgba(94,234,212,.10)",
  accentLine: "rgba(94,234,212,.28)",
  line: "rgba(200,220,245,.16)",
  lineSoft: "rgba(200,220,245,.085)",
  coverBg: "linear-gradient(132deg,#08121d 0%,#11253a 48%,#1b3158 100%)",
  coverSolid: "#0b1929",
  coverInk: "#f4fbff",
  coverMuted: "rgba(230,243,255,.72)",
  coverAccent: "#7dd3fc",
  coverPattern:
    "radial-gradient(circle at 80% 14%, rgba(94,234,212,.25), transparent 38%), radial-gradient(circle at 6% 94%, rgba(167,139,250,.22), transparent 36%), linear-gradient(115deg, transparent 62%, rgba(255,255,255,.06) 62%, rgba(255,255,255,.06) 63%, transparent 63%)",
  headingFont: "'Iowan Old Style', Georgia, 'Noto Serif SC', 'Songti SC', 'SimSun', serif",
  bodyFont: "Inter, 'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', system-ui, sans-serif",
  headingWeight: 650,
  titleSize: "40px",
  kicker: "#7dd3fc",
  radius: "18px",
  coverRadius: "18px",
  shadow: "0 32px 78px rgba(0,0,0,.52), 0 4px 12px rgba(0,0,0,.32)",
  sectionNumBg: "rgba(94,234,212,.12)",
  sectionNumInk: "#5eead4",
  quoteBg: "rgba(125,211,252,.08)",
  quoteBorder: "#7dd3fc",
  tableHead: "rgba(94,234,212,.09)",
  codeBg: "rgba(255,255,255,.07)",
  visualBorder: "rgba(125,211,252,.18)",
  visualShadow: "0 16px 34px -24px rgba(0,0,0,.9), inset 0 1px 0 rgba(255,255,255,.04)",
  chartBg: "#131c28",
  chartSurface: "#0f1722",
  chartLine: "rgba(200,220,245,.16)",
  chartInk: "#eaf2fb",
  chartMuted: "#9bacc2",
  docHeadingFont: "Georgia",
  docBodyFont: "Calibri",
  docEastAsiaHeading: "SimSun",
  docEastAsiaBody: "Microsoft YaHei",
  isDark: true,
};

export const REPORT_THEMES = [IVORY, NAVY, MIST, MIDNIGHT];

const THEME_BY_ID = new Map(REPORT_THEMES.map((theme) => [theme.id, theme]));

export function getReportTheme(id) {
  return THEME_BY_ID.get(String(id || "")) || THEME_BY_ID.get(DEFAULT_REPORT_THEME);
}

/** Inline CSS variables for the report paper (also lets ChartHost pick up theme colors). */
export function reportThemeStyle(themeOrId) {
  const theme = typeof themeOrId === "string" ? getReportTheme(themeOrId) : (themeOrId || getReportTheme());
  return {
    colorScheme: theme.isDark ? "dark" : "light",
    "--rp-outer": theme.outer,
    "--rp-page": theme.page,
    "--rp-page-pattern": theme.pagePattern,
    "--rp-page-pattern-size": theme.pagePatternSize,
    "--rp-panel": theme.panel,
    "--rp-panel-2": theme.panel2,
    "--rp-ink": theme.ink,
    "--rp-ink-soft": theme.inkSoft,
    "--rp-muted": theme.muted,
    "--rp-accent": theme.accent,
    "--rp-accent-2": theme.accent2,
    "--rp-accent-soft": theme.accentSoft,
    "--rp-accent-line": theme.accentLine,
    "--rp-line": theme.line,
    "--rp-line-soft": theme.lineSoft,
    "--rp-cover-bg": theme.coverBg,
    "--rp-cover-solid": theme.coverSolid,
    "--rp-cover-ink": theme.coverInk,
    "--rp-cover-muted": theme.coverMuted,
    "--rp-cover-accent": theme.coverAccent,
    "--rp-cover-pattern": theme.coverPattern,
    "--rp-heading-font": theme.headingFont,
    "--rp-body-font": theme.bodyFont,
    "--rp-heading-weight": String(theme.headingWeight),
    "--rp-title-size": theme.titleSize,
    "--rp-kicker": theme.kicker,
    "--rp-radius": theme.radius,
    "--rp-cover-radius": theme.coverRadius,
    "--rp-shadow": theme.shadow,
    "--rp-section-num-bg": theme.sectionNumBg,
    "--rp-section-num-ink": theme.sectionNumInk,
    "--rp-quote-bg": theme.quoteBg,
    "--rp-quote-border": theme.quoteBorder,
    "--rp-table-head": theme.tableHead,
    "--rp-code-bg": theme.codeBg,
    "--rp-visual-border": theme.visualBorder,
    "--rp-visual-shadow": theme.visualShadow,
    // ChartHost reads these DSH alias tokens from the report paper element.
    "--dsw-alias-bg-base": theme.chartBg,
    "--dsw-alias-bg-layer-1": theme.chartBg,
    "--dsw-alias-bg-layer-2": theme.chartSurface,
    "--dsw-alias-label-primary": theme.chartInk,
    "--dsw-alias-label-secondary": theme.chartMuted,
    "--dsw-alias-border-l1": theme.chartLine,
    "--dsw-alias-border-l2": theme.chartLine,
    "--dsw-alias-brand-primary": theme.accent,
  };
}

export function reportThemeSwatchStyle(themeOrId) {
  const theme = typeof themeOrId === "string" ? getReportTheme(themeOrId) : (themeOrId || getReportTheme());
  return { backgroundImage: theme.swatch };
}

export function orderedCitations(citations) {
  if (!Array.isArray(citations)) return [];
  return citations
    .map((citation, index) => ({ ...citation, number: Number(citation?.number) || index + 1 }))
    .sort((a, b) => a.number - b.number);
}

export function citationSourceLabel(type, tr) {
  if (type === "demo") return tr("knowledgeSrcDemo");
  if (type === "file") return tr("knowledgeSrcFile");
  if (type === "url") return tr("knowledgeSrcUrl");
  if (type === "text") return tr("knowledgeSrcText");
  return tr("knowledgeSrcText");
}

/**
 * Render section Markdown into the safe report HTML subset and add citation
 * anchors. `idPrefix` keeps preview and export-sandbox anchors distinct.
 */
export function reportMarkdownHtml(markdown, citations, idPrefix = "") {
  const html = markdownToHtml(markdown || "");
  const numbers = new Set(orderedCitations(citations).map((citation) => citation.number));
  if (!numbers.size) return html;
  return html.replace(/\[(\d+)\]/g, (match, raw) => {
    const number = Number(raw);
    if (!numbers.has(number)) return match;
    return `<sup class="kds-citation-ref"><a href="#${idPrefix}kds-citation-${number}" aria-label="${number}">[${number}]</a></sup>`;
  });
}

export function reportChartQueryId(chart, pivots = [], fallback = "") {
  if (!chart) return "";
  if (chart.pivotId) return (pivots || []).find((pivot) => pivot.id === chart.pivotId)?.queryId || fallback || "";
  return chart.queryId || fallback || "";
}

/**
 * Compute everything the report paper needs for its attached live charts.
 * Missing results are represented as `loading: true`, so the paper can render
 * a stable placeholder and exports can wait for data before capturing.
 */
export function buildReportVisualModels({ analysis, charts = [], pivots = [], results, tr, errors = {} } = {}) {
  const attachments = (analysis?.attachments || []).filter((item) => item?.type === "chart");
  const out = [];
  for (const attachment of attachments) {
    const chart = (charts || []).find((item) => item.id === attachment.id);
    if (!chart) continue;
    const queryId = reportChartQueryId(chart, pivots, analysis?.queryId);
    const result = results?.get?.(queryId) || null;
    const error = String(errors?.[queryId] || "");
    let pivot = null;
    let pivotTable = null;
    let data = { categories: [], series: [] };
    let failure = error;
    if (!failure && result) {
      if (chart.pivotId) {
        pivot = (pivots || []).find((item) => item.id === chart.pivotId) || null;
        if (pivot) {
          try {
            pivotTable = computePivotData(pivot, result, { aggLabel: (agg) => (tr ? tr(`agg_${agg}`) : agg) });
          } catch (err) {
            failure = String(err?.message ?? err);
          }
        }
      }
      if (!failure) {
        try {
          data = chartDataForView(chart, {
            result,
            pivotTable,
            totalLabel: tr ? tr("total") : "Total",
          });
        } catch (err) {
          failure = String(err?.message ?? err);
        }
      }
    }
    const hasData = !failure && (data?.categories || []).length > 0
      && (data?.series || []).some((series) => (series.values || []).some((value) => value != null));
    out.push({
      chart,
      pivot,
      queryId,
      result,
      pivotTable,
      data,
      hasData,
      error: failure,
      loading: !result && !failure,
    });
  }
  return out;
}

/** Plain Markdown report, including a list of attached exhibits. */
export function analysisMarkdown(analysis, tr, options = {}) {
  const lines = [`# ${analysis?.name || tr("analysis")}`, ""];
  if (analysis?.goal) lines.push(`> ${analysis.goal}`, "");
  const visuals = Array.isArray(options.visuals) ? options.visuals : [];
  if (visuals.length) {
    lines.push(`## ${tr("reportVisualsTitle")}`, "");
    for (const visual of visuals) {
      lines.push(`- **${visual.title}**${visual.typeLabel ? ` (${visual.typeLabel})` : ""}`);
    }
    lines.push("");
  }
  for (const section of analysis?.sections || []) {
    lines.push(`## ${section.title || tr("section")}`, "", section.content || "", "");
  }
  const citations = orderedCitations(analysis?.citations);
  if (citations.length) {
    lines.push(`## ${tr("citationsTitle")}`, "");
    for (const citation of citations) {
      const heading = citation.heading ? ` · ${citation.heading}` : "";
      const source = citation.source ? ` — ${citation.source}` : "";
      lines.push(`- [${citation.number}] **${citation.title || tr("untitledSource")}**${heading}${source}${citation.snippet ? `: ${String(citation.snippet).replace(/\s+/g, " ")}` : ""}`);
    }
    lines.push("");
  }
  return lines.join("\n");
}

export function sanitizeFilename(name, fallback = "analysis-report") {
  let out = String(name == null ? "" : name)
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/g, "");
  out = out.slice(0, 80).trim();
  return out || fallback;
}

export function formatReportDate(lang, value) {
  const date = value ? new Date(value) : new Date();
  const safe = Number.isNaN(date.getTime()) ? new Date() : date;
  try {
    return new Intl.DateTimeFormat(String(lang || "en").toLowerCase().startsWith("zh") ? "zh-CN" : "en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
    }).format(safe);
  } catch {
    return safe.toISOString().slice(0, 10);
  }
}

export function reportFileBase(analysis) {
  return sanitizeFilename(analysis?.name || analysis?.id || "analysis-report", "analysis-report");
}

export function buildReportJson({ analysis, theme, tr, lang, preparedAt, models = [], datasetName = "" } = {}) {
  const resolvedTheme = typeof theme === "string" ? getReportTheme(theme) : (theme || getReportTheme());
  const visuals = (models || []).map((model) => ({
    id: model.chart?.id || "",
    title: model.chart?.title || model.chart?.name || model.chart?.id || "",
    type: model.chart?.type || "",
    queryId: model.queryId || "",
  }));
  return {
    format: "dsh-data-studio-analysis-report",
    version: 1,
    generator: { name: "dsh-data-studio" },
    exportedAt: new Date().toISOString(),
    reportTheme: resolvedTheme.id,
    reportThemeName: tr ? tr(resolvedTheme.nameKey) : resolvedTheme.id,
    report: {
      id: analysis?.id || "",
      title: analysis?.name || "",
      goal: analysis?.goal || "",
      subtitle: analysis?.subtitle || "",
      datasetQueryId: analysis?.queryId || "",
      datasetName: datasetName || "",
      preparedAt: preparedAt || analysis?.updatedAt || "",
      sections: (analysis?.sections || []).map((section, index) => ({
        index: index + 1,
        id: section.id || "",
        title: section.title || "",
        brief: section.prompt || "",
        content: section.content || "",
        updatedAt: section.updatedAt || "",
      })),
      citations: orderedCitations(analysis?.citations),
      attachments: Array.isArray(analysis?.attachments) ? analysis.attachments : [],
      visuals,
    },
    analysis: analysis ? JSON.parse(JSON.stringify(analysis)) : null,
  };
}

/**
 * Complete standalone HTML document. `paperHtml` is a captured report-paper
 * subtree and `css` is the same CSS string used by the live preview.
 */
export function buildStandaloneHtml({ title, paperHtml, css, lang = "en", theme, preparedAt } = {}) {
  const resolvedTheme = typeof theme === "string" ? getReportTheme(theme) : (theme || getReportTheme());
  const safeTitle = escapeHtmlText(title || "Analysis report");
  const langAttr = String(lang || "en").toLowerCase().startsWith("zh") ? "zh-CN" : "en";
  const extraPrintCss = [
    "@page { size: A4 portrait; margin: 12mm 10mm; }",
    "html, body { margin: 0; padding: 0; background: " + resolvedTheme.outer + "; }",
    "body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }",
    ".kds-report-paper { margin: 24px auto !important; }",
    "@media print { html, body { background: " + resolvedTheme.page + " !important; } .kds-report-paper { margin: 0 auto !important; box-shadow: none !important; } .kds-rp-cover, .kds-rp-section, .kds-rp-visual, .kds-rp-citations { break-inside: avoid; page-break-inside: avoid; } }",
  ].join("\n");
  return [
    "<!doctype html>",
    `<html lang="${langAttr}">`,
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    `<meta name="generator" content="dsh-data-studio · Data Studio">`,
    `<meta name="dcterms.created" content="${escapeHtmlText(preparedAt || "")}">`,
    `<title>${safeTitle}</title>`,
    `<style>${String(css || "")}\n${extraPrintCss}</style>`,
    "</head>",
    `<body data-report-theme="${resolvedTheme.id}">`,
    String(paperHtml || ""),
    "</body>",
    "</html>",
  ].join("\n");
}

function escapeHtmlText(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export default {
  REPORT_THEME_IDS,
  DEFAULT_REPORT_THEME,
  REPORT_THEMES,
  getReportTheme,
  reportThemeStyle,
  reportThemeSwatchStyle,
  orderedCitations,
  citationSourceLabel,
  reportMarkdownHtml,
  reportChartQueryId,
  buildReportVisualModels,
  analysisMarkdown,
  sanitizeFilename,
  formatReportDate,
  reportFileBase,
  buildReportJson,
  buildStandaloneHtml,
};
