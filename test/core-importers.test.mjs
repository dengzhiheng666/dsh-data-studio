import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import {
  readDataFile, readXlsxRows, readJsonRows, rowsFromJson,
  detectEncoding, normalizeRows, inferColumnType, coerceValue,
  sniffDelimiter, setParquetReader, sanitizeTableName, uniqueHeaders,
} from "../src/engine/importers.js";
import { StudioError } from "../src/engine/errors.js";

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kfw-core-importers-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const ZIP_CRC_TABLE = (() => {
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
  for (let i = 0; i < buffer.length; i += 1) crc = ZIP_CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** Build a small standards-compliant ZIP (stored or deflate) for XLSX tests. */
function makeZip(entries, { deflate = false } = {}) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const [name, content] of Object.entries(entries)) {
    const nameBuf = Buffer.from(name, "utf8");
    const raw = Buffer.isBuffer(content) ? content : Buffer.from(String(content), "utf8");
    const compressed = deflate ? zlib.deflateRawSync(raw) : raw;
    const method = deflate ? 8 : 0;
    const crc = crc32(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, nameBuf, compressed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, nameBuf);
    offset += 30 + nameBuf.length + compressed.length;
  }
  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(Object.keys(entries).length, 8);
  eocd.writeUInt16LE(Object.keys(entries).length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);
  return Buffer.concat([...localParts, centralDir, eocd]);
}

const WORKBOOK_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"
  xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets>
</workbook>`;

function relsXml(target) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="${target}"/>
</Relationships>`;
}

function inlineSheetXml() {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>
    <row r="1"><c r="A1" t="inlineStr"><is><t>Region</t></is></c><c r="B1" t="inlineStr"><is><t>Revenue</t></is></c></row>
    <row r="2"><c r="A2" t="inlineStr"><is><t>East</t></is></c><c r="B2"><v>120</v></c></row>
    <row r="3"><c r="A3" t="inlineStr"><is><t>West</t></is></c><c r="B3"><v>80</v></c></row>
  </sheetData>
</worksheet>`;
}

function writeBook(dir, name, entries, options = {}) {
  const file = path.join(dir, name);
  fs.writeFileSync(file, makeZip(entries, options));
  return file;
}

test("CSV import infers types, trims header names and preserves row order", (t) => {
  const dir = tempDir(t);
  const file = path.join(dir, "sales.csv");
  fs.writeFileSync(file, "Region,Revenue\nEast,100\nWest,250\nEast,50\n", "utf8");
  const result = readDataFile(file);
  assert.equal(result.table, "sales");
  assert.deepEqual(result.columns, ["Region", "Revenue"]);
  assert.deepEqual(result.columnTypes, ["TEXT", "INTEGER"]);
  assert.deepEqual(result.rows, [["East", 100], ["West", 250], ["East", 50]]);
  assert.equal(result.rowCount, 3);
  assert.equal(result.truncated, false);
  assert.deepEqual(result.headers, result.columns);
  assert.deepEqual(result.types, result.columnTypes);
});

test("CSV parser supports quoted delimiters, doubled quotes and embedded newlines", (t) => {
  const dir = tempDir(t);
  const file = path.join(dir, "quoted.csv");
  fs.writeFileSync(file, 'name,note\n"A, Inc","line1\nline2"\n"B ""quoted""","a ""b"""\n', "utf8");
  const result = readDataFile(file);
  assert.deepEqual(result.columns, ["name", "note"]);
  assert.deepEqual(result.rows, [
    ["A, Inc", "line1\nline2"],
    ['B "quoted"', 'a "b"'],
  ]);
  assert.deepEqual(result.columnTypes, ["TEXT", "TEXT"]);
});

test("BOM, UTF-16 and cp1252 detection/decoding", (t) => {
  const dir = tempDir(t);
  const cp = path.join(dir, "cities.csv");
  fs.writeFileSync(cp, Buffer.from("Region,City\nEast,Café\nWest,Zürich\n", "latin1"));
  assert.equal(detectEncoding(cp), "cp1252");
  const cpResult = readDataFile(cp);
  assert.deepEqual(cpResult.rows, [["East", "Café"], ["West", "Zürich"]]);

  const utf16 = path.join(dir, "utf16.csv");
  fs.writeFileSync(utf16, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("Name\nCafé\n", "utf16le")]));
  assert.equal(detectEncoding(utf16), "utf-16le");
  assert.deepEqual(readDataFile(utf16).rows, [["Café"]]);

  const utf8 = path.join(dir, "utf8.csv");
  fs.writeFileSync(utf8, Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from("Name\nCafe\n", "utf8")]));
  assert.equal(detectEncoding(utf8), "utf-8-sig");
  assert.deepEqual(readDataFile(utf8).columns, ["Name"]);
});

test("delimited text options: TSV, auto delimiter, .txt free text and header toggle", (t) => {
  const dir = tempDir(t);
  const tsv = path.join(dir, "data.tsv");
  fs.writeFileSync(tsv, "a\tb\n1\tx\n", "utf8");
  assert.deepEqual(readDataFile(tsv).columns, ["a", "b"]);
  assert.deepEqual(readDataFile(tsv).rows, [[1, "x"]]);

  const semi = path.join(dir, "semi.csv");
  fs.writeFileSync(semi, "a;b\n1;x\n2;y\n", "utf8");
  assert.deepEqual(readDataFile(semi).columns, ["a", "b"]);
  assert.deepEqual(readDataFile(semi).rows, [[1, "x"], [2, "y"]]);
  assert.equal(sniffDelimiter("a;b\n1;2\n", ".csv", "auto"), ";");

  const note = path.join(dir, "notes.txt");
  fs.writeFileSync(note, "hello\nworld\n", "utf8");
  const noHeader = readDataFile(note);
  // Header is disabled for a delimiter-less TXT, so KFW synthesizes Column_1.
  assert.deepEqual(noHeader.columns, ["Column_1"]);
  assert.deepEqual(noHeader.rows, [["hello"], ["world"]]);
  const withHeader = readDataFile(note, { header: true });
  assert.deepEqual(withHeader.columns, ["hello"]);
  assert.deepEqual(withHeader.rows, [["world"]]);
});

test("TXT auto-detects separator, whitespace and fixed-width layouts", (t) => {
  const dir = tempDir(t);
  const fixed = path.join(dir, "ledger.txt");
  fs.writeFileSync(fixed, "id   name      amount\n101  Alice     12.50\n102  Bob        3.00\n", "utf8");
  const fixedResult = readDataFile(fixed);
  assert.deepEqual(fixedResult.columns, ["id", "name", "amount"]);
  assert.deepEqual(fixedResult.rows, [[101, "Alice", 12.5], [102, "Bob", 3]]);
  assert.equal(fixedResult.textParser.format, "fixedWidth");
  assert.equal(fixedResult.textParser.columns, 3);

  const explicit = path.join(dir, "explicit.txt");
  fs.writeFileSync(explicit, "101Alice     12.50\n102Bob        3.00\n", "utf8");
  const explicitResult = readDataFile(explicit, { textFormat: "fixedWidth", fixedWidth: "3,10,6", header: false });
  assert.deepEqual(explicitResult.columns, ["Column_1", "Column_2", "Column_3"]);
  assert.deepEqual(explicitResult.rows, [[101, "Alice", 12.5], [102, "Bob", 3]]);

  const space = path.join(dir, "space.txt");
  fs.writeFileSync(space, "id name amount\n1 Alice 12.5\n2 Bob 3.0\n", "utf8");
  const spaceResult = readDataFile(space);
  assert.deepEqual(spaceResult.columns, ["id", "name", "amount"]);
  assert.equal(spaceResult.textParser.format, "whitespace");
  const pipe = path.join(dir, "pipe.txt");
  fs.writeFileSync(pipe, "id|name|amount\n1|Alice|12.5\n2|Bob|3.0\n", "utf8");
  assert.equal(readDataFile(pipe).textParser.format, "delimited");
  assert.equal(readDataFile(pipe).textParser.delimiter, "|");
  const single = path.join(dir, "single.txt");
  fs.writeFileSync(single, "hello\nworld\n", "utf8");
  assert.equal(readDataFile(single).textParser.format, "singleColumn");
  const note = path.join(dir, "notes.txt");
  fs.writeFileSync(note, "hello world\nfoo bar baz\n", "utf8");
  assert.equal(readDataFile(note).textParser.format, "singleColumn");
  const broken = path.join(dir, "broken.txt");
  fs.writeFileSync(broken, "hello world\n", "utf8");
  assert.throws(() => readDataFile(broken, { textFormat: "fixedWidth" }), /fixed-width columns/i);
});

test("CSV row/column limits and blank/leading-zero/mixed numeric inference", (t) => {
  const dir = tempDir(t);
  const many = path.join(dir, "many.csv");
  fs.writeFileSync(many, "id\n1\n2\n3\n4\n5\n6\n", "utf8");
  const capped = readDataFile(many, { maxRows: 4 });
  assert.deepEqual(capped.rows.map((row) => row[0]), [1, 2, 3, 4]);
  assert.equal(capped.truncated, true);
  assert.match(capped.warnings.join(" "), /Only the first 4 rows/);
  const exact = path.join(dir, "exact.csv");
  fs.writeFileSync(exact, "id\n1\n2\n3\n4\n", "utf8");
  assert.equal(readDataFile(exact, { maxRows: 4 }).truncated, false);

  const wide = path.join(dir, "wide.csv");
  const cols = 501;
  fs.writeFileSync(wide, `${Array.from({ length: cols }, (_, i) => `c${i}`).join(",")}\n`
    + `${Array.from({ length: cols }, () => "1").join(",")}\n`, "utf8");
  assert.throws(() => readDataFile(wide), /supports up to 500 columns/);

  const codes = path.join(dir, "codes.csv");
  fs.writeFileSync(codes, "Code\n01234\n00501\n-007\n", "utf8");
  const codeResult = readDataFile(codes);
  assert.equal(codeResult.columnTypes[0], "TEXT");
  assert.deepEqual(codeResult.rows.map((row) => row[0]), ["01234", "00501", "-007"]);

  const values = path.join(dir, "values.csv");
  fs.writeFileSync(values, "Value\n" + Array.from({ length: 400 }, (_, i) => i + 1).join("\n") + "\nN/A\n", "utf8");
  const mixed = readDataFile(values);
  assert.equal(mixed.columnTypes[0], "TEXT");
  assert.equal(mixed.rows[0][0], "1");
  assert.equal(mixed.rows.at(-1)[0], "N/A");

  const blanks = path.join(dir, "blank.csv");
  fs.writeFileSync(blanks, "Amount\n1\n\n3\n", "utf8");
  const blankResult = readDataFile(blanks);
  assert.equal(blankResult.columnTypes[0], "INTEGER");
  assert.deepEqual(blankResult.rows, [[1], [null], [3]]);

  const headers = path.join(dir, "headers.csv");
  fs.writeFileSync(headers, ",A,a\n1,2,3\n", "utf8");
  assert.deepEqual(readDataFile(headers).columns, ["Column_1", "A", "a_2"]);
});

test("JSON and JSONL import: union keys, nested serialization, unwrapping and caps", (t) => {
  const dir = tempDir(t);
  const events = path.join(dir, "events.json");
  fs.writeFileSync(events, JSON.stringify([
    { kind: "view", count: 3, meta: { source: "web" } },
    { kind: "buy", count: 8, tags: ["a", "b"] },
  ]));
  const result = readDataFile(events);
  assert.deepEqual(result.columns, ["kind", "count", "meta", "tags"]);
  assert.deepEqual(result.columnTypes, ["TEXT", "INTEGER", "TEXT", "TEXT"]);
  assert.deepEqual(result.rows[0], ["view", 3, '{"source":"web"}', null]);
  assert.deepEqual(result.rows[1], ["buy", 8, null, '["a","b"]']);

  const wrapped = path.join(dir, "wrapped.json");
  fs.writeFileSync(wrapped, JSON.stringify({ rows: [{ a: 1 }, { a: 2 }] }));
  assert.deepEqual(readDataFile(wrapped).rows, [[1], [2]]);

  const object = path.join(dir, "object.json");
  fs.writeFileSync(object, JSON.stringify({ a: 1, b: "x" }));
  assert.deepEqual(readDataFile(object).columns, ["a", "b"]);
  assert.deepEqual(readDataFile(object).rows, [[1, "x"]]);

  const scalars = path.join(dir, "scalars.json");
  fs.writeFileSync(scalars, JSON.stringify([1, 2]));
  assert.deepEqual(readDataFile(scalars).columns, ["value"]);
  assert.deepEqual(readDataFile(scalars).rows, [[1], [2]]);

  const jsonl = path.join(dir, "events.jsonl");
  fs.writeFileSync(jsonl, '{"kind":"view","count":3}\n\n{"kind":"buy","count":9}\n');
  assert.deepEqual(readDataFile(jsonl).rows, [["view", 3], ["buy", 9]]);

  const three = path.join(dir, "three.json");
  fs.writeFileSync(three, JSON.stringify([{ n: 1 }, { n: 2 }, { n: 3 }]));
  const capped = readDataFile(three, { maxRows: 2 });
  assert.deepEqual(capped.rows, [[1], [2]]);
  assert.equal(capped.truncated, true);
  assert.match(capped.warnings.join(" "), /Only the first 2 rows/);
  assert.throws(() => readJsonRows(three, { maxRows: 1, maxBytes: 4 }), /JSON files larger/);

  const bad = path.join(dir, "bad.json");
  fs.writeFileSync(bad, "{not json", "utf8");
  assert.throws(() => readDataFile(bad), (error) => error instanceof StudioError && error.kind === "validation");
  assert.equal(readJsonRows(three).length, 3);
});

test("XLSX inlineStr first worksheet imports with inferred types (stored ZIP)", (t) => {
  const dir = tempDir(t);
  const file = writeBook(dir, "book.xlsx", {
    "xl/workbook.xml": WORKBOOK_XML,
    "xl/_rels/workbook.xml.rels": relsXml("worksheets/sheet1.xml"),
    "xl/worksheets/sheet1.xml": inlineSheetXml(),
  });
  const result = readDataFile(file);
  assert.equal(result.table, "book");
  assert.deepEqual(result.columns, ["Region", "Revenue"]);
  assert.deepEqual(result.columnTypes, ["TEXT", "INTEGER"]);
  assert.deepEqual(result.rows, [["East", 120], ["West", 80]]);
  assert.deepEqual(readXlsxRows(file), [["Region", "Revenue"], ["East", "120"], ["West", "80"]]);
});

test("XLSX deflated shared strings, rich text and non-default sheet path", (t) => {
  const dir = tempDir(t);
  const shared = `<?xml version="1.0" encoding="UTF-8"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="2" uniqueCount="2">
  <si><t>Region</t></si>
  <si><r><t>Rev</t></r><r><t>enue</t></r></si>
</sst>`;
  const sheet = `<?xml version="1.0" encoding="UTF-8"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>
  <row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>
  <row r="2"><c r="A2" t="inlineStr"><is><t>East</t></is></c><c r="B2"><v>120</v></c></row>
  <row r="3"><c r="A3" t="inlineStr"><is><t>A &amp; B</t></is></c><c r="B3" t="b"><v>1</v></c></row>
</sheetData></worksheet>`;
  const file = writeBook(dir, "shared.xlsx", {
    "xl/workbook.xml": WORKBOOK_XML,
    "xl/_rels/workbook.xml.rels": relsXml("worksheets/data.xml"),
    "xl/worksheets/data.xml": sheet,
    "xl/sharedStrings.xml": shared,
  }, { deflate: true });
  const result = readDataFile(file);
  assert.deepEqual(result.columns, ["Region", "Revenue"]);
  assert.deepEqual(result.rows, [["East", "120"], ["A & B", "TRUE"]]);
  // B column was inferred TEXT because "TRUE" is not a number (KFW behavior).
  assert.deepEqual(result.columnTypes, ["TEXT", "TEXT"]);
});

test("XLSX security and row caps: DTD rejected, oversized part rejected, maxRows truncates", (t) => {
  const dir = tempDir(t);
  const unsafe = writeBook(dir, "unsafe.xlsx", {
    "xl/workbook.xml": WORKBOOK_XML,
    "xl/_rels/workbook.xml.rels": relsXml("worksheets/sheet1.xml"),
    "xl/worksheets/sheet1.xml": `<?xml version="1.0"?>
<!DOCTYPE worksheet [<!ENTITY payload "boom">]>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData/></worksheet>`,
  });
  assert.throws(() => readDataFile(unsafe), /not a safe workbook/);

  const normal = writeBook(dir, "normal.xlsx", {
    "xl/workbook.xml": WORKBOOK_XML,
    "xl/_rels/workbook.xml.rels": relsXml("worksheets/sheet1.xml"),
    "xl/worksheets/sheet1.xml": inlineSheetXml(),
  });
  assert.throws(() => readXlsxRows(normal, { maxPartBytes: 16 }), /not safe to open/);
  const capped = readDataFile(normal, { maxRows: 1 });
  assert.deepEqual(capped.rows, [["East", 120]]);
  assert.equal(capped.truncated, true);
  assert.match(capped.warnings.join(" "), /Only the first 1 rows/);
  const bad = path.join(dir, "bad.xlsx");
  fs.writeFileSync(bad, "not a zip");
  assert.throws(() => readDataFile(bad), /not a valid \.xlsx workbook/);
});

test("Parquet integration hook and small utility checks", (t) => {
  const dir = tempDir(t);
  const file = path.join(dir, "fake.parquet");
  fs.writeFileSync(file, "PAR1fake");
  let received = null;
  setParquetReader((filePath, options) => {
    received = { filePath, options };
    return { columns: ["a", "b"], rows: [[1, "x"], [2, "y"]] };
  });
  try {
    const result = readDataFile(file);
    assert.equal(received.filePath, file);
    assert.deepEqual(result.columns, ["a", "b"]);
    assert.deepEqual(result.columnTypes, ["INTEGER", "TEXT"]);
    assert.deepEqual(result.rows, [[1, "x"], [2, "y"]]);
  } finally {
    setParquetReader(null);
  }
  assert.equal(sanitizeTableName("123 sales!"), "t_123_sales");
  assert.deepEqual(uniqueHeaders(["", " A ", "a", "a"]), ["Column_1", "A", "a_2", "a_3"]);
  assert.equal(inferColumnType(["1", "2", "3"]), "INTEGER");
  assert.equal(inferColumnType(["0123", "12"]), "TEXT");
  assert.equal(inferColumnType(["1.5", "2"]), "REAL");
  assert.equal(coerceValue("", "TEXT"), null);
  assert.equal(coerceValue(" 12 ", "INTEGER"), 12);
  assert.deepEqual(normalizeRows([["a", "b"], [null, 2]]).rows, [[null, 2]]);
  assert.deepEqual(normalizeRows([]), { columns: [], rows: [] });
});
