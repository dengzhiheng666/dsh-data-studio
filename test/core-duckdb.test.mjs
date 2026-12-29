import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'

import { describeDuckDbSource, runDuckDbQuery } from '../src/engine/duckdb.js'
import { validateReadSql, validateWritableSql } from '../src/engine/sql-guard.js'
import { describeSourceForHost, querySourceForHost, dialectForSource } from '../src/host/source-router.js'
import { prepareWorkspaceSource } from '../src/host/source-utils.js'
import { scanDataFiles } from '../src/engine/state-store.js'
import { sourceKindSupportsWrites } from '../src/shared/access.js'

const require = createRequire(import.meta.url)
const driverLoaded = () => Object.keys(require.cache).some((file) => file
  .toLowerCase()
  .includes(`${path.sep}node_modules${path.sep}@duckdb${path.sep}node-api${path.sep}`))

async function makeDuckDb(t, statements) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kds-duckdb-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const file = path.join(root, 'analytics.duckdb')
  const { DuckDBInstance } = await import('@duckdb/node-api')
  const instance = await DuckDBInstance.create(file)
  const connection = await instance.connect()
  try {
    for (const sql of statements) await connection.run(sql)
  } finally {
    connection.closeSync()
    instance.closeSync()
  }
  return { root, file }
}

test('importing the DuckDB engine does not load the native driver', () => {
  assert.equal(driverLoaded(), false)
})

test('duckdb describe returns tables, views, schemas and PK/unique/FK metadata', async (t) => {
  const { file } = await makeDuckDb(t, [
    'CREATE SCHEMA sales',
    'CREATE TABLE customers (id BIGINT PRIMARY KEY, email VARCHAR UNIQUE)',
    'CREATE TABLE orders (id BIGINT PRIMARY KEY, customer_id BIGINT REFERENCES customers(id), label VARCHAR, pair_a VARCHAR, pair_b VARCHAR, UNIQUE(pair_a, pair_b))',
    'CREATE TABLE sales.metrics (id BIGINT, value DOUBLE)',
    'CREATE VIEW v_orders AS SELECT id, label FROM orders',
  ])
  const result = await describeDuckDbSource({ kind: 'duckdb', name: 'Analytics', path: file })
  assert.equal(result.ok, true)
  assert.equal(result.kind, 'duckdb')
  assert.equal(result.dialect, 'DuckDB')
  assert.match(result.serverVersion, /^v?\d+\.\d+/)
  assert.equal(result.tableCount, 4)
  assert.equal(result.truncated, false)
  assert.deepEqual(result.warnings, [])
  assert.equal(typeof result.latencyMs, 'number')

  const byName = Object.fromEntries(result.tables.map((table) => [`${table.schema}.${table.name}`, table]))
  assert.deepEqual(Object.keys(byName).sort(), ['main.customers', 'main.orders', 'main.v_orders', 'sales.metrics'])
  assert.equal(byName['main.v_orders'].type, 'view')
  assert.equal(byName['main.customers'].columns.find((column) => column.name === 'id').pk, true)
  assert.equal(byName['main.customers'].columns.find((column) => column.name === 'email').unique, true)
  const orders = byName['main.orders']
  assert.deepEqual(orders.columns.find((column) => column.name === 'customer_id').fk, {
    ref_schema: 'main', ref_table: 'customers', ref_column: 'id',
  })
  // A composite UNIQUE constraint must not mark either column individually unique.
  assert.equal(orders.columns.find((column) => column.name === 'pair_a').unique, undefined)
  assert.equal(orders.columns.find((column) => column.name === 'pair_b').unique, undefined)
  assert.equal(orders.columns[0].position, undefined)
  assert.equal(byName['sales.metrics'].columns.find((column) => column.name === 'value').type, 'DOUBLE')

  // The same file can be updated afterwards, proving the read-only handles were closed.
  const write = await runDuckDbQuery(
    { kind: 'duckdb', path: file, accessMode: 'readwrite' },
    "INSERT INTO customers VALUES (1, 'a@example.test')",
    { allowWrite: true },
  )
  assert.equal(write.mutated, true)
  assert.equal(write.affectedRows, 1)
})

test('duckdb query bounds rows, converts values and closes its connection', async (t) => {
  const { file } = await makeDuckDb(t, [
    'CREATE TABLE facts (id BIGINT, huge HUGEINT, amount DECIMAL(10,2), placed_at DATE, raw BLOB, flag BOOLEAN)',
    "INSERT INTO facts VALUES (1, 123456789012345678901234567890, 12.34, DATE '2024-01-02', encode('abc'), true)",
    "INSERT INTO facts VALUES (2, 42, 99.99, DATE '2024-01-03', NULL, false)",
    "INSERT INTO facts VALUES (3, 7, 0.50, NULL, NULL, NULL)",
  ])
  const source = { kind: 'duckdb', path: file }
  const first = await runDuckDbQuery(source, 'SELECT id, huge, amount, placed_at, raw, flag FROM facts ORDER BY id', { limit: 2 })
  assert.equal(first.ok, true)
  assert.equal(first.mutated, false)
  assert.equal(first.truncated, true)
  assert.equal(first.rowCount, 2)
  assert.equal(first.limit, 2)
  assert.match(first.warning, /truncated/)
  assert.deepEqual(first.columns, ['id', 'huge', 'amount', 'placed_at', 'raw', 'flag'])
  assert.deepEqual(first.columnTypes, ['BIGINT', 'HUGEINT', 'DECIMAL(10,2)', 'DATE', 'BLOB', 'BOOLEAN'])
  assert.deepEqual(first.rows, [
    [1, '123456789012345678901234567890', 12.34, '2024-01-02T00:00:00.000Z', '0x616263', true],
    [2, 42, 99.99, '2024-01-03T00:00:00.000Z', null, false],
  ])
  assert.equal(JSON.stringify(first).includes('123456789012345678901234567890'), true)

  const all = await runDuckDbQuery(source, 'SELECT id FROM facts ORDER BY id', { limit: 10 })
  assert.equal(all.truncated, false)
  assert.deepEqual(all.rows, [[1], [2], [3]])
  assert.equal(all.warning, '')

  await assert.rejects(
    () => runDuckDbQuery(source, 'SELECT * FROM missing_table'),
    (error) => error.kind === 'query' && error.message.startsWith('Query error: '),
  )
  // The failed query also closed its handles; a new write can acquire the file.
  const write = await runDuckDbQuery(
    { kind: 'duckdb', path: file, accessMode: 'readwrite' },
    'UPDATE facts SET flag = false WHERE id = 1',
    { allowWrite: true },
  )
  assert.equal(write.mutated, true)
  assert.equal(write.affectedRows, 1)
  assert.deepEqual(write.rows, [])
})

test('duckdb is read-only by default and writable only with source mode plus Host write intent', async (t) => {
  const { file } = await makeDuckDb(t, [
    'CREATE TABLE items (id BIGINT PRIMARY KEY, label VARCHAR)',
    "INSERT INTO items VALUES (1, 'one'), (2, 'two')",
  ])
  const readonly = { kind: 'duckdb', path: file }
  await assert.rejects(
    () => runDuckDbQuery(readonly, "INSERT INTO items VALUES (3, 'three')"),
    (error) => error.kind === 'validation',
  )
  await assert.rejects(
    () => runDuckDbQuery(readonly, "INSERT INTO items VALUES (3, 'three')", { allowWrite: true }),
    (error) => error.kind === 'validation',
  )

  const writable = { ...readonly, accessMode: 'readwrite' }
  await assert.rejects(
    () => runDuckDbQuery(writable, "UPDATE items SET label = 'changed' WHERE id = 1"),
    (error) => error.kind === 'validation',
  )
  await assert.rejects(
    () => runDuckDbQuery(writable, 'DROP TABLE items', { allowWrite: true }),
    (error) => error.kind === 'validation',
  )

  const returned = await runDuckDbQuery(
    writable,
    "INSERT INTO items VALUES (3, 'three') RETURNING id, label",
    { allowWrite: true },
  )
  assert.equal(returned.mutated, true)
  assert.equal(returned.affectedRows, 1)
  assert.deepEqual(returned.rows, [[3, 'three']])

  const updated = await runDuckDbQuery(
    writable,
    "UPDATE items SET label = 'changed' WHERE id = 1",
    { allowWrite: true },
  )
  assert.equal(updated.mutated, true)
  assert.equal(updated.affectedRows, 1)
  assert.deepEqual(updated.columns, [])
  assert.deepEqual(updated.rows, [])

  const check = await runDuckDbQuery(readonly, 'SELECT id, label FROM items ORDER BY id')
  assert.deepEqual(check.rows, [[1, 'changed'], [2, 'two'], [3, 'three']])
})

test('duckdb blocks file/network/arbitrary-SQL helpers and locks the instance configuration', async (t) => {
  const { file, root } = await makeDuckDb(t, ['CREATE TABLE items (id BIGINT)'])
  const secretFile = path.join(root, 'secret.csv')
  fs.writeFileSync(secretFile, 'value\nsuper-secret\n')
  const config = await runDuckDbQuery(
    { kind: 'duckdb', path: file },
    "SELECT current_setting('enable_external_access') AS ext, current_setting('lock_configuration') AS locked",
  )
  assert.deepEqual(config.rows, [[false, true]])

  const unsafe = [
    `SELECT * FROM read_csv_auto('${secretFile.replaceAll('\\', '/')}')`,
    `SELECT * FROM "read_csv"('${secretFile.replaceAll('\\', '/')}')`,
    "SELECT * FROM query('DROP TABLE items')",
    "SELECT * FROM glob('*')",
    `SELECT * FROM read_text('${secretFile.replaceAll('\\', '/')}')`,
  ]
  for (const sql of unsafe) {
    assert.throws(
      () => validateReadSql(sql, { dialect: 'duckdb' }),
      (error) => error.kind === 'validation' && /disabled/.test(error.message),
      sql,
    )
    await assert.rejects(
      () => runDuckDbQuery({ kind: 'duckdb', path: file, accessMode: 'readwrite' }, sql, { allowWrite: true }),
      (error) => error.kind === 'validation' && /disabled/.test(error.message),
      sql,
    )
  }
  assert.throws(
    () => validateWritableSql("INSERT INTO items SELECT * FROM query('DROP TABLE items')", { dialect: 'duckdb' }),
    (error) => error.kind === 'validation' && /disabled/.test(error.message),
  )
  // Ordinary strings and comments containing helper names stay valid.
  assert.doesNotThrow(() => validateReadSql("SELECT 'read_csv(' AS label -- query('x')", { dialect: 'duckdb' }))
  assert.doesNotThrow(() => validateReadSql("SELECT * FROM read_csv_auto('x')", { dialect: 'postgres' }))
  // No row-level lock is needed to protect the file after the earlier statements.
  const stillThere = await runDuckDbQuery({ kind: 'duckdb', path: file }, 'SELECT count(*) FROM items')
  assert.deepEqual(stillThere.rows, [[0]])
})

test('source routing, workspace detection and access modes include DuckDB', async (t) => {
  const { root, file } = await makeDuckDb(t, [
    'CREATE TABLE customers (id BIGINT PRIMARY KEY, email VARCHAR)',
    "INSERT INTO customers VALUES (1, 'a@example.test')",
  ])
  fs.writeFileSync(path.join(root, 'archive.ddb'), '')
  const scanned = scanDataFiles(root).files
  assert.equal(scanned.find((entry) => entry.name === 'analytics.duckdb')?.kind, 'duckdb')
  assert.equal(scanned.find((entry) => entry.name === 'archive.ddb')?.kind, 'duckdb')

  const source = prepareWorkspaceSource(root, 'analytics.duckdb', 'Analytics')
  assert.equal(source.kind, 'duckdb')
  assert.equal(source.path, fs.realpathSync.native(file))
  assert.equal(dialectForSource(source), 'duckdb')
  assert.equal(sourceKindSupportsWrites('duckdb'), true)
  assert.equal(sourceKindSupportsWrites('parquet'), false)

  const described = await describeSourceForHost(source, { root })
  assert.equal(described.kind, 'duckdb')
  assert.equal(described.dialect, 'DuckDB')
  assert.equal(described.tableCount, 1)
  assert.equal(described.tables[0].name, 'customers')
  const result = await querySourceForHost(source, 'SELECT id, email FROM customers', { root, limit: 5 })
  assert.deepEqual(result.rows, [[1, 'a@example.test']])
})

test('duckdb reports missing files, missing drivers and pre-aborted calls cleanly', async (t) => {
  const { file, root } = await makeDuckDb(t, ['CREATE TABLE items (id BIGINT)'])
  await assert.rejects(
    () => describeDuckDbSource({ kind: 'duckdb', path: path.join(root, 'missing.duckdb') }),
    (error) => error.kind === 'not_found',
  )
  await assert.rejects(
    () => describeDuckDbSource({ kind: 'duckdb', path: file }, {
      loadDriver: async () => { throw new Error("Cannot find package '@duckdb/node-api'") },
    }),
    (error) => error.kind === 'driver_missing' && /@duckdb\/node-api/.test(error.message),
  )

  const controller = new AbortController()
  controller.abort()
  let loads = 0
  await assert.rejects(
    () => describeDuckDbSource({ kind: 'duckdb', path: file }, {
      signal: controller.signal,
      loadDriver: async () => { loads += 1; return {} },
    }),
    (error) => error.kind === 'cancelled',
  )
  await assert.rejects(
    () => runDuckDbQuery({ kind: 'duckdb', path: file }, 'SELECT 1', { signal: controller.signal }),
    (error) => error.kind === 'cancelled',
  )
  assert.equal(loads, 0)

  const invalid = path.join(root, 'not-a-database.duckdb')
  fs.writeFileSync(invalid, 'plain text, not DuckDB')
  await assert.rejects(
    () => describeDuckDbSource({ kind: 'duckdb', path: invalid }),
    (error) => error.kind === 'connection' && error.message.startsWith('Connection failed: '),
  )
})
