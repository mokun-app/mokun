import { createHash } from "node:crypto";
import os from "node:os";
import path from "node:path";

export type ModelHostKind = "embeddings" | "reranker";

export interface ModelHostAddressInput {
  kind: ModelHostKind;
  /** What makes two runtimes share one host: the same build of the install, model worker and user. */
  identity: readonly string[];
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  tempRoot?: string;
  uid?: number;
}

/**
 * Where the shared model host of `kind` listens: a named pipe on Windows, else a
 * Unix socket in a directory only this user can open (macOS `TMPDIR` is already
 * per user; Linux prefers `XDG_RUNTIME_DIR`). The name carries a hash of the
 * identity, so two installs (or an isolated HOME) never talk to each other's
 * host, and the path stays far below the ~104-byte socket limit.
 */
export function modelHostAddress(input: ModelHostAddressInput): { address: string; dir?: string } {
  const platform = input.platform ?? process.platform;
  const env = input.env ?? process.env;
  const hash = createHash("sha256").update(input.identity.join("\0")).digest("hex").slice(0, 16);
  const name = `mokun-${input.kind}-${hash}`;
  if (platform === "win32") return { address: `\\\\.\\pipe\\${name}` };
  const uid = input.uid ?? (typeof process.getuid === "function" ? process.getuid() : 0);
  const base = (platform === "linux" && env.XDG_RUNTIME_DIR) || (input.tempRoot ?? os.tmpdir());
  const dir = path.join(base, `mokun-models-${uid}`);
  return { address: path.join(dir, `${name}.sock`), dir };
}

/** One JSON message per line: the framing both ends of a host connection speak. */
export function encodeModelHostMessage(message: unknown): string {
  return `${JSON.stringify(message)}\n`;
}

/** Splits a byte stream into messages; a line that is not JSON goes to `onBadLine`. */
export function modelHostMessageReader(
  onMessage: (message: Record<string, unknown>) => void,
  onBadLine: (line: string) => void
): (chunk: Buffer | string) => void {
  let buffered = "";
  return (chunk) => {
    buffered += chunk.toString();
    let end: number;
    while ((end = buffered.indexOf("\n")) >= 0) {
      const line = buffered.slice(0, end);
      buffered = buffered.slice(end + 1);
      if (!line) continue;
      let parsed: unknown;
      try {
        parsed = JSON.parse(line);
      } catch {
        onBadLine(line);
        continue;
      }
      if (parsed && typeof parsed === "object") onMessage(parsed as Record<string, unknown>);
      else onBadLine(line);
    }
  };
}
