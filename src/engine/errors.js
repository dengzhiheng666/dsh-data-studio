/**
 * Shared error types for the Data Studio engine.
 *
 * `kind` is part of the public contract (it is sent to the UI and used to
 * choose an HTTP/Remote error status). Keep the values aligned with the KFW
 * Python implementation.
 */

export class StudioError extends Error {
  /**
   * @param {string} message
   * @param {{kind?: string, detail?: unknown, cause?: unknown}} [options]
   */
  constructor(message, options = {}) {
    const { kind = "error", detail = null, cause } = options || {};
    super(String(message || "Data Studio error"), cause === undefined ? undefined : { cause });
    this.name = "StudioError";
    this.message = String(message || "Data Studio error");
    this.kind = String(kind || "error");
    this.detail = detail == null ? null : detail;
  }
}

export class AIError extends Error {
  /**
   * @param {string} message
   * @param {{kind?: string, detail?: unknown, cause?: unknown}} [options]
   */
  constructor(message, options = {}) {
    const { kind = "ai", detail = null, cause } = options || {};
    super(String(message || "The AI request failed."), cause === undefined ? undefined : { cause });
    this.name = "AIError";
    this.message = String(message || "The AI request failed.");
    this.kind = String(kind || "ai");
    this.detail = detail == null ? null : detail;
  }
}

// The Python implementation calls this AIError; some JS callers prefer AiError.
export { AIError as AiError };

/** HTTP status compatibility with server.py `_studio_error`. */
export function statusForError(error) {
  const kind = error && typeof error === "object" ? error.kind : undefined;
  if (kind === "not_found") return 404;
  if (kind === "provider" || kind === "auth" || kind === "rate_limit") return 502;
  return 400;
}

/** JSON-safe error payload for the transport layer. */
export function studioErrorPayload(error) {
  const source = error && typeof error === "object" ? error : {};
  const payload = {
    ok: false,
    error: source.message ? String(source.message) : String(error || "Unknown error"),
    kind: source.kind ? String(source.kind) : "error",
  };
  if (source.detail) payload.detail = String(source.detail).slice(0, 2000);
  return payload;
}

export function isStudioError(error) {
  return error instanceof StudioError || error instanceof AIError;
}

/** Convert an arbitrary thrown value into a StudioError, preserving its kind. */
export function asStudioError(error, fallbackMessage = "Data Studio error", fallbackKind = "error") {
  if (isStudioError(error)) return error;
  const message = error && error.message ? String(error.message) : String(error || fallbackMessage);
  return new StudioError(message || fallbackMessage, { kind: fallbackKind, cause: error });
}

export default { StudioError, AIError, AiError: AIError, statusForError, studioErrorPayload };
