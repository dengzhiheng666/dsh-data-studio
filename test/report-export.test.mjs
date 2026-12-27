import test from "node:test";
import assert from "node:assert/strict";
import { unzipSync } from "fflate";

import { buildReportDocx } from "../src/client/report/docx-builder.js";
import { getReportTheme } from "../src/shared/report.js";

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
    goal: "Goal",
    chart: "Chart",
    total: "Total",
    noSectionsBody: "No sections",
    reportKicker: "Data Studio · Analysis",
    reportPrepared: "Prepared {date}",
    reportSectionsUnit: "sections",
    reportFooterNote: "Data Studio · {theme}",
    reportTheme_navy: "Deep Navy",
    reportTheme_ivory: "Ivory Executive",
  }[key] ?? key;
  let out = base;
  if (vars) for (const [name, value] of Object.entries(vars)) out = out.split(`{${name}}`).join(String(value));
  return out;
};

const PNG_1X1 = Uint8Array.from(Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nWQAAAAASUVORK5CYII=",
  "base64",
));

const analysis = {
  id: "analysis-1",
  name: "2025 Board Review",
  goal: "Explain premium growth and margin quality.",
  subtitle: "Annual operating review",
  queryId: "q1",
  sections: [
    { id: "s1", title: "Executive summary", prompt: "", content: "Premium reached **¥1357.9M** [1].\n\n- Growth led by Annuity\n- Health needs repricing\n\n1. First action\n2. Second action\n\n> Board note [1]\n\n| Metric | Value |\n| --- | --- |\n| Premium | 1357.9 |\n| Loss ratio | 34.7% |\n\n```sql\nSELECT 1;\n```" },
    { id: "s2", title: "Next steps", prompt: "", content: "" },
  ],
  citations: [
    { number: 1, chunkId: "doc:0", title: "Metrics handbook", heading: "Definitions", sourceType: "text", source: "Internal notes", snippet: "Loss ratio is claims paid divided by earned premium.", query: "loss ratio" },
  ],
  attachments: [{ type: "chart", id: "c1" }],
};

test("DOCX export produces a real Word package with themed content and chart media", async () => {
  const blob = await buildReportDocx({
    analysis,
    theme: getReportTheme("navy"),
    tr,
    lang: "en",
    datasetName: "Insurance sales",
    preparedAt: "2026-12-27T00:00:00.000Z",
    charts: [{ title: "Premium trend", subtitle: "Monthly", png: PNG_1X1, width: 900, height: 300 }],
  });
  assert.equal(blob.type, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
  const bytes = new Uint8Array(await blob.arrayBuffer());
  assert.equal(Buffer.from(bytes.subarray(0, 4)).toString("hex"), "504b0304");
  assert.ok(bytes.length > 8000);

  const files = unzipSync(bytes);
  assert.ok(files["word/document.xml"]);
  assert.ok(files["word/styles.xml"]);
  assert.ok(files["word/footer1.xml"]);
  assert.ok(Object.keys(files).some((name) => name.startsWith("word/media/")), "chart image is embedded");
  const xml = Buffer.from(files["word/document.xml"]).toString("utf8");
  assert.match(xml, /2025 Board Review/);
  assert.match(xml, /Explain premium growth and margin quality\./);
  assert.match(xml, /Executive summary/);
  assert.match(xml, /Premium reached/);
  assert.match(xml, /1357\.9/);
  assert.match(xml, /w:vertAlign w:val="superscript"/, "citation markers use superscript runs");
  assert.match(xml, /<w:tbl>/, "Markdown tables become Word tables");
  assert.match(xml, /<w:numPr>/, "Markdown lists keep list formatting");
  assert.match(xml, /First action/);
  assert.match(xml, /Board note/);
  assert.match(xml, /Metrics handbook/);
  assert.match(xml, /Loss ratio is claims paid/);
  assert.match(xml, /Next steps/);
  assert.match(xml, /Not written yet\./);
  assert.match(xml, /w:drawing/, "chart is rendered as an image");
  assert.match(xml, /w:background/, "document theme background is written");
  assert.match(Buffer.from(files["word/footer1.xml"]).toString("utf8"), /PAGE|NUMPAGES/);
});

test("DOCX export handles empty reports and midnight theme without charts", async () => {
  const blob = await buildReportDocx({
    analysis: { id: "empty", name: "Empty review", sections: [], citations: [], attachments: [] },
    theme: getReportTheme("midnight"),
    tr,
    lang: "en",
    preparedAt: "2026-12-27T00:00:00.000Z",
  });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const files = unzipSync(bytes);
  const xml = Buffer.from(files["word/document.xml"]).toString("utf8");
  assert.match(xml, /Empty review/);
  assert.match(xml, /No sections/);
  assert.match(xml, /0C121A/i);
  assert.equal(Object.keys(files).some((name) => name.startsWith("word/media/")), false);
});

test("buildReportDocx rejects a missing analysis", async () => {
  await assert.rejects(() => buildReportDocx({ analysis: null, tr }), /analysis is required/i);
});
