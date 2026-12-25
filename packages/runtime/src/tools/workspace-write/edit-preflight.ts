import { stat } from "node:fs/promises";
import type { ReadStateTracker } from "../../workspace/guards.js";

/**
 * Read-record step shared by every replace path. An edit locates its target by
 * content, under the file lock, in the file's current bytes — so a file that
 * was never read, or that changed outside the harness (the model's own
 * formatter, `git checkout`, a generator), needs no refusal: the state is
 * re-recorded and a stale `old_string` earns the ordinary match-miss
 * diagnosis with the nearest real text. A whole-file overwrite, which cannot
 * self-validate, still refuses a file that changed since it was read
 * (`assertWriteAllowed`).
 */
export async function ensureEditable(
  tracker: ReadStateTracker | undefined,
  absPath: string,
  relativePath: string
): Promise<void> {
  if (!tracker) return;
  if (!tracker.isExternallyModified(absPath) && !(await tracker.isStale(absPath))) return;
  try {
    const s = await stat(absPath);
    tracker.record(absPath, s.mtimeMs);
  } catch {
    throw new Error(`Safety Guard: File "${relativePath}" does not exist.`);
  }
}

/** Record a file the agent just wrote so chained edits need no extra read. */
export async function recordWritten(
  tracker: ReadStateTracker | undefined,
  absPath: string,
  content?: string
): Promise<void> {
  if (!tracker) return;
  const s = await stat(absPath);
  tracker.record(absPath, s.mtimeMs, content);
}
