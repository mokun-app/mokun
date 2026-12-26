import path from "node:path";

const SESSION_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

export function isValidSessionId(value: unknown): value is string {
  return typeof value === "string" && SESSION_ID_RE.test(value);
}

export function assertValidSessionId(value: unknown): asserts value is string {
  if (!isValidSessionId(value)) {
    throw new Error("Invalid session ID");
  }
}

export function resolveSessionFilePath(directory: string, sessionId: string): string {
  assertValidSessionId(sessionId);
  const root = path.resolve(directory);
  const target = path.resolve(root, `${sessionId}.json`);
  if (path.dirname(target) !== root) throw new Error("Invalid session ID");
  return target;
}

/**
 * Append-only JSONL rollout beside the session snapshot (Codex-style event log).
 * Session JSON stays the UI projection; this stream is crash-recoverable history.
 */
export function resolveSessionEventsPath(directory: string, sessionId: string): string {
  assertValidSessionId(sessionId);
  const root = path.resolve(directory);
  const target = path.resolve(root, `${sessionId}.events.jsonl`);
  if (path.dirname(target) !== root) throw new Error("Invalid session ID");
  return target;
}
