/**
 * Workspace-backed state and file persistence.
 *
 * Every path produced by this module is resolved beneath the given
 * workspaceRoot and its `.kungfu-studio` directory. Symlinked studio
 * directories/files are rejected so a crafted workspace cannot redirect a
 * write outside that boundary.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { StudioError } from "./errors.js";
import { sanitizeState, normalizeState, assertStateWritable } from "./state-shape.js";
import { stripSecrets } from "./secrets.js";

export const STUDIO_DIR = ".kungfu-studio";
export const STATE_FILE = "studio.json";
export const EXPORT_DIR = "exports";
export const UPLOAD_DIR = "uploads";
export const DEMO_DIR = "demo";

export const MAX_STATE_BYTES = 8 * 1024 * 1024;
export const MAX_EXPORT_BYTES = 32 * 1024 * 1024;
export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
export const MAX_SCAN_FILES = 400;
export const MAX_SCAN_DEPTH = 4;

export const DATA_FILE_EXTS = Object.freeze({
  ".csv": "csv", ".tsv": "tsv", ".tab": "tsv", ".txt": "txt",
  ".json": "json", ".jsonl": "jsonl", ".ndjson": "jsonl",
  ".xlsx": "xlsx", ".xlsm": "xlsx", ".parquet": "parquet",
});

export const DB_FILE_EXTS = Object.freeze({
  ".db": "sqlite", ".sqlite": "sqlite", ".sqlite3": "sqlite", ".db3": "sqlite",
});

export const DUCKDB_FILE_EXTS = Object.freeze({
  ".duckdb": "duckdb", ".ddb": "duckdb",
});

const SKIP_DIRS = new Set([
  ".git", "node_modules", "__pycache__", ".venv", "venv", ".kungfu-studio",
  ".checkpoints", ".checkpoints-trash", ".sessions", "dist",
]);

const SKIP_FILES = new Set([
  "readme.md", "readme.txt", "license", "license.txt", "notice", "changelog.md",
  "requirements.txt", "pyproject.toml", "package.json", "package-lock.json",
  "tsconfig.json", "jsconfig.json", "composer.json", "cargo.toml", "go.mod",
  ".gitignore", ".gitattributes", "privacy.md", "code_signing.md",
]);

const WINDOWS_RESERVED_NAMES = new Set([
  "con", "prn", "aux", "nul",
  ...Array.from({ length: 9 }, (_, i) => `com${i + 1}`),
  ...Array.from({ length: 9 }, (_, i) => `lpt${i + 1}`),
]);

function lstatOrNull(target) {
  try {
    return fs.lstatSync(target);
  } catch (error) {
    if (error && (error.code === "ENOENT" || error.code === "ENOTDIR")) return null;
    throw error;
  }
}

function realPathOrResolve(target) {
  try {
    return fs.realpathSync.native(target);
  } catch {
    return path.resolve(target);
  }
}

/** Resolve and validate the workspace root (must be an existing directory). */
export function resolveWorkspaceRoot(workspaceRoot) {
  const raw = String(workspaceRoot ?? "").trim();
  if (!raw) {
    throw new StudioError("A workspace folder is required.", { kind: "validation" });
  }
  let root;
  try {
    root = fs.realpathSync.native(path.resolve(raw));
  } catch {
    throw new StudioError(`Working folder not found: ${path.resolve(raw)}`, { kind: "not_found" });
  }
  let stat;
  try {
    stat = fs.statSync(root);
  } catch {
    throw new StudioError(`Working folder not found: ${root}`, { kind: "not_found" });
  }
  if (!stat.isDirectory()) {
    throw new StudioError(`Working folder is not a directory: ${root}`, { kind: "not_found" });
  }
  return root;
}

/** True when child is equal to or below parent (lexical containment). */
export function isContainedPath(parent, child) {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

/**
 * Assert that a target is inside base and contains no symlink between base
 * (exclusive) and target (inclusive). Base itself should already be canonical.
 */
export function assertContainedNoSymlinks(base, target) {
  const baseResolved = path.resolve(base);
  const targetResolved = path.resolve(target);
  if (!isContainedPath(baseResolved, targetResolved)) {
    throw new StudioError("Refusing to access a path outside the Data Studio workspace.", {
      kind: "validation",
    });
  }
  const rel = path.relative(baseResolved, targetResolved);
  let cursor = baseResolved;
  for (const part of rel ? rel.split(path.sep) : []) {
    cursor = path.join(cursor, part);
    const stat = lstatOrNull(cursor);
    if (!stat) break;
    if (stat.isSymbolicLink()) {
      throw new StudioError("Refusing to follow a symlink inside the Data Studio workspace.", {
        kind: "validation",
      });
    }
  }
  return targetResolved;
}

/** Join a relative path under a base while enforcing lexical containment. */
export function safeJoinWithin(base, ...parts) {
  const target = path.resolve(base, ...parts.map((part) => String(part)));
  if (!isContainedPath(base, target)) {
    throw new StudioError("Refusing to access a path outside the Data Studio workspace.", {
      kind: "validation",
    });
  }
  return target;
}

function ensureRealDirectory(base, name) {
  const target = safeJoinWithin(base, name);
  const existing = lstatOrNull(target);
  if (existing) {
    if (existing.isSymbolicLink()) {
      throw new StudioError("Refusing to use a symlinked Data Studio directory.", {
        kind: "validation",
      });
    }
    if (!existing.isDirectory()) {
      throw new StudioError(`Data Studio path is not a directory: ${target}`, {
        kind: "validation",
      });
    }
    return target;
  }
  fs.mkdirSync(target, { mode: 0o700 });
  return target;
}

/**
 * Resolve the workspace folder containing `.kungfu-studio`; optionally create
 * the studio directory and its exports/uploads subdirectories.
 */
export function resolveStudioPaths(workspaceRoot, options = {}) {
  const { create = false } = options || {};
  const root = resolveWorkspaceRoot(workspaceRoot);
  let studioDir = path.join(root, STUDIO_DIR);
  let existing = lstatOrNull(studioDir);
  if (existing) {
    if (existing.isSymbolicLink() || !existing.isDirectory()) {
      throw new StudioError("Refusing to use a symlinked or non-directory .kungfu-studio path.", {
        kind: "validation",
      });
    }
  } else if (create) {
    fs.mkdirSync(studioDir, { mode: 0o700 });
    studioDir = assertContainedNoSymlinks(root, studioDir);
  }
  if (create) {
    ensureRealDirectory(studioDir, EXPORT_DIR);
    ensureRealDirectory(studioDir, UPLOAD_DIR);
  }
  const exportsDir = path.join(studioDir, EXPORT_DIR);
  const uploadsDir = path.join(studioDir, UPLOAD_DIR);
  const demoDir = path.join(studioDir, DEMO_DIR);
  return {
    root,
    studioDir,
    statePath: path.join(studioDir, STATE_FILE),
    backupPath: path.join(studioDir, `${STATE_FILE}.bak`),
    exportsDir,
    uploadsDir,
    demoDir,
  };
}

function isoLocal(date = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
    + `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function preserveCorruptState(statePath, studioDir) {
  const stamp = isoLocal().replace(/[-:T]/g, "").replace(/^(\d{8})(\d{6})$/, "$1-$2");
  let target = path.join(studioDir, `${STATE_FILE}.corrupt-${stamp}`);
  let counter = 2;
  while (lstatOrNull(target)) {
    target = path.join(studioDir, `${STATE_FILE}.corrupt-${stamp}-${counter}`);
    counter += 1;
  }
  try {
    assertContainedNoSymlinks(studioDir, target);
    fs.renameSync(statePath, target);
    return target;
  } catch {
    return "";
  }
}

/**
 * Load the saved workspace state. Returns the KFW-compatible wrapper:
 * `{ok, state, scope:'workspace', folder, savedAt, warning}`.
 * Old credentials found on disk are stripped from the returned state.
 */
export function loadState(workspaceRoot) {
  const paths = resolveStudioPaths(workspaceRoot, { create: false });
  const exists = lstatOrNull(paths.studioDir);
  let warning = "";
  let state = sanitizeState({}, { legacy: true });
  let savedAt = null;

  if (exists) {
    const stateStat = lstatOrNull(paths.statePath);
    if (stateStat) {
      if (stateStat.isSymbolicLink() || !stateStat.isFile()) {
        throw new StudioError("Refusing to read a symlinked or non-file studio.json.", {
          kind: "validation",
        });
      }
      assertContainedNoSymlinks(paths.root, paths.statePath);
      try {
        const raw = fs.readFileSync(paths.statePath, "utf8");
        const loaded = JSON.parse(raw);
        if (loaded && typeof loaded === "object" && !Array.isArray(loaded)) {
          state = sanitizeState(loaded, { legacy: true });
        } else {
          warning = "Saved studio data had an unexpected shape; defaults were used.";
        }
        savedAt = isoLocal(stateStat.mtime);
      } catch (error) {
        warning = `Saved studio data could not be read: ${error.message}`;
        const preserved = preserveCorruptState(paths.statePath, paths.studioDir);
        if (preserved) warning += ` The unreadable file was preserved as ${path.basename(preserved)}.`;
      }
    }
  }

  return {
    ok: true,
    state,
    scope: "workspace",
    folder: paths.root,
    savedAt,
    warning,
  };
}

function atomicWriteFile(target, data) {
  const dir = path.dirname(target);
  const name = `.studio-${process.pid}-${crypto.randomBytes(8).toString("hex")}.tmp`;
  const temp = path.join(dir, name);
  if (!isContainedPath(dir, temp) || path.dirname(temp) !== dir) {
    throw new StudioError("Refusing to write a temporary file outside the Data Studio workspace.", {
      kind: "validation",
    });
  }
  let fd;
  try {
    fd = fs.openSync(temp, "wx", 0o600);
    fs.writeFileSync(fd, data);
    try { fs.fsyncSync(fd); } catch { /* best effort on filesystems without fsync */ }
    fs.closeSync(fd);
    fd = undefined;
    fs.renameSync(temp, target);
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch { /* ignore */ }
    }
    try { fs.unlinkSync(temp); } catch { /* already renamed/absent */ }
  }
}

/**
 * Atomically save state. Unknown fields are preserved, secrets removed,
 * previous state copied to studio.json.bak. Demo state is rejected unless
 * caller explicitly sets allowDemo (tests/offline tooling only).
 */
export function saveState(workspaceRoot, rawState, options = {}) {
  if (!rawState || typeof rawState !== "object" || Array.isArray(rawState)) {
    throw new StudioError("Invalid studio state payload.", { kind: "validation" });
  }
  assertStateWritable(rawState, options);
  const paths = resolveStudioPaths(workspaceRoot, { create: true });
  const normalized = normalizeState(rawState, { legacy: true });
  const cleaned = stripSecrets(normalized);
  const payload = {
    ...cleaned,
    version: 1,
    savedAt: isoLocal(new Date()),
  };
  const data = JSON.stringify(payload, null, 2);
  const encoded = Buffer.from(data, "utf8");
  if (encoded.length > MAX_STATE_BYTES) {
    throw new StudioError(
      "Studio data is too large to save (limit 8 MB). Remove unused saved assets.",
      { kind: "validation" },
    );
  }

  const stateStat = lstatOrNull(paths.statePath);
  if (stateStat) {
    if (stateStat.isSymbolicLink() || !stateStat.isFile()) {
      throw new StudioError("Refusing to write through a symlinked or non-file studio.json.", {
        kind: "validation",
      });
    }
    assertContainedNoSymlinks(paths.root, paths.statePath);
    try {
      const backupStat = lstatOrNull(paths.backupPath);
      if (backupStat) {
        if (backupStat.isSymbolicLink() || !backupStat.isFile()) {
          throw new StudioError("Refusing to write a backup through a symlinked or non-file path.", {
            kind: "validation",
          });
        }
        assertContainedNoSymlinks(paths.root, paths.backupPath);
      }
      fs.copyFileSync(paths.statePath, paths.backupPath);
    } catch (error) {
      if (error instanceof StudioError) throw error;
      // KFW treats backup failure as non-fatal.
    }
  }
  const target = assertContainedNoSymlinks(paths.root, paths.statePath);
  atomicWriteFile(target, encoded);
  return {
    ok: true,
    path: target,
    scope: "workspace",
    savedAt: payload.savedAt,
    size: encoded.length,
  };
}

/** Read raw state without normalizing, for migration/debug tools. */
export function readRawState(workspaceRoot) {
  const paths = resolveStudioPaths(workspaceRoot, { create: false });
  const stat = lstatOrNull(paths.statePath);
  if (!stat) return null;
  if (stat.isSymbolicLink() || !stat.isFile()) {
    throw new StudioError("Refusing to read a symlinked or non-file studio.json.", {
      kind: "validation",
    });
  }
  return JSON.parse(fs.readFileSync(paths.statePath, "utf8"));
}

/** Sanitize a user-supplied filename to a single safe basename. */
export function sanitizeFilename(name, fallback = "export") {
  let base = String(name ?? "").split(/[\\/]/).pop() || "";
  // Python's \w with Unicode: letters, combining marks, digits and underscore.
  base = base.replace(/[^\p{L}\p{M}\p{N}_.\- ()\[\]]+/gu, "_");
  base = base.replace(/^[ .]+|[ .]+$/g, "");
  const stem = base.split(".")[0].trim().toLowerCase();
  if (base && WINDOWS_RESERVED_NAMES.has(stem)) base = `_${base}`;
  const chars = Array.from(base);
  return chars.length ? chars.slice(0, 180).join("") : fallback;
}

function existsNoFollow(target) {
  return lstatOrNull(target) !== null;
}

/**
 * Write a uniquely named file with exclusive create. Returns final path and
 * basename. The callback receives an open fd and must write the content.
 */
function writeUniqueInDirectory(directory, filename, fallback, writeFn) {
  const safeName = sanitizeFilename(filename, fallback);
  const parsed = path.parse(safeName);
  let counter = 2;
  for (;;) {
    // Preserve the original collision naming: name.try, then name-2.try, ...
    // `counter` starts at 2, so the first existing file shifts to -2.
    const actualName = (() => {
      if (!existsNoFollow(path.join(directory, safeName))) return safeName;
      let n = counter;
      for (;;) {
        const next = `${parsed.name}-${n}${parsed.ext}`;
        if (!existsNoFollow(path.join(directory, next))) return next;
        n += 1;
      }
    })();
    const target = assertContainedNoSymlinks(directory, path.join(directory, actualName));
    let fd;
    try {
      fd = fs.openSync(target, "wx", 0o600);
      writeFn(fd);
      fs.closeSync(fd);
      fd = undefined;
      return { path: target, name: path.basename(target), size: fs.statSync(target).size };
    } catch (error) {
      if (fd !== undefined) {
        try { fs.closeSync(fd); } catch { /* ignore */ }
      }
      if (error && error.code === "EEXIST") {
        counter += 1;
        continue;
      }
      throw error;
    }
  }
}

/**
 * Persist text/binary export under `.kungfu-studio/exports`.
 * Returns `{ok,path,name,size,scope}`.
 */
export function saveExport(workspaceRoot, filename, content, options = {}) {
  if (content === null || content === undefined) {
    throw new StudioError("Nothing to export.", { kind: "validation" });
  }
  const { encoding = "utf8" } = options || {};
  let data;
  if (typeof content === "string") data = Buffer.from(content, encoding);
  else if (Buffer.isBuffer(content)) data = content;
  else if (ArrayBuffer.isView(content)) data = Buffer.from(content.buffer, content.byteOffset, content.byteLength);
  else if (content instanceof ArrayBuffer) data = Buffer.from(content);
  else data = Buffer.from(String(content), encoding);
  if (data.length > MAX_EXPORT_BYTES) {
    throw new StudioError("The export is too large (limit 32 MB).", { kind: "validation" });
  }
  const paths = resolveStudioPaths(workspaceRoot, { create: true });
  const saved = writeUniqueInDirectory(paths.exportsDir, filename || "export.txt", "export.txt", (fd) => {
    fs.writeFileSync(fd, data);
  });
  return { ok: true, path: saved.path, name: saved.name, size: saved.size, scope: "workspace" };
}

const BASE64_RE = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

/**
 * Persist a base64-decoded upload under `.kungfu-studio/uploads`.
 * Strict base64 (no whitespace), non-empty, <=25 MiB decoded.
 */
export function saveUpload(workspaceRoot, filename, dataBase64) {
  const text = typeof dataBase64 === "string" ? dataBase64 : String(dataBase64 ?? "");
  if (!text || text.length % 4 !== 0 || !BASE64_RE.test(text)) {
    throw new StudioError("The uploaded file is not valid base64 data.", { kind: "validation" });
  }
  let raw;
  try {
    raw = Buffer.from(text, "base64");
  } catch {
    throw new StudioError("The uploaded file is not valid base64 data.", { kind: "validation" });
  }
  if (raw.length === 0) {
    throw new StudioError("The uploaded file is empty.", { kind: "validation" });
  }
  if (raw.length > MAX_UPLOAD_BYTES) {
    throw new StudioError("Files larger than 25 MB must be opened from a local path.", {
      kind: "validation",
    });
  }
  const paths = resolveStudioPaths(workspaceRoot, { create: true });
  const saved = writeUniqueInDirectory(paths.uploadsDir, filename || "upload.csv", "upload.csv", (fd) => {
    fs.writeFileSync(fd, raw);
  });
  return { ok: true, path: saved.path, name: saved.name, size: saved.size, scope: "workspace" };
}

function normalizeScanOptions(optionsOrDepth) {
  if (typeof optionsOrDepth === "number") return { maxDepth: optionsOrDepth };
  if (optionsOrDepth && typeof optionsOrDepth === "object") {
    return { maxDepth: optionsOrDepth.maxDepth ?? optionsOrDepth.max_depth ?? MAX_SCAN_DEPTH };
  }
  return { maxDepth: MAX_SCAN_DEPTH };
}

/**
 * Discover data files under the workspace (skipping dotfiles, dependencies and
 * documentation/project metadata) up to a depth/file-count cap.
 */
export function scanDataFiles(workspaceRoot, optionsOrDepth = {}) {
  const root = resolveWorkspaceRoot(workspaceRoot);
  const { maxDepth } = normalizeScanOptions(optionsOrDepth);
  const depthLimit = Number.isFinite(Number(maxDepth)) ? Math.max(0, Number(maxDepth)) : MAX_SCAN_DEPTH;
  const items = [];

  const walk = (directory, depth) => {
    if (items.length >= MAX_SCAN_FILES) return;
    let entries;
    try {
      entries = fs.readdirSync(directory, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (items.length >= MAX_SCAN_FILES) break;
      const name = entry.name;
      if (name.startsWith(".")) continue;
      const full = path.join(directory, name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (depth >= depthLimit) continue;
        if (SKIP_DIRS.has(name)) continue;
        walk(full, depth + 1);
        continue;
      }
      if (!entry.isFile()) continue;
      const lowerName = name.toLowerCase();
      if (SKIP_FILES.has(lowerName)) continue;
      const ext = path.extname(name).toLowerCase();
      const isDb = Object.prototype.hasOwnProperty.call(DB_FILE_EXTS, ext);
      const isDuckDb = Object.prototype.hasOwnProperty.call(DUCKDB_FILE_EXTS, ext);
      const isData = Object.prototype.hasOwnProperty.call(DATA_FILE_EXTS, ext);
      if (!isDb && !isDuckDb && !isData) continue;
      let stat;
      try { stat = fs.lstatSync(full); } catch { continue; }
      if (!stat.isFile() || stat.isSymbolicLink()) continue;
      items.push({
        name,
        relativePath: path.relative(root, full).split(path.sep).join("/"),
        path: full,
        ext: ext.slice(1),
        kind: isDb ? "sqlite" : isDuckDb ? "duckdb" : "file",
        size: stat.size,
        modified: stat.mtimeMs / 1000,
      });
      if (items.length >= MAX_SCAN_FILES) break;
    }
  };
  walk(root, 0);
  items.sort((a, b) => (b.modified - a.modified) || a.relativePath.toLowerCase().localeCompare(b.relativePath.toLowerCase()));
  return { ok: true, files: items, scope: "workspace", truncated: items.length >= MAX_SCAN_FILES };
}

export default {
  loadState,
  saveState,
  scanDataFiles,
  saveUpload,
  saveExport,
  sanitizeFilename,
  resolveStudioPaths,
};
