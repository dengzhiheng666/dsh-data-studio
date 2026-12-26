/**
 * KFW Data Studio - pure Node external database connectors.
 *
 * Supported kinds: postgres, mysql (MySQL / MariaDB), sqlserver, oracle, trino.
 * The module is the JavaScript counterpart of `_connect_external`,
 * `_schema_external` and `_run_external` from the Python KFW studio_data.py.
 *
 * Design rules:
 *   - Drivers are imported lazily with dynamic `import()` only when a call needs
 *     them. Importing this module has no side effects and loads no driver.
 *   - Every call opens its own connection and closes it in `finally`.
 *   - Every SQL statement is passed through the injectable read-only validator
 *     (default: `validateReadSql` from ./sql-guard.js) before a connection is
 *     opened. The validator receives `(sql, { dialect, kind })`.
 *   - The session is put into read-only mode where the server supports it and
 *     result sets are bounded to `limit + 1` rows so `truncated` is accurate.
 *   - Driver error messages are redacted (passwords / DSN fragments) before
 *     they are surfaced. Credentials are never logged by this module.
 *
 * Error contract:
 *   Errors are instances of ConnectorError (a subclass of the shared
 *   StudioError). `error.kind` (also available as `error.code`) is one of
 *   `validation`, `driver_missing`, `connection`, `query`, `timeout`,
 *   `cancelled`, or `error`.
 *
 * Connection fields (KFW compatible):
 *   host, port, user, password, database, service, catalog, schema, dsn,
 *   encrypt, trustCertificate, httpScheme, ssl.
 *   - `dsn`: postgres (connection string), mysql (mysql:// URI), sqlserver
 *     (connection string), oracle (connect string / TNS), trino (HTTP(S) base URL).
 *   - `service`: Oracle service name; falls back to `database`.
 *   - `catalog` / `schema` / `httpScheme`: Trino.
 *   - `encrypt` (default true) / `trustCertificate` (default true): SQL Server.
 *   - `ssl` (boolean or TLS options object): postgres, mysql, trino.
 *   - `timeout`: connection timeout in seconds (default 12, clamped 3..120);
 *     `connectTimeoutMs` overrides it in milliseconds.
 *   - `queryTimeoutMs`: per-query / per-statement timeout (default 30000).
 *     `options.timeoutMs` overrides the overall deadline of one API call.
 */

import { StudioError } from './errors.js';
import { redact as redactSecretText } from './secrets.js';
import { validateReadSql, validateWritableSql, isDataWriteSql, scanSql } from './sql-guard.js';

export const MAX_QUERY_ROWS = 2000;
export const MAX_SCHEMA_TABLES = 240;
export const MAX_SCHEMA_COLUMNS = 2600;

const DEFAULT_LIMIT = 500;
const DEFAULT_QUERY_TIMEOUT_MS = 30_000;
const DEFAULT_DESCRIBE_TIMEOUT_MS = 120_000;
const DEFAULT_CONNECT_TIMEOUT_SECONDS = 12;
const MAX_TIMEOUT_MS = 3_600_000;
const PG_CONSTRAINT_LIMIT = 5000;

const KINDS = Object.freeze({
  postgres: {
    label: 'PostgreSQL',
    dialect: 'PostgreSQL',
    guardDialect: 'postgres',
    defaultPort: 5432,
    module: 'pg',
    packageName: 'pg',
    aliases: ['postgresql', 'pg'],
    defaults: { user: 'postgres', database: 'postgres' },
  },
  mysql: {
    label: 'MySQL / MariaDB',
    dialect: 'MySQL',
    guardDialect: 'mysql',
    defaultPort: 3306,
    module: 'mysql2/promise',
    packageName: 'mysql2',
    aliases: ['mariadb', 'maria'],
    defaults: { user: 'root', database: '' },
  },
  sqlserver: {
    label: 'SQL Server',
    dialect: 'T-SQL',
    guardDialect: 'sqlserver',
    defaultPort: 1433,
    module: 'mssql',
    packageName: 'mssql',
    aliases: ['mssql', 'tsql'],
    defaults: { user: '', database: 'master' },
  },
  oracle: {
    label: 'Oracle',
    dialect: 'Oracle SQL',
    guardDialect: 'oracle',
    defaultPort: 1521,
    module: 'oracledb',
    packageName: 'oracledb',
    aliases: ['oracledb'],
    defaults: { user: '', database: '' },
  },
  trino: {
    label: 'Trino',
    dialect: 'Trino SQL',
    guardDialect: 'trino',
    defaultPort: 8080,
    module: 'trino-client',
    packageName: 'trino-client',
    aliases: [],
    defaults: { user: 'kungfu-whale', database: '', catalog: 'hive', schema: 'default' },
  },
});

/** Concise error type used by the external connectors. */
export class ConnectorError extends StudioError {
  /**
   * @param {string} message
   * @param {{kind?: string, code?: string, sourceKind?: string, detail?: unknown, cause?: unknown}} [options]
   */
  constructor(message, options = {}) {
    const { kind = 'error', code, sourceKind, detail = null, cause } = options || {};
    const resolvedKind = kind || code || 'error';
    super(message, { kind: resolvedKind, detail, cause });
    this.name = 'ConnectorError';
    this.code = resolvedKind;
    if (sourceKind) this.connector = sourceKind;
  }
}

/**
 * Canonical connector kind for an alias ('postgresql' -> 'postgres', ...).
 * Returns an empty string for unknown kinds.
 * @param {unknown} kind
 * @returns {string}
 */
export function normalizeKind(kind) {
  const key = String(kind ?? '').trim().toLowerCase().replace(/[\s_-]+/g, '');
  switch (key) {
    case 'postgres':
    case 'postgresql':
    case 'pg':
      return 'postgres';
    case 'mysql':
    case 'mariadb':
    case 'maria':
      return 'mysql';
    case 'sqlserver':
    case 'mssql':
    case 'tsql':
      return 'sqlserver';
    case 'oracle':
    case 'oracledb':
      return 'oracle';
    case 'trino':
      return 'trino';
    default:
      return '';
  }
}

/**
 * Describe the supported external connector kinds for UI / configuration.
 * @returns {{kind: string, label: string, dialect: string, defaultPort: number, package: string, aliases: string[]}[]}
 */
export function listKinds() {
  return Object.entries(KINDS).map(([kind, meta]) => ({
    kind,
    label: meta.label,
    dialect: meta.dialect,
    defaultPort: meta.defaultPort,
    package: meta.packageName,
    aliases: [...meta.aliases],
  }));
}

/**
 * Redact credential material from a driver error message.
 * @param {unknown} message
 * @param {Record<string, unknown>} [source]
 * @returns {string}
 */
export function redactSecrets(message, source) {
  return redactSecretText(message, source);
}

// ---------------------------------------------------------------------------
// JSON-safe value conversion
// ---------------------------------------------------------------------------

const MAX_JSON_DEPTH = 8;
const MAX_JSON_ARRAY_ITEMS = 1000;
const MAX_JSON_OBJECT_KEYS = 200;
const MAX_BINARY_PREVIEW_BYTES = 128;
const MIN_SAFE_BIGINT = BigInt(Number.MIN_SAFE_INTEGER);
const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);

function bytesPreview(value) {
  let bytes;
  if (value instanceof ArrayBuffer) {
    bytes = new Uint8Array(value);
  } else if (ArrayBuffer.isView(value)) {
    bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  } else {
    bytes = new Uint8Array(value);
  }
  let hex = '';
  const end = Math.min(bytes.length, MAX_BINARY_PREVIEW_BYTES);
  for (let i = 0; i < end; i += 1) hex += bytes[i].toString(16).padStart(2, '0');
  return `0x${hex}${bytes.length > MAX_BINARY_PREVIEW_BYTES ? '…' : ''}`;
}

function defineOwn(target, key, value) {
  Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true });
}

/**
 * Convert a driver / Parquet value into a JSON-safe value.
 *  - bigint -> number when within the safe integer range, otherwise a string
 *  - Date -> ISO string
 *  - Buffer / Uint8Array / ArrayBuffer -> bounded "0x..." hex preview
 *  - nested arrays / maps / sets / plain objects -> recursive JSON-safe copies
 *  - NaN / Infinity -> their string form, undefined / functions -> null
 *  - circular references and excessive depth are replaced with markers
 * @param {unknown} value
 * @param {number} [_depth]
 * @returns {unknown}
 */
export function toJsonSafe(value, _depth = 0) {
  const seen = new WeakSet();

  const convert = (item, depth) => {
    if (item === null || item === undefined) return null;
    const type = typeof item;
    if (type === 'string' || type === 'boolean') return item;
    if (type === 'number') return Number.isFinite(item) ? item : String(item);
    if (type === 'bigint') {
      return item >= MIN_SAFE_BIGINT && item <= MAX_SAFE_BIGINT ? Number(item) : item.toString();
    }
    if (type === 'symbol' || type === 'function') return null;
    if (item instanceof Date) {
      const time = item.getTime();
      return Number.isFinite(time) ? item.toISOString() : String(item);
    }
    if (item instanceof ArrayBuffer || ArrayBuffer.isView(item)) return bytesPreview(item);
    if (depth >= MAX_JSON_DEPTH) return Array.isArray(item) ? `[Array(${item.length})]` : '[Object]';
    if (seen.has(item)) return '[Circular]';
    seen.add(item);
    try {
      if (Array.isArray(item)) {
        const limit = Math.min(item.length, MAX_JSON_ARRAY_ITEMS);
        const out = [];
        for (let i = 0; i < limit; i += 1) out.push(convert(item[i], depth + 1));
        if (item.length > MAX_JSON_ARRAY_ITEMS) {
          out.push(`… (${item.length - MAX_JSON_ARRAY_ITEMS} more items)`);
        }
        return out;
      }
      if (item instanceof Set) return convert(Array.from(item), depth + 1);
      if (item instanceof Map) {
        const out = {};
        let count = 0;
        for (const [key, entry] of item) {
          if (count >= MAX_JSON_OBJECT_KEYS) break;
          defineOwn(out, String(key), convert(entry, depth + 1));
          count += 1;
        }
        return out;
      }
      if (typeof item.toJSON === 'function') {
        let json;
        try {
          json = item.toJSON();
        } catch {
          json = undefined;
        }
        if (json !== item && json !== undefined) return convert(json, depth + 1);
      }
      const keys = Object.keys(item);
      if (keys.length === 0) {
        if (item.constructor && item.constructor !== Object) return String(item).slice(0, 20_000);
        return {};
      }
      const out = {};
      let count = 0;
      for (const key of keys) {
        if (count >= MAX_JSON_OBJECT_KEYS) break;
        defineOwn(out, key, convert(item[key], depth + 1));
        count += 1;
      }
      return out;
    } finally {
      seen.delete(item);
    }
  };

  return convert(value, _depth);
}

// ---------------------------------------------------------------------------
// Source / option validation
// ---------------------------------------------------------------------------

function isPlainObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function parseBoolean(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') {
    const key = value.trim().toLowerCase();
    if (['true', '1', 'yes', 'y', 'on'].includes(key)) return true;
    if (['false', '0', 'no', 'n', 'off'].includes(key)) return false;
  }
  return fallback;
}

function parsePositiveInt(value, field, kind, min, max) {
  const parsed = typeof value === 'number' ? value : Number(String(value).trim());
  if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new ConnectorError(`Invalid ${field}: expected an integer between ${min} and ${max}.`, {
      kind: 'validation',
      sourceKind: kind,
    });
  }
  return parsed;
}

function parseTimeoutMs(value, field, kind) {
  return parsePositiveInt(value, field, kind, 1, MAX_TIMEOUT_MS);
}

function normalizeSslField(value, kind) {
  if (value === undefined || value === null || value === '' || value === false) return false;
  if (value === true) return true;
  if (typeof value === 'string') {
    const key = value.trim().toLowerCase();
    if (['true', '1', 'yes', 'y', 'on', 'require', 'required'].includes(key)) return true;
    if (['false', '0', 'no', 'n', 'off', 'disable', 'disabled'].includes(key)) return false;
    throw new ConnectorError('Invalid "ssl" connection field: expected a boolean or an object of TLS options.', {
      kind: 'validation',
      sourceKind: kind,
    });
  }
  if (isPlainObject(value)) return { ...value };
  throw new ConnectorError('Invalid "ssl" connection field: expected a boolean or an object of TLS options.', {
    kind: 'validation',
    sourceKind: kind,
  });
}

/** Normalize and validate a KFW-compatible source descriptor. */
function normalizeSource(source) {
  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    throw new ConnectorError('A data source definition is required.', { kind: 'validation' });
  }
  const rawKind = source.kind == null ? '' : String(source.kind);
  const kind = normalizeKind(rawKind);
  if (!kind) {
    const shown = rawKind.trim() || 'unknown';
    throw new ConnectorError(
      `Unsupported external data source type: ${shown}. Supported kinds: postgres, mysql (MariaDB), sqlserver, oracle, trino.`,
      { kind: 'validation' },
    );
  }
  const meta = KINDS[kind];

  const textField = (key, fallback = '') => {
    const value = source[key];
    if (value === undefined || value === null) return fallback;
    if (typeof value === 'string') return value;
    if (typeof value === 'number' || typeof value === 'boolean') return String(value);
    throw new ConnectorError(`The "${key}" connection field must be text.`, { kind: 'validation', sourceKind: kind });
  };
  const nonEmptyField = (key, fallback = '') => {
    const value = textField(key, fallback);
    return value === '' ? fallback : value;
  };

  let port = meta.defaultPort;
  if (source.port !== undefined && source.port !== null && source.port !== '') {
    port = parsePositiveInt(source.port, 'port', kind, 1, 65535);
  }

  let connectTimeoutMs;
  if (source.connectTimeoutMs !== undefined && source.connectTimeoutMs !== null && source.connectTimeoutMs !== '') {
    connectTimeoutMs = parseTimeoutMs(source.connectTimeoutMs, 'connectTimeoutMs', kind);
  } else {
    let seconds = DEFAULT_CONNECT_TIMEOUT_SECONDS;
    if (source.timeout !== undefined && source.timeout !== null && source.timeout !== '') {
      const parsed = Number(source.timeout);
      if (!Number.isFinite(parsed)) {
        throw new ConnectorError('Invalid timeout: expected a number of seconds.', { kind: 'validation', sourceKind: kind });
      }
      seconds = Math.min(120, Math.max(3, parsed));
    }
    connectTimeoutMs = Math.round(seconds * 1000);
  }

  const queryTimeoutExplicit = source.queryTimeoutMs !== undefined && source.queryTimeoutMs !== null && source.queryTimeoutMs !== '';
  const queryTimeoutMs = queryTimeoutExplicit
    ? parseTimeoutMs(source.queryTimeoutMs, 'queryTimeoutMs', kind)
    : DEFAULT_QUERY_TIMEOUT_MS;

  const ssl = normalizeSslField(source.ssl, kind);
  const trustCertificate = parseBoolean(source.trustCertificate, kind === 'sqlserver');
  const encrypt = parseBoolean(source.encrypt, true);

  let httpScheme = textField('httpScheme', ssl ? 'https' : 'http').trim().toLowerCase();
  if (kind === 'trino') {
    if (httpScheme !== 'http' && httpScheme !== 'https') {
      throw new ConnectorError('Invalid httpScheme: expected "http" or "https".', {
        kind: 'validation',
        sourceKind: kind,
      });
    }
  }

  let password = '';
  if (source.password !== undefined && source.password !== null) {
    if (typeof source.password === 'string') password = source.password;
    else if (typeof source.password === 'number' || typeof source.password === 'boolean') password = String(source.password);
    else throw new ConnectorError('The "password" connection field must be text.', { kind: 'validation', sourceKind: kind });
  }

  return {
    kind,
    label: meta.label,
    dialect: meta.dialect,
    guardDialect: meta.guardDialect,
    module: meta.module,
    packageName: meta.packageName,
    host: textField('host', '').trim() || 'localhost',
    port,
    user: nonEmptyField('user', meta.defaults.user),
    password,
    database: nonEmptyField('database', meta.defaults.database),
    service: textField('service', '').trim(),
    catalog: nonEmptyField('catalog', meta.defaults.catalog ?? ''),
    schema: nonEmptyField('schema', meta.defaults.schema ?? ''),
    dsn: textField('dsn', '').trim(),
    encrypt,
    trustCertificate,
    ssl,
    httpScheme,
    connectTimeoutMs,
    queryTimeoutMs,
    queryTimeoutExplicit,
    accessMode: source.accessMode === 'readwrite' ? 'readwrite' : 'readonly',
  };
}

function normalizeCallOptions(options, fnName) {
  if (options === undefined || options === null) return {};
  if (typeof options !== 'object' || Array.isArray(options)) {
    throw new ConnectorError(`${fnName} options must be an object.`, { kind: 'validation' });
  }
  if (options.signal !== undefined && options.signal !== null
    && (typeof options.signal !== 'object'
      || typeof options.signal.aborted !== 'boolean'
      || typeof options.signal.addEventListener !== 'function'
      || typeof options.signal.removeEventListener !== 'function')) {
    throw new ConnectorError('options.signal must be an AbortSignal.', { kind: 'validation' });
  }
  return options;
}

/** TLS options for pg / mysql / trino, derived from `ssl` and `trustCertificate`. */
function buildTlsOptions(spec) {
  if (!spec.ssl) return undefined;
  if (spec.ssl === true) return { rejectUnauthorized: spec.trustCertificate !== true };
  const options = { ...spec.ssl };
  if (options.rejectUnauthorized === undefined && spec.trustCertificate === true) options.rejectUnauthorized = false;
  return options;
}

// ---------------------------------------------------------------------------
// Deadlines, cancellation and error mapping
// ---------------------------------------------------------------------------

function createCallContext({ signal, timeoutMs, label, operation, sourceKind }) {
  const controller = new AbortController();
  let timedOut = false;
  let timer = null;

  const onAbort = () => {
    try {
      controller.abort(signal?.reason);
    } catch {
      controller.abort();
    }
  };
  if (signal) {
    if (signal.aborted) onAbort();
    else signal.addEventListener('abort', onAbort, { once: true });
  }
  if (!controller.signal.aborted && Number.isFinite(timeoutMs) && timeoutMs > 0) {
    timer = setTimeout(() => {
      timedOut = true;
      try {
        controller.abort(new Error('timeout'));
      } catch {
        controller.abort();
      }
    }, timeoutMs);
  }

  const ctx = {
    signal: controller.signal,
    timeoutMs,
    label,
    operation,
    sourceKind,
    get timedOut() {
      return timedOut;
    },
    abortError() {
      if (timedOut) {
        return new ConnectorError(`${label} ${operation} timed out after ${timeoutMs} ms.`, {
          kind: 'timeout',
          sourceKind,
        });
      }
      return new ConnectorError(`${label} ${operation} was cancelled.`, { kind: 'cancelled', sourceKind });
    },
    throwIfAborted() {
      if (controller.signal.aborted) throw ctx.abortError();
    },
    cleanup() {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (signal) signal.removeEventListener('abort', onAbort);
    },
  };
  return ctx;
}

/**
 * Await a driver promise but reject as soon as the call context is aborted.
 * The original promise keeps a rejection handler attached, so a late driver
 * rejection after cancellation never becomes an unhandled rejection.
 */
function raceWithSignal(promise, ctx) {
  if (ctx.signal.aborted) {
    Promise.resolve(promise).catch(() => {});
    throw ctx.abortError();
  }
  return new Promise((resolve, reject) => {
    let settled = false;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      ctx.signal.removeEventListener('abort', onAbort);
      reject(ctx.abortError());
    };
    ctx.signal.addEventListener('abort', onAbort, { once: true });
    Promise.resolve(promise).then(
      (value) => {
        if (settled) return;
        settled = true;
        ctx.signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error) => {
        if (settled) return;
        settled = true;
        ctx.signal.removeEventListener('abort', onAbort);
        reject(error);
      },
    );
  });
}

/** Wait for a connect promise; if we abort first, close a connection that arrives late. */
async function abortableConnect(promise, ctx, cleanupLate) {
  try {
    return await raceWithSignal(promise, ctx);
  } catch (error) {
    Promise.resolve(promise).then(
      (value) => {
        try {
          Promise.resolve(cleanupLate(value)).catch(() => {});
        } catch {
          /* best effort */
        }
      },
      () => {},
    );
    throw error;
  }
}

function withTimeout(promise, ms) {
  let timer = null;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve(undefined), ms);
  });
  return Promise.race([Promise.resolve(promise), timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

function fireAndForget(value) {
  try {
    if (value && typeof value.then === 'function') value.catch(() => {});
  } catch {
    /* best effort */
  }
}

function isTimeoutLike(error) {
  if (!error || typeof error !== 'object') return false;
  const code = String(error.code ?? error.errno ?? '').toUpperCase();
  if (['ETIMEDOUT', 'ETIMEOUT', 'PROTOCOL_SEQUENCE_TIMEOUT', 'CONNECTION_TIMEOUT', 'TIMEOUT'].includes(code)) return true;
  const name = String(error.name || '');
  if (name === 'TimeoutError' || name === 'QueryReadTimeoutError') return true;
  if (typeof error.number === 'number' && error.number === -2) return true;
  const message = String(error.message || '');
  return /timed?\s*out|timeout|time out/i.test(message) || /ORA-01013|ORA-12170|ORA-03136/.test(message);
}

/** Convert an arbitrary driver / validation error into a readable ConnectorError. */
function mapError(error, { ctx, spec, phase }) {
  if (ctx && ctx.signal.aborted) {
    if (error instanceof ConnectorError && (error.kind === 'timeout' || error.kind === 'cancelled')) return error;
    return ctx.abortError();
  }
  if (error instanceof StudioError) return error;
  const rawMessage = error && typeof error === 'object' && error.message ? error.message : String(error ?? 'Unknown error');
  const message = redactSecretText(rawMessage, spec).trim() || 'Unknown driver error';
  const timeout = isTimeoutLike(error);
  let kind = 'error';
  let prefix = '';
  if (timeout) {
    kind = 'timeout';
  } else if (phase === 'connect') {
    kind = 'connection';
  } else if (phase === 'schema') {
    kind = 'query';
  } else if (phase === 'query') {
    kind = 'query';
  }
  if (phase === 'connect') prefix = 'Connection failed: ';
  else if (phase === 'schema') prefix = 'Could not read schema: ';
  else if (phase === 'query') prefix = 'Query error: ';
  return new ConnectorError(prefix + message, { kind, sourceKind: spec.kind, cause: error });
}

async function loadDriverFor(moduleName, spec, opts) {
  try {
    if (typeof opts.loadDriver === 'function') {
      return await opts.loadDriver(moduleName, { kind: spec.kind, label: spec.label });
    }
    return await import(moduleName);
  } catch (error) {
    if (error instanceof StudioError) throw error;
    const detail = error && error.message ? String(error.message) : String(error);
    const message = `The ${spec.label} connector needs the optional "${spec.packageName}" driver package in node_modules. Install the plugin dependencies and retry. (${redactSecretText(detail, spec)})`;
    throw new ConnectorError(message, { kind: 'driver_missing', sourceKind: spec.kind, cause: error });
  }
}

async function openSession(adapter, spec, ctx, opts) {
  try {
    return await adapter.connect(spec, ctx, opts);
  } catch (error) {
    throw mapError(error, { ctx, spec, phase: 'connect' });
  }
}

/** Validate and normalize SQL using the injected validator (default: read-only guard). */
async function validateSqlForExecution(validator, sql, context, spec) {
  let result;
  try {
    result = validator(sql, context);
    if (result && typeof result.then === 'function') result = await result;
  } catch (error) {
    if (error instanceof StudioError) {
      if (error.kind === 'validation') throw error;
      throw new ConnectorError(redactSecretText(error.message, spec), {
        kind: 'validation',
        sourceKind: spec.kind,
        cause: error,
      });
    }
    const message = error && typeof error === 'object' && error.message ? error.message : String(error);
    throw new ConnectorError(redactSecretText(message, spec) || 'The SQL query was rejected.', {
      kind: 'validation',
      sourceKind: spec.kind,
      cause: error,
    });
  }
  if (result && typeof result === 'object') {
    if (result.ok === false) {
      const message = result.error || result.message || 'The SQL query was rejected by the read-only validator.';
      throw new ConnectorError(redactSecretText(String(message), spec), {
        kind: 'validation',
        sourceKind: spec.kind,
      });
    }
    if (typeof result.sql === 'string') result = result.sql;
    else if (result.ok === true) result = undefined;
  }
  if (result === undefined || result === null || result === true) result = sql;
  if (typeof result !== 'string') {
    throw new ConnectorError('The SQL validator must return the validated SQL text.', {
      kind: 'validation',
      sourceKind: spec.kind,
    });
  }
  if (!result.trim()) {
    throw new ConnectorError('Enter a SQL query first.', { kind: 'validation', sourceKind: spec.kind });
  }
  return result;
}

function stripTrailingSemicolons(sql) {
  let text = String(sql ?? '').trim();
  const match = /;\s*$/.exec(text);
  if (match) text = text.slice(0, match.index).trimEnd();
  return text;
}

/**
 * PostgreSQL has no built-in row limit on the wire for simple queries. For
 * SELECT-like statements wrap the (already validated) statement in a bounded
 * subquery so the server never sends more than `maxRows` rows.
 */
function planPostgresSql(sql, maxRows) {
  const base = stripTrailingSemicolons(sql);
  let code = '';
  try {
    code = scanSql(base, { dialect: 'postgres' }).code.trim();
  } catch {
    code = '';
  }
  const keyword = (/^([A-Za-z]+)/.exec(code)?.[1] || '').toUpperCase();
  const selectLike = ['SELECT', 'WITH', 'VALUES', 'TABLE'].includes(keyword);
  if (!selectLike || code.includes(';')) return base;
  const bounded = Math.max(1, Math.trunc(Number(maxRows) || 1));
  return `SELECT * FROM (\n${base}\n) AS _kfw_q LIMIT ${bounded}`;
}

// ---------------------------------------------------------------------------
// Schema accumulation (mirrors the Python MAX_SCHEMA_* behaviour)
// ---------------------------------------------------------------------------

function createSchemaAccumulator() {
  return { tables: new Map(), columnCount: 0, truncated: false };
}

function schemaTableKey(schema, name) {
  return `${schema}\u0000${name}`;
}

function addSchemaTable(acc, schemaName, tableName, tableType = 'TABLE') {
  const schema = schemaName == null ? '' : String(schemaName);
  const name = tableName == null ? '' : String(tableName);
  if (!name) return null;
  const key = schemaTableKey(schema, name);
  const type = /VIEW/i.test(String(tableType || '')) ? 'view' : 'table';
  let table = acc.tables.get(key);
  if (!table) {
    if (acc.tables.size >= MAX_SCHEMA_TABLES) {
      acc.truncated = true;
      return null;
    }
    table = { schema, name, type, columns: [] };
    acc.tables.set(key, table);
  } else if (type === 'view') {
    table.type = 'view';
  }
  return table;
}

function addSchemaColumn(acc, table, { name, type, nullable, pk = false, unique = false, fk = null, position = null }) {
  if (!table || name == null || name === '') return null;
  if (acc.columnCount >= MAX_SCHEMA_COLUMNS) {
    acc.truncated = true;
    return null;
  }
  const column = {
    name: String(name),
    type: String(type ?? ''),
    nullable: nullable === null || nullable === undefined ? null : Boolean(nullable),
    pk: Boolean(pk),
  };
  if (unique) column.unique = true;
  if (fk) column.fk = fk;
  if (position !== null && position !== undefined) column.position = Number(position) || 0;
  table.columns.push(column);
  acc.columnCount += 1;
  return column;
}

function findSchemaColumn(table, name) {
  if (!table) return null;
  const wanted = String(name ?? '');
  let column = table.columns.find((item) => item.name === wanted);
  if (column) return column;
  const lower = wanted.toLowerCase();
  column = table.columns.find((item) => item.name.toLowerCase() === lower);
  return column || null;
}

function applyConstraints(acc, rows) {
  const uniqueGroups = new Map();
  for (const row of rows) {
    if (!row) continue;
    const table = acc.tables.get(schemaTableKey(String(row.schema ?? ''), String(row.table ?? '')));
    if (!table) continue;
    const type = String(row.type ?? '').trim().toUpperCase();
    const column = findSchemaColumn(table, row.column);
    if (!column) continue;
    if (type === 'PRIMARY KEY' || type === 'P') {
      column.pk = true;
    } else if (type === 'UNIQUE' || type === 'U') {
      const key = `${row.schema ?? ''}\u0000${row.table ?? ''}\u0000${row.constraint ?? row.column ?? ''}`;
      let group = uniqueGroups.get(key);
      if (!group) {
        group = { table, columns: new Set() };
        uniqueGroups.set(key, group);
      }
      group.columns.add(column.name);
    } else if (type === 'FOREIGN KEY' || type === 'R') {
      if (row.refTable && row.refColumn) {
        column.fk = {
          ref_schema: String(row.refSchema ?? row.schema ?? ''),
          ref_table: String(row.refTable),
          ref_column: String(row.refColumn),
        };
      }
    }
  }
  // A composite UNIQUE constraint does not make any single column unique.
  for (const group of uniqueGroups.values()) {
    if (group.columns.size !== 1) continue;
    const [columnName] = group.columns;
    const column = findSchemaColumn(group.table, columnName);
    if (column) column.unique = true;
  }
}

function finishSchema(acc) {
  const tables = Array.from(acc.tables.values());
  for (const table of tables) {
    table.columns.sort((left, right) => (left.position ?? 0) - (right.position ?? 0));
    for (const column of table.columns) delete column.position;
  }
  return { tables, truncated: acc.truncated };
}

function boolFromYesNo(value) {
  return String(value ?? '').trim().toUpperCase() === 'YES' || String(value ?? '').trim().toUpperCase() === 'Y';
}

// ---------------------------------------------------------------------------
// PostgreSQL
// ---------------------------------------------------------------------------

const PG_SCHEMA_SQL = [
  'SELECT c.table_schema, c.table_name, t.table_type, c.column_name, c.data_type,',
  '       c.is_nullable, c.ordinal_position, c.udt_name',
  'FROM information_schema.columns c',
  'JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name',
  "WHERE c.table_schema NOT IN ('pg_catalog', 'information_schema')",
  "  AND c.table_schema NOT LIKE 'pg_toast%' AND c.table_schema NOT LIKE 'pg_temp%'",
  'ORDER BY c.table_schema, c.table_name, c.ordinal_position',
  `LIMIT ${MAX_SCHEMA_COLUMNS + 1}`,
].join('\n');

const PG_CONSTRAINT_SQL = [
  'SELECT tc.table_schema, tc.table_name, kcu.column_name, tc.constraint_type, tc.constraint_name,',
  '       ccu.table_schema AS ref_schema, ccu.table_name AS ref_table, ccu.column_name AS ref_column',
  'FROM information_schema.table_constraints tc',
  'JOIN information_schema.key_column_usage kcu',
  '  ON kcu.constraint_name = tc.constraint_name',
  ' AND kcu.constraint_schema = tc.constraint_schema',
  ' AND kcu.table_schema = tc.table_schema',
  ' AND kcu.table_name = tc.table_name',
  'LEFT JOIN information_schema.referential_constraints rc',
  '  ON rc.constraint_schema = tc.constraint_schema AND rc.constraint_name = tc.constraint_name',
  'LEFT JOIN information_schema.key_column_usage ccu',
  '  ON ccu.constraint_schema = rc.unique_constraint_schema',
  ' AND ccu.constraint_name = rc.unique_constraint_name',
  ' AND ccu.ordinal_position = kcu.position_in_unique_constraint',
  "WHERE tc.constraint_type IN ('PRIMARY KEY', 'UNIQUE', 'FOREIGN KEY')",
  "  AND tc.table_schema NOT IN ('pg_catalog', 'information_schema')",
  "  AND tc.table_schema NOT LIKE 'pg_toast%' AND tc.table_schema NOT LIKE 'pg_temp%'",
  'ORDER BY tc.table_schema, tc.table_name, tc.constraint_type, tc.constraint_name, kcu.ordinal_position',
  `LIMIT ${PG_CONSTRAINT_LIMIT}`,
].join('\n');

const PG_FALLBACK_TYPES = new Map([
  [16, 'bool'], [17, 'bytea'], [18, 'char'], [19, 'name'], [20, 'int8'], [21, 'int2'], [23, 'int4'],
  [25, 'text'], [26, 'oid'], [114, 'json'], [700, 'float4'], [701, 'float8'], [1042, 'bpchar'],
  [1043, 'varchar'], [1082, 'date'], [1083, 'time'], [1114, 'timestamp'], [1184, 'timestamptz'],
  [1186, 'interval'], [1266, 'timetz'], [1560, 'bit'], [1562, 'varbit'], [1700, 'numeric'],
  [2950, 'uuid'], [3802, 'jsonb'],
]);

function buildPgTypeNames(pg, mod) {
  const names = new Map();
  const builtins = (pg && pg.types && pg.types.builtins) || (mod && mod.types && mod.types.builtins) || {};
  for (const [name, oid] of Object.entries(builtins)) {
    if (typeof oid === 'number') names.set(oid, String(name).toLowerCase());
  }
  for (const [oid, name] of PG_FALLBACK_TYPES) {
    if (!names.has(oid)) names.set(oid, name);
  }
  return names;
}

function buildPgConfig(spec) {
  const config = {
    connectionTimeoutMillis: spec.connectTimeoutMs,
    query_timeout: spec.queryTimeoutMs,
    statement_timeout: spec.queryTimeoutMs,
    application_name: 'dsh-data-studio',
    ...(spec.accessMode === 'readwrite' ? {} : { options: '-c default_transaction_read_only=on' }),
  };
  if (spec.dsn) {
    config.connectionString = spec.dsn;
  } else {
    config.host = spec.host;
    config.port = spec.port;
    config.user = spec.user;
    config.password = spec.password;
    config.database = spec.database;
  }
  const ssl = buildTlsOptions(spec);
  if (ssl) config.ssl = ssl;
  return config;
}

async function connectPostgres(spec, ctx, opts) {
  const mod = await loadDriverFor('pg', spec, opts);
  const pg = mod.default ?? mod;
  const Client = (pg && pg.Client) || mod.Client;
  if (typeof Client !== 'function') {
    throw new ConnectorError('The pg package did not expose a Client constructor.', {
      kind: 'driver_missing',
      sourceKind: 'postgres',
    });
  }
  const client = new Client(buildPgConfig(spec));
  // pg Client emits 'error' for broken idle connections. A listener keeps a
  // late socket error from becoming an uncaught EventEmitter error.
  if (typeof client.on === 'function') client.on('error', () => {});
  try {
    await abortableConnect(client.connect(), ctx, () => client.end().catch(() => {}));
  } catch (error) {
    if (!ctx.signal.aborted) {
      try {
        await client.end();
      } catch {
        /* best effort */
      }
    }
    throw error;
  }
  return { kind: 'postgres', client, typeNames: buildPgTypeNames(pg, mod) };
}

async function versionPostgres(session, ctx) {
  try {
    const result = await queryPostgres(session, 'SHOW server_version', 1, ctx);
    return result.rows[0]?.[0] == null ? '' : String(result.rows[0][0]);
  } catch (error) {
    if (ctx.signal.aborted) throw error;
    return '';
  }
}

async function queryPostgres(session, sql, maxRows, ctx) {
  const text = planPostgresSql(sql, maxRows);
  const query = session.client.query({ text, rowMode: 'array' });
  const onAbort = () => {
    try {
      // This connection is short-lived and never reused, so closing its socket
      // is the fastest, most reliable cancellation: the pending query rejects
      // and PostgreSQL notices the disconnect. (pg's Client.cancel expects a
      // second, unconnected Client instance, so it is not safe to call on the
      // active client itself.)
      session.aborted = true;
      const stream = session.client.connection && session.client.connection.stream;
      if (stream && typeof stream.destroy === 'function') stream.destroy();
      else if (typeof session.client.end === 'function') fireAndForget(session.client.end());
    } catch {
      /* the client is closed / ended by the caller's finally block */
    }
  };
  ctx.signal.addEventListener('abort', onAbort, { once: true });
  let result;
  try {
    result = await raceWithSignal(query, ctx);
  } finally {
    ctx.signal.removeEventListener('abort', onAbort);
  }
  const fields = Array.isArray(result?.fields) ? result.fields : [];
  const columns = fields.map((field, index) => String(field?.name ?? `column_${index + 1}`));
  const columnTypes = fields.map((field) => {
    const oid = field?.dataTypeID;
    return session.typeNames.get(oid) || (oid === undefined ? '' : `oid:${oid}`);
  });
  const rows = Array.isArray(result?.rows) ? result.rows : [];
  return { columns, columnTypes, rows, rowCount: typeof result?.rowCount === 'number' ? result.rowCount : undefined };
}

async function introspectPostgres(session, ctx) {
  const acc = createSchemaAccumulator();
  const schemaResult = await queryPostgres(session, PG_SCHEMA_SQL, MAX_SCHEMA_COLUMNS + 1, ctx);
  for (const row of schemaResult.rows) {
    const [schemaName, tableName, tableType, columnName, dataType, isNullable, ordinal, udtName] = row;
    const table = addSchemaTable(acc, schemaName, tableName, tableType);
    let type = String(dataType ?? '');
    if ((type === 'USER-DEFINED' || type === 'ARRAY') && udtName) type = String(udtName);
    addSchemaColumn(acc, table, {
      name: columnName,
      type,
      nullable: String(isNullable ?? '').toUpperCase() === 'YES',
      position: ordinal,
    });
  }
  try {
    const constraintResult = await queryPostgres(session, PG_CONSTRAINT_SQL, PG_CONSTRAINT_LIMIT, ctx);
    applyConstraints(acc, constraintResult.rows.map((row) => ({
      schema: row[0],
      table: row[1],
      column: row[2],
      type: row[3],
      constraint: row[4],
      refSchema: row[5],
      refTable: row[6],
      refColumn: row[7],
    })));
  } catch (error) {
    if (ctx.signal.aborted) throw error;
    /* constraint metadata is best effort */
  }
  return finishSchema(acc);
}

async function closePostgres(session) {
  if (session.aborted) {
    // The socket was already destroyed to abort a running query; do not wait
    // for an 'end' event that may have fired before end() attached its listener.
    try {
      fireAndForget(session.client.end());
    } catch {
      /* ignore */
    }
    return;
  }
  try {
    await withTimeout(session.client.end(), 2000);
  } catch {
    /* ignore close failures */
  }
}

// ---------------------------------------------------------------------------
// MySQL / MariaDB (streaming so we truly stop after limit + 1 rows)
// ---------------------------------------------------------------------------

const MYSQL_TYPE_NAMES = new Map([
  [0x00, 'DECIMAL'], [0x01, 'TINYINT'], [0x02, 'SMALLINT'], [0x03, 'INT'], [0x04, 'FLOAT'],
  [0x05, 'DOUBLE'], [0x06, 'NULL'], [0x07, 'TIMESTAMP'], [0x08, 'BIGINT'], [0x09, 'MEDIUMINT'],
  [0x0a, 'DATE'], [0x0b, 'TIME'], [0x0c, 'DATETIME'], [0x0d, 'YEAR'], [0x0e, 'DATE'],
  [0x0f, 'VARCHAR'], [0x10, 'BIT'], [0xf2, 'VECTOR'], [0xf5, 'JSON'], [0xf6, 'DECIMAL'],
  [0xf7, 'ENUM'], [0xf8, 'SET'], [0xf9, 'TINYBLOB'], [0xfa, 'MEDIUMBLOB'], [0xfb, 'LONGBLOB'],
  [0xfc, 'BLOB'], [0xfd, 'VARCHAR'], [0xfe, 'CHAR'], [0xff, 'GEOMETRY'],
]);

const MYSQL_SCHEMA_SQL = [
  'SELECT c.table_schema, c.table_name, t.table_type, c.column_name, c.data_type,',
  '       c.is_nullable, c.ordinal_position, c.column_type',
  'FROM information_schema.columns c',
  'JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name',
  "WHERE c.table_schema NOT IN ('information_schema', 'mysql', 'performance_schema', 'sys')",
  'ORDER BY c.table_schema, c.table_name, c.ordinal_position',
  `LIMIT ${MAX_SCHEMA_COLUMNS + 1}`,
].join('\n');

const MYSQL_CONSTRAINT_SQL = [
  'SELECT tc.table_schema, tc.table_name, kcu.column_name, tc.constraint_type, tc.constraint_name,',
  '       kcu.referenced_table_schema AS ref_schema, kcu.referenced_table_name AS ref_table,',
  '       kcu.referenced_column_name AS ref_column',
  'FROM information_schema.table_constraints tc',
  'JOIN information_schema.key_column_usage kcu',
  '  ON kcu.constraint_schema = tc.constraint_schema',
  ' AND kcu.constraint_name = tc.constraint_name',
  ' AND kcu.table_schema = tc.table_schema',
  ' AND kcu.table_name = tc.table_name',
  "WHERE tc.constraint_type IN ('PRIMARY KEY', 'UNIQUE', 'FOREIGN KEY')",
  "  AND tc.table_schema NOT IN ('information_schema', 'mysql', 'performance_schema', 'sys')",
  'ORDER BY tc.table_schema, tc.table_name, tc.constraint_name, kcu.ordinal_position',
  `LIMIT ${PG_CONSTRAINT_LIMIT}`,
].join('\n');

function buildMysqlConfig(spec) {
  const config = {
    connectTimeout: spec.connectTimeoutMs,
    charset: 'utf8mb4',
    supportBigNumbers: true,
    bigNumberStrings: false,
    dateStrings: true,
    decimalNumbers: false,
    multipleStatements: false,
  };
  if (spec.dsn) {
    config.uri = spec.dsn;
  } else {
    config.host = spec.host;
    config.port = spec.port;
    config.user = spec.user;
    config.password = spec.password;
    if (spec.database) config.database = spec.database;
  }
  const ssl = buildTlsOptions(spec);
  if (ssl) config.ssl = ssl;
  return config;
}

function mysqlFieldsInfo(fields, rows) {
  let names;
  let types;
  if (Array.isArray(fields) && fields.length) {
    names = fields.map((field, index) => String(field?.name ?? `column_${index + 1}`));
    types = fields.map((field) => {
      if (typeof field?.columnType === 'number') return MYSQL_TYPE_NAMES.get(field.columnType) || `type:${field.columnType}`;
      if (typeof field?.type === 'number') return MYSQL_TYPE_NAMES.get(field.type) || `type:${field.type}`;
      return '';
    });
  } else {
    const width = Array.isArray(rows?.[0]) ? rows[0].length : 0;
    names = Array.from({ length: width }, (_, index) => `column_${index + 1}`);
    types = names.map(() => '');
  }
  return { columns: names, columnTypes: types };
}

async function connectMysql(spec, ctx, opts) {
  const mod = await loadDriverFor('mysql2/promise', spec, opts);
  const mysql = mod.default ?? mod;
  const createConnection = mysql.createConnection || mod.createConnection;
  if (typeof createConnection !== 'function') {
    throw new ConnectorError('The mysql2 package did not expose createConnection.', {
      kind: 'driver_missing',
      sourceKind: 'mysql',
    });
  }
  let conn;
  try {
    const connecting = Promise.resolve().then(() => createConnection.call(mysql, buildMysqlConfig(spec)));
    conn = await abortableConnect(connecting, ctx, (late) => {
      try {
        late?.connection?.destroy?.();
      } catch {
        /* ignore */
      }
    });
  } catch (error) {
    throw error;
  }
  const raw = conn.connection || conn;
  if (typeof raw.on === 'function') raw.on('error', () => {});
  if (typeof conn.on === 'function') conn.on('error', () => {});
  const session = {
    kind: 'mysql',
    conn,
    raw,
    queryTimeoutMs: spec.queryTimeoutMs,
    connected: true,
  };
  // Session-level safety and execution caps. Every statement is best effort:
  // MariaDB and older MySQL releases may not know MAX_EXECUTION_TIME.
  const bestEffort = async (sql) => {
    try {
      await raceWithSignal(conn.query(sql), ctx);
    } catch (error) {
      if (ctx.signal.aborted) throw error;
    }
  };
  try {
    if (spec.accessMode !== 'readwrite') await bestEffort('SET SESSION TRANSACTION READ ONLY');
    await bestEffort(`SET SESSION MAX_EXECUTION_TIME=${Math.max(1, Math.floor(spec.queryTimeoutMs))}`);
    // Keep backslash escaping enabled so the lexical guard and the server agree
    // on string boundaries (same rationale as the Python connector).
    await bestEffort("SET SESSION sql_mode = REPLACE(@@sql_mode, 'NO_BACKSLASH_ESCAPES', '')");
  } catch (error) {
    // The connection was established but setup was cancelled/timed out before
    // it could be returned to the caller; close it here so it cannot leak.
    await closeMysql(session);
    throw error;
  }
  return session;
}

async function versionMysql(session, ctx) {
  try {
    const result = await raceWithSignal(session.conn.query('SELECT VERSION() AS version'), ctx);
    const rows = Array.isArray(result?.[0]) ? result[0] : [];
    const value = rows[0] && typeof rows[0] === 'object' ? (rows[0].version ?? Object.values(rows[0])[0]) : undefined;
    return value == null ? '' : String(value);
  } catch (error) {
    if (ctx.signal.aborted) throw error;
    return '';
  }
}

/**
 * Stream one MySQL query. Rows are returned as arrays. As soon as `maxRows`
 * rows have been read, the stream and the underlying connection are
 * destroyed, so the server cannot send (and mysql2 cannot buffer) more than
 * that many rows. The connection is never reused afterwards.
 */
function queryMysql(session, sql, maxRows, ctx) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let fields;
    const rows = [];
    let stream;
    let query;
    const cleanup = () => {
      ctx.signal.removeEventListener('abort', onAbort);
    };
    const finish = (error) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (error) reject(error);
      else resolve({ ...mysqlFieldsInfo(fields, rows), rows });
    };
    const stopConnection = () => {
      try {
        if (stream && !stream.destroyed) stream.destroy();
      } catch {
        /* ignore */
      }
      try {
        if (!session.raw.destroyed) session.raw.destroy();
        // BaseConnection.destroy() only half-closes; destroy the socket too so
        // the server stops streaming a large result immediately. The no-op
        // error listeners installed in connectMysql absorb any late errors.
        if (session.raw.stream && typeof session.raw.stream.destroy === 'function' && !session.raw.stream.destroyed) {
          session.raw.stream.destroy();
        }
      } catch {
        /* ignore */
      }
    };
    const onAbort = () => {
      stopConnection();
      finish(ctx.abortError());
    };
    try {
      query = session.raw.query({ sql, rowsAsArray: true });
      // Keep a permanent no-op listener: after an early stop (limit reached or
      // abort) the stream removes its own listeners, and a late driver error
      // must never become an uncaught EventEmitter 'error'.
      if (query && typeof query.on === 'function') query.on('error', () => {});
      stream = query.stream();
    } catch (error) {
      finish(error);
      return;
    }
    stream.on('fields', (value) => {
      if (!settled) fields = value;
    });
    stream.on('data', (row) => {
      if (settled) return;
      if (rows.length < maxRows) {
        rows.push(Array.isArray(row) ? row : Object.values(row || {}));
        if (rows.length >= maxRows) {
          stopConnection();
          finish();
        }
      }
    });
    stream.on('error', (error) => finish(error));
    stream.on('end', () => finish());
    stream.on('close', () => finish());
    if (ctx.signal.aborted) {
      onAbort();
      return;
    }
    ctx.signal.addEventListener('abort', onAbort, { once: true });
  });
}

async function introspectMysql(session, ctx) {
  const acc = createSchemaAccumulator();
  const schemaResult = await queryMysql(session, MYSQL_SCHEMA_SQL, MAX_SCHEMA_COLUMNS + 1, ctx);
  for (const row of schemaResult.rows) {
    const [schemaName, tableName, tableType, columnName, dataType, isNullable, ordinal] = row;
    const table = addSchemaTable(acc, schemaName, tableName, tableType);
    addSchemaColumn(acc, table, {
      name: columnName,
      type: dataType,
      nullable: String(isNullable ?? '').toUpperCase() === 'YES',
      position: ordinal,
    });
  }
  // If the schema query reached its cap, queryMysql stopped the stream early
  // and destroyed this short-lived connection. Skip constraint enrichment then.
  if (!session.raw.destroyed) {
    try {
      const constraintResult = await queryMysql(session, MYSQL_CONSTRAINT_SQL, PG_CONSTRAINT_LIMIT, ctx);
      applyConstraints(acc, constraintResult.rows.map((row) => ({
        schema: row[0],
        table: row[1],
        column: row[2],
        type: row[3],
        constraint: row[4],
        refSchema: row[5],
        refTable: row[6],
        refColumn: row[7],
      })));
    } catch (error) {
      if (ctx.signal.aborted) throw error;
      /* constraint metadata is best effort */
    }
  }
  return finishSchema(acc);
}

async function closeMysql(session) {
  if (!session || session.connected === false) return;
  session.connected = false;
  try {
    if (session.raw?.destroyed) return;
    await withTimeout(Promise.resolve(session.conn.end()), 2000);
  } catch {
    /* ignore close failures */
  } finally {
    try {
      if (!session.raw?.destroyed) session.raw?.destroy?.();
      if (session.raw?.stream && typeof session.raw.stream.destroy === 'function' && !session.raw.stream.destroyed) {
        session.raw.stream.destroy();
      }
    } catch {
      /* ignore */
    }
  }
}

// ---------------------------------------------------------------------------
// SQL Server (mssql / tedious), streaming with arrayRowMode
// ---------------------------------------------------------------------------

const MSSQL_SCHEMA_SQL = [
  `SELECT TOP (${MAX_SCHEMA_COLUMNS + 1}) c.TABLE_SCHEMA, c.TABLE_NAME, t.TABLE_TYPE, c.COLUMN_NAME, c.DATA_TYPE,`,
  '       c.IS_NULLABLE, c.ORDINAL_POSITION',
  'FROM INFORMATION_SCHEMA.COLUMNS c',
  'JOIN INFORMATION_SCHEMA.TABLES t ON t.TABLE_SCHEMA = c.TABLE_SCHEMA AND t.TABLE_NAME = c.TABLE_NAME',
  'ORDER BY c.TABLE_SCHEMA, c.TABLE_NAME, c.ORDINAL_POSITION',
].join('\n');

const MSSQL_KEY_CONSTRAINT_SQL = [
  `SELECT TOP (${MAX_SCHEMA_COLUMNS + 1}) tc.TABLE_SCHEMA, tc.TABLE_NAME, kcu.COLUMN_NAME, tc.CONSTRAINT_TYPE, tc.CONSTRAINT_NAME`,
  'FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS tc',
  'JOIN INFORMATION_SCHEMA.KEY_COLUMN_USAGE kcu',
  '  ON kcu.CONSTRAINT_NAME = tc.CONSTRAINT_NAME',
  ' AND kcu.CONSTRAINT_SCHEMA = tc.CONSTRAINT_SCHEMA',
  ' AND kcu.TABLE_SCHEMA = tc.TABLE_SCHEMA',
  ' AND kcu.TABLE_NAME = tc.TABLE_NAME',
  "WHERE tc.CONSTRAINT_TYPE IN ('PRIMARY KEY', 'UNIQUE')",
  'ORDER BY tc.TABLE_SCHEMA, tc.TABLE_NAME, tc.CONSTRAINT_NAME, kcu.ORDINAL_POSITION',
].join('\n');

const MSSQL_FK_SQL = [
  `SELECT TOP (${MAX_SCHEMA_COLUMNS + 1}) fk_schema.name AS table_schema, fk_table.name AS table_name, fk_col.name AS column_name,`,
  "       'FOREIGN KEY' AS constraint_type, fk.name AS constraint_name,",
  '       pk_schema.name AS ref_schema, pk_table.name AS ref_table, pk_col.name AS ref_column',
  'FROM sys.foreign_keys fk',
  'JOIN sys.foreign_key_columns fkc ON fkc.constraint_object_id = fk.object_id',
  'JOIN sys.tables fk_table ON fk_table.object_id = fk.parent_object_id',
  'JOIN sys.schemas fk_schema ON fk_schema.schema_id = fk_table.schema_id',
  'JOIN sys.columns fk_col ON fk_col.object_id = fkc.parent_object_id AND fk_col.column_id = fkc.parent_column_id',
  'JOIN sys.tables pk_table ON pk_table.object_id = fk.referenced_object_id',
  'JOIN sys.schemas pk_schema ON pk_schema.schema_id = pk_table.schema_id',
  'JOIN sys.columns pk_col ON pk_col.object_id = fkc.referenced_object_id AND pk_col.column_id = fkc.referenced_column_id',
  'ORDER BY fk_schema.name, fk_table.name, fk.name, fkc.constraint_column_id',
].join('\n');

function buildMssqlConfig(spec, ConnectionPool) {
  if (spec.dsn) {
    let parsed;
    try {
      parsed = typeof ConnectionPool.parseConnectionString === 'function'
        ? ConnectionPool.parseConnectionString(spec.dsn)
        : spec.dsn;
    } catch (error) {
      const detail = error && error.message ? error.message : String(error);
      throw new ConnectorError(`Invalid SQL Server connection string. ${redactSecretText(detail, spec)}`, {
        kind: 'validation',
        sourceKind: 'sqlserver',
      });
    }
    if (typeof parsed === 'string' || !parsed || typeof parsed !== 'object') return parsed;
    const config = {
      ...parsed,
      connectionTimeout: spec.connectTimeoutMs,
      requestTimeout: spec.queryTimeoutMs,
      arrayRowMode: true,
      pool: { ...(parsed.pool || {}), max: 1, min: 0 },
      options: { ...(parsed.options || {}) },
    };
    if (config.options.encrypt === undefined) config.options.encrypt = spec.encrypt;
    if (config.options.trustServerCertificate === undefined) config.options.trustServerCertificate = spec.trustCertificate;
    return config;
  }
  return {
    server: spec.host,
    port: spec.port,
    user: spec.user,
    password: spec.password,
    database: spec.database || 'master',
    connectionTimeout: spec.connectTimeoutMs,
    requestTimeout: spec.queryTimeoutMs,
    arrayRowMode: true,
    pool: { max: 1, min: 0, idleTimeoutMillis: 5000 },
    options: {
      encrypt: spec.encrypt,
      trustServerCertificate: spec.trustCertificate,
      enableArithAbort: true,
    },
  };
}

function mssqlFieldsInfo(columns) {
  const list = Array.isArray(columns) ? columns : [];
  return {
    columns: list.map((column, index) => String(column?.name ?? `column_${index + 1}`)),
    columnTypes: list.map((column) => {
      const type = column?.type;
      if (typeof type === 'string') return type;
      return String(type?.declaration ?? type?.name ?? '');
    }),
  };
}

async function connectSqlServer(spec, ctx, opts) {
  const mod = await loadDriverFor('mssql', spec, opts);
  const sql = mod.default ?? mod;
  const ConnectionPool = sql.ConnectionPool || mod.ConnectionPool;
  if (typeof ConnectionPool !== 'function') {
    throw new ConnectorError('The mssql package did not expose ConnectionPool.', {
      kind: 'driver_missing',
      sourceKind: 'sqlserver',
    });
  }
  const config = buildMssqlConfig(spec, ConnectionPool);
  const pool = new ConnectionPool(config);
  if (typeof pool.on === 'function') pool.on('error', () => {});
  try {
    await abortableConnect(pool.connect(), ctx, () => pool.close());
  } catch (error) {
    if (!ctx.signal.aborted) {
      try {
        await pool.close();
      } catch {
        /* best effort */
      }
    }
    throw error;
  }
  return { kind: 'sqlserver', sql, pool, requestTimeoutMs: spec.queryTimeoutMs };
}

async function versionSqlServer(session, ctx) {
  try {
    const result = await mssqlSimpleQuery(session, 'SELECT @@VERSION AS version', ctx);
    const value = result.rows?.[0]?.[0];
    return value == null ? '' : String(value);
  } catch (error) {
    if (ctx.signal.aborted) throw error;
    return '';
  }
}

/** Non-streaming request used for metadata / version queries (small result sets). */
async function mssqlSimpleQuery(session, sql, ctx) {
  const request = session.pool.request();
  request.arrayRowMode = true;
  const onAbort = () => {
    try {
      request.cancel();
    } catch {
      /* ignore */
    }
  };
  ctx.signal.addEventListener('abort', onAbort, { once: true });
  try {
    const result = await raceWithSignal(request.query(sql), ctx);
    const fields = Array.isArray(result?.columns) && Array.isArray(result.columns[0]) ? result.columns[0] : [];
    const rows = Array.isArray(result?.recordset) ? result.recordset : [];
    return { ...mssqlFieldsInfo(fields), fields, rows };
  } finally {
    ctx.signal.removeEventListener('abort', onAbort);
  }
}

/**
 * Stream a SQL Server request with arrayRowMode. Rows are arrays, which keeps
 * duplicate column names intact. When `maxRows` rows have been received the
 * request is cancelled; the pool is closed by the caller's finally block.
 */
function querySqlServer(session, sql, maxRows, ctx) {
  return new Promise((resolve, reject) => {
    let finished = false;
    let columns = [];
    const rows = [];
    let request;
    const cleanup = () => {
      ctx.signal.removeEventListener('abort', onAbort);
    };
    const finish = (error) => {
      if (finished) return;
      finished = true;
      cleanup();
      if (error) {
        reject(error);
        return;
      }
      const info = mssqlFieldsInfo(columns);
      if (!info.columns.length && rows.length) {
        const width = Array.isArray(rows[0]) ? rows[0].length : 0;
        info.columns = Array.from({ length: width }, (_, index) => `column_${index + 1}`);
        info.columnTypes = info.columns.map(() => '');
      }
      resolve({ ...info, rows });
    };
    const cancelRequest = () => {
      try {
        if (request && !finished) request.cancel();
      } catch {
        /* ignore */
      }
    };
    const onAbort = () => {
      cancelRequest();
      finish(ctx.abortError());
    };
    try {
      request = session.pool.request();
    } catch (error) {
      finish(error);
      return;
    }
    request.stream = true;
    request.arrayRowMode = true;
    request.on('recordset', (value) => {
      if (columns.length) return;
      columns = Array.isArray(value) ? value : Object.values(value || {});
    });
    request.on('row', (row) => {
      if (finished) return;
      if (rows.length < maxRows) {
        if (Array.isArray(row)) rows.push(row);
        else if (columns.length) rows.push(columns.map((column) => row?.[column?.name]));
        else rows.push(Object.values(row || {}));
        if (rows.length >= maxRows) {
          cancelRequest();
          finish();
        }
      }
    });
    request.on('error', (error) => finish(error));
    request.on('done', () => finish());
    if (ctx.signal.aborted) {
      onAbort();
      return;
    }
    ctx.signal.addEventListener('abort', onAbort, { once: true });
    try {
      const pending = request.query(sql);
      // In stream mode mssql reports query errors via the 'error' event and
      // resolves this promise; attach a rejection handler anyway so a late
      // internal rejection after cancellation can never be unhandled.
      if (pending && typeof pending.catch === 'function') pending.catch(() => {});
    } catch (error) {
      finish(error);
    }
  });
}

async function introspectSqlServer(session, ctx) {
  const acc = createSchemaAccumulator();
  const schemaResult = await mssqlSimpleQuery(session, MSSQL_SCHEMA_SQL, ctx);
  for (const row of schemaResult.rows) {
    const [schemaName, tableName, tableType, columnName, dataType, isNullable, ordinal] = row;
    const table = addSchemaTable(acc, schemaName, tableName, tableType);
    addSchemaColumn(acc, table, {
      name: columnName,
      type: dataType,
      nullable: boolFromYesNo(isNullable),
      position: ordinal,
    });
  }
  const constraints = [];
  try {
    const keyResult = await mssqlSimpleQuery(session, MSSQL_KEY_CONSTRAINT_SQL, ctx);
    for (const row of keyResult.rows) {
      constraints.push({ schema: row[0], table: row[1], column: row[2], type: row[3], constraint: row[4] });
    }
  } catch (error) {
    if (ctx.signal.aborted) throw error;
    /* constraint metadata is best effort */
  }
  try {
    const fkResult = await mssqlSimpleQuery(session, MSSQL_FK_SQL, ctx);
    for (const row of fkResult.rows) {
      constraints.push({
        schema: row[0], table: row[1], column: row[2], type: row[3], constraint: row[4],
        refSchema: row[5], refTable: row[6], refColumn: row[7],
      });
    }
  } catch (error) {
    if (ctx.signal.aborted) throw error;
    /* constraint metadata is best effort */
  }
  applyConstraints(acc, constraints);
  return finishSchema(acc);
}

async function closeSqlServer(session) {
  try {
    await withTimeout(Promise.resolve(session.pool.close()), 5000);
  } catch {
    /* ignore close failures */
  }
}

// ---------------------------------------------------------------------------
// Oracle (node-oracledb; resultSet.getRows bounds the fetched rows)
// ---------------------------------------------------------------------------

const ORACLE_COLUMNS_SQL = [
  'SELECT c.owner, c.table_name, c.column_name, c.data_type, c.nullable, c.column_id',
  'FROM all_tab_columns c',
  "WHERE c.owner = SYS_CONTEXT('USERENV','CURRENT_SCHEMA')",
  'ORDER BY c.table_name, c.column_id',
].join('\n');

const ORACLE_VIEWS_SQL = [
  'SELECT owner, view_name FROM all_views',
  "WHERE owner = SYS_CONTEXT('USERENV','CURRENT_SCHEMA')",
  'ORDER BY view_name',
].join('\n');

const ORACLE_CONSTRAINTS_SQL = [
  'SELECT c.owner, c.table_name, cc.column_name, c.constraint_type, c.constraint_name,',
  '       r.owner AS ref_owner, r.table_name AS ref_table, rcc.column_name AS ref_column',
  'FROM all_constraints c',
  'JOIN all_cons_columns cc',
  '  ON cc.owner = c.owner AND cc.constraint_name = c.constraint_name AND cc.table_name = c.table_name',
  'LEFT JOIN all_constraints r ON r.owner = c.r_owner AND r.constraint_name = c.r_constraint_name',
  'LEFT JOIN all_cons_columns rcc',
  '  ON rcc.owner = r.owner AND rcc.constraint_name = r.constraint_name AND rcc.position = cc.position',
  "WHERE c.owner = SYS_CONTEXT('USERENV','CURRENT_SCHEMA')",
  "  AND c.constraint_type IN ('P', 'U', 'R') AND c.status = 'ENABLED'",
  'ORDER BY c.table_name, c.constraint_name, cc.position',
].join('\n');

function buildOracleConnectString(spec) {
  if (spec.dsn) return spec.dsn;
  const service = spec.service || spec.database;
  return `${spec.host}:${spec.port}${service ? `/${service}` : ''}`;
}

async function connectOracle(spec, ctx, opts) {
  const mod = await loadDriverFor('oracledb', spec, opts);
  const oracledb = mod.default ?? mod;
  if (!oracledb || typeof oracledb.getConnection !== 'function') {
    throw new ConnectorError('The oracledb package did not expose getConnection.', {
      kind: 'driver_missing',
      sourceKind: 'oracle',
    });
  }
  let conn;
  try {
    const connecting = oracledb.getConnection({
      user: spec.user,
      password: spec.password,
      connectString: buildOracleConnectString(spec),
      connectTimeout: spec.connectTimeoutMs,
    });
    conn = await abortableConnect(connecting, ctx, (late) => late.close().catch(() => {}));
  } catch (error) {
    throw error;
  }
  try {
    conn.callTimeout = spec.queryTimeoutMs;
  } catch {
    /* callTimeout is supported by node-oracledb thin mode; ignore if unavailable */
  }
  if (typeof conn.on === 'function') conn.on('error', () => {});
  const session = { kind: 'oracle', oracledb, conn };
  // Read-only transaction for the lifetime of this short-lived connection.
  try {
    await oracleFetch(session, 'SET TRANSACTION READ ONLY', 1, ctx);
  } catch (error) {
    if (ctx.signal.aborted) {
      // Setup was cancelled after the connection was established; close it here.
      await closeOracle(session);
      throw error;
    }
    /* best effort (e.g. a server that already started a transaction) */
  }
  return session;
}

async function versionOracle(session, ctx) {
  try {
    const result = await oracleFetch(session, 'SELECT banner FROM v$version WHERE ROWNUM = 1', 1, ctx);
    const value = result.rows?.[0]?.[0];
    return value == null ? '' : String(value).slice(0, 500);
  } catch (error) {
    if (ctx.signal.aborted) throw error;
    return '';
  }
}

/**
 * Execute one Oracle statement with a bounded ResultSet. `maxRows` bounds both
 * the number of rows kept by the server-side ResultSet and the client fetch.
 */
async function oracleFetch(session, sql, maxRows, ctx) {
  const limit = Math.max(1, Math.trunc(Number(maxRows) || 1));
  const options = {
    resultSet: true,
    outFormat: session.oracledb.OUT_FORMAT_ARRAY,
    maxRows: limit,
    fetchArraySize: Math.max(1, Math.min(limit, 500)),
  };
  const onAbort = () => {
    try {
      const breaking = session.conn.break();
      fireAndForget(breaking);
    } catch {
      /* ignore */
    }
  };
  ctx.signal.addEventListener('abort', onAbort, { once: true });
  let result;
  try {
    result = await raceWithSignal(session.conn.execute(sql, [], options), ctx);
    const metaData = Array.isArray(result?.metaData) ? result.metaData : [];
    const resultSet = result?.resultSet;
    if (!resultSet) {
      return { metaData, rows: Array.isArray(result?.rows) ? result.rows : [] };
    }
    const rows = [];
    try {
      while (rows.length < limit) {
        const batch = await raceWithSignal(resultSet.getRows(limit - rows.length), ctx);
        if (!Array.isArray(batch) || batch.length === 0) break;
        rows.push(...batch);
      }
    } finally {
      try {
        await withTimeout(Promise.resolve(resultSet.close()), 1000);
      } catch {
        /* ignore result set close failures */
      }
    }
    return { metaData, rows };
  } finally {
    ctx.signal.removeEventListener('abort', onAbort);
  }
}

function oracleFieldsInfo(metaData) {
  const fields = Array.isArray(metaData) ? metaData : [];
  return {
    columns: fields.map((field, index) => String(field?.name ?? `column_${index + 1}`)),
    columnTypes: fields.map((field) => {
      const type = field?.dbType ?? field?.type;
      if (typeof type === 'string') return type;
      return String(type?.name ?? '');
    }),
  };
}

async function queryOracle(session, sql, maxRows, ctx) {
  const result = await oracleFetch(session, sql, maxRows, ctx);
  return { ...oracleFieldsInfo(result.metaData), rows: result.rows };
}

async function introspectOracle(session, ctx) {
  const acc = createSchemaAccumulator();
  const columnsResult = await oracleFetch(session, ORACLE_COLUMNS_SQL, MAX_SCHEMA_COLUMNS + 1, ctx);
  for (const row of columnsResult.rows) {
    const [owner, tableName, columnName, dataType, nullable, columnId] = row;
    const table = addSchemaTable(acc, owner, tableName, 'TABLE');
    addSchemaColumn(acc, table, {
      name: columnName,
      type: dataType,
      nullable: String(nullable ?? '').toUpperCase() === 'Y',
      position: columnId,
    });
  }
  try {
    const viewsResult = await oracleFetch(session, ORACLE_VIEWS_SQL, MAX_SCHEMA_TABLES + 1, ctx);
    for (const row of viewsResult.rows) addSchemaTable(acc, row[0], row[1], 'VIEW');
    if (viewsResult.rows.length > MAX_SCHEMA_TABLES) acc.truncated = true;
  } catch (error) {
    if (ctx.signal.aborted) throw error;
    /* view metadata is best effort */
  }
  try {
    const constraintsResult = await oracleFetch(session, ORACLE_CONSTRAINTS_SQL, PG_CONSTRAINT_LIMIT, ctx);
    applyConstraints(acc, constraintsResult.rows.map((row) => ({
      schema: row[0],
      table: row[1],
      column: row[2],
      type: row[3],
      constraint: row[4],
      refSchema: row[5],
      refTable: row[6],
      refColumn: row[7],
    })));
  } catch (error) {
    if (ctx.signal.aborted) throw error;
    /* constraint metadata is best effort */
  }
  return finishSchema(acc);
}

async function closeOracle(session) {
  try {
    await withTimeout(Promise.resolve(session.conn.close()), 3000);
  } catch {
    /* ignore close failures */
  }
}

// ---------------------------------------------------------------------------
// Trino (trino-client; QueryIterator pages, cancel on abort or truncation)
// ---------------------------------------------------------------------------

function trinoErrorMessage(payload) {
  if (!payload || typeof payload !== 'object') return 'Trino query failed';
  const name = payload.errorName || payload.errorType || payload.type || '';
  const message = payload.message ? String(payload.message) : 'Unknown Trino error';
  return name ? `Trino ${name}: ${message}` : `Trino query failed: ${message}`;
}

function enrichTrinoError(error) {
  if (error instanceof StudioError) return error;
  const payload = error?.response?.data?.error;
  if (payload && typeof payload === 'object') {
    const enriched = new Error(trinoErrorMessage(payload));
    enriched.cause = error;
    return enriched;
  }
  return error;
}

function trinoCancel(session, queryId) {
  if (!queryId) return;
  try {
    fireAndForget(session.client.cancel(queryId));
  } catch {
    /* best effort: the result is already in hand */
  }
}

async function connectTrino(spec, ctx, opts) {
  const mod = await loadDriverFor('trino-client', spec, opts);
  const trino = mod.default ?? mod;
  const Trino = trino.Trino || mod.Trino;
  const BasicAuth = trino.BasicAuth || mod.BasicAuth;
  if (!Trino || typeof Trino.create !== 'function') {
    throw new ConnectorError('The trino-client package did not expose Trino.create.', {
      kind: 'driver_missing',
      sourceKind: 'trino',
    });
  }
  let server;
  if (spec.dsn) {
    server = /^https?:\/\//i.test(spec.dsn) ? spec.dsn : `${spec.httpScheme}://${spec.dsn}`;
    server = server.replace(/\/+$/, '');
  } else {
    server = `${spec.httpScheme}://${spec.host}:${spec.port}`;
  }
  const options = {
    server,
    source: 'dsh-data-studio',
    catalog: spec.catalog || 'hive',
    schema: spec.schema || 'default',
  };
  if (spec.password) {
    if (typeof BasicAuth !== 'function') {
      throw new ConnectorError('The trino-client package did not expose BasicAuth for password authentication.', {
        kind: 'driver_missing',
        sourceKind: 'trino',
      });
    }
    options.auth = new BasicAuth(spec.user, spec.password);
  } else if (spec.user) {
    // trino-client only reads the user from BasicAuth or this header.
    options.extraHeaders = { 'X-Trino-User': spec.user };
  }
  const ssl = buildTlsOptions(spec);
  if (ssl) options.ssl = ssl;

  const client = Trino.create(options);
  const session = {
    kind: 'trino',
    client,
    server,
    catalog: options.catalog,
    schema: options.schema,
    serverVersion: '',
  };
  // Trino has no persistent connection; the version query doubles as the
  // connectivity / authentication check (same idea as Python's SELECT version()).
  const versionResult = await trinoRun(session, 'SELECT version()', 1, ctx);
  const versionValue = versionResult.rows?.[0]?.[0];
  session.serverVersion = versionValue == null ? '' : String(versionValue).slice(0, 500);
  return session;
}

/**
 * Run one Trino query. Pages are consumed one at a time; once `maxRows` rows
 * have been collected the iterator is abandoned and the server query is
 * cancelled. `trino-client`'s QueryIterator yields the final page together
 * with `done: true`, so every returned page is inspected, not just non-done ones.
 */
async function trinoRun(session, sql, maxRows, ctx) {
  let iterator;
  try {
    iterator = await raceWithSignal(session.client.query(sql), ctx);
  } catch (error) {
    throw enrichTrinoError(error);
  }
  let columns = [];
  const rows = [];
  let queryId = '';
  let cancelNeeded = false;
  let previousPage = null;
  try {
    while (true) {
      if (typeof iterator.next !== 'function') {
        throw new Error('trino-client returned an iterator without next().');
      }
      let step;
      try {
        step = await raceWithSignal(iterator.next(), ctx);
      } catch (error) {
        cancelNeeded = Boolean(queryId);
        throw enrichTrinoError(error);
      }
      if (!step || !step.value) {
        if (step?.done) break;
        continue;
      }
      const page = step.value;
      // trino-client's QueryIterator reports the final page once with
      // done:false and then again with done:true (the same object). Process
      // each page once, while still handling a single-page result, whose only
      // page is returned together with done:true.
      if (step.done && page === previousPage) break;
      previousPage = page;
      if (page.id) queryId = String(page.id);
      if (page.error) throw new Error(trinoErrorMessage(page.error));
      if (!columns.length && Array.isArray(page.columns) && page.columns.length) {
        columns = page.columns.map((column, index) => ({
          name: String(column?.name ?? `column_${index + 1}`),
          type: String(column?.type ?? ''),
        }));
      }
      const data = Array.isArray(page.data) ? page.data : [];
      let hitLimitInsidePage = false;
      for (let index = 0; index < data.length; index += 1) {
        if (rows.length >= maxRows) {
          hitLimitInsidePage = true;
          break;
        }
        rows.push(Array.isArray(data[index]) ? data[index] : [data[index]]);
      }
      if (rows.length >= maxRows) {
        cancelNeeded = hitLimitInsidePage || !step.done;
        break;
      }
      if (step.done) break;
    }
  } finally {
    if (cancelNeeded) trinoCancel(session, queryId);
  }
  if (!columns.length && rows.length) {
    const width = Array.isArray(rows[0]) ? rows[0].length : 0;
    columns = Array.from({ length: width }, (_, index) => ({ name: `column_${index + 1}`, type: '' }));
  }
  return {
    columns: columns.map((column) => column.name),
    columnTypes: columns.map((column) => column.type),
    rows,
  };
}

async function queryTrino(session, sql, maxRows, ctx) {
  return trinoRun(session, sql, maxRows, ctx);
}

function quoteTrinoIdentifier(name) {
  return `"${String(name).replace(/"/g, '""')}"`;
}

async function introspectTrino(session, ctx) {
  const acc = createSchemaAccumulator();
  const show = await trinoRun(session, 'SHOW TABLES', MAX_SCHEMA_TABLES + 1, ctx);
  let names = show.rows.map((row) => row?.[0]).filter((name) => name != null).map((name) => String(name));
  if (names.length > MAX_SCHEMA_TABLES) {
    acc.truncated = true;
    names = names.slice(0, MAX_SCHEMA_TABLES);
  }
  for (const name of names) {
    const table = addSchemaTable(acc, session.schema || '', name, 'TABLE');
    if (!table) continue;
    if (acc.columnCount >= MAX_SCHEMA_COLUMNS) {
      acc.truncated = true;
      break;
    }
    const remaining = MAX_SCHEMA_COLUMNS - acc.columnCount;
    let description;
    try {
      // One extra row tells us whether this table's column list was cut off.
      description = await trinoRun(session, `DESCRIBE ${quoteTrinoIdentifier(name)}`, remaining + 1, ctx);
    } catch (error) {
      if (ctx.signal.aborted) throw error;
      /* DESCRIBE may be unsupported or denied for an individual table */
      continue;
    }
    const rows = Array.isArray(description.rows) ? description.rows : [];
    if (rows.length > remaining) acc.truncated = true;
    for (let index = 0; index < rows.length; index += 1) {
      const row = rows[index] || [];
      addSchemaColumn(acc, table, {
        name: row[0],
        type: row[1],
        nullable: true,
        pk: false,
        position: index,
      });
    }
  }
  return finishSchema(acc);
}

async function closeTrino() {
  /* trino-client is stateless HTTP (axios); there is no connection to close. */
}

// ---------------------------------------------------------------------------
// Adapter table and public API
// ---------------------------------------------------------------------------

const ADAPTERS = Object.freeze({
  postgres: {
    dialect: 'PostgreSQL',
    guardDialect: 'postgres',
    connect: connectPostgres,
    version: versionPostgres,
    introspect: introspectPostgres,
    query: queryPostgres,
    close: closePostgres,
  },
  mysql: {
    dialect: 'MySQL',
    guardDialect: 'mysql',
    connect: connectMysql,
    version: versionMysql,
    introspect: introspectMysql,
    query: queryMysql,
    close: closeMysql,
  },
  sqlserver: {
    dialect: 'T-SQL',
    guardDialect: 'sqlserver',
    connect: connectSqlServer,
    version: versionSqlServer,
    introspect: introspectSqlServer,
    query: querySqlServer,
    close: closeSqlServer,
  },
  oracle: {
    dialect: 'Oracle SQL',
    guardDialect: 'oracle',
    connect: connectOracle,
    version: versionOracle,
    introspect: introspectOracle,
    query: queryOracle,
    close: closeOracle,
  },
  trino: {
    dialect: 'Trino SQL',
    guardDialect: 'trino',
    connect: connectTrino,
    version: async (session) => session.serverVersion || '',
    introspect: introspectTrino,
    query: queryTrino,
    close: closeTrino,
  },
});

/**
 * Open a fresh connection, read the server version and schema, and close it.
 *
 * @param {Record<string, unknown>} source KFW-compatible source descriptor (kind + connection fields).
 * @param {{signal?: AbortSignal, timeoutMs?: number, loadDriver?: (moduleName: string, context: {kind: string, label: string}) => Promise<any>}} [options]
 *   `loadDriver` is an optional dependency-injection seam used by tests; normal callers omit it.
 * @returns {Promise<{ok: true, kind: string, dialect: string, serverVersion: string, tables: {schema: string, name: string, type: 'table'|'view', columns: {name: string, type: string, nullable: boolean|null, pk: boolean, unique?: boolean, fk?: {ref_schema: string, ref_table: string, ref_column: string}}[]}[], tableCount: number, truncated: boolean, warnings: string[], latencyMs: number}>}
 */
export async function describeExternalSource(source, options = {}) {
  const started = Date.now();
  const opts = normalizeCallOptions(options, 'describeExternalSource');
  const spec = normalizeSource(source);
  const adapter = ADAPTERS[spec.kind];
  let timeoutMs;
  if (opts.timeoutMs !== undefined && opts.timeoutMs !== null && opts.timeoutMs !== '') {
    timeoutMs = parseTimeoutMs(opts.timeoutMs, 'timeoutMs', spec.kind);
  } else {
    timeoutMs = spec.queryTimeoutExplicit
      ? Math.max(spec.queryTimeoutMs, 1)
      : Math.max(DEFAULT_DESCRIBE_TIMEOUT_MS, spec.queryTimeoutMs);
  }
  const ctx = createCallContext({
    signal: opts.signal,
    timeoutMs,
    label: spec.label,
    operation: 'connection test',
    sourceKind: spec.kind,
  });
  let session = null;
  try {
    ctx.throwIfAborted();
    session = await openSession(adapter, spec, ctx, opts);
    ctx.throwIfAborted();
    let serverVersion = '';
    try {
      serverVersion = await adapter.version(session, ctx);
    } catch (error) {
      if (ctx.signal.aborted) throw error;
      /* version query is informational only (except Trino, which checks it in connect) */
    }
    ctx.throwIfAborted();
    let schema;
    try {
      schema = await adapter.introspect(session, ctx, spec);
    } catch (error) {
      throw mapError(error, { ctx, spec, phase: 'schema' });
    }
    const tables = Array.isArray(schema?.tables) ? schema.tables : [];
    const truncated = Boolean(schema?.truncated);
    const warnings = [];
    if (truncated) {
      warnings.push(`The schema is large; only the first ${MAX_SCHEMA_TABLES} tables / ${MAX_SCHEMA_COLUMNS} columns are shown.`);
    }
    return {
      ok: true,
      kind: spec.kind,
      dialect: adapter.dialect,
      serverVersion: String(serverVersion ?? '').slice(0, 500),
      tables,
      tableCount: tables.length,
      truncated,
      warnings,
      latencyMs: Date.now() - started,
    };
  } catch (error) {
    throw mapError(error, { ctx, spec, phase: 'query' });
  } finally {
    ctx.cleanup();
    if (session) {
      try {
        await adapter.close(session);
      } catch {
        /* close errors must not mask the primary result/error */
      }
    }
  }
}

/**
 * Run one validated read-only query on a fresh connection and close it again.
 *
 * @param {Record<string, unknown>} source
 * @param {string} sql
 * @param {{limit?: number, signal?: AbortSignal, timeoutMs?: number, validator?: (sql: string, context: {dialect: string, kind: string}) => string | {ok?: boolean, sql?: string, error?: string} | Promise<string | {ok?: boolean, sql?: string, error?: string} | undefined>, loadDriver?: Function}} [options]
 * @returns {Promise<{ok: true, columns: string[], columnTypes: string[], rows: unknown[][], truncated: boolean, elapsedMs: number, warning?: string, rowCount: number, limit: number}>}
 */
export async function runExternalQuery(source, sql, options = {}) {
  const opts = normalizeCallOptions(options, 'runExternalQuery');
  const spec = normalizeSource(source);
  const adapter = ADAPTERS[spec.kind];
  const writeAllowed = opts.allowWrite === true && spec.accessMode === 'readwrite';
  const validator = opts.validator === undefined || opts.validator === null
    ? (writeAllowed ? validateWritableSql : validateReadSql)
    : opts.validator;
  if (typeof validator !== 'function') {
    throw new ConnectorError('options.validator must be a function.', { kind: 'validation', sourceKind: spec.kind });
  }
  let limit = DEFAULT_LIMIT;
  if (opts.limit !== undefined && opts.limit !== null && opts.limit !== '') {
    const parsed = Number(opts.limit);
    if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed < 1) {
      throw new ConnectorError('Invalid limit: expected a positive integer.', { kind: 'validation', sourceKind: spec.kind });
    }
    limit = Math.min(parsed, MAX_QUERY_ROWS);
  }
  let queryTimeoutMs = spec.queryTimeoutMs;
  if (opts.timeoutMs !== undefined && opts.timeoutMs !== null && opts.timeoutMs !== '') {
    queryTimeoutMs = parseTimeoutMs(opts.timeoutMs, 'timeoutMs', spec.kind);
  }

  const rawSql = typeof sql === 'string' ? sql : String(sql ?? '');
  // Validation happens before any driver import or connection attempt.
  const validatedSql = await validateSqlForExecution(
    validator,
    rawSql,
    { dialect: adapter.guardDialect, kind: spec.kind },
    spec,
  );
  const executableSql = stripTrailingSemicolons(validatedSql);
  if (!executableSql) {
    throw new ConnectorError('Enter a SQL query first.', { kind: 'validation', sourceKind: spec.kind });
  }

  const started = Date.now();
  const ctx = createCallContext({
    signal: opts.signal,
    timeoutMs: queryTimeoutMs,
    label: spec.label,
    operation: 'query',
    sourceKind: spec.kind,
  });
  let session = null;
  try {
    ctx.throwIfAborted();
    session = await openSession(adapter, spec, ctx, opts);
    ctx.throwIfAborted();
    const result = await adapter.query(session, executableSql, limit + 1, ctx, spec);
    const rawColumns = Array.isArray(result?.columns) ? result.columns : [];
    const columns = rawColumns.map((name, index) => String(name ?? `column_${index + 1}`));
    const rawTypes = Array.isArray(result?.columnTypes) ? result.columnTypes : [];
    const columnTypes = columns.map((_, index) => String(rawTypes[index] ?? ''));
    const rawRows = Array.isArray(result?.rows) ? result.rows : [];
    const truncated = rawRows.length > limit;
    const rows = rawRows.slice(0, limit).map((row) => {
      const cells = Array.isArray(row) ? row : [row];
      return cells.map((value) => toJsonSafe(value));
    });
    const elapsedMs = Date.now() - started;
    const writeStatement = isDataWriteSql(executableSql, { dialect: spec.guardDialect });
    const rawAffected = result?.rowCount ?? result?.affectedRows ?? result?.rowsAffected;
    const affectedRows = writeStatement && rawAffected !== undefined && rawAffected !== null && Number.isFinite(Number(rawAffected))
      ? Number(rawAffected) : undefined;
    const response = {
      ok: true,
      columns,
      columnTypes,
      rows,
      truncated,
      elapsedMs,
      rowCount: rows.length,
      limit,
      mutated: writeStatement,
      ...(writeStatement ? { affectedRows: affectedRows ?? null } : {}),
    };
    if (truncated) response.warning = `Showing the first ${limit} rows; the result was truncated.`;
    return response;
  } catch (error) {
    throw mapError(error, { ctx, spec, phase: 'query' });
  } finally {
    ctx.cleanup();
    if (session) {
      try {
        await adapter.close(session);
      } catch {
        /* close errors must not mask the primary result/error */
      }
    }
  }
}

export default {
  listKinds,
  normalizeKind,
  describeExternalSource,
  runExternalQuery,
  redactSecrets,
  toJsonSafe,
  ConnectorError,
  MAX_QUERY_ROWS,
  MAX_SCHEMA_TABLES,
  MAX_SCHEMA_COLUMNS,
};
