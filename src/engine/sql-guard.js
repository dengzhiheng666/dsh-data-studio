/**
 * Conservative read-only SQL validator, ported from studio_data.py.
 *
 * It tokenises strings/comments/identifiers before looking for statements and
 * keywords. It is intentionally a lexical guard, not a full SQL parser. The
 * execution layer must ALSO use a read-only database connection and a least
 * privileged account.
 */

import { StudioError } from "./errors.js";

export const SQL_ALLOWED_FIRST = Object.freeze(new Set([
  "SELECT", "WITH", "SHOW", "DESCRIBE", "DESC", "EXPLAIN", "PRAGMA", "VALUES", "TABLE",
]));

export const SQL_FORBIDDEN_WORDS = Object.freeze([
  "INSERT", "UPDATE", "DELETE", "MERGE", "UPSERT", "DROP", "ALTER", "CREATE",
  "TRUNCATE", "GRANT", "REVOKE", "EXEC", "EXECUTE", "CALL", "ATTACH", "DETACH",
  "VACUUM", "REINDEX", "INTO", "COPY", "LOAD", "UNLOAD",
]);

const SQL_FORBIDDEN = new RegExp(`\\b(${SQL_FORBIDDEN_WORDS.join("|")})\\b`, "i");

export const SQL_PRAGMA_WRITES = Object.freeze(new Set([
  "journal_mode", "user_version", "schema_version", "application_id", "auto_vacuum",
  "wal_checkpoint", "optimize", "incremental_vacuum", "writable_schema", "foreign_keys",
  "locking_mode", "page_size",
]));

const SQL_DOLLAR_TAG = /^\$[A-Za-z_][A-Za-z0-9_]*\$|^\$\$/;
const SQL_PRAGMA_RE = /^PRAGMA\s+(?:[A-Za-z_][A-Za-z0-9_]*\s*\.\s*)?([A-Za-z_][A-Za-z0-9_]*)/i;
const SQL_LOCKING_RE = /\bFOR\s+(?:NO\s+KEY\s+)?UPDATE\b/i;
const SQL_REPLACE_INTO_RE = /\bREPLACE\s+INTO\b/i;
const SQL_DUCKDB_BLOCKED_FUNCTION = new RegExp(
  "\\b(query|query_table|glob|getenv|read_[a-z0-9_]+|parquet_[a-z0-9_]+|csv_[a-z0-9_]+|json_[a-z0-9_]+|sqlite_[a-z0-9_]+|postgres_scan|mysql_scan|iceberg_[a-z0-9_]+|delta_scan|st_read[a-z0-9_]*)\\s*\\(",
  "i",
);

function validationError(message) {
  return new StudioError(message, { kind: "validation" });
}

/**
 * Walk raw SQL and return `{code, error}`.
 *
 * `code` has every string literal, quoted identifier, comment and
 * dollar-quoted body replaced with one space. `error` is a user-facing
 * validation message for unterminated quoting/comments or MySQL executable
 * comments.
 */
export function scanSql(sql, options = {}) {
  const dialectKey = String(options && typeof options === "object" ? options.dialect : options || "sqlite")
    .trim().toLowerCase();
  const isMysql = dialectKey.includes("mysql") || dialectKey.includes("maria");
  const keepQuotedIdentifiers = Boolean(options && typeof options === "object" && options.keepQuotedIdentifiers === true);
  const text = String(sql ?? "");
  const out = [];
  let index = 0;
  const length = text.length;

  const unterminated = (kind) => ({
    code: out.join("") + " ",
    error: `This SQL has an unterminated ${kind}. Check the quoting and try again.`,
  });

  while (index < length) {
    const char = text[index];

    if (char === "'") {
      // Single-quoted strings honour doubled quotes everywhere, and backslash
      // escapes only in MySQL/MariaDB (keeps scanner and server boundaries aligned).
      let cursor = index + 1;
      let closed = false;
      while (cursor < length) {
        const current = text[cursor];
        if (current === "\\" && isMysql && cursor + 1 < length) {
          cursor += 2;
          continue;
        }
        if (current === "'") {
          if (cursor + 1 < length && text[cursor + 1] === "'") {
            cursor += 2;
            continue;
          }
          cursor += 1;
          closed = true;
          break;
        }
        cursor += 1;
      }
      if (!closed) return unterminated("string literal");
      out.push(" ");
      index = cursor;
      continue;
    }

    if (char === '"' || char === "`") {
      const quote = char;
      let cursor = index + 1;
      let closed = false;
      while (cursor < length) {
        if (text[cursor] === quote) {
          if (cursor + 1 < length && text[cursor + 1] === quote) {
            cursor += 2;
            continue;
          }
          cursor += 1;
          closed = true;
          break;
        }
        cursor += 1;
      }
      if (!closed) return unterminated("quoted identifier");
      out.push(keepQuotedIdentifiers ? text.slice(index, cursor) : " ");
      index = cursor;
      continue;
    }

    if (char === "[") {
      const cursor = text.indexOf("]", index + 1);
      if (cursor < 0) return unterminated("bracketed identifier");
      out.push(keepQuotedIdentifiers ? text.slice(index, cursor + 1) : " ");
      index = cursor + 1;
      continue;
    }

    if (char === "-" && text.startsWith("--", index)) {
      let cursor = index + 2;
      while (cursor < length && text[cursor] !== "\r" && text[cursor] !== "\n") cursor += 1;
      out.push(" ");
      index = cursor;
      continue;
    }

    if (char === "#" && isMysql) {
      let cursor = index + 1;
      while (cursor < length && text[cursor] !== "\r" && text[cursor] !== "\n") cursor += 1;
      out.push(" ");
      index = cursor;
      continue;
    }

    if (char === "/" && text.startsWith("/*", index)) {
      if (isMysql && text.startsWith("/*!", index)) {
        return {
          code: out.join("") + " ",
          error: "MySQL executable comments (/*! ... */) are not allowed in Data Studio. Remove the comment and run a plain read-only query.",
        };
      }
      const end = text.indexOf("*/", index + 2);
      if (end < 0) return unterminated("block comment");
      out.push(" ");
      index = end + 2;
      continue;
    }

    if (char === "$") {
      const tagMatch = SQL_DOLLAR_TAG.exec(text.slice(index));
      if (tagMatch) {
        const tag = tagMatch[0];
        const end = text.indexOf(tag, index + tag.length);
        if (end < 0) return unterminated("dollar-quoted string");
        out.push(" ");
        index = end + tag.length;
        continue;
      }
    }

    out.push(char);
    index += 1;
  }

  return { code: out.join(""), error: null };
}

/** Backwards-compatible helper: return SQL with literals/comments blanked. */
export function stripSqlRedundant(sql, options = {}) {
  return scanSql(sql, options).code;
}

function normalizeOptions(options) {
  if (typeof options === "string") return { dialect: options };
  if (!options || typeof options !== "object") return { dialect: "sqlite" };
  return { dialect: options.dialect ?? "sqlite" };
}

/**
 * DuckDB exposes file/network/arbitrary-SQL helpers as ordinary SELECT table
 * functions. The instance is created with external access disabled, and this
 * lexical layer rejects the helpers by name so a write-mode statement cannot
 * smuggle DDL or file access through query(...) or read_*(...).
 */
function assertDuckDbFunctionSurface(sql, dialectKey) {
  if (dialectKey !== "duckdb") return;
  const scanned = scanSql(sql, { dialect: dialectKey, keepQuotedIdentifiers: true });
  if (scanned.error) return;
  const code = scanned.code.replace(/["`]/g, "");
  const match = SQL_DUCKDB_BLOCKED_FUNCTION.exec(code);
  if (match) {
    throw validationError(
      `The DuckDB function ${match[1]} is disabled in Data Studio because it can access files, the network or arbitrary SQL.`,
    );
  }
}

/**
 * Validate that SQL is exactly one conservative read-only statement.
 * Returns the original trimmed statement (not the blanked scan text).
 *
 * @param {string} sql
 * @param {{dialect?: string}|string} [options]
 * @returns {string}
 */
export function validateReadSql(sql, options = {}) {
  const { dialect } = normalizeOptions(options);
  const stmt = String(sql ?? "").trim();
  if (!stmt) throw validationError("Enter a SQL query first.");
  const dialectKey = String(dialect || "sqlite").trim().toLowerCase();
  const { code, error: scanError } = scanSql(stmt, { dialect: dialectKey });
  if (scanError) throw validationError(scanError);
  assertDuckDbFunctionSurface(stmt, dialectKey);

  // A statement separator with anything after it means a second statement.
  for (let position = 0; position < code.length; position += 1) {
    if (code[position] === ";" && code.slice(position + 1).trim()) {
      throw validationError("Run one statement at a time. Write operations are disabled in Data Studio.");
    }
  }

  let cleaned = code.trim();
  while (cleaned.endsWith(";")) cleaned = cleaned.slice(0, -1).trimEnd();
  if (!cleaned) throw validationError("Enter a SQL query first.");

  const match = /^([A-Za-z]+)/.exec(cleaned);
  const firstKeyword = match ? match[1].toUpperCase() : "";
  if (!SQL_ALLOWED_FIRST.has(firstKeyword)) {
    throw validationError(
      "Data Studio runs read-only queries only (SELECT / WITH / SHOW / DESCRIBE / EXPLAIN).",
    );
  }

  if (firstKeyword === "PRAGMA") {
    if (dialectKey !== "sqlite") {
      throw validationError("PRAGMA is only available for SQLite sources.");
    }
    if (cleaned.includes("=")) {
      throw validationError(
        "PRAGMA statements that assign with '=' change the database and are disabled in Data Studio.",
      );
    }
    const pragmaMatch = SQL_PRAGMA_RE.exec(cleaned);
    const pragmaName = pragmaMatch ? pragmaMatch[1].toLowerCase() : "";
    if (SQL_PRAGMA_WRITES.has(pragmaName)) {
      throw validationError(
        `This PRAGMA (${pragmaName}) changes the database and is disabled in Data Studio.`,
      );
    }
  }

  const locking = SQL_LOCKING_RE.exec(cleaned);
  let probe = cleaned;
  if (locking) {
    // Do not report "UPDATE" for a locking read; it is not a write statement.
    probe = cleaned.slice(0, locking.index) + " ".repeat(locking[0].length)
      + cleaned.slice(locking.index + locking[0].length);
  }
  if (SQL_REPLACE_INTO_RE.test(probe)) {
    throw validationError("The query contains a write operation (REPLACE INTO). Data Studio is read-only.");
  }
  const forbidden = SQL_FORBIDDEN.exec(probe);
  if (forbidden) {
    throw validationError(
      `The query contains a write operation (${forbidden[1].toUpperCase()}). Data Studio is read-only.`,
    );
  }
  if (locking) throw validationError("locking reads are disabled in Data Studio");
  return stmt;
}

export const SQL_WRITE_FIRST = Object.freeze(new Set(["INSERT", "UPDATE", "DELETE", "REPLACE"]));

export const SQL_WRITABLE_FORBIDDEN_WORDS = Object.freeze([
  "DROP", "ALTER", "CREATE", "TRUNCATE", "GRANT", "REVOKE", "EXEC", "EXECUTE",
  "CALL", "ATTACH", "DETACH", "VACUUM", "REINDEX", "COPY", "LOAD", "UNLOAD",
  "MERGE", "UPSERT",
]);

const SQL_WRITABLE_FORBIDDEN = new RegExp(`\\b(${SQL_WRITABLE_FORBIDDEN_WORDS.join("|")})\\b`, "i");

function firstSqlKeyword(sql, dialectKey) {
  const { code, error } = scanSql(String(sql ?? ""), { dialect: dialectKey });
  if (error) return "";
  let cleaned = code.trim();
  while (cleaned.endsWith(";")) cleaned = cleaned.slice(0, -1).trimEnd();
  const match = /^([A-Za-z]+)/.exec(cleaned);
  return match ? match[1].toUpperCase() : "";
}

/** True when the statement's leading keyword is one of the guarded data writes. */
export function isDataWriteSql(sql, options = {}) {
  const { dialect } = normalizeOptions(options);
  return SQL_WRITE_FIRST.has(firstSqlKeyword(sql, String(dialect || "sqlite").trim().toLowerCase()));
}

/**
 * Validator for a source explicitly configured as writable.
 *
 * It keeps the read-only lexical guard for SELECT-style statements and allows
 * one INSERT / UPDATE / DELETE / REPLACE statement. DDL, ATTACH, PRAGMA
 * writes, stored-procedure calls and admin statements stay blocked; SQLite
 * additionally enforces the same boundary with an authorizer.
 */
export function validateWritableSql(sql, options = {}) {
  const { dialect } = normalizeOptions(options);
  const stmt = String(sql ?? "").trim();
  if (!stmt) throw validationError("Enter a SQL query first.");
  const dialectKey = String(dialect || "sqlite").trim().toLowerCase();
  const { code, error: scanError } = scanSql(stmt, { dialect: dialectKey });
  if (scanError) throw validationError(scanError);
  assertDuckDbFunctionSurface(stmt, dialectKey);

  for (let position = 0; position < code.length; position += 1) {
    if (code[position] === ";" && code.slice(position + 1).trim()) {
      throw validationError("Run one statement at a time.");
    }
  }
  let cleaned = code.trim();
  while (cleaned.endsWith(";")) cleaned = cleaned.slice(0, -1).trimEnd();
  if (!cleaned) throw validationError("Enter a SQL query first.");

  const match = /^([A-Za-z]+)/.exec(cleaned);
  const firstKeyword = match ? match[1].toUpperCase() : "";
  if (SQL_ALLOWED_FIRST.has(firstKeyword)) return validateReadSql(stmt, { dialect: dialectKey });
  if (!SQL_WRITE_FIRST.has(firstKeyword)) {
    throw validationError(
      "Writable mode allows SELECT-style reads or one INSERT / UPDATE / DELETE / REPLACE statement.",
    );
  }
  if (firstKeyword === "UPDATE" || firstKeyword === "DELETE") {
    if (/\bINTO\b/i.test(cleaned)) throw validationError("SELECT INTO and other schema-creating forms are disabled in writable mode.");
  }
  const forbidden = SQL_WRITABLE_FORBIDDEN.exec(cleaned);
  if (forbidden) {
    throw validationError(
      `The statement contains ${forbidden[1].toUpperCase()}, which is not allowed in writable mode. Only data modifications are allowed.`,
    );
  }
  return stmt;
}

/** Dispatch based on the Host-controlled write intent (never the SQL alone). */
export function validateSourceSql(sql, options = {}) {
  return options && options.allowWrite === true
    ? validateWritableSql(sql, options)
    : validateReadSql(sql, options);
}

export { SQL_FORBIDDEN as SQL_FORBIDDEN_RE, SQL_WRITABLE_FORBIDDEN as SQL_WRITABLE_FORBIDDEN_RE };

export default { validateReadSql, validateWritableSql, validateSourceSql, isDataWriteSql, scanSql, stripSqlRedundant };
