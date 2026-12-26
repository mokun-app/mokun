/**
 * Bounded UTF-8 ready-line parser for the sidecar startup handshake.
 *
 * The CLI (`packages/host/src/gui-server.ts`) emits exactly one JSON line on
 * stdout: `{ port, pid, token, buildHash }`; diagnostics go to stderr. The
 * Rust `ready_line.rs` owner implements the same contract natively — this TS
 * mirror exists so the handshake is unit-testable in the web bundle and so
 * browser-mode diagnostics can validate fixtures. It holds no credentials
 * after parsing; callers must forward the token to the native layer only.
 */

export interface RuntimeStartupPayload {
  port: number;
  pid: number;
  token: string;
  buildHash: string;
}

/** Max bytes buffered before the parser fails closed (startup DoS bound). */
export const READY_LINE_MAX_BYTES = 64 * 1024;
/** Max milliseconds `ReadyLineBuffer.push` waits for a terminating newline (Rust `READY_LINE_CAP`). */
export const READY_LINE_TIMEOUT_MS = 300_000;

export type ReadyLineError =
  | { kind: "overflow" }
  | { kind: "timeout" }
  | { kind: "eof" }
  | { kind: "invalid"; message: string };

function isValidPayload(value: unknown): value is RuntimeStartupPayload {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.port === "number" &&
    Number.isInteger(v.port) &&
    v.port > 0 &&
    v.port <= 65535 &&
    typeof v.pid === "number" &&
    Number.isInteger(v.pid) &&
    v.pid > 0 &&
    typeof v.token === "string" &&
    v.token.length > 0 &&
    typeof v.buildHash === "string" &&
    v.buildHash.length > 0
  );
}

export function parseReadyLine(line: string): RuntimeStartupPayload {
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    throw new Error("ready line is not valid JSON");
  }
  if (!isValidPayload(parsed)) {
    throw new Error("ready line missing port/pid/token/buildHash");
  }
  return parsed;
}

/**
 * Incremental parser for fragmented stdout pipe reads. Push UTF-8 chunks;
 * resolves with the payload on the first complete line. Fails closed on
 * overflow, timeout, early EOF, or invalid JSON — never returns a partial.
 */
export class ReadyLineBuffer {
  private buffer = "";
  private byteLength = 0;
  private readonly startedAt = Date.now();

  push(chunk: string): RuntimeStartupPayload | null {
    this.byteLength += chunk.length;
    if (this.byteLength > READY_LINE_MAX_BYTES) {
      const err: ReadyLineError = { kind: "overflow" };
      throw new Error(`ready line ${err.kind}`);
    }
    if (Date.now() - this.startedAt > READY_LINE_TIMEOUT_MS) {
      const err: ReadyLineError = { kind: "timeout" };
      throw new Error(`ready line ${err.kind}`);
    }
    this.buffer += chunk;
    const newline = this.buffer.indexOf("\n");
    if (newline === -1) return null;
    const line = this.buffer.slice(0, newline).trim();
    this.buffer = this.buffer.slice(newline + 1);
    if (line.length === 0) return null;
    return parseReadyLine(line);
  }

  eof(): never {
    const err: ReadyLineError = { kind: "eof" };
    throw new Error(`ready line ${err.kind}: stream ended before newline`);
  }
}
