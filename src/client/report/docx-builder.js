/**
 * Word (.docx) report builder.
 *
 * Uses the document model from `shared/report.js`, `marked` for Markdown block
 * parsing and `docx` for OOXML generation. It is intentionally DOM-free so
 * the builder can be unit-tested in Node and also runs in the browser bundle.
 */

import {
  AlignmentType,
  BorderStyle,
  Document,
  ExternalHyperlink,
  Footer,
  HeadingLevel,
  ImageRun,
  Packer,
  PageBreak,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  UnderlineType,
  VerticalAlign,
  WidthType,
} from "docx";
import { lexer } from "marked";
import {
  citationSourceLabel,
  formatReportDate,
  getReportTheme,
  orderedCitations,
} from "../../shared/report.js";

const A4 = { width: 11906, height: 16838 };
const PAGE_MARGIN = 900;

function hex(value, fallback = "1E2926") {
  const raw = String(value == null ? "" : value).trim();
  const m = raw.match(/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i);
  if (!m) return fallback;
  let h = m[1];
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  return h.slice(0, 6).toUpperCase();
}

function docBorder(theme) {
  return theme.isDark ? "2B3A4E" : "D8DDE5";
}

function fontSpec(theme, kind = "body") {
  if (kind === "heading") {
    return {
      ascii: theme.docHeadingFont,
      hAnsi: theme.docHeadingFont,
      eastAsia: theme.docEastAsiaHeading,
      cs: theme.docHeadingFont,
    };
  }
  return {
    ascii: theme.docBodyFont,
    hAnsi: theme.docBodyFont,
    eastAsia: theme.docEastAsiaBody,
    cs: theme.docBodyFont,
  };
}

function noneBorders() {
  const none = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
  return { top: none, bottom: none, left: none, right: none, insideHorizontal: none, insideVertical: none };
}

/**
 * Build a real .docx Blob for an analysis report.
 *
 * @param {object} options
 * @param {object} options.analysis
 * @param {string|object} options.theme
 * @param {Function} options.tr
 * @param {string} [options.lang]
 * @param {string} [options.datasetName]
 * @param {string} [options.preparedAt]
 * @param {Array<{title:string, subtitle?:string, png:Uint8Array, width?:number, height?:number}>} [options.charts]
 */
export async function buildReportDocx({
  analysis,
  theme: themeInput,
  tr,
  lang = "en",
  datasetName = "",
  preparedAt = "",
  charts = [],
} = {}) {
  if (!analysis) throw new Error("An analysis is required to build a Word report.");
  const theme = getReportTheme(typeof themeInput === "string" ? themeInput : themeInput?.id);
  const translate = typeof tr === "function" ? tr : (key) => key;
  const citations = orderedCitations(analysis.citations);
  const citationNumbers = new Set(citations.map((citation) => citation.number));
  const title = analysis.name || translate("analysis");
  const themeName = translate(theme.nameKey);
  const prepared = formatReportDate(lang, preparedAt || analysis.updatedAt);
  const ctx = { theme, tr: translate, citationNumbers, fonts: { heading: fontSpec(theme, "heading"), body: fontSpec(theme, "body") } };
  const colors = {
    ink: hex(theme.ink),
    inkSoft: hex(theme.inkSoft, hex(theme.ink)),
    muted: hex(theme.muted, "6B7280"),
    accent: hex(theme.accent),
    accent2: hex(theme.accent2, hex(theme.accent)),
    border: docBorder(theme),
    panel: hex(theme.panel, "FFFFFF"),
    panel2: hex(theme.panel2, "F3F4F6"),
    cover: hex(theme.coverSolid, "123F3A"),
    coverInk: hex(theme.coverInk, "FFFFFF"),
    coverMuted: hex(theme.coverMuted, "E5E7EB"),
    coverAccent: hex(theme.coverAccent, hex(theme.accent)),
    page: hex(theme.page, "FFFFFF"),
  };
  ctx.colors = colors;

  const bodyBase = { font: ctx.fonts.body, size: 21, color: colors.inkSoft };
  const strongStyle = { ...bodyBase, bold: true, color: colors.ink };
  const accentStyle = { ...bodyBase, bold: true, color: colors.accent };

  function textRuns(text, style = bodyBase) {
    const value = String(text == null ? "" : text);
    const pieces = value.split(/(\[\d+\])/g);
    const runs = [];
    for (const piece of pieces) {
      if (!piece) continue;
      const match = piece.match(/^\[(\d+)\]$/);
      if (match && citationNumbers.has(Number(match[1]))) {
        runs.push(new TextRun({ ...style, text: piece, superScript: true, bold: true, color: colors.accent }));
      } else {
        const lines = piece.split(/\n/);
        lines.forEach((line, index) => {
          if (index > 0) runs.push(new TextRun({ break: 1 }));
          if (line) runs.push(new TextRun({ ...style, text: line }));
        });
      }
    }
    return runs;
  }

  function inlineRuns(tokens, style = bodyBase) {
    const out = [];
    for (const token of tokens || []) {
      if (!token) continue;
      switch (token.type) {
        case "text":
          if (Array.isArray(token.tokens) && token.tokens.length) out.push(...inlineRuns(token.tokens, style));
          else out.push(...textRuns(token.text || "", style));
          break;
        case "escape":
          out.push(...textRuns(token.text || "", style));
          break;
        case "strong":
          out.push(...inlineRuns(token.tokens || [{ type: "text", text: token.text || "" }], { ...style, bold: true, color: colors.ink }));
          break;
        case "em":
          out.push(...inlineRuns(token.tokens || [{ type: "text", text: token.text || "" }], { ...style, italics: true }));
          break;
        case "del":
          out.push(...inlineRuns(token.tokens || [{ type: "text", text: token.text || "" }], { ...style, strike: true }));
          break;
        case "codespan":
          out.push(new TextRun({ ...style, text: token.text || "", font: { ascii: "Consolas", hAnsi: "Consolas", eastAsia: ctx.fonts.body.eastAsia }, size: Math.max(16, (style.size || 21) - 2), color: colors.accent }));
          break;
        case "link": {
          const label = token.text || token.href || "";
          const linkStyle = { ...style, color: colors.accent, underline: { type: UnderlineType.SINGLE, color: colors.accent } };
          if (/^https?:\/\//i.test(String(token.href || ""))) {
            out.push(new ExternalHyperlink({ link: token.href, children: [new TextRun({ ...linkStyle, text: label })] }));
          } else {
            out.push(new TextRun({ ...linkStyle, text: label }));
          }
          break;
        }
        case "br":
          out.push(new TextRun({ break: 1 }));
          break;
        case "image":
          if (token.text) out.push(...textRuns(token.text, style));
          break;
        case "html":
          if (/^<br\s*\/?>/i.test(token.text || "")) out.push(new TextRun({ break: 1 }));
          else if (token.text) out.push(...textRuns(String(token.text).replace(/<[^>]+>/g, ""), style));
          break;
        default:
          if (Array.isArray(token.tokens) && token.tokens.length) out.push(...inlineRuns(token.tokens, style));
          else if (token.text) out.push(...textRuns(token.text, style));
      }
    }
    return out;
  }

  function paragraph(tokens, style = bodyBase, options = {}) {
    return new Paragraph({
      spacing: { after: 140, line: 300, ...(options.spacing || {}) },
      alignment: options.alignment,
      keepNext: options.keepNext,
      border: options.border,
      shading: options.shading,
      indent: options.indent,
      bullet: options.bullet,
      children: inlineRuns(tokens, style),
    });
  }

  function markdownBlocks(tokens, options = {}) {
    const out = [];
    const level = options.level || 0;
    const quote = options.quote === true;
    for (const token of tokens || []) {
      if (!token) continue;
      switch (token.type) {
        case "space":
          break;
        case "heading": {
          const depth = Math.max(1, Math.min(4, Number(token.depth) || 1));
          const heading = [HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4, HeadingLevel.HEADING_4][depth - 1];
          const size = [30, 26, 23, 22][depth - 1];
          out.push(new Paragraph({
            heading,
            keepNext: true,
            spacing: { before: 240, after: 100, line: 290 },
            children: inlineRuns(token.tokens || [{ type: "text", text: token.text || "" }], { ...bodyBase, bold: true, color: colors.ink, size, font: ctx.fonts.heading }),
          }));
          break;
        }
        case "paragraph":
          out.push(paragraph(token.tokens || [{ type: "text", text: token.text || "" }], bodyBase, {
            spacing: { after: 140, line: 300 },
            shading: quote ? { type: ShadingType.CLEAR, color: "auto", fill: colors.panel2 } : undefined,
            border: quote ? { left: { style: BorderStyle.SINGLE, size: 16, color: colors.accent2, space: 8 } } : undefined,
            indent: quote ? { left: 260, right: 120 } : undefined,
          }));
          break;
        case "text":
          out.push(paragraph(Array.isArray(token.tokens) && token.tokens.length ? token.tokens : [{ type: "text", text: token.text || "" }], bodyBase, {
            shading: quote ? { type: ShadingType.CLEAR, color: "auto", fill: colors.panel2 } : undefined,
            border: quote ? { left: { style: BorderStyle.SINGLE, size: 16, color: colors.accent2, space: 8 } } : undefined,
            indent: quote ? { left: 260, right: 120 } : undefined,
          }));
          break;
        case "list":
          out.push(...listBlocks(token, level));
          break;
        case "blockquote":
          out.push(...markdownBlocks(token.tokens || [], { level, quote: true }));
          break;
        case "code": {
          const lines = String(token.text || "").split("\n");
          const children = [];
          lines.forEach((line, index) => {
            if (index > 0) children.push(new TextRun({ break: 1 }));
            children.push(new TextRun({ text: line || " ", font: { ascii: "Consolas", hAnsi: "Consolas", eastAsia: ctx.fonts.body.eastAsia }, size: 17, color: colors.ink }));
          });
          out.push(new Paragraph({
            spacing: { before: 60, after: 160, line: 270 },
            shading: { type: ShadingType.CLEAR, color: "auto", fill: colors.panel2 },
            border: {
              top: { style: BorderStyle.SINGLE, size: 4, color: colors.border, space: 6 },
              bottom: { style: BorderStyle.SINGLE, size: 4, color: colors.border, space: 6 },
              left: { style: BorderStyle.SINGLE, size: 8, color: colors.accent, space: 8 },
              right: { style: BorderStyle.SINGLE, size: 4, color: colors.border, space: 6 },
            },
            indent: { left: 120, right: 120 },
            children,
          }));
          break;
        }
        case "table":
          out.push(tableBlock(token));
          out.push(new Paragraph({ spacing: { after: 80 }, children: [] }));
          break;
        case "hr":
          out.push(new Paragraph({
            spacing: { before: 100, after: 160 },
            border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: colors.border, space: 1 } },
            children: [],
          }));
          break;
        case "html": {
          const text = String(token.text || "").replace(/<[^>]+>/g, "").trim();
          if (text) out.push(paragraph([{ type: "text", text }], bodyBase));
          break;
        }
        default:
          if (Array.isArray(token.tokens) && token.tokens.length) out.push(...markdownBlocks(token.tokens, { level, quote }));
          else if (token.text) out.push(paragraph([{ type: "text", text: token.text }], bodyBase));
      }
    }
    return out;
  }

  function listBlocks(token, level = 0) {
    const out = [];
    const ordered = token.ordered === true;
    const start = Number.isFinite(Number(token.start)) ? Number(token.start) : 1;
    const items = token.items || [];
    items.forEach((item, itemIndex) => {
      const childTokens = (item.tokens || []).filter((child) => child && child.type !== "space");
      const indent = { left: 360 + level * 260, hanging: ordered ? 230 : undefined };
      let wroteFirst = false;
      const prefix = ordered
        ? [new TextRun({ ...bodyBase, text: `${start + itemIndex}. `, bold: true, color: colors.accent })]
        : [];
      const emitParagraph = (children, extra = {}) => {
        out.push(new Paragraph({
          spacing: { after: 60, line: 290, ...(extra.spacing || {}) },
          indent: extra.indent || (ordered ? indent : undefined),
          bullet: ordered ? undefined : { level },
          shading: extra.shading,
          border: extra.border,
          children: extra.prefix ? [...extra.prefix, ...children] : children,
        }));
      };
      for (const child of childTokens) {
        if (child.type === "list") {
          out.push(...listBlocks(child, Math.min(2, level + 1)));
          continue;
        }
        if (child.type === "paragraph" || child.type === "text") {
          const children = inlineRuns(Array.isArray(child.tokens) && child.tokens.length ? child.tokens : [{ type: "text", text: child.text || "" }], bodyBase);
          if (!wroteFirst) {
            emitParagraph(children, ordered ? { prefix } : {});
            wroteFirst = true;
          } else {
            emitParagraph(children, { indent: { left: 360 + level * 260 } });
          }
          continue;
        }
        const nested = markdownBlocks([child], { level: level + 1 });
        if (!wroteFirst && nested.length) {
          out.push(...nested);
          wroteFirst = true;
        } else {
          out.push(...nested);
        }
      }
      if (!wroteFirst) emitParagraph([], ordered ? { prefix } : {});
    });
    return out;
  }

  function tableBlock(token) {
    const header = token.header || [];
    const rows = token.rows || [];
    const borders = {
      top: { style: BorderStyle.SINGLE, size: 4, color: colors.border },
      bottom: { style: BorderStyle.SINGLE, size: 4, color: colors.border },
      left: { style: BorderStyle.SINGLE, size: 4, color: colors.border },
      right: { style: BorderStyle.SINGLE, size: 4, color: colors.border },
      insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: colors.border },
      insideVertical: { style: BorderStyle.SINGLE, size: 4, color: colors.border },
    };
    const cell = (content, isHeader) => new TableCell({
      shading: isHeader ? { type: ShadingType.CLEAR, color: "auto", fill: colors.panel2 } : undefined,
      margins: { top: 90, bottom: 90, left: 130, right: 130 },
      verticalAlign: VerticalAlign.CENTER,
      children: [new Paragraph({
        spacing: { before: 20, after: 20, line: 270 },
        children: inlineRuns(content?.tokens || [{ type: "text", text: content?.text || "" }], isHeader ? { ...bodyBase, bold: true, color: colors.ink, size: 19 } : { ...bodyBase, size: 19 }),
      })],
    });
    const tableRows = [];
    if (header.length) tableRows.push(new TableRow({ tableHeader: true, children: header.map((cellToken) => cell(cellToken, true)) }));
    for (const row of rows) {
      tableRows.push(new TableRow({ children: (row || []).map((cellToken) => cell(cellToken, false)) }));
    }
    return new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, borders, rows: tableRows });
  }

  function headingParagraph(text, kickerText) {
    const children = [];
    if (kickerText) {
      children.push(new TextRun({ text: kickerText, font: ctx.fonts.body, size: 15, bold: true, color: colors.accent2, allCaps: true, characterSpacing: 30 }));
      children.push(new TextRun({ break: 1 }));
    }
    children.push(new TextRun({ text, font: ctx.fonts.heading, size: 32, bold: true, color: colors.ink }));
    return new Paragraph({
      heading: HeadingLevel.HEADING_1,
      keepNext: true,
      spacing: { before: 100, after: 160, line: 300 },
      border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: colors.border, space: 6 } },
      children,
    });
  }

  function coverBlock() {
    const cellChildren = [];
    cellChildren.push(new Paragraph({
      spacing: { after: 520, line: 260 },
      children: [new TextRun({ text: translate("reportKicker"), font: ctx.fonts.body, size: 17, bold: true, color: colors.coverAccent, characterSpacing: 50 })],
    }));
    cellChildren.push(new Paragraph({
      spacing: { after: 150, line: 300 },
      children: [new TextRun({ text: title, font: ctx.fonts.heading, size: 58, bold: true, color: colors.coverInk })],
    }));
    if (analysis.subtitle) {
      cellChildren.push(new Paragraph({
        spacing: { after: 220, line: 300 },
        children: [new TextRun({ text: analysis.subtitle, font: ctx.fonts.body, size: 23, color: colors.coverMuted })],
      }));
    }
    cellChildren.push(new Paragraph({
      spacing: { after: 240, line: 220 },
      children: [new TextRun({ text: "━━━━", font: ctx.fonts.body, size: 16, color: colors.coverAccent })],
    }));
    if (analysis.goal) {
      cellChildren.push(new Paragraph({
        spacing: { before: 60, after: 40, line: 260 },
        children: [new TextRun({ text: translate("goal").toUpperCase(), font: ctx.fonts.body, size: 15, bold: true, color: colors.coverAccent, characterSpacing: 40 })],
      }));
      cellChildren.push(new Paragraph({
        spacing: { after: 420, line: 320 },
        children: [new TextRun({ text: analysis.goal, font: ctx.fonts.body, size: 22, color: colors.coverInk })],
      }));
    }
    const metaParts = [];
    if (datasetName) metaParts.push(datasetName);
    metaParts.push(translate("reportPrepared", { date: prepared }));
    metaParts.push(`${(analysis.sections || []).length} ${translate("reportSectionsUnit")}`);
    cellChildren.push(new Paragraph({
      spacing: { before: 280, after: 40, line: 280 },
      border: { top: { style: BorderStyle.SINGLE, size: 4, color: colors.coverAccent, space: 12 } },
      children: [new TextRun({ text: metaParts.join("  ·  "), font: ctx.fonts.body, size: 17, color: colors.coverMuted })],
    }));
    return new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      borders: noneBorders(),
      rows: [new TableRow({
        children: [new TableCell({
          shading: { type: ShadingType.CLEAR, color: "auto", fill: colors.cover },
          margins: { top: 720, bottom: 720, left: 620, right: 620 },
          children: cellChildren,
        })],
      })],
    });
  }

  function chartBlocks() {
    const out = [];
    if (!Array.isArray(charts) || !charts.length) return out;
    out.push(headingParagraph(translate("reportVisualsTitle"), translate("reportExhibitsKicker")));
    for (const chart of charts) {
      if (!chart || !chart.png) continue;
      out.push(new Paragraph({
        spacing: { before: 120, after: 60, keepNext: true },
        keepNext: true,
        children: [new TextRun({ text: chart.title || translate("chart"), font: ctx.fonts.body, size: 21, bold: true, color: colors.ink })],
      }));
      const width = Math.max(1, Number(chart.width) || 900);
      const height = Math.max(1, Number(chart.height) || 300);
      const imageWidth = 580;
      const imageHeight = Math.max(120, Math.round((imageWidth * height) / width));
      try {
        out.push(new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 40, after: 180 },
          keepNext: false,
          children: [new ImageRun({
            type: "png",
            data: chart.png,
            transformation: { width: imageWidth, height: imageHeight },
            altText: { title: chart.title || translate("chart"), description: chart.subtitle || "", name: chart.title || "chart" },
          })],
        }));
      } catch {
        out.push(new Paragraph({
          spacing: { after: 160 },
          children: [new TextRun({ text: translate("reportChartNoData"), font: ctx.fonts.body, size: 19, color: colors.muted, italics: true })],
        }));
      }
    }
    return out;
  }

  function sectionBlocks(section, index) {
    const out = [];
    const headingRuns = [
      new TextRun({ text: `${String(index + 1).padStart(2, "0")}  `, font: ctx.fonts.body, size: 20, bold: true, color: colors.accent }),
      new TextRun({ text: section.title || translate("section"), font: ctx.fonts.heading, size: 32, bold: true, color: colors.ink }),
    ];
    out.push(new Paragraph({
      heading: HeadingLevel.HEADING_1,
      keepNext: true,
      spacing: { before: 340, after: 80, line: 310 },
      border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: colors.border, space: 6 } },
      children: headingRuns,
    }));
    const content = String(section.content || "").trim();
    if (!content) {
      out.push(new Paragraph({
        spacing: { after: 160, line: 290 },
        children: [new TextRun({ text: translate("sectionEmpty"), font: ctx.fonts.body, size: 20, italics: true, color: colors.muted })],
      }));
      return out;
    }
    let tokens = [];
    try {
      tokens = lexer(content);
    } catch {
      tokens = [{ type: "paragraph", tokens: [{ type: "text", text: content }] }];
    }
    out.push(...markdownBlocks(tokens));
    return out;
  }

  function citationBlocks() {
    if (!citations.length) return [];
    const out = [headingParagraph(translate("citationsTitle"), translate("reportCitationsKicker"))];
    for (const citation of citations) {
      const metaParts = [];
      const sourceLabel = citationSourceLabel(citation.sourceType, translate);
      if (sourceLabel) metaParts.push(sourceLabel);
      if (citation.source) metaParts.push(String(citation.source));
      if (citation.query) metaParts.push(`${translate("citationQuery")}: ${citation.query}`);
      if (citation.chunkId) metaParts.push(String(citation.chunkId));
      out.push(new Paragraph({
        spacing: { before: 100, after: 30, line: 290 },
        keepNext: true,
        children: [
          new TextRun({ text: `[${citation.number}]  `, font: ctx.fonts.body, size: 20, bold: true, color: colors.accent }),
          new TextRun({ text: citation.title || citation.documentTitle || translate("untitledSource"), font: ctx.fonts.body, size: 20, bold: true, color: colors.ink }),
          ...(citation.heading ? [new TextRun({ text: `  § ${citation.heading}`, font: ctx.fonts.body, size: 18, color: colors.muted })] : []),
        ],
      }));
      if (citation.snippet) {
        out.push(new Paragraph({
          spacing: { before: 20, after: 50, line: 280 },
          indent: { left: 260, right: 160 },
          shading: { type: ShadingType.CLEAR, color: "auto", fill: colors.panel2 },
          border: { left: { style: BorderStyle.SINGLE, size: 14, color: colors.accent2, space: 8 } },
          children: [new TextRun({ text: String(citation.snippet), font: ctx.fonts.body, size: 18, color: colors.inkSoft })],
        }));
      }
      if (metaParts.length) {
        out.push(new Paragraph({
          spacing: { before: 20, after: 120, line: 260 },
          indent: { left: 260, right: 160 },
          children: [new TextRun({ text: metaParts.join("  ·  "), font: ctx.fonts.body, size: 16, color: colors.muted })],
        }));
      }
    }
    return out;
  }

  const children = [coverBlock(), new Paragraph({ children: [new PageBreak()] })];
  const chartContent = chartBlocks();
  children.push(...chartContent);
  const sections = analysis.sections || [];
  sections.forEach((section, index) => children.push(...sectionBlocks(section, index)));
  if (!sections.length) {
    children.push(new Paragraph({
      spacing: { before: 180, after: 180 },
      children: [new TextRun({ text: translate("noSectionsBody"), font: ctx.fonts.body, size: 21, color: colors.muted, italics: true })],
    }));
  }
  children.push(...citationBlocks());
  children.push(new Paragraph({
    spacing: { before: 360, after: 40 },
    border: { top: { style: BorderStyle.SINGLE, size: 4, color: colors.border, space: 8 } },
    children: [new TextRun({ text: translate("reportFooterNote", { theme: themeName }), font: ctx.fonts.body, size: 16, color: colors.muted })],
  }));

  const footer = new Footer({
    children: [new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 60 },
      children: [
        new TextRun({ text: `${title}  ·  Data Studio   `, font: ctx.fonts.body, size: 15, color: colors.muted }),
        new TextRun({ children: [PageNumber.CURRENT, " / ", PageNumber.TOTAL_PAGES], font: ctx.fonts.body, size: 15, color: colors.muted }),
      ],
    })],
  });

  const doc = new Document({
    creator: "Data Studio",
    title,
    description: analysis.goal || title,
    subject: translate("analysis"),
    keywords: `Data Studio, analysis report, ${themeName}`,
    background: { color: colors.page },
    styles: {
      default: {
        document: {
          run: { font: ctx.fonts.body, size: 21, color: colors.inkSoft },
          paragraph: { spacing: { line: 300, after: 120 } },
        },
        heading1: { run: { font: ctx.fonts.heading, size: 32, bold: true, color: colors.ink }, paragraph: { spacing: { before: 320, after: 100 } } },
        heading2: { run: { font: ctx.fonts.heading, size: 28, bold: true, color: colors.ink }, paragraph: { spacing: { before: 240, after: 80 } } },
        heading3: { run: { font: ctx.fonts.heading, size: 24, bold: true, color: colors.ink }, paragraph: { spacing: { before: 200, after: 60 } } },
        heading4: { run: { font: ctx.fonts.heading, size: 22, bold: true, color: colors.ink }, paragraph: { spacing: { before: 160, after: 50 } } },
      },
    },
    sections: [{
      properties: {
        page: {
          size: A4,
          margin: { top: PAGE_MARGIN, right: PAGE_MARGIN, bottom: PAGE_MARGIN, left: PAGE_MARGIN },
        },
      },
      footers: { default: footer },
      children,
    }],
  });

  return await Packer.toBlob(doc);
}

export default buildReportDocx;
