/**
 * Browser-side analysis report exports.
 *
 * HTML, Markdown and JSON are deterministic strings. PDF is produced locally
 * from the exact report-paper DOM that the preview shows, and DOCX uses the
 * same model with live chart SVGs rasterised to PNG. Nothing leaves the
 * device and no print dialog is opened.
 */

import html2pdf from "html2pdf.js/dist/html2pdf.bundle.min.js";
import { jsPDF } from "jspdf";
import { toPng } from "../shared/charts.js";
import {
  analysisMarkdown,
  buildReportJson,
  buildStandaloneHtml,
  getReportTheme,
  reportFileBase,
} from "../shared/report.js";
import { downloadBlob, downloadText } from "./ui.jsx";
import { REPORT_CSS } from "./report/report-styles.js";
import { buildReportDocx } from "./report/docx-builder.js";

export const REPORT_EXPORT_FORMATS = [
  { id: "html", labelKey: "exportFormatHtml", icon: "file" },
  { id: "pdf", labelKey: "exportFormatPdf", icon: "download" },
  { id: "docx", labelKey: "exportFormatDocx", icon: "file" },
  { id: "markdown", labelKey: "exportFormatMarkdown", icon: "file" },
  { id: "json", labelKey: "exportFormatJson", icon: "file" },
];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function nextFrame() {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => resolve());
    else setTimeout(resolve, 16);
  });
}

/** Wait for chart data to arrive and for ChartHost to draw its SVGs. */
export async function waitForPaperReady(paperElement, timeout = 6000) {
  if (!paperElement) return;
  const started = Date.now();
  while (Date.now() - started < timeout) {
    const loading = paperElement.querySelectorAll(".kds-rp-visual-loading").length;
    const hosts = Array.from(paperElement.querySelectorAll(".kds-chart-host"));
    const pending = hosts.filter((host) => {
      if (host.querySelector("svg")) return false;
      const card = host.closest(".kds-rp-visual");
      return !(card && card.querySelector(".kds-rp-visual-empty"));
    });
    if (!loading && !pending.length) break;
    await sleep(80);
  }
  await nextFrame();
  await nextFrame();
}

function capturePaperHtml(paperElement) {
  const clone = paperElement.cloneNode(true);
  clone.querySelectorAll(".kds-no-export").forEach((node) => node.remove());
  return clone.outerHTML;
}

/** Capture live chart SVGs from the report sandbox as PNG bytes for Word. */
export async function captureReportChartImages(paperElement, themeInput) {
  const theme = getReportTheme(typeof themeInput === "string" ? themeInput : themeInput?.id);
  const cards = Array.from(paperElement?.querySelectorAll(".kds-rp-visual") || []);
  const out = [];
  for (const card of cards) {
    const svg = card.querySelector(".kds-chart-host svg");
    if (!svg) continue;
    const title = card.querySelector(".kds-rp-visual-title strong")?.textContent?.trim() || "";
    const subtitle = card.querySelector(".kds-rp-visual-title small")?.textContent?.trim() || "";
    const rect = svg.getBoundingClientRect();
    const width = Math.max(1, Math.round(rect.width || 760));
    const height = Math.max(1, Math.round(rect.height || 260));
    try {
      const blob = await toPng(svg, { scale: 2, background: theme.chartBg });
      out.push({ title, subtitle, png: new Uint8Array(await blob.arrayBuffer()), width, height });
    } catch (error) {
      try { console.warn("[dsh-data-studio] report chart rasterisation failed", error); } catch { /* ignore */ }
    }
  }
  return out;
}

async function exportHtml({ paperElement, analysis, theme, lang, preparedAt }) {
  await waitForPaperReady(paperElement);
  const title = analysis?.name || "Analysis report";
  const html = buildStandaloneHtml({
    title,
    paperHtml: capturePaperHtml(paperElement),
    css: REPORT_CSS,
    lang,
    theme,
    preparedAt,
  });
  downloadText(`${reportFileBase(analysis)}.html`, html, "text/html;charset=utf-8");
}

async function exportPdf({ paperElement, analysis, theme: themeInput }) {
  await waitForPaperReady(paperElement);
  const theme = getReportTheme(typeof themeInput === "string" ? themeInput : themeInput?.id);
  if (typeof document === "undefined") throw new Error("PDF export requires a browser document.");
  if (document.fonts?.ready) {
    try { await document.fonts.ready; } catch { /* system fonts are optional */ }
  }
  try {
    await exportPdfFromRaster(paperElement, analysis, theme);
    return;
  } catch (error) {
    try { console.warn("[dsh-data-studio] vector-layout PDF capture failed; falling back to html2pdf", error); } catch { /* ignore */ }
  }
  await exportPdfFallback(paperElement, analysis, theme);
}

function rgb(color, fallback = [255, 255, 255]) {
  const raw = String(color || "").trim();
  const m = raw.match(/^#([0-9a-f]{6})$/i);
  if (!m) return fallback;
  const h = m[1];
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

/**
 * Build page breaks at real DOM block boundaries, so HTML/CSS layouts (flex,
 * cards, citations) are never cut mid-line in the PDF.
 */
function buildPdfPagePlan(paperElement, pageContentHeightPx) {
  const paperRect = paperElement.getBoundingClientRect();
  const top = paperRect.top;
  const totalH = Math.max(1, Math.round(paperRect.height * 100) / 100);
  const rel = (el) => {
    const rect = el.getBoundingClientRect();
    return { top: rect.top - top, bottom: rect.bottom - top };
  };
  const protectedRanges = [];
  const addProtected = (selector, extraSelector = null) => {
    paperElement.querySelectorAll(selector).forEach((el) => {
      const range = rel(el);
      if (extraSelector) {
        const extra = el.parentElement?.querySelector(extraSelector);
        if (extra) range.bottom = Math.max(range.bottom, rel(extra).bottom);
      }
      if (range.bottom > range.top + 1) protectedRanges.push(range);
    });
  };
  addProtected(".kds-rp-cover");
  addProtected(".kds-rp-visual");
  addProtected(".kds-rp-block-head", ".kds-rp-visual");
  addProtected(".kds-rp-citations-head", ".kds-rp-citation-item");
  addProtected(".kds-rp-citation-item");
  addProtected(".kds-rp-section-head", ".kds-rp-markdown > *");
  addProtected(".kds-rp-markdown > p");
  addProtected(".kds-rp-markdown > ul");
  addProtected(".kds-rp-markdown > ol");
  addProtected(".kds-rp-markdown > table");
  addProtected(".kds-rp-markdown > blockquote");
  addProtected(".kds-rp-markdown > pre");
  addProtected(".kds-rp-markdown > h1, .kds-rp-markdown > h2, .kds-rp-markdown > h3, .kds-rp-markdown > h4");
  addProtected(".kds-rp-footer");

  const candidateSelectors = [
    ".kds-rp-cover", ".kds-rp-body", ".kds-rp-exhibits", ".kds-rp-exhibits-flex", ".kds-rp-visual", ".kds-rp-block-head",
    ".kds-rp-section", ".kds-rp-section-head", ".kds-rp-markdown > *", ".kds-rp-empty", ".kds-rp-empty-block",
    ".kds-rp-citations", ".kds-rp-citations-head", ".kds-rp-citation-item", ".kds-rp-footer",
  ].join(", ");
  const points = new Set([0, totalH]);
  paperElement.querySelectorAll(candidateSelectors).forEach((el) => {
    const range = rel(el);
    if (range.top > 0.5 && range.top < totalH - 0.5) points.add(range.top);
    if (range.bottom > 0.5 && range.bottom < totalH - 0.5) points.add(range.bottom);
  });
  protectedRanges.forEach((range) => {
    if (range.top > 0.5 && range.top < totalH - 0.5) points.add(range.top);
    if (range.bottom > 0.5 && range.bottom < totalH - 0.5) points.add(range.bottom);
  });
  const candidates = Array.from(points).sort((a, b) => a - b);
  const insideProtected = (cut) => protectedRanges.some((range) => cut > range.top + 0.6 && cut < range.bottom - 0.6);
  const pages = [];
  let start = 0;
  let guard = 0;
  while (start < totalH - 2 && guard < 80) {
    guard += 1;
    const limit = start + pageContentHeightPx;
    if (limit >= totalH - 2) {
      pages.push({ start, end: totalH });
      break;
    }
    let cut = null;
    for (const point of candidates) {
      if (point > start + pageContentHeightPx * 0.42 && point <= limit + 0.5 && !insideProtected(point)) cut = point;
    }
    if (cut == null || cut <= start + 1) cut = Math.min(totalH, limit);
    pages.push({ start, end: cut });
    start = cut;
  }
  if (!pages.length) pages.push({ start: 0, end: totalH });
  return { pages, totalH };
}

/**
 * Render the report DOM through the browser's own HTML/SVG engine using a
 * foreignObject image. This preserves flex layout, gradients, custom CSS and
 * inline SVG charts far more faithfully than html2canvas.
 */
async function rasterizePaper(paperElement, theme) {
  const rect = paperElement.getBoundingClientRect();
  const width = Math.max(320, Math.round(rect.width || 900));
  const height = Math.max(200, Math.ceil(rect.height || 800));
  const clone = paperElement.cloneNode(true);
  clone.style.boxShadow = "none";
  clone.style.borderRadius = "0";
  clone.style.margin = "0";
  clone.style.width = `${width}px`;
  clone.style.maxWidth = "none";
  clone.querySelectorAll(".kds-rp-cover").forEach((cover) => { cover.style.borderRadius = "0"; });
  const host = document.createElementNS("http://www.w3.org/1999/xhtml", "div");
  host.setAttribute("style", `width:${width}px;margin:0;padding:0;background:${theme.page};`);
  const style = document.createElementNS("http://www.w3.org/1999/xhtml", "style");
  style.textContent = REPORT_CSS;
  host.appendChild(style);
  host.appendChild(clone);
  const xhtml = new XMLSerializer().serializeToString(host);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><foreignObject x="0" y="0" width="${width}" height="${height}">${xhtml}</foreignObject></svg>`;
  const image = new Image();
  image.decoding = "sync";
  await new Promise((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error("Could not rasterize the report layout."));
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
  const scale = 2;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas 2D is unavailable.");
  context.fillStyle = theme.page;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return { canvas, width, height, scale };
}

async function exportPdfFromRaster(paperElement, analysis, theme) {
  const { canvas, width, height } = await rasterizePaper(paperElement, theme);
  const pageWidth = 210;
  const pageHeight = 297;
  const marginX = 8;
  const marginTop = 10;
  const marginBottom = 12;
  const contentWidth = pageWidth - marginX * 2;
  const contentHeight = pageHeight - marginTop - marginBottom;
  const mmPerPx = contentWidth / width;
  const pageContentHeightPx = contentHeight / mmPerPx;
  const plan = buildPdfPagePlan(paperElement, pageContentHeightPx);
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait", compress: true });
  const outer = rgb(theme.outer);
  const muted = rgb(theme.muted, [100, 110, 120]);
  plan.pages.forEach((page, index) => {
    if (index > 0) doc.addPage("a4", "portrait");
    doc.setFillColor(outer[0], outer[1], outer[2]);
    doc.rect(0, 0, pageWidth, pageHeight, "F");
    const sourceY = Math.max(0, Math.round(page.start * 2));
    const sourceHeight = Math.max(1, Math.min(canvas.height - sourceY, Math.round((page.end - page.start) * 2)));
    const slice = document.createElement("canvas");
    slice.width = canvas.width;
    slice.height = sourceHeight;
    const sctx = slice.getContext("2d");
    if (!sctx) throw new Error("Canvas 2D is unavailable.");
    sctx.fillStyle = theme.page;
    sctx.fillRect(0, 0, slice.width, slice.height);
    sctx.drawImage(canvas, 0, sourceY, canvas.width, sourceHeight, 0, 0, canvas.width, sourceHeight);
    const sliceHeightMm = Math.min(contentHeight, (page.end - page.start) * mmPerPx);
    const dataUrl = slice.toDataURL("image/jpeg", 0.95);
    doc.addImage(dataUrl, "JPEG", marginX, marginTop, contentWidth, sliceHeightMm, undefined, "FAST");
    doc.setFontSize(7.5);
    doc.setTextColor(muted[0], muted[1], muted[2]);
    doc.text(`${index + 1} / ${plan.pages.length}`, pageWidth - marginX, pageHeight - 5.5, { align: "right" });
  });
  doc.setProperties({
    title: analysis?.name || "Analysis report",
    subject: "Data Studio analysis report",
    author: "Data Studio",
    creator: "Data Studio · dsh-data-studio",
  });
  const blob = doc.output("blob");
  downloadBlob(`${reportFileBase(analysis)}.pdf`, blob);
}

async function exportPdfFallback(paperElement, analysis, theme) {
  const options = {
    margin: [10, 8, 10, 8],
    filename: `${reportFileBase(analysis)}.pdf`,
    image: { type: "jpeg", quality: 0.98 },
    html2canvas: {
      scale: 2,
      useCORS: true,
      backgroundColor: theme.outer,
      logging: false,
      scrollX: 0,
      scrollY: 0,
      windowWidth: 1000,
    },
    jsPDF: { unit: "mm", format: "a4", orientation: "portrait", compress: true },
    pagebreak: {
      mode: ["css", "legacy"],
      avoid: [".kds-rp-visual", ".kds-rp-section", ".kds-rp-citations", ".kds-rp-cover", ".kds-rp-footer"],
    },
  };
  const blob = await html2pdf().set(options).from(paperElement).outputPdf("blob");
  downloadBlob(`${reportFileBase(analysis)}.pdf`, blob);
}

async function exportDocx({ paperElement, analysis, theme: themeInput, tr, lang, datasetName, preparedAt }) {
  await waitForPaperReady(paperElement);
  const theme = getReportTheme(typeof themeInput === "string" ? themeInput : themeInput?.id);
  const charts = await captureReportChartImages(paperElement, theme);
  const blob = await buildReportDocx({ analysis, theme, tr, lang, datasetName, preparedAt, charts });
  downloadBlob(
    `${reportFileBase(analysis)}.docx`,
    blob,
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  );
}

/**
 * Run one export by format id. Returns a small result object used by the
 * caller for busy state and toasts.
 */
export async function exportAnalysisReport({
  format,
  analysis,
  theme: themeInput,
  tr,
  lang = "en",
  preparedAt = "",
  datasetName = "",
  models = [],
  paperElement = null,
}) {
  if (!analysis) throw new Error("No analysis report is selected.");
  const theme = getReportTheme(typeof themeInput === "string" ? themeInput : themeInput?.id);
  const base = reportFileBase(analysis);
  const meta = REPORT_EXPORT_FORMATS.find((item) => item.id === format);
  if (!meta) throw new Error(`Unsupported export format: ${format}`);

  if (format === "markdown") {
    const visuals = (models || []).map((model) => ({
      title: model.chart?.title || model.chart?.name || model.chart?.id || "",
      typeLabel: lang.toLowerCase().startsWith("zh") ? tr(`charttype_${model.chart?.type}`) : (model.chart?.type || ""),
    }));
    downloadText(`${base}.md`, analysisMarkdown(analysis, tr, { visuals }), "text/markdown;charset=utf-8");
  } else if (format === "json") {
    downloadText(
      `${base}.json`,
      JSON.stringify(buildReportJson({ analysis, theme, tr, lang, preparedAt, models, datasetName }), null, 2),
      "application/json;charset=utf-8",
    );
  } else {
    if (!paperElement) throw new Error(tr("exportPreviewNotReady"));
    if (format === "html") await exportHtml({ paperElement, analysis, theme, lang, preparedAt });
    else if (format === "pdf") await exportPdf({ paperElement, analysis, theme });
    else if (format === "docx") await exportDocx({ paperElement, analysis, theme, tr, lang, datasetName, preparedAt });
  }
  return { format, filename: `${base}.${format === "markdown" ? "md" : format}`, label: tr(meta.labelKey) };
}

export default exportAnalysisReport;
