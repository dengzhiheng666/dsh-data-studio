/**
 * Flat-file importers for Data Studio.
 *
 * Supported without optional packages:
 *   - delimited text (CSV/TSV/TXT) with BOM/encoding detection and multiline quoted fields
 *   - JSON and JSONL
 *   - XLSX/XLSM first worksheet via a small ZIP reader + streaming XML tokenizer
 *
 * Parquet is provided by an optional sibling module and is invoked lazily, so a
 * build without that module still imports the core formats. All importers
 * enforce row/column limits and return a normalized table:
 *   {table, columns, columnTypes, rows, truncated, warnings}
 */

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { createRequire } from "node:module";
import { StudioError } from "./errors.js";

export const MAX_FILE_ROWS = 200_000;
export const MAX_FILE_COLUMNS = 500;
export const MAX_JSON_BYTES = 256 * 1024 * 1024;
export const MAX_XLSX_BYTES = 120 * 1024 * 1024;
export const MAX_XLSX_PART_BYTES = 64 * 1024 * 1024;

export const DATA_FILE_EXTS = Object.freeze({
  ".csv": "csv", ".tsv": "tsv", ".tab": "tsv", ".txt": "txt",
  ".json": "json", ".jsonl": "jsonl", ".ndjson": "jsonl",
  ".xlsx": "xlsx", ".xlsm": "xlsx", ".parquet": "parquet",
});

const INT_TEXT = /^[+-]?\d+$/;
const REAL_TEXT = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const LEADING_ZERO_TEXT = /^[+-]?0\d+$/;

function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

function isPlainObject(value) {
  if (!value || typeof value !== "object") return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function validation(message, kind = "validation") {
  return new StudioError(message, { kind });
}

function formatInteger(n) {
  return Number(n).toLocaleString("en-US");
}

export function expandHome(rawPath) {
  const text = String(rawPath ?? "");
  if (text === "~") return process.env.USERPROFILE || process.env.HOME || text;
  if (text.startsWith("~/") || text.startsWith("~\\")) {
    return path.join(process.env.USERPROFILE || process.env.HOME || "~", text.slice(2));
  }
  return text;
}

export function sanitizeTableName(value, fallback = "data") {
  let raw = String(value || "").replace(/[^0-9A-Za-z_]+/g, "_").replace(/^_+|_+$/g, "");
  if (!raw) raw = fallback;
  if (/^\d/.test(raw)) raw = `t_${raw}`;
  return raw.slice(0, 64);
}

export function uniqueHeaders(headers) {
  const result = [];
  const used = new Set();
  for (let index = 0; index < headers.length; index += 1) {
    let text = String(headers[index] || "").trim();
    if (!text) text = `Column_${index + 1}`;
    text = text.replace(/\0/g, "").slice(0, 128);
    let candidate = text;
    let suffix = 2;
    while (used.has(candidate.toLowerCase())) {
      candidate = `${text}_${suffix}`;
      suffix += 1;
    }
    used.add(candidate.toLowerCase());
    result.push(candidate);
  }
  return result;
}

/** Python-style `Path.stem` for the common cases we need (does not strip .tar). */
function fileStem(filename) {
  const base = path.basename(filename);
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(0, dot) : base;
}

export function dataFileKindFromPath(filePath) {
  const ext = path.extname(String(filePath ?? "")).toLowerCase();
  return DATA_FILE_EXTS[ext] || "txt";
}

// ---------------------------------------------------------------------------
// Encoding and delimiter detection
// ---------------------------------------------------------------------------

export function detectEncodingFromBuffer(raw) {
  const buffer = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
  if (buffer.length >= 4 && buffer[0] === 0xff && buffer[1] === 0xfe && buffer[2] === 0 && buffer[3] === 0) return "utf-32le";
  if (buffer.length >= 4 && buffer[0] === 0 && buffer[1] === 0 && buffer[2] === 0xfe && buffer[3] === 0xff) return "utf-32be";
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) return "utf-16le";
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) return "utf-16be";
  if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) return "utf-8-sig";
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(buffer);
    return "utf-8";
  } catch {
    return "cp1252";
  }
}

export function detectEncoding(filePath) {
  const resolved = path.resolve(expandHome(filePath));
  const fd = fs.openSync(resolved, "r");
  try {
    const stat = fs.fstatSync(fd);
    const sample = Buffer.alloc(Math.min(128 * 1024, stat.size));
    if (sample.length) fs.readSync(fd, sample, 0, sample.length, 0);
    return detectEncodingFromBuffer(sample);
  } finally {
    fs.closeSync(fd);
  }
}

function decodeUtf32(buffer, littleEndian) {
  const chunks = [];
  let out = "";
  for (let offset = 0; offset + 3 < buffer.length; offset += 4) {
    const cp = littleEndian ? buffer.readUInt32LE(offset) : buffer.readUInt32BE(offset);
    if (cp <= 0x10ffff) chunks.push(cp);
    if (chunks.length >= 8192) {
      out += String.fromCodePoint(...chunks);
      chunks.length = 0;
    }
  }
  if (chunks.length) out += String.fromCodePoint(...chunks);
  return out;
}

/** Decode a buffer using the encodings the KFW importer accepts. */
export function decodeText(buffer, encoding = "utf-8") {
  let label = String(encoding || "utf-8").trim().toLowerCase();
  if (label === "utf-8-sig" || label === "utf8-sig") {
    const start = buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf ? 3 : 0;
    return new TextDecoder("utf-8").decode(buffer.subarray(start));
  }
  if (label === "utf-8" || label === "utf8") {
    // ignoreBOM preserves an explicit BOM under the utf-8 codec, like Python.
    return new TextDecoder("utf-8", { ignoreBOM: true }).decode(buffer);
  }
  if (label === "utf-16" || label === "utf16") {
    if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) label = "utf-16be";
    else label = "utf-16le";
  }
  if (label === "utf-32" || label === "utf32") {
    if (buffer.length >= 4 && buffer[0] === 0 && buffer[1] === 0 && buffer[2] === 0xfe && buffer[3] === 0xff) {
      label = "utf-32be";
    } else {
      label = "utf-32le";
    }
  }
  if (label === "utf-32le") {
    const start = buffer.length >= 4 && buffer[0] === 0xff && buffer[1] === 0xfe && buffer[2] === 0 && buffer[3] === 0 ? 4 : 0;
    return decodeUtf32(buffer.subarray(start), true);
  }
  if (label === "utf-32be") {
    const start = buffer.length >= 4 && buffer[0] === 0 && buffer[1] === 0 && buffer[2] === 0xfe && buffer[3] === 0xff ? 4 : 0;
    return decodeUtf32(buffer.subarray(start), false);
  }
  if (label === "utf-16le" || label === "utf-16be") {
    try {
      return new TextDecoder(label).decode(buffer);
    } catch {
      throw validation("The selected text encoding is not supported. Choose UTF-8 or cp1252.");
    }
  }
  if (label === "cp1252" || label === "windows-1252" || label === "windows1252" || label === "latin-1" || label === "latin1") {
    return new TextDecoder("windows-1252").decode(buffer);
  }
  try {
    return new TextDecoder(label).decode(buffer);
  } catch {
    throw validation(`The selected text encoding is not supported (${encoding}). Choose UTF-8 or cp1252.`);
  }
}

function delimiterCounts(sample, delimiter) {
  const counts = [];
  let count = 0;
  let inQuotes = false;
  let recordHasContent = false;
  for (let i = 0; i < sample.length; i += 1) {
    const ch = sample[i];
    if (ch === '"') {
      if (inQuotes && sample[i + 1] === '"') i += 1;
      else inQuotes = !inQuotes;
      recordHasContent = true;
      continue;
    }
    if (!inQuotes && ch === delimiter) {
      count += 1;
      recordHasContent = true;
      continue;
    }
    if (!inQuotes && (ch === "\n" || ch === "\r")) {
      if (ch === "\r" && sample[i + 1] === "\n") i += 1;
      if (recordHasContent) counts.push(count);
      count = 0;
      recordHasContent = false;
      continue;
    }
    if (!/\s/.test(ch)) recordHasContent = true;
  }
  if (recordHasContent) counts.push(count);
  return counts;
}

/** Small, deterministic csv.Sniffer-style heuristic for the four KFW delimiters. */
export function sniffAutoDelimiter(sample) {
  const text = String(sample ?? "").slice(0, 65536);
  let best = { delimiter: ",", score: -1 };
  for (const delimiter of [",", ";", "\t", "|"]) {
    const counts = delimiterCounts(text, delimiter);
    const positives = counts.filter((n) => n > 0);
    if (!positives.length) continue;
    const consistent = positives.length === counts.length;
    const minCount = Math.min(...positives);
    const score = (consistent ? 1_000_000 : 0) + positives.length * 10_000 + minCount * 100 + positives.length;
    if (score > best.score) best = { delimiter, score };
  }
  return best.score < 0 ? "," : best.delimiter;
}

export function sniffDelimiter(sample, ext = "", explicit = "auto") {
  const value = explicit == null ? "auto" : String(explicit);
  if (value && value !== "auto") {
    return { comma: ",", tab: "\t", semicolon: ";", pipe: "|" }[value] || value;
  }
  if (String(ext).toLowerCase() === ".tsv" || String(ext).toLowerCase() === ".tab") return "\t";
  return sniffAutoDelimiter(sample);
}

// ---------------------------------------------------------------------------
// Delimited text parser
// ---------------------------------------------------------------------------

/**
 * Parse delimited text into records. Supports quoted delimiters/newlines,
 * doubled quote escapes and CRLF/LF/CR. Reads at most `maxRecords` records.
 * A null delimiter means one single-column line per record.
 */
export function parseDelimitedText(text, delimiter, options = {}) {
  const { maxRecords = MAX_FILE_ROWS + 2, maxFieldChars = 8 * 1024 * 1024 } = options || {};
  if (maxRecords <= 0) return [];
  if (!delimiter) {
    if (!text.length) return [];
    let lines = text.split(/\r\n|\n|\r/);
    if (/(?:\r\n|\n|\r)$/.test(text)) lines = lines.slice(0, -1);
    return lines.slice(0, maxRecords).map((line) => [line.replace(/[\r\n]+$/g, "")]);
  }
  if (String(delimiter).length !== 1) {
    throw validation("The delimited-file separator must be one character.");
  }
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;
  let atFieldStart = true;
  let fieldLength = 0;
  let i = 0;
  const length = text.length;

  const pushField = () => {
    row.push(field);
    field = "";
    atFieldStart = true;
    fieldLength = 0;
  };
  const pushRow = () => {
    row.push(field);
    rows.push(row);
    row = [];
    field = "";
    atFieldStart = true;
    fieldLength = 0;
  };
  const append = (ch) => {
    field += ch;
    fieldLength += 1;
    if (fieldLength > maxFieldChars) throw validation("A delimited-file field is too large to import safely.");
    atFieldStart = false;
  };

  while (i < length && rows.length < maxRecords) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          append('"');
          i += 2;
          continue;
        }
        inQuotes = false;
        i += 1;
        continue;
      }
      append(ch);
      i += 1;
      continue;
    }
    if (ch === '"' && atFieldStart) {
      inQuotes = true;
      atFieldStart = false;
      i += 1;
      continue;
    }
    if (ch === delimiter) {
      pushField();
      i += 1;
      continue;
    }
    if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") i += 1;
      if (row.length === 0 && atFieldStart && field === "") rows.push([]);
      else pushRow();
      i += 1;
      continue;
    }
    append(ch);
    i += 1;
  }
  if (rows.length < maxRecords && (row.length > 0 || field !== "" || !atFieldStart)) pushRow();
  return rows.slice(0, maxRecords);
}

function textLines(text) {
  const lines = String(text ?? "").split(/\r\n|\n|\r/);
  if (/(?:\r\n|\n|\r)$/.test(String(text ?? ""))) lines.pop();
  return lines;
}

/** Parse a comma/space-separated fixed-width config such as "4, 12, 10". */
export function parseFixedWidthWidths(value) {
  if (value === undefined || value === null || String(value).trim() === "") return null;
  const tokens = String(value).trim().split(/[,\s;|]+/).filter(Boolean);
  if (!tokens.length) return null;
  const widths = tokens.map(Number);
  if (widths.some((width) => !Number.isInteger(width) || width <= 0) || widths.length > MAX_FILE_COLUMNS) {
    throw validation("Fixed-width column widths must be positive integers separated by commas (for example 4,12,10).");
  }
  if (widths.reduce((sum, width) => sum + width, 0) > 100000) throw validation("The fixed-width layout is too wide to import safely.");
  return widths;
}

function widthsToRanges(widths) {
  const ranges = [];
  let start = 0;
  for (const width of widths) { ranges.push([start, start + width]); start += width; }
  return ranges;
}

/**
 * Probe a fixed-width layout from the vertical whitespace gutters that are
 * blank on every sampled row. Ragged/plain text with no such gutters returns
 * null, so the caller can fall back to a separator or a single column.
 */
export function detectFixedWidthRanges(sample, options = {}) {
  const lines = textLines(String(sample ?? "").slice(0, 65536)).filter((line) => line.trim() !== "").slice(0, 160);
  if (lines.length < 2) return null;
  const maxLength = Math.min(2000, Math.max(...lines.map((line) => line.length)));
  if (maxLength < 2) return null;
  const occupied = new Array(maxLength).fill(false);
  for (const line of lines) {
    for (let index = 0; index < Math.min(maxLength, line.length); index += 1) {
      if (!/\s/.test(line[index])) occupied[index] = true;
    }
  }
  const runs = [];
  let start = -1;
  for (let index = 0; index <= maxLength; index += 1) {
    if (index < maxLength && occupied[index]) { if (start < 0) start = index; continue; }
    if (start >= 0) {
      runs.push([start, index]);
      start = -1;
    }
  }
  if (runs.length < 2) return null;
  const maxCols = Number.isFinite(Number(options.maxColumns)) ? Number(options.maxColumns) : MAX_FILE_COLUMNS;
  if (runs.length > maxCols) throw validation(`The TXT layout has more than ${maxCols} columns.`);
  return runs.map(([from, to]) => [from, to]);
}

/**
 * Parse fixed-width text. Either explicit widths are supplied or ranges are
 * inferred from the sample. Values are sliced by character position and trimmed.
 */
export function parseFixedWidthText(text, options = {}) {
  const { widths = null, ranges = null, maxRecords = MAX_FILE_ROWS + 2 } = options || {};
  if (maxRecords <= 0) return [];
  const resolvedRanges = ranges || (widths ? widthsToRanges(widths) : detectFixedWidthRanges(text, options));
  if (!resolvedRanges || resolvedRanges.length < 2) return null;
  const rows = [];
  for (const line of textLines(text)) {
    if (!line.trim()) continue;
    rows.push(resolvedRanges.map(([from, to]) => line.slice(from, to).trim()));
    if (rows.length >= maxRecords) break;
  }
  return rows;
}

function parseWhitespaceRows(text, maxRecords) {
  const rows = [];
  for (const line of textLines(text)) {
    if (!line.trim()) continue;
    rows.push(line.trim().split(/\s+/));
    if (rows.length >= maxRecords) break;
  }
  return rows;
}

function hasConsistentWhitespaceColumns(sample) {
  const tokenCounts = textLines(String(sample ?? "").slice(0, 65536))
    .filter((line) => line.trim() !== "")
    .slice(0, 80)
    .map((line) => line.trim().split(/\s+/).length);
  if (tokenCounts.length < 2) return false;
  return tokenCounts[0] >= 2 && tokenCounts.every((count) => count === tokenCounts[0]);
}

function synthesizeColumnNames(parsed) {
  const width = parsed.reduce((max, row) => Math.max(max, row.length), 0);
  parsed.unshift(Array.from({ length: width }, (_, i) => `Column_${i + 1}`));
}

/**
 * TXT reader: auto-probes (1) separator-delimited text (comma, semicolon, tab,
 * pipe, whitespace) and (2) fixed-width aligned columns. It never guesses JSON,
 * XLSX or Parquet from a .txt file.
 */
function readTextFile(filePath, ext, fileOptions, limits) {
  const raw = fs.readFileSync(filePath);
  const encoding = fileOptions.encoding || detectEncoding(filePath);
  const sample = decodeText(raw.subarray(0, 128 * 1024), encoding).slice(0, 128 * 1024);
  const text = decodeText(raw, encoding);
  const requested = String(fileOptions.textFormat || "auto").toLowerCase();
  const explicitDelimiter = fileOptions.delimiter && fileOptions.delimiter !== "auto" ? String(fileOptions.delimiter) : null;
  const headerOption = hasOwn(fileOptions, "header") ? fileOptions.header : undefined;
  let mode = "single";
  let delimiter = null;
  let ranges = null;
  let widths = null;

  const explicitWidths = parseFixedWidthWidths(fileOptions.fixedWidth);
  const wantsFixed = explicitWidths || ["fixed", "fixedwidth", "fixed-width"].includes(requested);
  if (wantsFixed) {
    mode = "fixedWidth";
    widths = explicitWidths;
    ranges = explicitWidths ? widthsToRanges(explicitWidths) : detectFixedWidthRanges(sample, limits);
    if (!ranges || ranges.length < 2) throw validation("Could not detect fixed-width columns. Enter column widths such as 4, 12, 10 or choose the separator layout.");
  } else if (requested === "delimited" || requested === "separator") {
    if (explicitDelimiter === "space" || explicitDelimiter === "whitespace") mode = "whitespace";
    else { mode = "delimited"; delimiter = sniffDelimiter(sample, ext, fileOptions.delimiter); }
  } else if (explicitDelimiter) {
    if (explicitDelimiter === "space" || explicitDelimiter === "whitespace") mode = "whitespace";
    else { mode = "delimited"; delimiter = sniffDelimiter(sample, ext, fileOptions.delimiter); }
  } else {
    const candidate = sniffAutoDelimiter(sample);
    const counts = delimiterCounts(sample, candidate);
    if (counts.some((count) => count > 0)) {
      mode = "delimited";
      delimiter = candidate;
    } else {
      const detected = detectFixedWidthRanges(sample, limits);
      if (detected && detected.length >= 2) { mode = "fixedWidth"; ranges = detected; }
      else if (hasConsistentWhitespaceColumns(sample)) mode = "whitespace";
      else mode = "single";
    }
  }

  const headerEnabled = headerOption === undefined || headerOption === null ? mode !== "single" : Boolean(headerOption);
  const rawLimit = limits.maxRows + (headerEnabled ? 1 : 0) + 1;
  let parsed;
  if (mode === "fixedWidth") {
    parsed = parseFixedWidthText(text, { widths, ranges, maxRecords: rawLimit });
    if (!parsed) throw validation("Could not parse the fixed-width TXT file.");
  } else if (mode === "whitespace") {
    parsed = parseWhitespaceRows(text, rawLimit);
    delimiter = "whitespace";
  } else {
    parsed = parseDelimitedText(text, mode === "delimited" ? delimiter : null, {
      maxRecords: rawLimit,
      maxFieldChars: Math.max(131072, Math.min(8 * 1024 * 1024, raw.length + 1)),
    });
  }
  if (!headerEnabled) synthesizeColumnNames(parsed);
  return {
    rawRows: parsed,
    parser: {
      format: mode === "single" ? "singleColumn" : mode,
      delimiter: mode === "delimited" ? delimiter : undefined,
      widths: mode === "fixedWidth" ? (widths || undefined) : undefined,
      ranges: mode === "fixedWidth" && ranges ? ranges : undefined,
      columns: (parsed[0] || []).length,
    },
  };
}

function readDelimitedFile(filePath, ext, fileOptions, limits) {
  const raw = fs.readFileSync(filePath);
  const encoding = fileOptions.encoding || detectEncoding(filePath);
  const sample = decodeText(raw.subarray(0, 128 * 1024), encoding).slice(0, 128 * 1024);
  let delimiter = sniffDelimiter(sample, ext, fileOptions.delimiter);
  if (ext === ".txt" && !/[,;\t|]/.test(sample)) delimiter = null;

  const headerOption = hasOwn(fileOptions, "header") ? fileOptions.header : undefined;
  let headerEnabled = headerOption === undefined || headerOption === null ? true : Boolean(headerOption);
  if (ext === ".txt" && delimiter === null && (headerOption === undefined || headerOption === null)) {
    headerEnabled = false;
  }
  const rawLimit = limits.maxRows + (headerEnabled ? 1 : 0) + 1;
  const text = decodeText(raw, encoding);
  const parsed = parseDelimitedText(text, delimiter, {
    maxRecords: rawLimit,
    maxFieldChars: Math.max(131072, Math.min(8 * 1024 * 1024, raw.length + 1)),
  });
  if (!headerEnabled) {
    const width = parsed.reduce((max, row) => Math.max(max, row.length), 0);
    parsed.unshift(Array.from({ length: width }, (_, i) => `Column_${i + 1}`));
  }
  return { rawRows: parsed };
}

// ---------------------------------------------------------------------------
// JSON / JSONL
// ---------------------------------------------------------------------------

export function readJsonRows(filePath, options = {}) {
  const { jsonl = false, maxRows = MAX_FILE_ROWS, maxBytes = MAX_JSON_BYTES } = options || {};
  let size = 0;
  try { size = fs.statSync(filePath).size; } catch { size = 0; }
  if (size > maxBytes) {
    throw validation("JSON files larger than 256 MB are not supported. Convert the file to CSV or JSONL and retry.");
  }
  let text;
  try {
    text = decodeText(fs.readFileSync(filePath), "utf-8-sig");
  } catch (error) {
    if (error instanceof StudioError) throw error;
    throw validation(`The JSON file could not be decoded: ${error.message}`);
  }
  const wanted = maxRows + 1;
  if (jsonl) {
    const rows = [];
    for (const rawLine of text.split(/\r\n|\n|\r/)) {
      const line = rawLine.trim();
      if (!line) continue;
      try { rows.push(JSON.parse(line)); } catch (error) {
        throw validation(`The JSON file is not valid JSON: ${error.message}`);
      }
      if (rows.length >= wanted) break;
    }
    return rows;
  }
  let data;
  try { data = JSON.parse(text); } catch (error) {
    throw validation(`The JSON file is not valid JSON: ${error.message}`);
  }
  if (data && typeof data === "object" && !Array.isArray(data)) {
    const listValues = Object.values(data).filter((value) => Array.isArray(value));
    if (listValues.length === 1) data = listValues[0];
    else data = [data];
  }
  if (!Array.isArray(data)) data = [data];
  return data.slice(0, wanted);
}

export function rowsFromJson(filePath, options = {}) {
  const { jsonl = false, maxRows = MAX_FILE_ROWS, maxColumns = MAX_FILE_COLUMNS, maxBytes = MAX_JSON_BYTES } = options || {};
  const data = readJsonRows(filePath, { jsonl, maxRows, maxBytes });
  let truncated = data.length > maxRows;
  const records = data.slice(0, maxRows);
  if (!records.length) return { columns: [], rows: [], truncated };
  const objects = records.map((item) => (isPlainObject(item) ? item : { value: item }));
  const headers = [];
  const seen = new Set();
  for (const object of objects) {
    for (const key of Object.keys(object)) {
      if (!seen.has(key)) {
        seen.add(key);
        headers.push(String(key));
      }
    }
  }
  const columns = headers.slice(0, maxColumns);
  const rows = objects.map((object) => columns.map((key) => {
    let value = object[key];
    if (value && typeof value === "object" && !Array.isArray(value)) {
      // KFW's json.dumps(value) keeps nested objects/arrays compact in a cell.
      value = JSON.stringify(value);
    } else if (Array.isArray(value)) {
      value = JSON.stringify(value);
    }
    return value === undefined ? null : value;
  }));
  return { columns, rows, truncated };
}

// ---------------------------------------------------------------------------
// XLSX: minimal ZIP reader + streaming XML parser
// ---------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function readZipDirectory(buffer) {
  if (buffer.length < 22) throw new Error("ZIP too small");
  const minimum = Math.max(0, buffer.length - 65_557);
  let eocd = -1;
  for (let offset = buffer.length - 22; offset >= minimum; offset -= 1) {
    if (buffer.readUInt32LE(offset) === 0x06054b50) { eocd = offset; break; }
  }
  if (eocd < 0) throw new Error("ZIP end-of-central-directory not found");
  const disk = buffer.readUInt16LE(eocd + 4);
  const centralDisk = buffer.readUInt16LE(eocd + 6);
  const entriesDisk = buffer.readUInt16LE(eocd + 8);
  const entriesTotal = buffer.readUInt16LE(eocd + 10);
  const centralSize = buffer.readUInt32LE(eocd + 12);
  const centralOffset = buffer.readUInt32LE(eocd + 16);
  if (disk !== 0 || centralDisk !== 0 || entriesDisk !== entriesTotal) throw new Error("multi-disk ZIP is not supported");
  if (entriesTotal === 0xffff || centralSize === 0xffffffff || centralOffset === 0xffffffff) {
    throw new Error("ZIP64 is not supported");
  }
  if (centralOffset + centralSize > buffer.length) throw new Error("truncated ZIP central directory");
  const entries = new Map();
  let cursor = centralOffset;
  for (let index = 0; index < entriesTotal; index += 1) {
    if (cursor + 46 > buffer.length || buffer.readUInt32LE(cursor) !== 0x02014b50) throw new Error("invalid ZIP central entry");
    const flags = buffer.readUInt16LE(cursor + 8);
    const method = buffer.readUInt16LE(cursor + 10);
    const expectedCrc = buffer.readUInt32LE(cursor + 16);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const localOffset = buffer.readUInt32LE(cursor + 42);
    const nameStart = cursor + 46;
    const nameEnd = nameStart + nameLength;
    if (nameEnd + extraLength + commentLength > buffer.length) throw new Error("truncated ZIP filename");
    const name = buffer.toString((flags & 0x0800) ? "utf8" : "latin1", nameStart, nameEnd);
    if (name.includes("\0") || name.startsWith("/") || name.split(/[\\/]/).includes("..")) {
      throw new Error("unsafe ZIP member name");
    }
    if (entries.has(name)) throw new Error("duplicate ZIP member name");
    entries.set(name, {
      name, flags, method, expectedCrc, compressedSize, uncompressedSize, localOffset,
    });
    cursor = nameEnd + extraLength + commentLength;
  }
  return { entries, names: new Set(entries.keys()) };
}

function readZipMember(buffer, directory, name, maxPartBytes) {
  const entry = directory.entries.get(name);
  if (!entry) throw validation("The workbook does not contain a readable first worksheet.");
  if (entry.flags & 1) throw validation("This workbook is encrypted and cannot be opened.");
  if (entry.uncompressedSize > maxPartBytes) {
    throw validation("This workbook contains an XML part larger than 64 MB and is not safe to open.");
  }
  const offset = entry.localOffset;
  if (offset + 30 > buffer.length || buffer.readUInt32LE(offset) !== 0x04034b50) {
    throw validation("This file is not a valid .xlsx workbook.");
  }
  const nameLength = buffer.readUInt16LE(offset + 26);
  const extraLength = buffer.readUInt16LE(offset + 28);
  const start = offset + 30 + nameLength + extraLength;
  const end = start + entry.compressedSize;
  if (start < 0 || end > buffer.length) throw validation("This file is not a valid .xlsx workbook.");
  let data;
  try {
    if (entry.method === 0) {
      data = Buffer.from(buffer.subarray(start, end));
    } else if (entry.method === 8) {
      data = zlib.inflateRawSync(buffer.subarray(start, end), { maxOutputLength: maxPartBytes });
    } else {
      throw new Error(`unsupported ZIP method ${entry.method}`);
    }
  } catch (error) {
    throw validation(`The workbook could not be decompressed safely: ${error.message}`);
  }
  if (data.length > maxPartBytes) {
    throw validation("This workbook contains an XML part larger than 64 MB and is not safe to open.");
  }
  if (data.length !== entry.uncompressedSize) throw validation("This workbook contains an invalid compressed part.");
  if ((crc32(data) >>> 0) !== (entry.expectedCrc >>> 0)) throw validation("This workbook contains a corrupt compressed part.");
  return data;
}

function decodeXmlEntities(text) {
  return String(text).replace(/&(?:#x([0-9a-fA-F]+)|#([0-9]+)|(amp|lt|gt|quot|apos));/g, (match, hex, dec, named) => {
    if (named) {
      return { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }[named];
    }
    const codePoint = hex ? Number.parseInt(hex, 16) : Number.parseInt(dec, 10);
    try { return String.fromCodePoint(codePoint); } catch { return match; }
  });
}

function xmlLocalName(name) {
  const colon = name.lastIndexOf(":");
  return colon >= 0 ? name.slice(colon + 1) : name;
}

function parseXmlAttributes(text) {
  const attrs = {};
  let index = 0;
  while (index < text.length) {
    while (index < text.length && /\s/.test(text[index])) index += 1;
    if (index >= text.length) break;
    const nameMatch = /^[^\s=/>]+/.exec(text.slice(index));
    if (!nameMatch) throw new Error("invalid XML attribute");
    const name = nameMatch[0];
    index += name.length;
    while (index < text.length && /\s/.test(text[index])) index += 1;
    if (text[index] !== "=") throw new Error("invalid XML attribute value");
    index += 1;
    while (index < text.length && /\s/.test(text[index])) index += 1;
    const quote = text[index];
    if (quote !== '"' && quote !== "'") throw new Error("unquoted XML attribute");
    const end = text.indexOf(quote, index + 1);
    if (end < 0) throw new Error("unterminated XML attribute");
    attrs[name] = decodeXmlEntities(text.slice(index + 1, end));
    index = end + 1;
  }
  return attrs;
}

/**
 * Tiny SAX-style XML walker tailored to OOXML parts. It does not resolve DTDs
 * or entities (DTD/ENTITY are rejected by the caller before parsing). Returning
 * false from a handler stops the walk early.
 */
function walkXml(xml, handlers) {
  const stack = [];
  let index = 0;
  let aborted = false;
  const emitOpen = (name, attrs, selfClosing) => {
    if (aborted) return;
    if (handlers.onOpen && handlers.onOpen(name, attrs, selfClosing) === false) { aborted = true; return; }
    if (!selfClosing) stack.push(name);
    else if (handlers.onClose && handlers.onClose(name, true) === false) aborted = true;
  };
  const emitClose = (name) => {
    if (aborted) return;
    if (handlers.onClose && handlers.onClose(name, false) === false) { aborted = true; return; }
    stack.pop();
  };
  while (index < xml.length && !aborted) {
    const lt = xml.indexOf("<", index);
    if (lt < 0) {
      if (xml.length > index && handlers.onText) handlers.onText(decodeXmlEntities(xml.slice(index)));
      break;
    }
    if (lt > index && handlers.onText && !aborted) handlers.onText(decodeXmlEntities(xml.slice(index, lt)));
    if (aborted) break;
    if (xml.startsWith("<!--", lt)) {
      const end = xml.indexOf("-->", lt + 4);
      if (end < 0) throw new Error("unterminated XML comment");
      index = end + 3;
      continue;
    }
    if (xml.startsWith("<![CDATA[", lt)) {
      const end = xml.indexOf("]]>", lt + 9);
      if (end < 0) throw new Error("unterminated XML CDATA");
      if (handlers.onText) handlers.onText(xml.slice(lt + 9, end));
      index = end + 3;
      continue;
    }
    if (xml.startsWith("<?", lt)) {
      const end = xml.indexOf("?>", lt + 2);
      if (end < 0) throw new Error("unterminated XML processing instruction");
      index = end + 2;
      continue;
    }
    if (xml.startsWith("<!", lt)) throw new Error("XML declarations are not allowed here");

    let end = lt + 1;
    let quote = null;
    for (; end < xml.length; end += 1) {
      const ch = xml[end];
      if (quote) {
        if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === ">") {
        break;
      }
    }
    if (end >= xml.length) throw new Error("unterminated XML tag");
    const rawTag = xml.slice(lt + 1, end).trim();
    if (rawTag.startsWith("/")) {
      const closeName = xmlLocalName(rawTag.slice(1).trim());
      if (!stack.length || stack[stack.length - 1] !== closeName) throw new Error("mismatched XML closing tag");
      emitClose(closeName);
    } else {
      let body = rawTag;
      let selfClosing = false;
      if (body.endsWith("/")) { selfClosing = true; body = body.slice(0, -1).trimEnd(); }
      const nameMatch = /^([^\s/>]+)/.exec(body);
      if (!nameMatch) throw new Error("invalid XML tag");
      const name = xmlLocalName(nameMatch[0]);
      const attrs = parseXmlAttributes(body.slice(nameMatch[0].length));
      emitOpen(name, attrs, selfClosing);
    }
    index = end + 1;
  }
  if (!aborted && stack.length) throw new Error("unclosed XML tag");
}

function parseWorkbookSheetTarget(xml) {
  let relId = "";
  walkXml(xml, {
    onOpen(name, attrs) {
      if (name === "sheet") {
        relId = attrs["r:id"] || "";
        if (!relId) {
          for (const [key, value] of Object.entries(attrs)) {
            if (key.toLowerCase().endsWith(":id")) { relId = value; break; }
          }
        }
        return false;
      }
      return undefined;
    },
  });
  return relId;
}

function parseRelationships(xml) {
  const map = new Map();
  walkXml(xml, {
    onOpen(name, attrs) {
      if (name === "Relationship" && attrs.Id && attrs.Target) map.set(attrs.Id, attrs.Target);
    },
  });
  return map;
}

function parseSharedStrings(xml) {
  const shared = [];
  let inSi = false;
  let inT = false;
  let current = [];
  walkXml(xml, {
    onOpen(name) {
      if (name === "si") { inSi = true; inT = false; current = []; }
      else if (inSi && name === "t") inT = true;
    },
    onText(text) { if (inSi && inT) current.push(text); },
    onClose(name) {
      if (name === "t") inT = false;
      else if (name === "si") {
        shared.push(current.join(""));
        inSi = false;
        inT = false;
        current = [];
      }
    },
  });
  return shared;
}

function parseWorksheetRows(xml, shared, maxRows) {
  const rows = [];
  let inRow = false;
  let inCell = false;
  let cellType = "";
  let inInlineT = false;
  let inV = false;
  let hasV = false;
  let vHasText = false;
  let vText = "";
  let inlineText = "";
  let values = new Map();
  let maxCol = -1;
  let col = 0;

  const finishCell = () => {
    let value = null;
    if (cellType === "inlineStr") {
      value = inlineText;
    } else if (hasV && vHasText) {
      value = vText;
      if (cellType === "s") {
        if (!/^[+-]?\d+$/.test(String(value).trim())) value = null;
        else {
          const index = Number.parseInt(String(value).trim(), 10);
          value = index >= 0 && index < shared.length ? shared[index] : null;
        }
      } else if (cellType === "b") {
        value = String(value) === "1" ? "TRUE" : "FALSE";
      }
    }
    values.set(col, value);
    maxCol = Math.max(maxCol, col);
    inCell = false;
    inInlineT = false;
    inV = false;
    hasV = false;
    vHasText = false;
    vText = "";
    inlineText = "";
  };

  walkXml(xml, {
    onOpen(name, attrs, selfClosing) {
      if (name === "row") {
        inRow = true;
        inCell = false;
        values = new Map();
        maxCol = -1;
        return undefined;
      }
      if (inRow && name === "c" && !inCell) {
        inCell = true;
        cellType = attrs.t || "";
        inInlineT = false;
        inV = false;
        hasV = false;
        vHasText = false;
        vText = "";
        inlineText = "";
        const ref = attrs.r || "";
        const letters = /^([A-Za-z]+)/.exec(ref);
        if (letters) {
          col = 0;
          for (const ch of letters[1].toUpperCase()) col = col * 26 + (ch.charCodeAt(0) - 64);
          col -= 1;
        } else {
          col = values.size;
        }
        return undefined;
      }
      if (inCell) {
        if (name === "v" && !hasV) inV = true;
        else if (name === "t" && cellType === "inlineStr") inInlineT = true;
      }
      return undefined;
    },
    onText(text) {
      if (!inCell) return;
      if (inInlineT) inlineText += text;
      else if (inV) { vText += text; vHasText = true; }
    },
    onClose(name) {
      if (name === "v" && inCell && inV) { inV = false; hasV = true; return undefined; }
      if (name === "t" && inCell && inInlineT) { inInlineT = false; return undefined; }
      if (name === "c" && inCell) { finishCell(); return undefined; }
      if (name === "row" && inRow) {
        inRow = false;
        if (maxCol >= 0) {
          const row = [];
          for (let i = 0; i <= maxCol; i += 1) row.push(values.has(i) ? values.get(i) : null);
          rows.push(row);
          if (rows.length >= maxRows + 2) return false;
        }
      }
      return undefined;
    },
  });
  return rows;
}

/** Read the first worksheet of an XLSX/XLSM workbook as raw rows. */
export function readXlsxRows(filePath, options = {}) {
  const { maxRows = MAX_FILE_ROWS, maxBytes = MAX_XLSX_BYTES, maxPartBytes = MAX_XLSX_PART_BYTES } = options || {};
  let size = 0;
  try { size = fs.statSync(filePath).size; } catch { size = 0; }
  if (size > maxBytes) throw validation("Excel files larger than 120 MB are not supported by the built-in reader.");
  const buffer = fs.readFileSync(filePath);
  let directory;
  try {
    directory = readZipDirectory(buffer);
  } catch {
    throw validation("This file is not a valid .xlsx workbook.");
  }
  const getPart = (name) => {
    const data = readZipMember(buffer, directory, name, maxPartBytes);
    const text = decodeText(data, "utf-8-sig");
    if (/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(text)) {
      throw validation("This is not a safe workbook: DTD/entity declarations are not allowed.");
    }
    return text;
  };

  let shared = [];
  if (directory.names.has("xl/sharedStrings.xml")) {
    try {
      shared = parseSharedStrings(getPart("xl/sharedStrings.xml"));
    } catch (error) {
      if (error instanceof StudioError) throw error;
      throw validation("This file is not a valid .xlsx workbook.");
    }
  }

  let sheetPath = "xl/worksheets/sheet1.xml";
  try {
    if (directory.names.has("xl/workbook.xml") && directory.names.has("xl/_rels/workbook.xml.rels")) {
      const relId = parseWorkbookSheetTarget(getPart("xl/workbook.xml"));
      if (relId) {
        const rels = parseRelationships(getPart("xl/_rels/workbook.xml.rels"));
        let target = rels.get(relId);
        if (target) {
          target = target.replace(/^\/+/, "");
          sheetPath = target.startsWith("xl/") ? target : `xl/${target}`;
        }
      }
    }
  } catch (error) {
    if (error instanceof StudioError) throw error;
    sheetPath = "xl/worksheets/sheet1.xml";
  }
  if (!directory.names.has(sheetPath)) {
    throw validation("The workbook does not contain a readable first worksheet.");
  }
  try {
    return parseWorksheetRows(getPart(sheetPath), shared, maxRows);
  } catch (error) {
    if (error instanceof StudioError) throw error;
    throw validation(`This file is not a valid .xlsx workbook: ${error.message}`);
  }
}

// ---------------------------------------------------------------------------
// Type inference, normalization and the public readDataFile entry point
// ---------------------------------------------------------------------------

function isIdentifierLike(text) {
  return LEADING_ZERO_TEXT.test(String(text).trim());
}

export function inferColumnType(values) {
  const seen = [];
  for (const value of values) {
    if (value === null || value === undefined) continue;
    const text = String(value).trim();
    if (!text) continue;
    seen.push(text);
    if (seen.length >= 80) break;
  }
  if (!seen.length) return "TEXT";
  if (seen.every((value) => INT_TEXT.test(value))) {
    return seen.some((value) => isIdentifierLike(value)) ? "TEXT" : "INTEGER";
  }
  if (seen.every((value) => REAL_TEXT.test(value))) return "REAL";
  return "TEXT";
}

export function columnSupportsType(values, sqlType) {
  for (const value of values) {
    if (value === null || value === undefined) continue;
    if (typeof value === "boolean") continue;
    if (typeof value === "bigint") continue;
    if (typeof value === "number") {
      if (sqlType === "INTEGER" && !Number.isInteger(value)) return false;
      if (!Number.isFinite(value) && sqlType !== "TEXT") return false;
      continue;
    }
    const text = String(value).trim();
    if (!text) continue;
    if (sqlType === "INTEGER") {
      if (!INT_TEXT.test(text) || isIdentifierLike(text)) return false;
    } else if (sqlType === "REAL") {
      if (!REAL_TEXT.test(text)) return false;
    }
  }
  return true;
}

export function coerceValue(value, sqlType) {
  if (value === null || value === undefined) return null;
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") return value;
  const text = String(value);
  const stripped = text.trim();
  if (!stripped) return null;
  if (sqlType === "INTEGER") {
    if (INT_TEXT.test(stripped) && !isIdentifierLike(stripped)) {
      const parsed = Number.parseInt(stripped, 10);
      return Number.isFinite(parsed) ? parsed : text;
    }
    return text;
  }
  if (sqlType === "REAL") {
    if (REAL_TEXT.test(stripped)) {
      return Number.parseFloat(stripped);
    }
    return text;
  }
  return text;
}

/** Split header/payload, pad rows to a stable width and validate the column cap. */
export function normalizeRows(rawRows, options = {}) {
  const { maxColumns = MAX_FILE_COLUMNS } = options || {};
  const rows = rawRows.filter((row) => row !== null && row !== undefined)
    .map((row) => (Array.isArray(row) ? Array.from(row) : [row]));
  if (!rows.length) return { columns: [], rows: [] };
  let width = 0;
  for (const row of rows) width = Math.max(width, row.length);
  if (width === 0) return { columns: [], rows: [] };
  if (width > maxColumns) {
    throw validation(`The file has ${width} columns; Data Studio supports up to ${maxColumns} columns per file.`);
  }
  const headerCells = Array.from({ length: width }, (_, i) => rows[0][i] ?? null);
  const columns = uniqueHeaders(headerCells);
  const payload = rows.slice(1).map((row) => {
    const next = Array.from({ length: columns.length }, (_, i) => row[i] ?? null);
    return next;
  });
  return { columns, rows: payload };
}

let parquetReader = null;

/** Register an optional Parquet reader (used by tests or the async host). */
export function setParquetReader(reader) {
  parquetReader = typeof reader === "function" ? reader : null;
}

function invokeParquet(filePath, fileOptions, limits) {
  if (parquetReader) return parquetReader(filePath, { ...fileOptions, ...limits });
  try {
    const require = createRequire(import.meta.url);
    const mod = require("./importers-parquet.js");
    const reader = mod.readParquetFile || mod.readParquet || mod.readParquetRows || mod.default;
    if (typeof reader !== "function") throw new Error("no Parquet reader export");
    const result = reader(filePath, { ...fileOptions, ...limits });
    if (result && typeof result.then === "function") {
      throw new StudioError("The registered Parquet reader is asynchronous; use the async host bridge.", {
        kind: "config",
      });
    }
    return result;
  } catch (error) {
    if (error instanceof StudioError) throw error;
    throw new StudioError(
      "Parquet support needs the optional importers-parquet module. Install the plugin's Parquet support, then reopen the file.",
      { kind: "driver_missing", cause: error },
    );
  }
}

function parquetResultToRawRows(result, options) {
  if (Array.isArray(result)) return { rawRows: result, truncated: false };
  if (!result || typeof result !== "object") throw validation("Parquet reader returned no table.");
  const columns = result.columns || result.headers || result.names || [];
  const rows = result.rows || result.payload || [];
  const raw = [columns, ...rows];
  return { rawRows: raw, truncated: Boolean(result.truncated) };
}

/**
 * Read a flat data file into a normalized in-memory table.
 *
 * Call styles:
 *   readDataFile(filePath, { delimiter, header, encoding, maxRows, maxColumns })
 *   readDataFile({ path, kind:'file', table, options:{delimiter,header,encoding} }, extraOptions)
 *
 * @returns {{table:string, columns:string[], columnTypes:string[], rows:unknown[][],
 *   headers:string[], types:string[], rowCount:number, truncated:boolean, warnings:string[]}}
 */
export function readDataFile(filePathOrSource, extraOptions = {}) {
  let source;
  let callOptions;
  if (typeof filePathOrSource === "string" || filePathOrSource instanceof URL) {
    source = { path: String(filePathOrSource) };
    callOptions = isPlainObject(extraOptions) ? extraOptions : {};
  } else if (isPlainObject(filePathOrSource)) {
    source = filePathOrSource;
    callOptions = isPlainObject(extraOptions) ? extraOptions : {};
  } else {
    throw validation("A data file path is required.");
  }
  const rawPath = source.path;
  if (!rawPath) throw validation("This data source is missing its file path.", "config");
  const filePath = path.resolve(expandHome(rawPath));
  let stat;
  try { stat = fs.statSync(filePath); } catch {
    throw new StudioError(`File not found: ${filePath}`, { kind: "not_found" });
  }
  if (!stat.isFile()) throw new StudioError(`File not found: ${filePath}`, { kind: "not_found" });

  const sourceOptions = isPlainObject(source.options) ? source.options : {};
  const nestedCallOptions = isPlainObject(callOptions.options) ? callOptions.options : {};
  const fileOptions = { ...sourceOptions, ...nestedCallOptions };
  for (const key of ["delimiter", "header", "encoding", "textFormat", "fixedWidth"]) {
    if (hasOwn(callOptions, key)) fileOptions[key] = callOptions[key];
  }
  const maxRows = Number.isFinite(Number(callOptions.maxRows)) ? Number(callOptions.maxRows) : MAX_FILE_ROWS;
  const maxColumns = Number.isFinite(Number(callOptions.maxColumns)) ? Number(callOptions.maxColumns) : MAX_FILE_COLUMNS;
  const maxBytes = callOptions.maxBytes ?? MAX_JSON_BYTES;
  const maxPartBytes = callOptions.maxPartBytes ?? MAX_XLSX_PART_BYTES;
  const limits = { maxRows, maxColumns };
  const ext = path.extname(filePath).toLowerCase();
  let kind = callOptions.fileKind || callOptions.format || fileOptions.fileKind || fileOptions.format;
  if (!kind || kind === "file") kind = DATA_FILE_EXTS[ext] || "txt";
  kind = String(kind).toLowerCase();

  const warnings = [];
  let rawRows = [];
  let truncated = false;
  let textParser = null;
  if (kind === "txt") {
    const parsed = readTextFile(filePath, ext, fileOptions, limits);
    rawRows = parsed.rawRows;
    textParser = parsed.parser;
  } else if (kind === "csv" || kind === "tsv") {
    rawRows = readDelimitedFile(filePath, ext, fileOptions, limits).rawRows;
  } else if (kind === "json" || kind === "jsonl") {
    let parsed;
    try {
      parsed = rowsFromJson(filePath, {
        jsonl: kind === "jsonl", maxRows, maxColumns, maxBytes,
      });
    } catch (error) {
      if (error instanceof StudioError) throw error;
      throw validation(`The JSON file is not valid JSON: ${error.message}`);
    }
    truncated = parsed.truncated;
    rawRows = parsed.columns.length ? [parsed.columns, ...parsed.rows] : [];
  } else if (kind === "xlsx") {
    rawRows = readXlsxRows(filePath, { maxRows, maxBytes: MAX_XLSX_BYTES, maxPartBytes });
  } else if (kind === "parquet") {
    const parsed = parquetResultToRawRows(invokeParquet(filePath, fileOptions, limits), limits);
    rawRows = parsed.rawRows;
    truncated = truncated || parsed.truncated;
  } else {
    throw validation(`Unsupported data file format: ${ext || kind}`);
  }

  let normalized;
  try {
    normalized = normalizeRows(rawRows, { maxColumns });
  } catch (error) {
    if (error instanceof StudioError) throw error;
    throw validation(`Could not import the file: ${error.message}`);
  }
  if (normalized.rows.length > maxRows) {
    truncated = true;
    normalized.rows = normalized.rows.slice(0, maxRows);
  }
  let columns = normalized.columns;
  let payload = normalized.rows;
  if (!columns.length) {
    columns = ["line"];
    payload = [];
    warnings.push("The file appears to be empty.");
  }
  const sample = payload.slice(0, 300);
  const columnTypes = columns.map((_column, index) => {
    let sqlType = inferColumnType(sample.map((row) => row[index]));
    if (sqlType === "INTEGER" || sqlType === "REAL") {
      if (!columnSupportsType(payload.map((row) => row[index]), sqlType)) sqlType = "TEXT";
    }
    return sqlType;
  });
  const rows = payload.map((row) => row.map((value, index) => coerceValue(value, columnTypes[index])));
  if (truncated) warnings.push(`Only the first ${formatInteger(maxRows)} rows were imported for analysis.`);
  const table = sanitizeTableName(source.table || fileStem(filePath));
  return {
    table,
    columns,
    columnTypes,
    rows,
    headers: columns,
    types: columnTypes,
    rowCount: rows.length,
    truncated,
    warnings,
    ...(textParser ? { textParser } : {}),
  };
}

/** Convenience aliases for callers that prefer format-specific names. */
export function readCsvFile(filePath, options = {}) {
  return readDataFile(filePath, { ...options, fileKind: options.fileKind || "csv" });
}

export function readJsonFile(filePath, options = {}) {
  return readDataFile(filePath, {
    ...options,
    fileKind: options.fileKind || (path.extname(filePath).toLowerCase().endsWith("l") || path.extname(filePath).toLowerCase() === ".ndjson" ? "jsonl" : "json"),
  });
}

export function readXlsxFile(filePath, options = {}) {
  return readDataFile(filePath, { ...options, fileKind: "xlsx" });
}

export default {
  readDataFile,
  readJsonRows,
  rowsFromJson,
  readXlsxRows,
  normalizeRows,
  inferColumnType,
};
