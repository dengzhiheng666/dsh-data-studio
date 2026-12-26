import test from "node:test";
import assert from "node:assert/strict";
import { StudioError } from "../src/engine/errors.js";
import {
  scanSql, validateReadSql, validateWritableSql, validateSourceSql, isDataWriteSql,
} from "../src/engine/sql-guard.js";
import {
  stripSecrets, maskDsn, dsnSecrets, redact,
} from "../src/engine/secrets.js";

test("validateReadSql allows the KFW scanner-safe reads and returns original SQL", () => {
  const allowed = [
    "SELECT 'drop table x' AS note",
    "WITH x AS (SELECT 1 AS n) SELECT * FROM x;",
    "SELECT 1 -- comment with DELETE",
    "SHOW TABLES",
    "EXPLAIN SELECT 1",
    "PRAGMA table_info('items')",
    "PRAGMA main.table_info('items')",
    "SELECT REPLACE(name,'a','b') FROM t",
    "SELECT 'a;b' AS semi, '--not a comment' AS dash",
    "SELECT 'a''b' FROM t; /* trailing ; note */",
    "SELECT $$; DELETE FROM t; $$ AS payload",
    "SELECT $tag$; DROP TABLE t; $tag$ AS payload",
    "SELECT 1 /* comment ; DELETE */ ;",
  ];
  for (const sql of allowed) {
    assert.equal(validateReadSql(sql), sql.trim(), sql);
  }
  const original = "SELECT '--' AS x, REPLACE('a','a','b') AS y\n-- trailing comment\nFROM t;";
  assert.equal(validateReadSql(original), original.trim());
  assert.equal(validateReadSql("SELECT 1 # comment\nFROM t", { dialect: "mysql" }), "SELECT 1 # comment\nFROM t");
});

test("validateReadSql rejects writes, multiple statements, locking reads and write pragmas", () => {
  const rejected = [
    "DELETE FROM t",
    "UPDATE t SET x=1",
    "INSERT INTO t VALUES (1)",
    "SELECT 1; DROP TABLE t",
    "SELECT * INTO backup FROM t",
    "WITH x AS (SELECT 1) INSERT INTO t VALUES (1)",
    "/* harmless */ DROP TABLE t",
    "PRAGMA journal_mode = wal",
    "PRAGMA wal_checkpoint(TRUNCATE)",
    "PRAGMA optimize",
    "PRAGMA writable_schema",
    "WITH x AS (SELECT 1) REPLACE INTO t SELECT * FROM x",
    "SELECT 'unterminated",
    "SELECT /* unterminated",
    "SELECT `unterminated",
    "SELECT 'a\\'; DELETE FROM t; --'",
    "PRAGMA table_info(t)",
  ];
  for (const sql of rejected) {
    assert.throws(() => validateReadSql(sql, { dialect: sql.includes("PRAGMA table") ? "postgres" : "sqlite" }),
      (error) => error instanceof StudioError && error.kind === "validation", sql);
  }
});

test("writable guard allows one guarded DML statement and keeps DDL/admin statements blocked", () => {
  const allowed = [
    "INSERT INTO t VALUES (1, 'a')",
    "UPDATE t SET name='b' WHERE id=1",
    "DELETE FROM t WHERE id=1",
    "REPLACE INTO t VALUES (1, 'a')",
    "INSERT INTO t SELECT * FROM source_t;",
    "UPDATE t SET name='b' WHERE id=1 RETURNING *",
  ];
  for (const sql of allowed) assert.equal(validateWritableSql(sql), sql.trim(), sql);
  assert.throws(() => validateSourceSql("DELETE FROM t"), (error) => error instanceof StudioError && error.kind === "validation");
  assert.equal(validateSourceSql("DELETE FROM t", { allowWrite: true }), "DELETE FROM t");
  assert.equal(isDataWriteSql("UPDATE t SET x=1"), true);
  assert.equal(isDataWriteSql("SELECT * FROM t"), false);
  const rejected = [
    "DROP TABLE t",
    "CREATE TABLE t(x INTEGER)",
    "ALTER TABLE t ADD COLUMN y TEXT",
    "ATTACH DATABASE 'other.db' AS other",
    "PRAGMA journal_mode = wal",
    "PRAGMA writable_schema = ON",
    "WITH x AS (SELECT 1) UPDATE t SET x=1",
    "INSERT INTO t VALUES (1); DELETE FROM t",
    "SELECT * INTO backup FROM t",
    "DELETE FROM t; DROP TABLE t",
    "GRANT ALL ON t TO public",
    "VACUUM",
  ];
  for (const sql of rejected) {
    assert.throws(() => validateWritableSql(sql), (error) => error instanceof StudioError && error.kind === "validation", sql);
  }
  assert.throws(() => validateSourceSql("DELETE FROM t"), (error) => error instanceof StudioError && error.kind === "validation");
});

test("scanner bypass regression cases reject for the correct reasons", () => {
  const cases = [
    "SELECT '--'; DELETE FROM users --'",
    "SELECT '/*'; DROP TABLE t; /*'",
    "SELECT 1 /*!50000 INTO OUTFILE '/tmp/x' */",
    "SELECT 'a''--b'; DELETE FROM t --'",
    "SELECT 'a\\'; DELETE FROM t; --'",
    "SELECT * FROM t FOR UPDATE",
    "SELECT $$; DELETE FROM t; $$; DELETE FROM x",
    "SELECT $tag$; DROP TABLE t; $tag$; DELETE FROM x",
  ];
  for (const sql of cases) {
    const dialect = sql.includes("/*!") ? "mysql" : (sql.includes("$$") || sql.includes("$tag$") || sql.includes("FOR UPDATE") ? "postgres" : "sqlite");
    assert.throws(() => validateReadSql(sql, { dialect }),
      (error) => error instanceof StudioError && error.kind === "validation", sql);
  }
  assert.throws(() => validateReadSql("SELECT 1 /*!50000 INTO OUTFILE '/tmp/x' */", { dialect: "mysql" }),
    /executable comments/);
  assert.throws(() => validateReadSql("SELECT * FROM t FOR UPDATE", { dialect: "postgres" }),
    /locking reads are disabled/);
  assert.throws(() => validateReadSql("WITH x AS (SELECT 1) REPLACE INTO t SELECT * FROM x"),
    /REPLACE INTO/);
});

test("scanSql blanks literals/comments but keeps structure", () => {
  const result = scanSql("SELECT 'x; DROP' AS note /* DELETE */ FROM t -- ; COMMENT", { dialect: "sqlite" });
  assert.equal(result.error, null);
  assert.match(result.code, /SELECT/);
  assert.match(result.code, /FROM t/);
  assert.equal(result.code.includes("DROP"), false);
  assert.equal(result.code.includes("DELETE"), false);
  const bad = scanSql("SELECT /* never closed", { dialect: "sqlite" });
  assert.match(bad.error, /unterminated/);
});

test("stripSecrets removes credential keys and masks DSNs without losing unknown fields", () => {
  const input = {
    sources: [{
      id: "s1", kind: "oracle", password: "topsecret", apiKey: "key-123",
      dsn: "scott/tiger@dbhost:1521/orcl",
      connectionString: "Server=db;PWD=abc123;User=sa",
      nested: { token: "tok", keep: { name: "ok" } },
    }],
    connection_string: "postgresql://user:pa55@host/db",
    customTopLevel: { hello: "world" },
  };
  const cleaned = stripSecrets(input);
  const text = JSON.stringify(cleaned);
  for (const secret of ["topsecret", "key-123", "tiger", "abc123", "tok", "pa55"]) {
    assert.equal(text.includes(secret), false, secret);
  }
  assert.equal(cleaned.sources[0].dsn, "scott/••••@dbhost:1521/orcl");
  assert.equal(cleaned.sources[0].connectionString, "Server=db;PWD=••••;User=sa");
  assert.equal(cleaned.connection_string, "postgresql://user:••••@host/db");
  assert.deepEqual(cleaned.sources[0].nested.keep, { name: "ok" });
  assert.deepEqual(cleaned.customTopLevel, { hello: "world" });
  // Input is not mutated.
  assert.equal(input.sources[0].password, "topsecret");
});

test("maskDsn/dsnSecrets/redact cover URL, slash and key-value password forms", () => {
  assert.equal(maskDsn("postgresql://user:pa55@host/db"), "postgresql://user:••••@host/db");
  assert.equal(maskDsn("scott/tiger@dbhost:1521/orcl"), "scott/••••@dbhost:1521/orcl");
  assert.equal(maskDsn("Server=db;PWD=abc123;User=sa"), "Server=db;PWD=••••;User=sa");
  assert.deepEqual(dsnSecrets("scott/tiger@dbhost:1521/orcl"), ["tiger"]);
  assert.deepEqual(dsnSecrets("postgresql://user:pa55@host/db"), ["pa55"]);
  const source = { password: "secretpw", dsn: "scott/tiger@dbhost:1521/orcl" };
  const redacted = redact("failed: scott/tiger@dbhost:1521/orcl password=secretpw PWD=hunter2", source);
  for (const secret of ["tiger", "secretpw", "hunter2"]) assert.equal(redacted.includes(secret), false);
  assert.equal(redact("value ab", { password: "ab" }), "value ab");
});
