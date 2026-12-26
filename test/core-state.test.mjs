import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  STUDIO_DIR, STATE_FILE, loadState, saveState, scanDataFiles,
  saveUpload, saveExport, sanitizeFilename, resolveStudioPaths,
} from "../src/engine/state-store.js";
import {
  normalizeState, sanitizeState, importLegacyState, isDemoState, createDefaultState,
} from "../src/engine/state-shape.js";
import { StudioError } from "../src/engine/errors.js";

function workspace(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kfw-core-state-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function studio(root) {
  return path.join(root, STUDIO_DIR);
}

test("loadState on an empty workspace returns KFW defaults and does not create files", (t) => {
  const root = workspace(t);
  const loaded = loadState(root);
  assert.equal(loaded.ok, true);
  assert.equal(loaded.scope, "workspace");
  assert.equal(loaded.savedAt, null);
  assert.equal(loaded.warning, "");
  assert.deepEqual(loaded.state, createDefaultState());
  assert.equal(fs.existsSync(studio(root)), false);
});

test("saveState preserves unknown fields, strips secrets, maps legacy ui, and creates backup", (t) => {
  const root = workspace(t);
  const state = {
    sources: [{
      id: "s1", name: "Prod", kind: "oracle", password: "super-secret",
      dsn: "scott/tiger@dbhost:1521/orcl", connectionString: "Server=db;PWD=abc123;User=sa",
      customSourceField: { keep: true },
    }],
    queries: [{ id: "q1", name: "Query", sql: "SELECT 1", futureField: 42 }],
    dashboards: [{ id: "d1", widgets: [{ id: "w1", style: { accent: "blue" } }] }],
    settingsUi: { zoom: 1.25 },
    settings: { activeTab: "sql", customSetting: "kept" },
    customTopLevel: { hello: "world" },
  };
  const first = saveState(root, state);
  assert.equal(first.ok, true);
  assert.equal(first.scope, "workspace");
  assert.equal(first.path, path.join(studio(root), STATE_FILE));
  const firstRaw = fs.readFileSync(first.path, "utf8");
  const parsed = JSON.parse(firstRaw);
  assert.equal(parsed.version, 1);
  assert.equal(typeof parsed.savedAt, "string");
  assert.equal("password" in parsed.sources[0], false);
  assert.equal(parsed.sources[0].dsn, "scott/••••@dbhost:1521/orcl");
  assert.equal(parsed.sources[0].connectionString, "Server=db;PWD=••••;User=sa");
  assert.deepEqual(parsed.sources[0].customSourceField, { keep: true });
  assert.equal(parsed.queries[0].futureField, 42);
  assert.deepEqual(parsed.dashboards[0].widgets[0].style, { accent: "blue" });
  assert.deepEqual(parsed.ui, { zoom: 1.25 });
  assert.deepEqual(parsed.customTopLevel, { hello: "world" });
  assert.equal(parsed.settings.customSetting, "kept");
  assert.equal(firstRaw.includes("super-secret"), false);
  assert.equal(firstRaw.includes("tiger"), false);
  assert.equal(firstRaw.includes("abc123"), false);
  assert.equal(first.size, Buffer.byteLength(firstRaw));
  assert.equal(fs.existsSync(path.join(studio(root), "exports")), true);
  assert.equal(fs.existsSync(path.join(studio(root), "uploads")), true);

  const loaded = loadState(root);
  assert.equal(loaded.state.customTopLevel.hello, "world");
  assert.equal(loaded.state.queries[0].futureField, 42);
  assert.equal(loaded.state.settings.customSetting, "kept");
  assert.equal(loaded.folder, fs.realpathSync.native(root));
  assert.equal(typeof loaded.savedAt, "string");

  // A second save copies the previous state to a single .bak before replacing.
  saveState(root, { ...state, queries: [{ id: "q2", name: "New", sql: "SELECT 2" }] });
  const backup = path.join(studio(root), `${STATE_FILE}.bak`);
  assert.equal(fs.readFileSync(backup, "utf8"), firstRaw);
  assert.equal(loadState(root).state.queries[0].id, "q2");
});

test("state normalization keeps unknown fields and handles legacy settingsUi", () => {
  const input = {
    sources: { bad: true }, queries: null, pivots: ["keep"], charts: "nope",
    dashboards: 7, analyses: {}, automations: [{ id: "a" }], unknown: { x: 1 },
    settingsUi: { old: true }, settings: "bad",
  };
  const state = normalizeState(input);
  assert.deepEqual(state.sources, []);
  assert.deepEqual(state.queries, []);
  assert.deepEqual(state.pivots, ["keep"]);
  assert.deepEqual(state.charts, []);
  assert.deepEqual(state.dashboards, []);
  assert.deepEqual(state.analyses, []);
  assert.deepEqual(state.automations, [{ id: "a" }]);
  assert.deepEqual(state.unknown, { x: 1 });
  assert.deepEqual(state.settings, {});
  assert.deepEqual(state.ui, { old: true });
  assert.equal(state.version, 1);
  assert.equal(input.sources.bad, true, "normalization must not mutate input");
  const imported = importLegacyState({ sources: [{ password: "x" }], mystery: 3 });
  assert.equal(imported.sources[0].password, undefined);
  assert.equal(imported.mystery, 3);
  assert.equal(sanitizeState({ token: "hidden", keep: 1 }).keep, 1);
  assert.equal(isDemoState({ ui: { demo: true } }), true);
  assert.equal(isDemoState({ ui: { demo: false } }), false);
});

test("loadState preserves a corrupt JSON file and falls back to defaults", (t) => {
  const root = workspace(t);
  fs.mkdirSync(studio(root), { recursive: true });
  fs.writeFileSync(path.join(studio(root), STATE_FILE), "{not valid json", "utf8");
  const loaded = loadState(root);
  assert.equal(loaded.ok, true);
  assert.match(loaded.warning, /could not be read/);
  assert.equal(loaded.state.sources.length, 0);
  assert.equal(fs.existsSync(path.join(studio(root), STATE_FILE)), false);
  const preserved = fs.readdirSync(studio(root)).filter((name) => name.startsWith(`${STATE_FILE}.corrupt-`));
  assert.equal(preserved.length, 1);
  assert.equal(fs.readFileSync(path.join(studio(root), preserved[0]), "utf8"), "{not valid json");
});

test("loadState coerces invalid array fields and keeps unknown keys", (t) => {
  const root = workspace(t);
  fs.mkdirSync(studio(root), { recursive: true });
  fs.writeFileSync(path.join(studio(root), STATE_FILE), JSON.stringify({
    sources: { bad: true }, queries: null, pivots: ["keep"], charts: "nope",
    dashboards: 7, analyses: {}, automations: [{ id: "a" }], unknown: { x: 1 },
  }));
  const state = loadState(root).state;
  assert.deepEqual(state.sources, []);
  assert.deepEqual(state.queries, []);
  assert.deepEqual(state.pivots, ["keep"]);
  assert.deepEqual(state.charts, []);
  assert.deepEqual(state.dashboards, []);
  assert.deepEqual(state.analyses, []);
  assert.deepEqual(state.automations, [{ id: "a" }]);
  assert.deepEqual(state.unknown, { x: 1 });
  assert.deepEqual(state.analysesTemplates, []);
});

test("demo payloads are frozen out of saveState", (t) => {
  const root = workspace(t);
  assert.throws(
    () => saveState(root, { ui: { demo: true }, queries: [{ id: "demo", sql: "SELECT 1" }] }),
    (error) => error instanceof StudioError && error.kind === "validation",
  );
  assert.equal(fs.existsSync(path.join(studio(root), STATE_FILE)), false);
  const explicit = saveState(root, { __demo: true, queries: [] }, { allowDemo: true });
  assert.equal(explicit.ok, true);
  assert.equal(loadState(root).state.__demo, true);
});

test("state store rejects a symlinked .kungfu-studio directory", (t) => {
  const root = workspace(t);
  const outside = workspace(t);
  const link = studio(root);
  try {
    fs.symlinkSync(outside, link, process.platform === "win32" ? "junction" : "dir");
  } catch (error) {
    if (error.code === "EPERM" || error.code === "EACCES" || error.code === "ENOSYS") {
      t.skip("symlink creation is not permitted on this machine");
      return;
    }
    throw error;
  }
  try {
    assert.throws(() => saveState(root, { sources: [] }),
      (error) => error instanceof StudioError && error.kind === "validation");
    assert.equal(fs.existsSync(path.join(outside, STATE_FILE)), false);
  } finally {
    try { fs.unlinkSync(link); } catch { /* t.after removes the workspace */ }
  }
});

test("scanDataFiles respects extension/dir exclusions, depth and returns workspace-relative paths", (t) => {
  const root = workspace(t);
  fs.writeFileSync(path.join(root, "sales.csv"), "a\n1\n");
  fs.writeFileSync(path.join(root, "notes.txt"), "hello\n");
  fs.writeFileSync(path.join(root, "data.db"), Buffer.alloc(0));
  fs.writeFileSync(path.join(root, "readme.md"), "# Readme");
  fs.writeFileSync(path.join(root, "package.json"), "{}");
  fs.writeFileSync(path.join(root, ".secret.json"), "{}");
  fs.mkdirSync(path.join(root, "sub"), { recursive: true });
  fs.writeFileSync(path.join(root, "sub", "events.jsonl"), "{}\n");
  fs.mkdirSync(path.join(root, "node_modules"), { recursive: true });
  fs.writeFileSync(path.join(root, "node_modules", "dep.csv"), "x\n1\n");
  fs.mkdirSync(path.join(root, ".hidden"), { recursive: true });
  fs.writeFileSync(path.join(root, ".hidden", "h.csv"), "x\n1\n");
  fs.mkdirSync(path.join(root, "deep", "a", "b", "c", "d"), { recursive: true });
  fs.writeFileSync(path.join(root, "deep", "a", "b", "c", "d", "too-deep.csv"), "x\n1\n");

  const result = scanDataFiles(root);
  assert.equal(result.ok, true);
  assert.equal(result.scope, "workspace");
  const byName = Object.fromEntries(result.files.map((file) => [file.relativePath, file]));
  assert.ok(byName["sales.csv"]);
  assert.ok(byName["notes.txt"]);
  assert.equal(byName["data.db"].kind, "sqlite");
  assert.equal(byName["sub/events.jsonl"].kind, "file");
  assert.equal(byName["readme.md"], undefined);
  assert.equal(byName["package.json"], undefined);
  assert.equal(byName[".secret.json"], undefined);
  assert.equal(byName["node_modules/dep.csv"], undefined);
  assert.equal(byName[".hidden/h.csv"], undefined);
  assert.equal(byName["deep/a/b/c/d/too-deep.csv"], undefined, "depth > 4 must be skipped");
  assert.equal(byName["sales.csv"].path, path.join(fs.realpathSync.native(root), "sales.csv"));
  assert.equal(byName["sales.csv"].ext, "csv");
  assert.equal(byName["sales.csv"].modified > 0, true);
  const shallow = scanDataFiles(root, { maxDepth: 0 });
  assert.deepEqual(shallow.files.map((file) => file.relativePath).sort(), ["data.db", "notes.txt", "sales.csv"]);
  const one = scanDataFiles(root, 1);
  assert.ok(one.files.some((file) => file.relativePath === "sub/events.jsonl"));
});

test("sanitizeFilename and upload/export confinement and collisions", (t) => {
  const root = workspace(t);
  assert.equal(sanitizeFilename("../../escape.csv"), "escape.csv");
  assert.equal(sanitizeFilename("..\\..\\escape.csv"), "escape.csv");
  assert.equal(sanitizeFilename("CON.csv"), "_CON.csv");
  assert.equal(sanitizeFilename("nul"), "_nul");
  assert.equal(sanitizeFilename("com1.txt"), "_com1.txt");
  assert.equal(sanitizeFilename("lpt9.csv"), "_lpt9.csv");
  assert.equal(sanitizeFilename("console.csv"), "console.csv");
  assert.equal(sanitizeFilename("report.csv"), "report.csv");
  assert.equal(sanitizeFilename("", "upload.csv"), "upload.csv");

  const content = "a,b\n1,2\n";
  const encoded = Buffer.from(content, "utf8").toString("base64");
  const up = saveUpload(root, "../../escape.csv", encoded);
  assert.equal(up.path, path.join(root, STUDIO_DIR, "uploads", "escape.csv"));
  assert.equal(fs.readFileSync(up.path, "utf8"), content);
  const up2 = saveUpload(root, "../../escape.csv", encoded);
  assert.equal(up2.name, "escape-2.csv");
  assert.equal(up2.path, path.join(root, STUDIO_DIR, "uploads", "escape-2.csv"));
  assert.throws(() => saveUpload(root, "bad.csv", "not base64"), StudioError);
  assert.throws(() => saveUpload(root, "bad.csv", "aGVs\nbG8="), StudioError);
  assert.throws(() => saveUpload(root, "empty.csv", ""), StudioError);
  assert.throws(() => saveUpload(root, "empty.csv", "===="), StudioError);

  const ex = saveExport(root, "../report.md", "# Report\n", { encoding: "utf8" });
  assert.equal(ex.path, path.join(root, STUDIO_DIR, "exports", "report.md"));
  assert.equal(fs.readFileSync(ex.path, "utf8"), "# Report\n");
  const ex2 = saveExport(root, "../report.md", "# Second\n");
  assert.equal(ex2.name, "report-2.md");
  assert.equal(fs.readFileSync(ex2.path, "utf8"), "# Second\n");
  const bin = saveExport(root, "raw.bin", Buffer.from([0, 1, 2, 255]));
  assert.deepEqual(fs.readFileSync(bin.path), Buffer.from([0, 1, 2, 255]));
  assert.throws(() => saveExport(root, "x.txt", null), StudioError);

  // resolveStudioPaths never yields a path outside the canonical workspace.
  const paths = resolveStudioPaths(root, { create: true });
  const rel = path.relative(paths.root, paths.uploadsDir);
  assert.equal(rel.startsWith(".."), false);
  assert.equal(path.isAbsolute(rel), false);
  assert.match(paths.studioDir, /\.kungfu-studio$/);
});
