/**
 * The input side of a child process. A child may end before it has read its input; the late
 * write then fails on the stream, and a stream error nobody listens to ends the whole runtime.
 * Every writer takes the stream from here; how the child ended says what happened.
 */

import type { ChildProcess } from "node:child_process";
import type { Writable } from "node:stream";

import { noteSuppressedError } from "./unknown-error.js";

const guarded = new WeakSet<Writable>();

/** `child.stdin`, safe to write to; `site` names the writer in the suppressed-error record. */
export function childInput(child: ChildProcess & { stdin: Writable }, site: string): Writable;
export function childInput(child: ChildProcess, site: string): Writable | undefined;
export function childInput(child: ChildProcess, site: string): Writable | undefined {
  const { stdin } = child;
  if (!stdin) return undefined;
  if (!guarded.has(stdin)) {
    guarded.add(stdin);
    stdin.on("error", (error: NodeJS.ErrnoException) =>
      // A program that never reads its input is ordinary; any other failure is worth a line.
      noteSuppressedError(`${site}.stdin`, error, error.code === "EPIPE" ? "probe" : "best-effort")
    );
  }
  return stdin;
}
