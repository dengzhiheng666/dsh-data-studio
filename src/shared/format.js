/**
 * Pure display/export formatting shared by Data Studio client surfaces.
 * The numeric helpers intentionally mirror KFW's existing formatting
 * semantics so existing assets render consistently after the React port.
 */

export const EM_DASH = "—";

/**
 * Parse a display value the same way KFW does: booleans become 0/1,
 * currency symbols, percent signs, spaces and commas are removed, and
 * empty/non-finite inputs become null.
 */
export function toNum(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value !== "string" || !value.trim()) return null;
  const n = Number(value.replace(/[$,%\s]/g, "").replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}

const clamp = (n, low, high) => Math.max(low, Math.min(high, n));

function localeOrUndefined(locale) {
  return locale == null || locale === "" ? undefined : locale;
}

function normalizedDecimals(value) {
  if (value == null || value === "") return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return clamp(Math.round(n), 0, 6);
}

/**
 * KFW `fmtNumber` / `fmtCompact`-style display helpers.
 *
 * `fmtNumber(value, "percent")` follows Intl's ratio convention (0.42 → 42%).
 * `formatPivotValue` and `formatKpiValue` use percentage points instead,
 * matching the existing Pivot/Chart/KPI panels.
 */
export function fmtNumber(value, format, locale) {
  if (value == null || value === "") return EM_DASH;
  const n = toNum(value);
  if (n == null) return String(value);
  const loc = localeOrUndefined(locale);
  if (format === "percent") {
    return new Intl.NumberFormat(loc, { style: "percent", maximumFractionDigits: 2 }).format(n);
  }
  if (format === "compact") {
    return new Intl.NumberFormat(loc, { notation: "compact", maximumFractionDigits: 2 }).format(n);
  }
  return new Intl.NumberFormat(loc, { maximumFractionDigits: Math.abs(n) < 10 ? 2 : 4 }).format(n);
}

/** KFW's manual K/M/B compact formatter (locale-independent thresholds). */
export function fmtCompact(value, locale) {
  const n = toNum(value);
  if (n == null) return String(value == null ? "" : value);
  const a = Math.abs(n);
  if (a >= 1e9) return (n / 1e9).toFixed(1).replace(/\.0$/, "") + "B";
  if (a >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, "") + "M";
  if (a >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, "") + "K";
  return new Intl.NumberFormat(localeOrUndefined(locale), { maximumFractionDigits: 2 }).format(n);
}

/**
 * Format a currency amount using KFW's KPI convention (symbol before the
 * locale-formatted number, e.g. `$-1,234.5`). `decimals` is optional (0–6).
 */
export function fmtCurrency(value, options = {}) {
  const { currency = "$", decimals = null, locale } = options;
  if (value == null || value === "") return EM_DASH;
  const n = toNum(value);
  if (n == null) return String(value);
  const fixed = normalizedDecimals(decimals);
  const numberOptions = fixed == null
    ? { maximumFractionDigits: 2 }
    : { minimumFractionDigits: fixed, maximumFractionDigits: fixed };
  return String(currency || "") + new Intl.NumberFormat(localeOrUndefined(locale), numberOptions).format(n);
}

/**
 * KFW `formatPivotValue(value, format, spec)` semantics.
 * - `percent`: values are percentage points; sum-like aggregates are divided
 *   by 100 for Intl style:percent while `avg` is passed through unchanged.
 * - `number`: `fmtNumber(..., "number")`
 * - `compact`: manual K/M/B `fmtCompact`
 * - `auto`: integers for count/countDistinct, otherwise max 2 decimals below
 *   10 and 0 decimals at/above 10.
 */
export function formatPivotValue(value, format, spec, locale) {
  if (value == null || value === "") return EM_DASH;
  const loc = localeOrUndefined(locale);
  if (format === "percent") {
    const n = toNum(value);
    if (n == null) return String(value);
    return new Intl.NumberFormat(loc, { style: "percent", maximumFractionDigits: 2 }).format(
      spec && spec.agg === "avg" ? n : n / 100
    );
  }
  if (format === "number") return fmtNumber(value, "number", locale);
  if (format === "compact") return fmtCompact(value, locale);
  const n = toNum(value);
  if (n == null) return String(value);
  if ((spec && spec.agg === "count") || (spec && spec.agg === "countDistinct")) {
    return new Intl.NumberFormat(loc).format(n);
  }
  return new Intl.NumberFormat(loc, { maximumFractionDigits: Math.abs(n) < 10 ? 2 : 0 }).format(n);
}

/**
 * KFW `formatKpiValue(value, kpi)` for Dashboard KPI widgets.
 * Supports auto/number/compact/percent/currency, 0–6 decimals, prefix/suffix
 * and a custom currency symbol. Percent values are percentage points.
 */
export function formatKpiValue(value, kpi = {}, locale) {
  if (value == null || value === "") return EM_DASH;
  const n = toNum(value);
  if (n == null) return String(value);
  const loc = localeOrUndefined(locale);
  const format = kpi.format || "auto";
  const decimals = normalizedDecimals(kpi.decimals);
  const numberOptions = decimals == null
    ? { maximumFractionDigits: 2 }
    : { minimumFractionDigits: decimals, maximumFractionDigits: decimals };
  let text;
  if (format === "compact") {
    text = decimals == null
      ? fmtCompact(n, locale)
      : new Intl.NumberFormat(loc, Object.assign({ notation: "compact" }, numberOptions)).format(n);
  } else if (format === "percent") {
    text = new Intl.NumberFormat(loc, numberOptions).format(n) + "%";
  } else if (format === "currency") {
    text = (kpi.currency || "$") + new Intl.NumberFormat(loc, numberOptions).format(n);
  } else if (format === "number") {
    text = new Intl.NumberFormat(loc, numberOptions).format(n);
  } else if (decimals != null) {
    text = new Intl.NumberFormat(loc, numberOptions).format(n);
  } else {
    text = formatPivotValue(value, "auto", { agg: kpi.agg }, locale);
  }
  return String(kpi.prefix || "") + text + String(kpi.suffix || "");
}

/**
 * CSV cell escaping with spreadsheet-formula-injection protection.
 * A leading =, +, @, tab or CR (or - followed by a non-digit/dot) is prefixed
 * with an apostrophe. Values containing a comma, quote or newline are quoted.
 */
export function csvCell(value) {
  if (value == null) return "";
  let s = String(value);
  if (/^[=+@\t\r]/.test(s) || /^-[^\d.]/.test(s)) s = "'" + s;
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

// ---------------------------------------------------------------------------
// Markdown → trusted HTML subset
// ---------------------------------------------------------------------------

/** Escape text for HTML text or quoted-attribute contexts. */
export function escapeHtml(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export const esc = escapeHtml;

/**
 * Render a small, fixed inline Markdown subset. Raw HTML is never emitted:
 * the whole input is escaped first, and only http(s) URLs are linkified.
 */
export function markdownInline(text) {
  let s = escapeHtml(text);
  s = s.replace(/`([^`]+)`/g, "<code>$1</code>");
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/__([^_]+)__/g, "<strong>$1</strong>");
  s = s.replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,!?:;]|$)/g, "$1<em>$2</em>");
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  s = s.replace(/(^|\s)(https?:\/\/[^\s<]+)/g, '$1<a href="$2" target="_blank" rel="noopener">$2</a>');
  return s;
}

/** Render simple pipe tables; cells pass through `markdownInline`. */
export function markdownTableToHtml(lines) {
  if (!lines || lines.length < 2) return "";
  const parse = (line) => line.replace(/^\s*\|/, "").replace(/\|\s*$/, "").split("|").map((cell) => cell.trim());
  const head = parse(lines[0]);
  if (!head.length) return "";
  let html = "<table><thead><tr>" + head.map((cell) => "<th>" + markdownInline(cell) + "</th>").join("") + "</tr></thead><tbody>";
  for (let i = 2; i < lines.length; i++) {
    if (/^\s*\|?\s*[-: ]+\|/.test(lines[i])) continue;
    const cells = parse(lines[i]);
    html += "<tr>" + head.map((_, j) => "<td>" + markdownInline(cells[j] || "") + "</td>").join("") + "</tr>";
  }
  return html + "</tbody></table>";
}

/**
 * Render the safe KFW Markdown subset: h1–h4, paragraphs, unordered/ordered
 * lists, blockquotes, simple pipe tables, fenced code, inline code, emphasis,
 * http(s) links and horizontal rules. No raw HTML, images, or non-http(s)
 * links are passed through. The returned HTML is escaped and may be used by
 * the client's Markdown surface; callers should still avoid mixing it with
 * untrusted HTML from other sources.
 */
export function markdownToHtml(md) {
  const text = String(md || "").replace(/\r\n/g, "\n").trim();
  if (!text) return "";
  const blocks = [];
  const work = text.replace(/```([^\n]*)\n([\s\S]*?)```/g, (m, lang, code) => {
    const token = "@@CODE" + blocks.length + "@@";
    blocks.push("<pre><code>" + escapeHtml(code) + "</code></pre>");
    return token;
  });
  const lines = work.split("\n");
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    const fence = line.match(/^@@CODE(\d+)@@$/);
    if (fence && blocks[Number(fence[1])] != null) {
      out.push(blocks[Number(fence[1])]);
      i++;
      continue;
    }
    const h = line.match(/^(#{1,4})\s+(.+)$/);
    if (h) {
      const level = h[1].length;
      out.push("<h" + level + ">" + markdownInline(h[2]) + "</h" + level + ">");
      i++;
      continue;
    }
    if (/^\s*([-*+])\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*([-*+])\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*+]\s+/, ""));
        i++;
      }
      out.push("<ul>" + items.map((item) => "<li>" + markdownInline(item) + "</li>").join("") + "</ul>");
      continue;
    }
    if (/^\s*\d+\.\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, ""));
        i++;
      }
      out.push("<ol>" + items.map((item) => "<li>" + markdownInline(item) + "</li>").join("") + "</ol>");
      continue;
    }
    if (/^>\s?/.test(line)) {
      const quote = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) {
        quote.push(lines[i].replace(/^>\s?/, ""));
        i++;
      }
      out.push("<blockquote>" + markdownInline(quote.join(" ")) + "</blockquote>");
      continue;
    }
    if (/^\s*\|/.test(line) && i + 1 < lines.length && /^\s*\|?\s*[-:| ]+\s*\|?\s*$/.test(lines[i + 1])) {
      const table = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) {
        table.push(lines[i]);
        i++;
      }
      out.push(markdownTableToHtml(table));
      continue;
    }
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) {
      out.push("<hr>");
      i++;
      continue;
    }
    const para = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{1,4}\s|[-*+]\s|\d+\.\s|>\s?|\s*\|)/.test(lines[i]) &&
      !/^@@CODE/.test(lines[i].trim())
    ) {
      para.push(lines[i]);
      i++;
    }
    if (para.length) out.push("<p>" + markdownInline(para.join(" ")) + "</p>");
    else i++;
  }
  return out.join("\n");
}

export const renderMarkdown = markdownToHtml;
