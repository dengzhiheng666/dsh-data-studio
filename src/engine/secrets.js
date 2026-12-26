/**
 * Credential stripping and error redaction, ported from studio_data.py.
 *
 * This is deliberately conservative about what is written to disk or shown in
 * an error, but it is not a general-purpose secret scanner: callers should
 * also avoid accepting credentials in arbitrary fields.
 */

export const SECRET_KEYS = Object.freeze(new Set([
  "password", "pwd", "secret", "token", "apikey", "api_key",
  "credential", "credentials",
]));

export const DSN_KEYS = Object.freeze(new Set([
  "dsn", "connectionstring", "connection_string",
]));

export const MASK = "••••";

const DSN_URL_PASSWORD_RE = /(:\/\/[^/\s:@]+:)([^@\s/]+)(@)/gi;
const DSN_SLASH_PASSWORD_RE = /(?<![A-Za-z0-9_:/\\.-])([A-Za-z0-9_.-]+\/)([^@\s/:]+)(@)/g;
const DSN_KEY_PASSWORD_RE = /(\b(?:PWD|PASSWORD)\s*=\s*)([^;\s]+)/gi;

/** Mask passwords embedded in a DSN/connection string while retaining host/user. */
export function maskDsn(value) {
  let text = String(value ?? "");
  text = text.replace(DSN_KEY_PASSWORD_RE, (_match, prefix) => prefix + MASK);
  text = text.replace(DSN_URL_PASSWORD_RE, (_match, prefix, _password, suffix) => prefix + MASK + suffix);
  text = text.replace(DSN_SLASH_PASSWORD_RE, (_match, prefix, _password, suffix) => prefix + MASK + suffix);
  return text;
}

/** Return candidate password fragments found in a DSN/connection string. */
export function dsnSecrets(value) {
  const text = String(value ?? "");
  const found = [];
  for (const pattern of [DSN_URL_PASSWORD_RE, DSN_SLASH_PASSWORD_RE, DSN_KEY_PASSWORD_RE]) {
    pattern.lastIndex = 0;
    for (const match of text.matchAll(pattern)) {
      if (match[2]) found.push(match[2]);
    }
  }
  return found;
}

function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

/**
 * Strip credentials from arbitrary JSON-like values.
 * Unknown fields are preserved; inputs are never mutated.
 */
export function stripSecrets(value) {
  if (Array.isArray(value)) return value.map((item) => stripSecrets(item));
  if (value && typeof value === "object" && !ArrayBuffer.isView(value)) {
    // Only recurse into plain objects; Date/Buffer etc. are values, not state.
    const proto = Object.getPrototypeOf(value);
    if (proto === Object.prototype || proto === null) {
      const cleaned = {};
      for (const [key, item] of Object.entries(value)) {
        const name = String(key).toLowerCase();
        if (SECRET_KEYS.has(name)) continue;
        if (DSN_KEYS.has(name) && typeof item === "string") {
          cleaned[key] = maskDsn(item);
        } else {
          cleaned[key] = stripSecrets(item);
        }
      }
      return cleaned;
    }
  }
  return value;
}

/**
 * Redact a driver error message using a source descriptor.
 * Mirrors studio_data._redact: mask DSN-shaped fragments, then replace literal
 * password/DSN passwords of length >= 3, and clip to 1200 characters.
 */
export function redact(message, source) {
  let text = String(message ?? "");
  const src = source && typeof source === "object" ? source : {};
  const secrets = [];
  const password = src.password == null ? "" : String(src.password);
  if (password.length >= 3) secrets.push(password);
  for (const key of ["dsn", "connectionString", "connection_string", "connectionstring"]) {
    if (src[key]) secrets.push(...dsnSecrets(src[key]));
  }
  text = maskDsn(text);
  for (const secret of secrets) {
    if (secret && secret.length >= 3) text = text.split(secret).join("••••••");
  }
  return text.slice(0, 1200);
}

/**
 * Check whether a key is a credential key according to the KFW contract.
 * Exported for adapters which redact non-plain structures.
 */
export function isSecretKey(key) {
  return SECRET_KEYS.has(String(key).toLowerCase());
}

export { hasOwn as _hasOwn };

export default { stripSecrets, maskDsn, redact, dsnSecrets };
