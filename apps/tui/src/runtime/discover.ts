/**
 * The code runtime of this folder, as `mokun runtime ensure` hands it out: the live one, or a
 * shared one it starts. The runtime is not this client's child; it ends on its own.
 */

import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { isRecord } from "../../../tauri-gui/src/domain/is-record.js";

import { readHealth, type RuntimeHealth } from "./health.js";
import type { RuntimeEndpoint } from "./transport.js";

export interface DiscoveredRuntime extends RuntimeEndpoint, RuntimeHealth {
  /** It was running before this client asked, so another window may be on it. */
  attached: boolean;
  /** What `ensure` wants said about it, such as a runtime of another build. */
  note: string | null;
}

/** What one `ensure` run printed. */
export interface EnsureRun {
  stdout: string;
  stderr: string;
}

/** `ensure` said why there is no runtime (`protocol_mismatch`, `start_failed`, `timeout`). */
export class EnsureError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message);
    this.name = "EnsureError";
  }
}

const NOTE_PREFIX = "mokun runtime ensure: ";

function hostBin(): string {
  const override = process.env.MOKUN_TUI_HOST_BIN;
  if (override) return override;
  // Walk up: this file sits at different depths as a source and as the built bundle.
  for (let dir = path.dirname(fileURLToPath(import.meta.url)); ; dir = path.dirname(dir)) {
    const candidate = path.join(dir, "packages/host/dist/bin.js");
    if (existsSync(candidate)) return candidate;
    if (dir === path.dirname(dir)) throw new Error("No Mokun runtime found next to the TUI");
  }
}

/** Runs `ensure`; a failed run still resolves, its stdout carries the reason. */
function runEnsure(workspace: string): Promise<EnsureRun> {
  const args = [hostBin(), "runtime", "ensure", "--workspace", workspace, "--mode", "code"];
  return new Promise((resolve, reject) => {
    execFile(process.execPath, args, (error, stdout, stderr) => {
      // A string code means the process never ran.
      if (error && typeof error.code === "string") reject(error);
      else resolve({ stdout, stderr });
    });
  });
}

function parsedLine(text: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(text);
    return isRecord(value) ? value : null;
  } catch {
    return null;
  }
}

/** The one JSON line of `ensure`: the runtime, or a throw with its reason. */
export function readEnsure(run: EnsureRun): DiscoveredRuntime {
  const said = run.stderr
    .split("\n")
    .filter((line) => line.startsWith(NOTE_PREFIX))
    .map((line) => line.slice(NOTE_PREFIX.length));
  const line = parsedLine(run.stdout.trim().split("\n").at(-1) ?? "");
  const failure = line && isRecord(line.error) ? line.error : null;
  if (failure) throw new EnsureError(String(failure.code), String(failure.message));
  if (!line || typeof line.port !== "number" || typeof line.token !== "string") {
    throw new Error(said.join(" ") || run.stderr.trim() || "The Mokun runtime did not answer");
  }
  return {
    port: line.port,
    token: line.token,
    ...readHealth(line),
    attached: line.attached === true,
    note: said[0] ?? null
  };
}

export async function discoverRuntime(folder: string): Promise<DiscoveredRuntime> {
  return readEnsure(await runEnsure(folder));
}
