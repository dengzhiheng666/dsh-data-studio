import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { StudioError } from '../src/engine/errors.js';
import {
  listKinds,
  normalizeKind,
  describeExternalSource,
  runExternalQuery,
  ConnectorError,
  toJsonSafe,
  redactSecrets,
  MAX_QUERY_ROWS,
  MAX_SCHEMA_TABLES,
} from '../src/engine/connectors.js';

const require = createRequire(import.meta.url);
const DRIVER_PACKAGES = ['pg', 'mysql2', 'mssql', 'oracledb', 'trino-client'];

function loadedDrivers() {
  const cache = Object.keys(require.cache).map((file) => file.toLowerCase());
  return DRIVER_PACKAGES.filter((name) => cache.some((file) => file.includes(`${path.sep}node_modules${path.sep}${name}${path.sep}`)));
}

// ---------------------------------------------------------------------------
// Lazy loading, kinds, validation
// ---------------------------------------------------------------------------

test('importing connectors does not load any database driver', () => {
  assert.deepEqual(loadedDrivers(), []);
});

test('listKinds describes all five external connectors', () => {
  const kinds = listKinds();
  assert.deepEqual(kinds.map((entry) => entry.kind).sort(), ['mysql', 'oracle', 'postgres', 'sqlserver', 'trino']);
  const byKind = Object.fromEntries(kinds.map((entry) => [entry.kind, entry]));
  assert.equal(byKind.postgres.dialect, 'PostgreSQL');
  assert.equal(byKind.postgres.defaultPort, 5432);
  assert.equal(byKind.mysql.label, 'MySQL / MariaDB');
  assert.equal(byKind.mysql.defaultPort, 3306);
  assert.equal(byKind.sqlserver.dialect, 'T-SQL');
  assert.equal(byKind.sqlserver.defaultPort, 1433);
  assert.equal(byKind.oracle.dialect, 'Oracle SQL');
  assert.equal(byKind.oracle.defaultPort, 1521);
  assert.equal(byKind.trino.defaultPort, 8080);
  assert.equal(byKind.trino.package, 'trino-client');
  // returned metadata is a copy
  byKind.postgres.aliases.push('mutated');
  assert.ok(!listKinds().find((entry) => entry.kind === 'postgres').aliases.includes('mutated'));
  assert.deepEqual(loadedDrivers(), []);
});

test('normalizeKind accepts the KFW aliases', () => {
  assert.equal(normalizeKind('postgresql'), 'postgres');
  assert.equal(normalizeKind('PostgreSQL'), 'postgres');
  assert.equal(normalizeKind('mariadb'), 'mysql');
  assert.equal(normalizeKind('MariaDB'), 'mysql');
  assert.equal(normalizeKind('mssql'), 'sqlserver');
  assert.equal(normalizeKind('SQL Server'), 'sqlserver');
  assert.equal(normalizeKind('oracle'), 'oracle');
  assert.equal(normalizeKind('trino'), 'trino');
  assert.equal(normalizeKind('sqlite'), '');
  assert.equal(normalizeKind(''), '');
});

test('source validation rejects malformed descriptors before loading a driver', async () => {
  await assert.rejects(
    () => describeExternalSource(null),
    (error) => error instanceof ConnectorError && error.kind === 'validation',
  );
  await assert.rejects(
    () => describeExternalSource({ kind: 'sqlite' }),
    (error) => error instanceof ConnectorError && error.kind === 'validation' && /Unsupported external data source type: sqlite/.test(error.message),
  );
  await assert.rejects(
    () => describeExternalSource({ kind: 'postgres', port: 70000 }),
    (error) => error.kind === 'validation' && /port/.test(error.message) && /65535/.test(error.message),
  );
  await assert.rejects(
    () => describeExternalSource({ kind: 'mysql', port: 'not-a-port' }),
    (error) => error.kind === 'validation' && /port/.test(error.message),
  );
  await assert.rejects(
    () => describeExternalSource({ kind: 'trino', httpScheme: 'ftp' }),
    (error) => error.kind === 'validation' && /httpScheme/.test(error.message),
  );
  await assert.rejects(
    () => describeExternalSource({ kind: 'postgres', ssl: 'sometimes' }),
    (error) => error.kind === 'validation' && /ssl/.test(error.message),
  );
  await assert.rejects(
    () => describeExternalSource({ kind: 'postgres', queryTimeoutMs: -5 }),
    (error) => error.kind === 'validation' && /queryTimeoutMs/.test(error.message),
  );
  await assert.rejects(
    () => describeExternalSource({ kind: 'postgres' }, { signal: { aborted: false } }),
    (error) => error.kind === 'validation' && /signal/.test(error.message),
  );
  assert.deepEqual(loadedDrivers(), []);
});

test('runExternalQuery validates limit and validator options up front', async () => {
  let loads = 0;
  const loadDriver = async () => { loads += 1; throw new Error('must not load'); };
  for (const limit of [0, -1, 1.5, 'abc', NaN]) {
    await assert.rejects(
      () => runExternalQuery({ kind: 'postgres' }, 'SELECT 1', { limit, loadDriver }),
      (error) => error.kind === 'validation' && /limit/.test(error.message),
    );
  }
  await assert.rejects(
    () => runExternalQuery({ kind: 'postgres' }, 'SELECT 1', { validator: 'nope', loadDriver }),
    (error) => error.kind === 'validation' && /validator/.test(error.message),
  );
  await assert.rejects(
    () => runExternalQuery({ kind: 'postgres' }, 'SELECT 1', { timeoutMs: 0, loadDriver }),
    (error) => error.kind === 'validation' && /timeoutMs/.test(error.message),
  );
  assert.equal(loads, 0);
});

test('the default read-only validator rejects writes and multiple statements before loading a driver', async () => {
  let loads = 0;
  const loadDriver = async () => { loads += 1; return {}; };
  const badSql = [
    '',
    '   ',
    'DELETE FROM items',
    'UPDATE items SET x = 1',
    'SELECT 1; DROP TABLE items',
    'SELECT * INTO copied FROM items',
    'SELECT * FROM items FOR UPDATE',
    "SELECT /*!50000 1 */",
  ];
  for (const sql of badSql) {
    await assert.rejects(
      () => runExternalQuery({ kind: 'mysql' }, sql, { loadDriver }),
      (error) => error instanceof StudioError && error.kind === 'validation',
      `expected validation failure for: ${sql}`,
    );
  }
  assert.equal(loads, 0);
  assert.deepEqual(loadedDrivers(), []);
});

test('a rejecting custom validator is surfaced as validation and never reaches the driver', async () => {
  let loads = 0;
  const loadDriver = async () => { loads += 1; return {}; };
  await assert.rejects(
    () => runExternalQuery({ kind: 'postgres', password: 'top-secret-pw' }, 'SELECT 1', {
      loadDriver,
      validator: () => { throw new Error('Denied for top-secret-pw'); },
    }),
    (error) => error.kind === 'validation' && !error.message.includes('top-secret-pw') && error.message.includes('••••'),
  );
  await assert.rejects(
    () => runExternalQuery({ kind: 'postgres' }, 'SELECT 1', {
      loadDriver,
      validator: async () => ({ ok: false, error: 'Only reads are allowed.' }),
    }),
    (error) => error.kind === 'validation' && /Only reads are allowed/.test(error.message),
  );
  assert.equal(loads, 0);
});

test('toJsonSafe converts driver values into JSON-safe values', () => {
  const circular = { name: 'loop' };
  circular.self = circular;
  const binary = Buffer.alloc(200, 0xab);
  const value = toJsonSafe({
    big: 42n,
    huge: 9007199254740993n,
    date: new Date('2024-01-02T03:04:05.000Z'),
    invalidDate: new Date('not a date'),
    bytes: Buffer.from([0, 1, 255]),
    longBytes: binary,
    notFinite: Number.POSITIVE_INFINITY,
    nan: Number.NaN,
    undef: undefined,
    circular,
    nested: { list: [1n, new Date('2000-01-01T00:00:00.000Z'), Buffer.from('hi')] },
  });
  assert.equal(value.big, 42);
  assert.equal(value.huge, '9007199254740993');
  assert.equal(value.date, '2024-01-02T03:04:05.000Z');
  assert.equal(value.invalidDate, 'Invalid Date');
  assert.equal(value.bytes, '0x0001ff');
  assert.ok(value.longBytes.startsWith('0xabab'));
  assert.ok(value.longBytes.endsWith('…'));
  assert.equal(value.longBytes.length, 2 + 128 * 2 + 1);
  assert.equal(value.notFinite, 'Infinity');
  assert.equal(value.nan, 'NaN');
  assert.equal(value.undef, null);
  assert.deepEqual(value.circular, { name: 'loop', self: '[Circular]' });
  assert.deepEqual(value.nested.list, [1, '2000-01-01T00:00:00.000Z', '0x6869']);
  // JSON.stringify succeeds (BigInt/Buffer/Date would otherwise throw or be lossy)
  const text = JSON.stringify(value);
  assert.ok(text.includes('9007199254740993'));
  assert.equal(JSON.parse(text).circular.self, '[Circular]');
  assert.equal(toJsonSafe(null), null);
  assert.equal(toJsonSafe(undefined), null);
  assert.deepEqual(toJsonSafe(new Set([1, 2])), [1, 2]);
  assert.deepEqual(toJsonSafe(new Map([['a', 1n]])), { a: 1 });
});

test('redactSecrets masks literal passwords and DSN password fragments', () => {
  const text = redactSecrets(
    'login postgres://user:hunter2@example.test/db failed (password=hunter2, PWD=another-secret) super-secret-pw',
    { kind: 'postgres', password: 'super-secret-pw' },
  );
  assert.ok(!text.includes('hunter2'));
  assert.ok(!text.includes('another-secret'));
  assert.ok(!text.includes('super-secret-pw'));
  assert.ok(text.includes('postgres://user:••••@example.test/db'));
});

// ---------------------------------------------------------------------------
// Fake pg driver
// ---------------------------------------------------------------------------

function makePgFake({
  rows = [[1n, 'a'], [2n, 'b'], [3n, 'c']],
  schemaRows = [],
  constraintRows = [],
  version = '16.2 fixture',
  failConnect = null,
  failQuery = null,
  holdQuery = false,
  fields = [{ name: 'id', dataTypeID: 20 }, { name: 'label', dataTypeID: 25 }],
} = {}) {
  const calls = { constructed: 0, connects: 0, ends: 0, queries: [], configs: [], streamDestroyed: 0 };
  class FakeClient {
    constructor(config) {
      calls.constructed += 1;
      calls.configs.push(config);
      this.connection = { stream: { destroy: () => { calls.streamDestroyed += 1; } } };
    }

    on() { return this; }

    async connect() {
      calls.connects += 1;
      if (failConnect) throw failConnect;
      return this;
    }

    query(config) {
      const text = typeof config === 'string' ? config : config.text;
      calls.queries.push(text);
      if (holdQuery) return new Promise(() => {});
      if (failQuery) return Promise.reject(failQuery);
      if (text === 'SHOW server_version') {
        return Promise.resolve({ fields: [{ name: 'server_version', dataTypeID: 25 }], rows: [[version]] });
      }
      if (text.includes('information_schema.columns')) {
        return Promise.resolve({
          fields: [
            { name: 'table_schema', dataTypeID: 25 },
            { name: 'table_name', dataTypeID: 25 },
            { name: 'table_type', dataTypeID: 25 },
            { name: 'column_name', dataTypeID: 25 },
            { name: 'data_type', dataTypeID: 25 },
            { name: 'is_nullable', dataTypeID: 25 },
            { name: 'ordinal_position', dataTypeID: 23 },
            { name: 'udt_name', dataTypeID: 25 },
          ],
          rows: schemaRows,
        });
      }
      if (text.includes('table_constraints')) {
        return Promise.resolve({
          fields: [
            { name: 'table_schema', dataTypeID: 25 }, { name: 'table_name', dataTypeID: 25 },
            { name: 'column_name', dataTypeID: 25 }, { name: 'constraint_type', dataTypeID: 25 },
            { name: 'constraint_name', dataTypeID: 25 }, { name: 'ref_schema', dataTypeID: 25 },
            { name: 'ref_table', dataTypeID: 25 }, { name: 'ref_column', dataTypeID: 25 },
          ],
          rows: constraintRows,
        });
      }
      return Promise.resolve({ fields, rows });
    }

    async end() {
      calls.ends += 1;
    }
  }

  const loadDriver = async (moduleName) => {
    assert.equal(moduleName, 'pg');
    return { default: { Client: FakeClient, types: { builtins: { INT8: 20, TEXT: 25 } } } };
  };
  return { calls, loadDriver };
}

test('postgres describe returns normalized schema with pk / unique / fk metadata and closes the client', async () => {
  const schemaRows = [
    ['public', 'items', 'BASE TABLE', 'id', 'integer', 'NO', 1, 'int4'],
    ['public', 'items', 'BASE TABLE', 'email', 'text', 'YES', 2, 'text'],
    ['public', 'items', 'BASE TABLE', 'owner_id', 'integer', 'YES', 3, 'int4'],
    ['public', 'items', 'BASE TABLE', 'tag_a', 'text', 'YES', 4, 'text'],
    ['public', 'items', 'BASE TABLE', 'tag_b', 'text', 'YES', 5, 'text'],
    ['public', 'items', 'BASE TABLE', 'status', 'USER-DEFINED', 'YES', 6, 'item_status'],
    ['analytics', 'v_items', 'VIEW', 'id', 'integer', 'YES', 1, 'int4'],
  ];
  const constraintRows = [
    ['public', 'items', 'id', 'PRIMARY KEY', 'items_pkey', null, null, null],
    ['public', 'items', 'email', 'UNIQUE', 'items_email_key', null, null, null],
    ['public', 'items', 'tag_a', 'UNIQUE', 'items_tag_pair_key', null, null, null],
    ['public', 'items', 'tag_b', 'UNIQUE', 'items_tag_pair_key', null, null, null],
    ['public', 'items', 'owner_id', 'FOREIGN KEY', 'items_owner_fkey', 'public', 'owners', 'id'],
    ['public', 'not_loaded', 'x', 'PRIMARY KEY', 'ignored_pkey', null, null, null],
  ];
  const fake = makePgFake({ schemaRows, constraintRows });
  const result = await describeExternalSource({ kind: 'postgres', host: 'db.example', password: 'secret-password' }, { loadDriver: fake.loadDriver });
  assert.equal(result.ok, true);
  assert.equal(result.kind, 'postgres');
  assert.equal(result.dialect, 'PostgreSQL');
  assert.equal(result.serverVersion, '16.2 fixture');
  assert.equal(result.tableCount, 2);
  assert.deepEqual(result.warnings, []);
  assert.equal(result.truncated, false);
  assert.equal(typeof result.latencyMs, 'number');
  assert.deepEqual(result.tables.map((table) => `${table.schema}.${table.name}:${table.type}`), ['public.items:table', 'analytics.v_items:view']);

  const items = result.tables[0];
  assert.deepEqual(items.columns.map((column) => column.name), ['id', 'email', 'owner_id', 'tag_a', 'tag_b', 'status']);
  assert.equal(items.columns[0].pk, true);
  assert.equal(items.columns[0].nullable, false);
  assert.equal(items.columns[1].unique, true);
  assert.equal(items.columns[2].pk, false);
  assert.equal(items.columns[2].unique, undefined);
  assert.deepEqual(items.columns[2].fk, { ref_schema: 'public', ref_table: 'owners', ref_column: 'id' });
  // a composite UNIQUE must not mark either column as individually unique
  assert.equal(items.columns[3].unique, undefined);
  assert.equal(items.columns[4].unique, undefined);
  // USER-DEFINED types are shown with their udt_name
  assert.equal(items.columns[5].type, 'item_status');
  assert.equal(items.columns[0].position, undefined);

  assert.equal(fake.calls.constructed, 1);
  assert.equal(fake.calls.connects, 1);
  assert.equal(fake.calls.ends, 1);
  const config = fake.calls.configs[0];
  assert.equal(config.host, 'db.example');
  assert.equal(config.port, 5432);
  assert.equal(config.user, 'postgres');
  assert.equal(config.database, 'postgres');
  assert.equal(config.password, 'secret-password');
  assert.equal(config.query_timeout, 30000);
  assert.equal(config.statement_timeout, 30000);
  assert.ok(config.options.includes('default_transaction_read_only=on'));
  assert.ok(fake.calls.queries.some((sql) => sql.includes('information_schema.columns')));
  assert.ok(fake.calls.queries.some((sql) => sql.includes('information_schema.table_constraints')));
});

test('postgres query is validated, bounded, JSON-safe and closes its connection', async () => {
  const fake = makePgFake({ rows: [[1n, 'one'], [2n, 'two'], [3n, 'three']] });
  let seenContext = null;
  const result = await runExternalQuery(
    {
      kind: 'postgres', host: 'db.example', port: 5433, user: 'reader', password: 'secret-password',
      database: 'studio', ssl: true, trustCertificate: true, timeout: 5, queryTimeoutMs: 4321,
    },
    'SELECT id, label FROM things WHERE id > $1',
    {
      limit: 2,
      loadDriver: fake.loadDriver,
      validator: (sql, context) => { seenContext = context; return sql; },
    },
  );
  assert.deepEqual(seenContext, { dialect: 'postgres', kind: 'postgres' });
  assert.equal(result.ok, true);
  assert.deepEqual(result.columns, ['id', 'label']);
  assert.deepEqual(result.columnTypes, ['int8', 'text']);
  assert.deepEqual(result.rows, [[1, 'one'], [2, 'two']]);
  assert.equal(result.truncated, true);
  assert.equal(result.rowCount, 2);
  assert.equal(result.limit, 2);
  assert.equal(typeof result.elapsedMs, 'number');
  assert.ok(result.elapsedMs >= 0);
  assert.match(result.warning, /truncated/);
  // limit + 1 rows must be requested through a bounded subquery
  const userQuery = fake.calls.queries.at(-1);
  assert.ok(userQuery.includes('SELECT id, label FROM things WHERE id > $1'));
  assert.ok(userQuery.includes('LIMIT 3'));
  assert.equal(fake.calls.constructed, 1);
  assert.equal(fake.calls.ends, 1);
  const config = fake.calls.configs[0];
  assert.equal(config.host, 'db.example');
  assert.equal(config.port, 5433);
  assert.equal(config.user, 'reader');
  assert.equal(config.password, 'secret-password');
  assert.equal(config.database, 'studio');
  assert.equal(config.connectionTimeoutMillis, 5000);
  assert.equal(config.query_timeout, 4321);
  assert.equal(config.statement_timeout, 4321);
  assert.deepEqual(config.ssl, { rejectUnauthorized: false });
});

test('postgres accepts a custom validator return value and does not wrap non-SELECT statements', async () => {
  const fake = makePgFake({ rows: [[42, 'answer']], fields: [{ name: 'answer', dataTypeID: 23 }, { name: 'label', dataTypeID: 25 }] });
  const result = await runExternalQuery({ kind: 'postgres' }, 'anything the custom validator inspects', {
    limit: 10,
    loadDriver: fake.loadDriver,
    validator: async () => 'SELECT 42 AS answer, \'x\'::text AS label',
  });
  assert.deepEqual(result.rows, [[42, 'answer']]);
  const executed = fake.calls.queries.at(-1);
  assert.ok(executed.includes('SELECT 42 AS answer'));
  assert.ok(!executed.includes('anything the custom validator inspects'));
  assert.equal(fake.calls.ends, 1);

  // SHOW / EXPLAIN etc. are not SELECT-like and must be sent verbatim.
  const showFake = makePgFake();
  await runExternalQuery({ kind: 'postgres' }, 'SHOW search_path', {
    loadDriver: showFake.loadDriver,
    validator: (sql) => sql,
  });
  assert.equal(showFake.calls.queries.at(-1), 'SHOW search_path');
});

test('postgres query errors and connection errors are readable, redacted, and still close the client', async () => {
  const queryError = Object.assign(new Error('syntax error for password secret-pw'), { code: '42601' });
  const fakeQuery = makePgFake({ failQuery: queryError });
  await assert.rejects(
    () => runExternalQuery({ kind: 'postgres', password: 'secret-pw' }, 'SELECT broken', { loadDriver: fakeQuery.loadDriver }),
    (error) => error instanceof ConnectorError
      && error.kind === 'query'
      && error.message.startsWith('Query error: ')
      && !error.message.includes('secret-pw')
      && error.message.includes('••••'),
  );
  assert.equal(fakeQuery.calls.ends, 1);

  const fakeConnect = makePgFake({ failConnect: new Error('auth failed: password secret-pw') });
  await assert.rejects(
    () => describeExternalSource({ kind: 'postgres', password: 'secret-pw' }, { loadDriver: fakeConnect.loadDriver }),
    (error) => error.kind === 'connection'
      && error.message.startsWith('Connection failed: ')
      && !error.message.includes('secret-pw')
      && error.message.includes('••••'),
  );
  assert.equal(fakeConnect.calls.ends, 1);
});

test('driver import failures are reported as driver_missing', async () => {
  const notInstalled = Object.assign(new Error("Cannot find package 'pg' imported from ..."), { code: 'ERR_MODULE_NOT_FOUND' });
  await assert.rejects(
    () => runExternalQuery({ kind: 'postgres' }, 'SELECT 1', {
      loadDriver: async () => { throw notInstalled; },
    }),
    (error) => error.kind === 'driver_missing'
      && /pg/.test(error.message)
      && /node_modules/.test(error.message)
      && !/secret/.test(error.message),
  );
  assert.deepEqual(loadedDrivers(), []);
});

test('timeout and external AbortSignal cancel an in-flight postgres query and close the connection', async () => {
  const timedOutFake = makePgFake({ holdQuery: true });
  const timed = await runExternalQuery({ kind: 'postgres' }, 'SELECT pg_sleep(60)', {
    loadDriver: timedOutFake.loadDriver,
    timeoutMs: 25,
  }).catch((error) => error);
  assert.ok(timed instanceof ConnectorError);
  assert.equal(timed.kind, 'timeout');
  assert.match(timed.message, /timed out/);
  assert.equal(timedOutFake.calls.ends, 1);
  assert.ok(timedOutFake.calls.streamDestroyed >= 1);

  const abortFake = makePgFake({ holdQuery: true });
  const controller = new AbortController();
  const pending = runExternalQuery({ kind: 'postgres' }, 'SELECT pg_sleep(60)', {
    loadDriver: abortFake.loadDriver,
    signal: controller.signal,
  });
  setTimeout(() => controller.abort(), 20);
  const cancelled = await pending.catch((error) => error);
  assert.ok(cancelled instanceof ConnectorError);
  assert.equal(cancelled.kind, 'cancelled');
  assert.match(cancelled.message, /cancelled/);
  assert.equal(abortFake.calls.ends, 1);
});

test('a pre-aborted signal stops before the driver is loaded', async () => {
  const controller = new AbortController();
  controller.abort();
  let loads = 0;
  const loadDriver = async () => { loads += 1; return {}; };
  await assert.rejects(
    () => runExternalQuery({ kind: 'postgres' }, 'SELECT 1', { signal: controller.signal, loadDriver }),
    (error) => error.kind === 'cancelled',
  );
  await assert.rejects(
    () => describeExternalSource({ kind: 'postgres' }, { signal: controller.signal, loadDriver }),
    (error) => error.kind === 'cancelled',
  );
  assert.equal(loads, 0);
});

// ---------------------------------------------------------------------------
// Fake mysql2 driver
// ---------------------------------------------------------------------------

function makeMysqlFake({
  rows = [[1n, 'a'], [2n, 'b'], [3n, 'c']],
  fields = [{ name: 'id', columnType: 8 }, { name: 'label', columnType: 253 }],
  schemaRows = [],
  constraintRows = [],
  version = '8.4.0-fixture',
  streamError = null,
} = {}) {
  const calls = { created: 0, configs: [], setQueries: [], streamQueries: [], destroys: 0, ends: 0 };
  const raw = new EventEmitter();
  raw.destroyed = false;
  raw.destroy = () => { raw.destroyed = true; calls.destroys += 1; };

  function makeQueryStream(queryFields, queryRows) {
    const emitter = new EventEmitter();
    emitter.stream = () => {
      const stream = new Readable({ objectMode: true, read() {} });
      process.nextTick(() => {
        if (raw.destroyed) { stream.destroy(); return; }
        stream.emit('fields', queryFields);
        if (streamError) { stream.destroy(streamError); return; }
        for (const row of queryRows) {
          if (stream.destroyed) break;
          stream.push(row);
        }
        if (!stream.destroyed) stream.push(null);
      });
      return stream;
    };
    return emitter;
  }

  raw.query = (arg) => {
    const sql = typeof arg === 'string' ? arg : arg.sql;
    calls.streamQueries.push(sql);
    if (sql.includes('information_schema.columns')) {
      return makeQueryStream(
        ['table_schema', 'table_name', 'table_type', 'column_name', 'data_type', 'is_nullable', 'ordinal_position', 'column_type']
          .map((name) => ({ name, columnType: 253 })),
        schemaRows,
      );
    }
    if (sql.includes('table_constraints')) {
      return makeQueryStream(
        ['table_schema', 'table_name', 'column_name', 'constraint_type', 'constraint_name', 'ref_schema', 'ref_table', 'ref_column']
          .map((name) => ({ name, columnType: 253 })),
        constraintRows,
      );
    }
    return makeQueryStream(fields, rows);
  };

  const conn = new EventEmitter();
  conn.connection = raw;
  conn.query = async (sql) => {
    const text = typeof sql === 'string' ? sql : sql.sql;
    if (text.startsWith('SET ')) {
      calls.setQueries.push(text);
      return [{ affectedRows: 0 }, []];
    }
    if (text === 'SELECT VERSION() AS version') return [[{ version }], []];
    return [[], []];
  };
  conn.end = async () => { calls.ends += 1; raw.destroyed = true; };

  const createConnection = async (config) => {
    calls.created += 1;
    calls.configs.push(config);
    return conn;
  };
  const loadDriver = async (moduleName) => {
    assert.equal(moduleName, 'mysql2/promise');
    return { default: { createConnection } };
  };
  return { calls, loadDriver, raw };
}

test('mysql query streams at most limit + 1 rows, closes the socket, and maps mysql types', async () => {
  const fake = makeMysqlFake({ rows: [[1n, 'one'], [2n, 'two'], [3n, 'three'], [4n, 'four']] });
  const result = await runExternalQuery(
    { kind: 'mariadb', host: 'mysql.example', port: 3307, user: 'reader', password: 'secret-pw', database: 'shop', ssl: true },
    'SELECT id, label FROM items',
    { limit: 2, loadDriver: fake.loadDriver },
  );
  assert.equal(result.ok, true);
  assert.deepEqual(result.columns, ['id', 'label']);
  assert.deepEqual(result.columnTypes, ['BIGINT', 'VARCHAR']);
  assert.deepEqual(result.rows, [[1, 'one'], [2, 'two']]);
  assert.equal(result.truncated, true);
  assert.equal(result.rowCount, 2);
  assert.equal(fake.calls.created, 1);
  assert.deepEqual(fake.calls.setQueries, [
    'SET SESSION TRANSACTION READ ONLY',
    'SET SESSION MAX_EXECUTION_TIME=30000',
    "SET SESSION sql_mode = REPLACE(@@sql_mode, 'NO_BACKSLASH_ESCAPES', '')",
  ]);
  assert.equal(fake.calls.destroys, 1); // stopped early once limit + 1 rows had arrived
  assert.equal(fake.calls.ends, 0); // never reused; destroyed socket needs no graceful end
  assert.equal(fake.calls.streamQueries.at(-1), 'SELECT id, label FROM items');
  const config = fake.calls.configs[0];
  assert.equal(config.host, 'mysql.example');
  assert.equal(config.port, 3307);
  assert.equal(config.user, 'reader');
  assert.equal(config.password, 'secret-pw');
  assert.equal(config.database, 'shop');
  assert.equal(config.connectTimeout, 12000);
  assert.equal(config.supportBigNumbers, true);
  assert.equal(config.bigNumberStrings, false);
  assert.equal(config.dateStrings, true);
  assert.equal(config.multipleStatements, false);
  assert.deepEqual(config.ssl, { rejectUnauthorized: true });
});

test('mysql small results finish normally, close gracefully and convert 2-letter columns', async () => {
  const fake = makeMysqlFake({ rows: [[1n, 'only'], [2n, 'second']] });
  const result = await runExternalQuery({ kind: 'mysql' }, 'SELECT id, label FROM items', {
    limit: 10, loadDriver: fake.loadDriver,
  });
  assert.deepEqual(result.rows, [[1, 'only'], [2, 'second']]);
  assert.equal(result.truncated, false);
  assert.equal(result.warning, undefined);
  assert.equal(fake.calls.ends, 1);
  assert.equal(fake.calls.destroys, 0);
});

test('mysql describe reads information_schema via the stream and closes the connection', async () => {
  const schemaRows = [
    ['shop', 'items', 'BASE TABLE', 'id', 'bigint', 'NO', 1, 'bigint'],
    ['shop', 'items', 'BASE TABLE', 'email', 'varchar', 'YES', 2, 'varchar(255)'],
    ['shop', 'items', 'BASE TABLE', 'owner_id', 'bigint', 'YES', 3, 'bigint'],
    ['shop', 'items', 'BASE TABLE', 'a', 'varchar', 'YES', 4, 'varchar(10)'],
    ['shop', 'items', 'BASE TABLE', 'b', 'varchar', 'YES', 5, 'varchar(10)'],
    ['shop', 'items_view', 'VIEW', 'id', 'bigint', 'YES', 1, 'bigint'],
  ];
  const constraintRows = [
    ['shop', 'items', 'id', 'PRIMARY KEY', 'PRIMARY', null, null, null],
    ['shop', 'items', 'email', 'UNIQUE', 'items_email_key', null, null, null],
    ['shop', 'items', 'a', 'UNIQUE', 'items_ab_key', null, null, null],
    ['shop', 'items', 'b', 'UNIQUE', 'items_ab_key', null, null, null],
    ['shop', 'items', 'owner_id', 'FOREIGN KEY', 'items_owner_fk', 'shop', 'owners', 'id'],
  ];
  const fake = makeMysqlFake({ schemaRows, constraintRows });
  const result = await describeExternalSource({ kind: 'mysql', database: 'shop' }, { loadDriver: fake.loadDriver });
  assert.equal(result.kind, 'mysql');
  assert.equal(result.dialect, 'MySQL');
  assert.equal(result.serverVersion, '8.4.0-fixture');
  assert.equal(result.tableCount, 2);
  assert.deepEqual(result.tables.map((table) => `${table.schema}.${table.name}:${table.type}`), ['shop.items:table', 'shop.items_view:view']);
  const items = result.tables[0];
  assert.deepEqual(items.columns.map((column) => column.name), ['id', 'email', 'owner_id', 'a', 'b']);
  assert.equal(items.columns[0].pk, true);
  assert.equal(items.columns[0].nullable, false);
  assert.equal(items.columns[1].unique, true);
  assert.equal(items.columns[2].fk.ref_table, 'owners');
  assert.equal(items.columns[2].fk.ref_column, 'id');
  assert.equal(items.columns[3].unique, undefined);
  assert.equal(fake.calls.ends, 1);
});

test('mysql query errors are redacted and close the connection', async () => {
  const fake = makeMysqlFake({ streamError: new Error('boom SELECT denied using secret-pw') });
  await assert.rejects(
    () => runExternalQuery({ kind: 'mysql', password: 'secret-pw' }, 'SELECT id, label FROM items', { loadDriver: fake.loadDriver }),
    (error) => error.kind === 'query'
      && error.message.startsWith('Query error: ')
      && !error.message.includes('secret-pw')
      && error.message.includes('••••'),
  );
  assert.equal(fake.calls.ends, 1);
});

// ---------------------------------------------------------------------------
// Fake mssql driver
// ---------------------------------------------------------------------------

function makeMssqlFake({
  rows = [[1n, 'a'], [2n, 'b'], [3n, 'c']],
  fields = [{ name: 'id', type: { declaration: 'bigint', name: 'BigInt' } }, { name: 'label', type: { declaration: 'nvarchar', name: 'NVarChar' } }],
  schemaRows = [],
  keyRows = [],
  fkRows = [],
  version = 'Microsoft SQL Server 2022 fixture',
  streamError = null,
  connectError = null,
} = {}) {
  const calls = { constructed: 0, configs: [], queries: [], cancels: 0, closes: 0 };

  class FakeRequest extends EventEmitter {
    constructor() {
      super();
      this.stream = false;
      this.arrayRowMode = false;
      this.cancelled = false;
    }

    query(sql) {
      calls.queries.push(sql);
      if (!this.stream) {
        if (sql.includes('@@VERSION')) {
          return Promise.resolve({ recordset: [[version]], columns: [[{ name: 'version', type: { declaration: 'nvarchar' } }]] });
        }
        if (sql.includes('INFORMATION_SCHEMA.COLUMNS')) {
          return Promise.resolve({ recordset: schemaRows, columns: [schemaRows.length ? ['schema', 'table', 'type', 'column', 'data_type', 'nullable', 'ordinal'].map((name) => ({ name, type: { declaration: 'nvarchar' } })) : []] });
        }
        if (sql.includes('TABLE_CONSTRAINTS')) {
          return Promise.resolve({ recordset: keyRows, columns: [[]] });
        }
        if (sql.includes('sys.foreign_keys')) {
          return Promise.resolve({ recordset: fkRows, columns: [[]] });
        }
        return Promise.resolve({ recordset: rows, columns: [fields] });
      }
      process.nextTick(() => {
        if (this.cancelled) return;
        this.emit('recordset', fields);
        if (streamError) { this.emit('error', streamError); return; }
        for (const row of rows) {
          if (this.cancelled) break;
          this.emit('row', row);
        }
        if (!this.cancelled) this.emit('done', {});
      });
      return Promise.resolve();
    }

    cancel() {
      if (!this.cancelled) {
        this.cancelled = true;
        calls.cancels += 1;
      }
    }
  }

  class FakeConnectionPool extends EventEmitter {
    constructor(config) {
      super();
      calls.constructed += 1;
      calls.configs.push(config);
    }

    async connect() {
      if (connectError) throw connectError;
      return this;
    }

    request() { return new FakeRequest(); }

    async close() { calls.closes += 1; }
  }

  const loadDriver = async (moduleName) => {
    assert.equal(moduleName, 'mssql');
    return { default: { ConnectionPool: FakeConnectionPool } };
  };
  return { calls, loadDriver };
}

test('sqlserver query streams bounded rows, cancels the request, maps types and closes the pool', async () => {
  const fake = makeMssqlFake({ rows: [[1n, 'one'], [2n, 'two'], [3n, 'three'], [4n, 'four']] });
  const result = await runExternalQuery(
    { kind: 'mssql', host: 'sql.example', user: 'sa', password: 'secret-pw', database: 'warehouse', encrypt: false, trustCertificate: false },
    'SELECT id, label FROM dbo.items',
    { limit: 2, loadDriver: fake.loadDriver },
  );
  assert.equal(result.ok, true);
  assert.deepEqual(result.columns, ['id', 'label']);
  assert.deepEqual(result.columnTypes, ['bigint', 'nvarchar']);
  assert.deepEqual(result.rows, [[1, 'one'], [2, 'two']]);
  assert.equal(result.truncated, true);
  assert.equal(fake.calls.queries.at(-1), 'SELECT id, label FROM dbo.items');
  assert.equal(fake.calls.cancels, 1);
  assert.equal(fake.calls.closes, 1);
  const config = fake.calls.configs[0];
  assert.equal(config.server, 'sql.example');
  assert.equal(config.port, 1433);
  assert.equal(config.user, 'sa');
  assert.equal(config.password, 'secret-pw');
  assert.equal(config.database, 'warehouse');
  assert.equal(config.connectionTimeout, 12000);
  assert.equal(config.requestTimeout, 30000);
  assert.equal(config.arrayRowMode, true);
  assert.equal(config.pool.max, 1);
  assert.equal(config.options.encrypt, false);
  assert.equal(config.options.trustServerCertificate, false);
});

test('sqlserver describe reads INFORMATION_SCHEMA and sys.foreign_keys and closes the pool', async () => {
  const schemaRows = [
    ['dbo', 'orders', 'BASE TABLE', 'id', 'bigint', 'NO', 1],
    ['dbo', 'orders', 'BASE TABLE', 'customer_id', 'bigint', 'YES', 2],
    ['dbo', 'orders', 'BASE TABLE', 'code', 'nvarchar', 'YES', 3],
    ['dbo', 'orders_view', 'VIEW', 'id', 'bigint', 'YES', 1],
  ];
  const keyRows = [
    ['dbo', 'orders', 'id', 'PRIMARY KEY', 'PK_orders'],
    ['dbo', 'orders', 'code', 'UNIQUE', 'UQ_orders_code'],
  ];
  const fkRows = [
    ['dbo', 'orders', 'customer_id', 'FOREIGN KEY', 'FK_orders_customers', 'dbo', 'customers', 'id'],
  ];
  const fake = makeMssqlFake({ schemaRows, keyRows, fkRows });
  const result = await describeExternalSource({ kind: 'sqlserver', database: 'warehouse' }, { loadDriver: fake.loadDriver });
  assert.equal(result.kind, 'sqlserver');
  assert.equal(result.dialect, 'T-SQL');
  assert.equal(result.serverVersion, 'Microsoft SQL Server 2022 fixture');
  assert.equal(result.tableCount, 2);
  assert.deepEqual(result.tables.map((table) => `${table.schema}.${table.name}:${table.type}`), ['dbo.orders:table', 'dbo.orders_view:view']);
  const cols = result.tables[0].columns;
  assert.deepEqual(cols.map((column) => column.name), ['id', 'customer_id', 'code']);
  assert.equal(cols[0].pk, true);
  assert.equal(cols[0].nullable, false);
  assert.equal(cols[2].unique, true);
  assert.deepEqual(cols[1].fk, { ref_schema: 'dbo', ref_table: 'customers', ref_column: 'id' });
  assert.equal(fake.calls.closes, 1);
});

test('sqlserver query errors are redacted and still close the pool', async () => {
  const fake = makeMssqlFake({ streamError: new Error('Invalid object name; password secret-pw') });
  await assert.rejects(
    () => runExternalQuery({ kind: 'sqlserver', password: 'secret-pw' }, 'SELECT id, label FROM dbo.items', { loadDriver: fake.loadDriver }),
    (error) => error.kind === 'query' && error.message.startsWith('Query error: ') && !error.message.includes('secret-pw'),
  );
  assert.equal(fake.calls.closes, 1);

  const failed = makeMssqlFake({ connectError: new Error('Login failed for user sa secret-pw') });
  await assert.rejects(
    () => describeExternalSource({ kind: 'sqlserver', password: 'secret-pw' }, { loadDriver: failed.loadDriver }),
    (error) => error.kind === 'connection' && error.message.startsWith('Connection failed: ') && !error.message.includes('secret-pw'),
  );
  assert.equal(failed.calls.closes, 1);
});

// ---------------------------------------------------------------------------
// Fake oracledb driver
// ---------------------------------------------------------------------------

function makeOracleFake({
  rows = [[1n, 'a'], [2n, 'b'], [3n, 'c']],
  meta = [{ name: 'ID', dbType: 'DB_TYPE_NUMBER' }, { name: 'LABEL', dbType: 'DB_TYPE_VARCHAR' }],
  schemaRows = [],
  viewRows = [],
  constraintRows = [],
  version = 'Oracle Database 23ai fixture',
} = {}) {
  const calls = { connections: 0, configs: [], executes: [], breaks: 0, closes: 0 };
  const makeResultSet = (data) => {
    let offset = 0;
    return {
      async getRows(count) {
        const next = data.slice(offset, offset + count);
        offset += next.length;
        return next;
      },
      async close() {},
    };
  };
  class FakeConnection {
    constructor() { this.callTimeout = 0; }
    on() { return this; }

    async execute(sql, binds, options) {
      calls.executes.push({ sql, options });
      if (sql === 'SET TRANSACTION READ ONLY') return { metaData: [], rows: [] };
      if (sql.includes('v$version')) return { metaData: [{ name: 'BANNER', dbType: 'DB_TYPE_VARCHAR' }], resultSet: makeResultSet([[version]]) };
      if (sql.includes('all_tab_columns')) {
        return { metaData: [], resultSet: makeResultSet(schemaRows) };
      }
      if (sql.includes('all_views')) return { metaData: [], resultSet: makeResultSet(viewRows) };
      if (sql.includes('all_constraints')) return { metaData: [], resultSet: makeResultSet(constraintRows) };
      return { metaData: meta, resultSet: makeResultSet(rows) };
    }

    async break() { calls.breaks += 1; }
    async close() { calls.closes += 1; }
  }
  const oracledb = {
    OUT_FORMAT_ARRAY: 4002,
    async getConnection(config) {
      calls.connections += 1;
      calls.configs.push(config);
      return new FakeConnection();
    },
  };
  const loadDriver = async (moduleName) => {
    assert.equal(moduleName, 'oracledb');
    return { default: oracledb };
  };
  return { calls, loadDriver };
}

test('oracle query uses a bounded result set, sets read-only first, converts values and closes the connection', async () => {
  const fake = makeOracleFake({ rows: [[1n, 'one'], [2n, 'two'], [3n, 'three']] });
  const result = await runExternalQuery(
    { kind: 'oracle', host: 'ora.example', port: 1522, user: 'scott', password: 'tiger-pw', service: 'ORCLPDB1' },
    'SELECT id, label FROM orders',
    { limit: 2, loadDriver: fake.loadDriver },
  );
  assert.equal(result.ok, true);
  assert.deepEqual(result.columns, ['ID', 'LABEL']);
  assert.deepEqual(result.columnTypes, ['DB_TYPE_NUMBER', 'DB_TYPE_VARCHAR']);
  assert.deepEqual(result.rows, [[1, 'one'], [2, 'two']]);
  assert.equal(result.truncated, true);
  assert.equal(fake.calls.connections, 1);
  assert.equal(fake.calls.closes, 1);
  const config = fake.calls.configs[0];
  assert.equal(config.user, 'scott');
  assert.equal(config.password, 'tiger-pw');
  assert.equal(config.connectString, 'ora.example:1522/ORCLPDB1');
  assert.equal(config.connectTimeout, 12000);
  assert.equal(fake.calls.executes[0].sql, 'SET TRANSACTION READ ONLY');
  const userExecute = fake.calls.executes.at(-1);
  assert.equal(userExecute.sql, 'SELECT id, label FROM orders');
  assert.equal(userExecute.options.resultSet, true);
  assert.equal(userExecute.options.maxRows, 3);
  assert.equal(userExecute.options.outFormat, 4002);
});

test('oracle describe includes tables, views and constraints and closes the connection', async () => {
  const schemaRows = [
    ['SCOTT', 'ORDERS', 'ID', 'NUMBER', 'N', 1],
    ['SCOTT', 'ORDERS', 'CUSTOMER_ID', 'NUMBER', 'Y', 2],
    ['SCOTT', 'V_ORDERS', 'ID', 'NUMBER', 'Y', 1],
  ];
  const viewRows = [['SCOTT', 'V_ORDERS']];
  const constraintRows = [
    ['SCOTT', 'ORDERS', 'ID', 'P', 'PK_ORDERS', null, null, null],
    ['SCOTT', 'ORDERS', 'CUSTOMER_ID', 'R', 'FK_ORDERS_CUSTOMERS', 'SCOTT', 'CUSTOMERS', 'ID'],
  ];
  const fake = makeOracleFake({ schemaRows, viewRows, constraintRows });
  const result = await describeExternalSource({ kind: 'oracle', dsn: 'ora.example:1521/XE' }, { loadDriver: fake.loadDriver });
  assert.equal(result.kind, 'oracle');
  assert.equal(result.dialect, 'Oracle SQL');
  assert.equal(result.serverVersion, 'Oracle Database 23ai fixture');
  assert.equal(result.tableCount, 2);
  assert.deepEqual(result.tables.map((table) => `${table.name}:${table.type}`), ['ORDERS:table', 'V_ORDERS:view']);
  const orders = result.tables[0];
  assert.equal(orders.columns[0].pk, true);
  assert.equal(orders.columns[0].nullable, false);
  assert.equal(orders.columns[1].fk.ref_table, 'CUSTOMERS');
  assert.equal(result.tables[1].columns.length, 1);
  assert.equal(fake.calls.configs[0].connectString, 'ora.example:1521/XE');
  assert.equal(fake.calls.closes, 1);
});

// ---------------------------------------------------------------------------
// Fake trino-client driver
// ---------------------------------------------------------------------------

function makeTrinoFake({
  pages = null,
  tables = [],
  describeRows = {},
  version = 'Trino 450 fixture',
  userErrorPage = null,
} = {}) {
  const calls = { createOptions: [], queries: [], cancels: [], nextCalls: 0, basicAuth: [] };
  class FakeBasicAuth {
    constructor(username, password) {
      this.username = username;
      this.password = password;
      calls.basicAuth.push({ username, password });
    }
  }
  const client = {
    async query(sql) {
      calls.queries.push(sql);
      let resultPages;
      if (sql === 'SELECT version()') {
        resultPages = [{ id: 'q-version', columns: [{ name: '_col0', type: 'varchar' }], data: [[version]] }];
      } else if (sql === 'SHOW TABLES') {
        resultPages = [{ id: 'q-show', columns: [{ name: 'table_name', type: 'varchar' }], data: tables.map((name) => [name]) }];
      } else if (sql.startsWith('DESCRIBE ')) {
        const name = sql.slice('DESCRIBE '.length).replace(/^"|"$/g, '').replace(/""/g, '"');
        resultPages = [{
          id: `q-describe-${name}`,
          columns: [
            { name: 'Column', type: 'varchar' }, { name: 'Type', type: 'varchar' },
            { name: 'Extra', type: 'varchar' }, { name: 'Comment', type: 'varchar' },
          ],
          data: describeRows[name] || [],
        }];
      } else if (userErrorPage) {
        resultPages = [{ id: 'q-error', error: userErrorPage }];
      } else {
        resultPages = (pages || [{ id: 'q-user', columns: [{ name: 'id', type: 'bigint' }, { name: 'label', type: 'varchar' }], data: [] }])
          .map((page) => ({ ...page, data: Array.isArray(page.data) ? page.data.map((row) => [...row]) : page.data }));
      }
      // Emulate trino-client's QueryIterator: the first call returns the only
      // page with done:true for single-page results. For multi-page results the
      // last page is fetched with done:false and then repeated with done:true.
      let fetched = 0;
      let lastValue;
      return {
        async next() {
          calls.nextCalls += 1;
          if (!resultPages.length) return { value: undefined, done: true };
          if (fetched === 0) {
            fetched = 1;
            lastValue = resultPages[0];
            return { value: lastValue, done: resultPages.length === 1 };
          }
          if (fetched < resultPages.length) {
            lastValue = resultPages[fetched];
            fetched += 1;
            return { value: lastValue, done: false };
          }
          return { value: lastValue, done: true };
        },
      };
    },
    async cancel(id) { calls.cancels.push(id); },
  };
  const loadDriver = async (moduleName) => {
    assert.equal(moduleName, 'trino-client');
    return {
      default: { Trino: { create(options) { calls.createOptions.push(options); return client; } }, BasicAuth: FakeBasicAuth },
    };
  };
  return { calls, loadDriver };
}

test('trino query bounds pages, cancels the server query and reports columns', async () => {
  const pages = [
    { id: 'q-user', columns: [{ name: 'id', type: 'bigint' }, { name: 'label', type: 'varchar' }], data: [[1, 'one'], [2, 'two']] },
    { id: 'q-user', data: [[3, 'three'], [4, 'four']] },
  ];
  const fake = makeTrinoFake({ pages });
  const result = await runExternalQuery(
    { kind: 'trino', host: 'trino.example', port: 8443, user: 'analyst', password: 'secret-pw', catalog: 'iceberg', schema: 'analytics', httpScheme: 'https' },
    'SELECT id, label FROM orders',
    { limit: 2, loadDriver: fake.loadDriver },
  );
  assert.equal(result.ok, true);
  assert.deepEqual(result.columns, ['id', 'label']);
  assert.deepEqual(result.columnTypes, ['bigint', 'varchar']);
  assert.deepEqual(result.rows, [[1, 'one'], [2, 'two']]);
  assert.equal(result.truncated, true);
  assert.deepEqual(fake.calls.queries, ['SELECT version()', 'SELECT id, label FROM orders']);
  assert.deepEqual(fake.calls.cancels, ['q-user']);
  const options = fake.calls.createOptions[0];
  assert.equal(options.server, 'https://trino.example:8443');
  assert.equal(options.catalog, 'iceberg');
  assert.equal(options.schema, 'analytics');
  assert.equal(fake.calls.basicAuth.length, 1);
  assert.deepEqual(fake.calls.basicAuth[0], { username: 'analyst', password: 'secret-pw' });
  assert.equal(options.auth.username, 'analyst');
});

test('trino sends the X-Trino-User header when no password is set and honors configured catalog/schema defaults', async () => {
  const fake = makeTrinoFake({ pages: [{ id: 'q-user', columns: [{ name: 'n', type: 'bigint' }], data: [[7]] }] });
  const result = await runExternalQuery({ kind: 'trino', user: 'no-auth-user' }, 'SELECT 7 AS n', { loadDriver: fake.loadDriver });
  assert.deepEqual(result.rows, [[7]]);
  assert.equal(result.truncated, false);
  const options = fake.calls.createOptions[0];
  assert.equal(options.server, 'http://localhost:8080');
  assert.equal(options.catalog, 'hive');
  assert.equal(options.schema, 'default');
  assert.equal(options.auth, undefined);
  assert.equal(options.extraHeaders['X-Trino-User'], 'no-auth-user');
  assert.equal(fake.calls.cancels.length, 0);
});

test('trino final page repeated by QueryIterator is processed only once', async () => {
  const fake = makeTrinoFake({
    pages: [
      { id: 'q-dup', columns: [{ name: 'n', type: 'bigint' }], data: [[1], [2]] },
      { id: 'q-dup', data: [[3]] },
    ],
  });
  const result = await runExternalQuery({ kind: 'trino' }, 'SELECT n FROM t', { limit: 10, loadDriver: fake.loadDriver });
  assert.deepEqual(result.rows, [[1], [2], [3]]);
  assert.equal(result.truncated, false);
  assert.equal(fake.calls.cancels.length, 0);
});

test('trino describe lists tables and DESCRIBEs columns, and surfaces server query errors', async () => {
  const fake = makeTrinoFake({
    tables: ['orders', 'line_items'],
    describeRows: {
      orders: [['id', 'bigint', '', ''], ['total', 'decimal(10,2)', '', '']],
      line_items: [['id', 'bigint', '', ''], ['order_id', 'bigint', '', ''], ['qty', 'integer', '', '']],
    },
  });
  const result = await describeExternalSource({ kind: 'trino', catalog: 'iceberg', schema: 'analytics' }, { loadDriver: fake.loadDriver });
  assert.equal(result.kind, 'trino');
  assert.equal(result.dialect, 'Trino SQL');
  assert.equal(result.serverVersion, 'Trino 450 fixture');
  assert.equal(result.tableCount, 2);
  assert.deepEqual(result.tables.map((table) => `${table.schema}.${table.name}`), ['analytics.orders', 'analytics.line_items']);
  assert.deepEqual(result.tables[0].columns.map((column) => `${column.name}:${column.type}`), ['id:bigint', 'total:decimal(10,2)']);
  assert.equal(result.tables[0].columns[0].nullable, true);
  assert.equal(result.tables[0].columns[0].pk, false);
  assert.ok(fake.calls.queries.includes('SHOW TABLES'));
  assert.ok(fake.calls.queries.includes('DESCRIBE "orders"'));
  assert.ok(fake.calls.queries.includes('DESCRIBE "line_items"'));

  const failing = makeTrinoFake({
    userErrorPage: { errorName: 'SYNTAX_ERROR', message: 'line 1:1: mismatched input; secret-pw' },
  });
  await assert.rejects(
    () => runExternalQuery({ kind: 'trino', password: 'secret-pw' }, 'SELECT bad', { loadDriver: failing.loadDriver }),
    (error) => error.kind === 'query'
      && /SYNTAX_ERROR/.test(error.message)
      && error.message.startsWith('Query error: ')
      && !error.message.includes('secret-pw'),
  );
});

test('fake-driver tests never load the real database drivers', () => {
  assert.deepEqual(loadedDrivers(), []);
});
