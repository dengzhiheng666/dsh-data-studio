import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  describeSqliteSource, describeFlatFileSource, describeSource,
  runSqliteQuery, installReadOnlyAuthorizer, buildFileDatabase, clearFileDatabaseCache,
} from "../src/engine/sqlite.js";
import {
  buildCatalog, normalizeTable, cardinality, uniqueColumns, sortTables,
} from "../src/engine/catalog.js";
import { StudioError } from "../src/engine/errors.js";

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kfw-core-sqlite-"));
  t.after(() => {
    clearFileDatabaseCache();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

function makeDb(file, ddl) {
  const db = new DatabaseSync(file);
  try { db.exec(ddl); } finally { db.close(); }
  return file;
}

test("describeSqliteSource reads tables, columns, FKs, PKs and single-column UNIQUE indexes", (t) => {
  const dir = tempDir(t);
  const file = makeDb(path.join(dir, "schema.db"), `
    PRAGMA foreign_keys=ON;
    CREATE TABLE accounts(account_id TEXT PRIMARY KEY, name TEXT NOT NULL);
    CREATE TABLE profiles(
      profile_id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL UNIQUE REFERENCES accounts(account_id),
      bio TEXT
    );
    CREATE TABLE audit(id INTEGER PRIMARY KEY AUTOINCREMENT, note TEXT DEFAULT 'x');
    INSERT INTO accounts VALUES ('A1','Ada');
    INSERT INTO profiles VALUES ('P1','A1','hi');
  `);
  const result = describeSqliteSource({ name: "Shop", kind: "sqlite", path: file });
  assert.equal(result.ok, true);
  assert.equal(result.source, "Shop");
  assert.equal(result.kind, "sqlite");
  assert.equal(result.dialect, "SQLite");
  assert.equal(result.tableCount, 3);
  assert.equal(result.truncated, false);
  assert.equal(result.tables.some((table) => table.name === "sqlite_sequence"), false);
  const tables = Object.fromEntries(result.tables.map((table) => [table.name, table]));
  assert.deepEqual(tables.accounts, {
    schema: "main", name: "accounts", type: "table",
    columns: [
      // SQLite does not report a column-level TEXT PRIMARY KEY as NOT NULL,
      // and its automatic PK index makes this a single-column unique key too.
      { name: "account_id", type: "TEXT", nullable: true, pk: true, unique: true },
      { name: "name", type: "TEXT", nullable: false, pk: false },
    ],
  });
  const accountCol = tables.profiles.columns.find((col) => col.name === "account_id");
  assert.equal(accountCol.unique, true);
  assert.equal(accountCol.nullable, false);
  assert.deepEqual(accountCol.fk, { ref_table: "accounts", ref_column: "account_id" });
  const bio = tables.profiles.columns.find((col) => col.name === "bio");
  assert.equal(bio.nullable, true);
  assert.equal(bio.unique, undefined);
  assert.equal(tables.audit.columns[0].pk, true);
  assert.equal(tables.audit.columns[1].nullable, true);
});

test("SQLite queries return named/typed columns, stop at limit+1 and keep validation/errors separate", (t) => {
  const dir = tempDir(t);
  const file = makeDb(path.join(dir, "items.db"), `
    CREATE TABLE items(id INTEGER PRIMARY KEY, name TEXT, score REAL);
    INSERT INTO items VALUES (1,'a',1.5),(2,'b',2.5),(3,'c',NULL);
  `);
  const source = { name: "Items", kind: "sqlite", path: file };
  const limited = runSqliteQuery(source, "SELECT id, name, score FROM items ORDER BY id", { limit: 2 });
  assert.equal(limited.ok, true);
  assert.deepEqual(limited.columns, ["id", "name", "score"]);
  assert.deepEqual(limited.columnTypes, ["INTEGER", "TEXT", "REAL"]);
  assert.deepEqual(limited.rows, [[1, "a", 1.5], [2, "b", 2.5]]);
  assert.equal(limited.truncated, true);
  assert.equal(limited.rowCount, 2);
  assert.equal(limited.limit, 2);
  assert.equal(limited.sourceTruncated, false);
  assert.equal(limited.table, "");
  assert.equal(limited.warning, "");
  assert.equal(limited.elapsedMs >= 0, true);

  const all = runSqliteQuery(source, "WITH x AS (SELECT * FROM items) SELECT * FROM x WHERE id >= 2 ORDER BY id", { limit: 10 });
  assert.deepEqual(all.rows, [[2, "b", 2.5], [3, "c", null]]);
  assert.equal(all.truncated, false);

  const pragma = runSqliteQuery(source, "PRAGMA table_info('items')");
  assert.equal(pragma.rows.length, 3);
  assert.equal(pragma.columns.includes("name"), true);

  assert.throws(() => runSqliteQuery(source, "DELETE FROM items"),
    (error) => error instanceof StudioError && error.kind === "validation");
  assert.throws(() => runSqliteQuery(source, "SELECT * FROM missing_table"),
    (error) => error instanceof StudioError && error.kind === "query");
});

test("the SQLite authorizer independently blocks writes on a writable connection", (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => { try { db.close(); } catch { /* ignore */ } });
  db.exec("CREATE TABLE t(x INTEGER); INSERT INTO t VALUES (1)");
  assert.equal(installReadOnlyAuthorizer(db), true);
  assert.deepEqual(db.prepare("SELECT x FROM t").all().map((row) => row.x), [1]);
  assert.throws(() => db.exec("INSERT INTO t VALUES (2)"), /not authorized/i);
  assert.throws(() => db.exec("DROP TABLE t"), /not authorized/i);
  // PRAGMA table_info remains readable for schema-aware clients.
  assert.equal(db.prepare("PRAGMA table_info('t')").all().length, 1);
});

test("flat files import into an in-memory SQLite table and can be queried", (t) => {
  const dir = tempDir(t);
  const file = path.join(dir, "sales.csv");
  fs.writeFileSync(file, "Region,Revenue\nEast,100\nWest,250\nEast,50\n", "utf8");
  const source = {
    name: "Sales", kind: "file", path: file,
    options: { delimiter: "auto", header: true },
  };
  const described = describeFlatFileSource(source);
  assert.equal(described.ok, true);
  assert.equal(described.kind, "file");
  assert.equal(described.dialect, "SQLite (virtual)");
  assert.equal(described.tableCount, 1);
  assert.equal(described.tables[0].name, "sales");
  assert.equal(described.tables[0].rowCount, 3);
  assert.deepEqual(described.tables[0].columns.map((col) => col.type), ["TEXT", "INTEGER"]);
  assert.equal(described.tables[0].columns.every((col) => col.nullable === true && col.pk === false), true);

  const grouped = runSqliteQuery(
    source,
    'SELECT "Region", SUM("Revenue") AS total FROM "sales" GROUP BY "Region" ORDER BY total DESC',
  );
  assert.deepEqual(grouped.columns, ["Region", "total"]);
  assert.deepEqual(grouped.rows, [["West", 250], ["East", 150]]);
  assert.equal(grouped.table, "sales");
  assert.equal(grouped.sourceTruncated, false);
  assert.equal(grouped.truncated, false);
  const limited = runSqliteQuery(source, 'SELECT * FROM "sales"', { limit: 1 });
  assert.equal(limited.rows.length, 1);
  assert.equal(limited.truncated, true);
  assert.equal(limited.limit, 1);
  assert.equal(describeSource(source).ok, true);

  const entry = buildFileDatabase(source);
  assert.equal(entry.table, "sales");
  assert.equal(entry.meta.rowCount, 3);
  // The in-memory connection is read-only at the SQLite level after import.
  assert.throws(() => entry.db.exec("DELETE FROM sales"), /readonly|not authorized/i);
  try { entry.db.close(); } catch { /* ignore */ }
});

test("catalog: declared FK, cross-database inferred key, counts and cached remote schema", (t) => {
  const dir = tempDir(t);
  const books = makeDb(path.join(dir, "books.db"), `
    CREATE TABLE authors(author_id TEXT PRIMARY KEY, name TEXT NOT NULL);
    CREATE TABLE books(
      book_id TEXT PRIMARY KEY,
      author_id TEXT NOT NULL REFERENCES authors(author_id),
      title TEXT NOT NULL
    );
    INSERT INTO authors VALUES ('A1','Ada'),('A2','Grace');
    INSERT INTO books VALUES ('B1','A1','Notes'),('B2','A2','Compilers');
  `);
  const reviews = makeDb(path.join(dir, "reviews.db"), `
    CREATE TABLE reviews(review_id TEXT PRIMARY KEY, book_id TEXT NOT NULL, rating INTEGER NOT NULL);
    INSERT INTO reviews VALUES ('R1','B1',5),('R2','B1',4),('R3','B2',5);
  `);
  const catalog = buildCatalog([
    { id: "books", name: "Books", kind: "sqlite", path: books },
    { id: "reviews", name: "Reviews", kind: "sqlite", path: reviews },
  ]);
  assert.equal(catalog.ok, true);
  assert.equal(catalog.summary.databaseCount, 2);
  assert.equal(catalog.summary.tableCount, 3);
  assert.equal(catalog.summary.explicitCount, 1);
  assert.equal(catalog.summary.inferredCount, 1);
  assert.equal(catalog.summary.relationshipCount, 2);
  assert.equal(catalog.summary.crossDatabaseCount, 1);
  const booksDb = catalog.databases[0];
  const tables = Object.fromEntries(booksDb.tables.map((table) => [table.name, table]));
  assert.equal(tables.authors.rowCount, 2);
  assert.equal(tables.books.rowCount, 2);
  assert.deepEqual(tables.books.primaryKey, ["book_id"]);
  assert.deepEqual(tables.books.columns.find((col) => col.name === "author_id").fk,
    { ref_table: "authors", ref_column: "author_id" });
  const inferred = catalog.relationships.find((rel) => rel.kind === "inferred");
  assert.equal(inferred.from.table, "reviews");
  assert.equal(inferred.to.table, "books");
  assert.equal(inferred.from.column, "book_id");
  assert.equal(inferred.to.column, "book_id");
  assert.equal(inferred.crossDatabase, true);
  assert.equal(inferred.confidence, 0.92);
  assert.equal(inferred.cardinality, "many-to-one");

  const broken = buildCatalog([{ id: "missing", name: "Missing", kind: "sqlite", path: path.join(dir, "nope.db") }]);
  assert.equal(broken.databases[0].status, "error");
  assert.ok(broken.warnings.length);
  assert.deepEqual(broken.relationships, []);

  const cached = buildCatalog([{
    id: "warehouse", name: "Warehouse", kind: "postgres",
    cachedTables: [{
      schema: "public", name: "events", type: "table", rowCount: 12,
      columns: [
        { name: "event_id", type: "text", pk: true, nullable: false },
        { name: "name", type: "text", pk: false, nullable: true },
      ],
    }],
  }]);
  assert.equal(cached.databases[0].status, "cached");
  assert.equal(cached.databases[0].tableCount, 1);
  assert.equal(cached.databases[0].tables[0].rowCount, 12);
  assert.deepEqual(cached.databases[0].tables[0].primaryKey, ["event_id"]);
  assert.equal(cached.databases[0].rowCount, 12);
  assert.throws(() => buildCatalog("not-a-list"), StudioError);
});

test("catalog cardinality: UNIQUE FK is one-to-one and composite-PK bridge is a junction", (t) => {
  const dir = tempDir(t);
  const file = makeDb(path.join(dir, "keys.db"), `
    CREATE TABLE accounts(account_id TEXT PRIMARY KEY, name TEXT NOT NULL);
    CREATE TABLE profiles(
      profile_id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL UNIQUE REFERENCES accounts(account_id),
      bio TEXT NOT NULL
    );
    CREATE TABLE products(product_id TEXT PRIMARY KEY, name TEXT NOT NULL);
    CREATE TABLE channels(channel_id TEXT PRIMARY KEY, name TEXT NOT NULL);
    CREATE TABLE product_channels(
      product_id TEXT NOT NULL REFERENCES products(product_id),
      channel_id TEXT NOT NULL REFERENCES channels(channel_id),
      priority INTEGER NOT NULL,
      PRIMARY KEY (product_id, channel_id)
    );
    INSERT INTO accounts VALUES ('A1','Ada');
    INSERT INTO profiles VALUES ('PR1','A1','Mathematician');
    INSERT INTO products VALUES ('P1','Life');
    INSERT INTO channels VALUES ('C1','Agency');
    INSERT INTO product_channels VALUES ('P1','C1',1);
  `);
  const catalog = buildCatalog([{ id: "keys", name: "Keys", kind: "sqlite", path: file }]);
  const byPair = new Map(catalog.relationships.map((rel) => [
    `${rel.from.table}.${rel.from.column}->${rel.to.table}.${rel.to.column}`, rel,
  ]));
  const one = byPair.get("profiles.account_id->accounts.account_id");
  assert.equal(one.cardinality, "one-to-one");
  assert.equal(one.fromEnd, "one");
  assert.equal(one.toEnd, "one");
  const profiles = catalog.databases[0].tables.find((table) => table.name === "profiles");
  assert.equal(profiles.columns.find((col) => col.name === "account_id").unique, true);
  const bridge = catalog.databases[0].tables.find((table) => table.name === "product_channels");
  assert.equal(bridge.columns.some((col) => col.unique), false);
  const junctions = catalog.relationships.filter((rel) => rel.kind === "junction");
  assert.equal(junctions.length, 1);
  assert.equal(junctions[0].cardinality, "many-to-many");
  assert.equal(junctions[0].via.table, "product_channels");
  assert.deepEqual(new Set(junctions[0].via.columns), new Set(["product_id", "channel_id"]));
  assert.equal(catalog.relationships.some((rel) => rel.kind === "shared_key"), false);
  assert.equal(catalog.summary.junctionCount, 1);
});

test("catalog links the same natural unique key across databases as shared_key", (t) => {
  const dir = tempDir(t);
  const catalogDb = makeDb(path.join(dir, "catalog.db"), `
    CREATE TABLE product_catalog(product_line TEXT PRIMARY KEY, category TEXT);
    INSERT INTO product_catalog VALUES ('Life','Protection');
  `);
  const targetsDb = makeDb(path.join(dir, "targets.db"), `
    CREATE TABLE product_targets(product_line TEXT PRIMARY KEY, annual_target REAL);
    INSERT INTO product_targets VALUES ('Life', 1000);
  `);
  const catalog = buildCatalog([
    { id: "distribution", name: "Distribution", kind: "sqlite", path: catalogDb },
    { id: "sales", name: "Sales", kind: "sqlite", path: targetsDb },
  ]);
  const shared = catalog.relationships.filter((rel) => rel.kind === "shared_key");
  assert.equal(shared.length, 1);
  assert.equal(shared[0].confidence, 0.7);
  assert.equal(shared[0].crossDatabase, true);
  assert.equal(shared[0].cardinality, "one-to-one");
  assert.deepEqual(
    [shared[0].from.table, shared[0].from.column, shared[0].to.table, shared[0].to.column],
    ["product_catalog", "product_line", "product_targets", "product_line"],
  );
  assert.equal(catalog.summary.sharedKeyCount, 1);
  assert.equal(catalog.summary.cardinality.oneToOne, 1);
});

test("catalog infers a bridge and many-to-many without declared foreign keys", (t) => {
  const dir = tempDir(t);
  const file = makeDb(path.join(dir, "inferred_keys.db"), `
    CREATE TABLE products(product_id TEXT PRIMARY KEY, name TEXT NOT NULL);
    CREATE TABLE channels(channel_id TEXT PRIMARY KEY, name TEXT NOT NULL);
    CREATE TABLE product_channels(
      tenant_id TEXT NOT NULL,
      product_id TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      PRIMARY KEY (tenant_id, product_id, channel_id)
    );
    INSERT INTO products VALUES ('P1','Life');
    INSERT INTO channels VALUES ('C1','Agency');
    INSERT INTO product_channels VALUES ('T1','P1','C1');
  `);
  const catalog = buildCatalog([{ id: "inferred", name: "Inferred", kind: "sqlite", path: file }]);
  const inferred = catalog.relationships.filter((rel) => rel.kind === "inferred");
  assert.equal(inferred.length, 2);
  assert.equal(inferred.every((rel) => rel.from.table === "product_channels" && rel.crossDatabase === false), true);
  const junctions = catalog.relationships.filter((rel) => rel.kind === "junction");
  assert.equal(junctions.length, 1);
  assert.equal(junctions[0].cardinality, "many-to-many");
  assert.deepEqual(junctions[0].via.primaryKey, ["tenant_id", "product_id", "channel_id"]);
  assert.equal(catalog.summary.cardinality.manyToMany, 1);
});

test("catalog helper invariants and table ordering", () => {
  assert.equal(cardinality("one", "one"), "one-to-one");
  assert.equal(cardinality("one", "many"), "one-to-many");
  assert.equal(cardinality("many", "one"), "many-to-one");
  assert.equal(cardinality("many", "many"), "many-to-many");
  const normalized = normalizeTable({
    name: "t", extra: "drop", columns: [
      { name: "id", type: "INTEGER", pk: true, nullable: false, position: 0 },
      { name: "parent_id", type: "INTEGER", nullable: true, fk: { ref_table: "t", ref_column: "id", extra: 1 }, extra: 1 },
    ],
  }, 5);
  assert.equal(normalized.rowCount, 5);
  assert.equal(normalized.columnCount, 2);
  assert.deepEqual(normalized.primaryKey, ["id"]);
  assert.equal("extra" in normalized, false);
  assert.deepEqual(normalized.columns[1].fk, { ref_table: "t", ref_column: "id" });
  assert.deepEqual(Array.from(uniqueColumns(normalized)), ["id"]);
  const ordered = sortTables([
    { name: "child", columns: [{ name: "pid", fk: { ref_table: "parent", ref_column: "id" } }] },
    { name: "parent", columns: [{ name: "id", pk: true }] },
  ]);
  assert.deepEqual(ordered.map((table) => table.name), ["parent", "child"]);
});

test("SQLite read-write mode persists DML only for explicitly writable sources", (t) => {
  const dir = tempDir(t);
  const file = makeDb(path.join(dir, "writable.db"), `
    CREATE TABLE items(id INTEGER PRIMARY KEY, name TEXT NOT NULL);
    INSERT INTO items VALUES (1, 'alpha');
  `);
  const readonly = { id: "ro", kind: "sqlite", path: file, accessMode: "readonly" };
  const writable = { ...readonly, id: "rw", accessMode: "readwrite" };
  assert.equal(runSqliteQuery(readonly, "SELECT name FROM items ORDER BY id").rows[0][0], "alpha");
  assert.throws(() => runSqliteQuery(readonly, "INSERT INTO items VALUES (2, 'beta')", { allowWrite: true }), StudioError);
  assert.throws(() => runSqliteQuery(writable, "INSERT INTO items VALUES (2, 'beta')"), StudioError, "write intent is required even for a writable source");
  assert.throws(() => runSqliteQuery(writable, "INSERT INTO items VALUES (2, 'beta')", { allowWrite: false }), StudioError);
  const inserted = runSqliteQuery(writable, "INSERT INTO items VALUES (2, 'beta')", { allowWrite: true });
  assert.equal(inserted.mutated, true);
  assert.equal(inserted.affectedRows, 1);
  const updated = runSqliteQuery(writable, "UPDATE items SET name='beta-2' WHERE id=2", { allowWrite: true });
  assert.equal(updated.mutated, true);
  assert.equal(updated.affectedRows, 1);
  const deleted = runSqliteQuery(writable, "DELETE FROM items WHERE id=1", { allowWrite: true });
  assert.equal(deleted.mutated, true);
  assert.equal(deleted.affectedRows, 1);
  assert.deepEqual(runSqliteQuery(readonly, "SELECT id, name FROM items").rows, [[2, "beta-2"]]);

  assert.throws(() => runSqliteQuery(writable, "DROP TABLE items", { allowWrite: true }), StudioError);
  assert.throws(() => runSqliteQuery(writable, "ALTER TABLE items ADD COLUMN x TEXT", { allowWrite: true }), StudioError);
  assert.throws(() => runSqliteQuery(writable, "PRAGMA writable_schema = ON", { allowWrite: true }), StudioError);
  assert.throws(() => runSqliteQuery(writable, "ATTACH DATABASE 'other.db' AS other", { allowWrite: true }), StudioError);
  assert.throws(() => runSqliteQuery({ ...writable, kind: "file" }, "DELETE FROM items", { allowWrite: true }), StudioError);
});
