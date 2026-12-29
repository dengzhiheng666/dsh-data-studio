import test from 'node:test';
import assert from 'node:assert/strict';
import { describeExternalSource } from '../src/engine/connectors.js';
import { StudioError } from '../src/engine/errors.js';

// This file deliberately loads the real driver packages (but never connects
// to a real database) to verify that every declared dependency is installed
// and exposes the entry points the adapters use.

test('installed driver packages expose the APIs used by the adapters', async () => {
  const pg = await import('pg');
  const pgApi = pg.default ?? pg;
  assert.equal(typeof pgApi.Client, 'function');

  const mysql = await import('mysql2/promise');
  const mysqlApi = mysql.default ?? mysql;
  assert.equal(typeof mysqlApi.createConnection, 'function');

  const mssql = await import('mssql');
  const mssqlApi = mssql.default ?? mssql;
  assert.equal(typeof mssqlApi.ConnectionPool, 'function');
  assert.equal(typeof mssqlApi.ConnectionPool.parseConnectionString, 'function');

  const oracle = await import('oracledb');
  const oracleApi = oracle.default ?? oracle;
  assert.equal(typeof oracleApi.getConnection, 'function');
  assert.equal(typeof oracleApi.OUT_FORMAT_ARRAY, 'number');

  const duckdb = await import('@duckdb/node-api');
  const duckdbApi = duckdb.default ?? duckdb;
  assert.equal(typeof duckdbApi.DuckDBInstance.create, 'function');

  const trino = await import('trino-client');
  const trinoApi = trino.default ?? trino;
  assert.equal(typeof trinoApi.Trino.create, 'function');
  assert.equal(typeof trinoApi.BasicAuth, 'function');

  const hyparquet = await import('hyparquet');
  assert.equal(typeof hyparquet.parquetRead, 'function');
  assert.equal(typeof hyparquet.asyncBufferFromFile, 'function');
  const compressors = await import('hyparquet-compressors');
  assert.equal(typeof (compressors.compressors ?? compressors.default?.compressors), 'object');

  const mdb = await import('mdb-reader');
  assert.equal(typeof (mdb.default ?? mdb), 'function');
});

test('each real driver fails gracefully against a closed local port (no real database needed)', async () => {
  const kinds = ['postgres', 'mysql', 'sqlserver', 'oracle', 'trino'];
  for (const kind of kinds) {
    const started = Date.now();
    let failure = null;
    try {
      await describeExternalSource(
        { kind, host: '127.0.0.1', port: 1, user: 'nobody', password: 'probe-secret-pw', database: 'nope', service: 'nope' },
        { timeoutMs: 5000 },
      );
    } catch (error) {
      failure = error;
    }
    assert.ok(failure, `${kind}: connecting to closed port 1 should fail`);
    assert.ok(failure instanceof StudioError, `${kind}: error should be a StudioError`);
    assert.ok(['connection', 'timeout'].includes(failure.kind), `${kind}: unexpected kind ${failure.kind}`);
    assert.ok(failure.message.length > 0, `${kind}: error message is empty`);
    assert.ok(!failure.message.includes('probe-secret-pw'), `${kind}: error leaked the password`);
    assert.ok(Date.now() - started < 5000, `${kind}: failure should respect the 5s call timeout`);
  }
});
