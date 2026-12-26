/**
 * `workspace_append` with `from`: the text to append is another readable file's
 * text instead of model-typed `content`. The source resolves through the read
 * grants exactly as `workspace_read` resolves a path; the destination goes
 * through the ordinary append write path (sandbox, checkpoint, deliverable
 * scope), so only where the text comes from differs.
 */

import { stat } from "node:fs/promises";

import { readGuardedText } from "../../workspace-read/text-source.js";
import { strictJsonStructure } from "../../../agent/dialect/tool-arg-text-keys.js";
import { fillSlots } from "../../workspace-write/slot-fill.js";
import { noteSuppressedError, unknownErrorMessage } from "../../../utils/unknown-error.js";
import { resolveGrantedReadPath, type SandboxRootSource } from "../../sandbox-roots.js";

/**
 * Largest source a single copy appends.
 * @provenance cap
 */
export const APPEND_FROM_MAX_BYTES = 512 * 1024;

export type AppendSource =
  | { kind: "text"; text: string }
  | { kind: "copy"; from: string; slots: Record<string, string> }
  | { kind: "refused"; error: string };

/** The `slots` argument as text by slot id: an object or its strict-JSON string; empty means none. */
function readSlots(value: unknown): Record<string, string> | string {
  if (value === undefined || value === null || (typeof value === "string" && !value.trim())) {
    return {};
  }
  const record = typeof value === "string" ? strictJsonStructure(value) : value;
  if (typeof record !== "object" || record === null || Array.isArray(record)) {
    return 'workspace_append slots must be an object of slot id to text, e.g. {"t1": "Title"}.';
  }
  const slots: Record<string, string> = {};
  for (const [slot, entry] of Object.entries(record)) {
    if (typeof entry === "string") slots[slot] = entry;
    else if (typeof entry === "number" || typeof entry === "boolean") slots[slot] = String(entry);
    else return `workspace_append slots: "${slot}" must be text.`;
  }
  return slots;
}

/** Which text a `workspace_append` call adds: its `content`, or the `from` file's text with its `slots` filled. */
export function chooseAppendSource(args: Record<string, unknown>, content: string): AppendSource {
  const from = typeof args.from === "string" ? args.from.trim() : "";
  const slots = readSlots(args.slots);
  if (typeof slots === "string") return { kind: "refused", error: slots };
  if (!from) {
    if (Object.keys(slots).length > 0) {
      return {
        kind: "refused",
        error:
          "workspace_append slots fill the copy made by from. Pass from with the snippet's path, or write the finished text as content."
      };
    }
    if (args.content === undefined || args.content === null) {
      return {
        kind: "refused",
        error:
          "workspace_append needs content or from. Pass content with the text to add, or from with the path of a file whose text is copied."
      };
    }
    return { kind: "text", text: content };
  }
  if (content.length > 0) {
    return {
      kind: "refused",
      error:
        "workspace_append takes either content or from, not both. Pass content to write text yourself, or from to copy the text of another file."
    };
  }
  return { kind: "copy", from, slots };
}

/** The `from` file's text with `slots` filled, or the one-sentence reason it cannot be copied. */
export async function readAppendSourceText(
  from: string,
  ctx: SandboxRootSource & { workspaceRoot: string },
  slots: Readonly<Record<string, string>> = {}
): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  let abs: string;
  try {
    abs = resolveGrantedReadPath(from, ctx);
  } catch (error) {
    noteSuppressedError("workspace-append-source.resolve", error, "probe");
    return {
      ok: false,
      error: `workspace_append cannot read from "${from}": ${unknownErrorMessage(error)}`
    };
  }
  try {
    const { size } = await stat(abs);
    if (size > APPEND_FROM_MAX_BYTES) {
      return {
        ok: false,
        error: `workspace_append from "${from}" is ${Math.ceil(size / 1024)} KB; at most ${APPEND_FROM_MAX_BYTES / 1024} KB can be copied at once. Copy a smaller file.`
      };
    }
    const guarded = await readGuardedText(abs, `"${from}"`);
    if (!guarded.ok) {
      const binary = /binary/i.test(guarded.error);
      return {
        ok: false,
        error: binary
          ? `workspace_append from "${from}" is a binary file; only text files can be copied.`
          : `workspace_append from ${guarded.error}`
      };
    }
    if (Object.keys(slots).length === 0) return { ok: true, text: guarded.text };
    const filled = fillSlots(guarded.text, slots, `"${from}"`);
    return filled.ok ? filled : { ok: false, error: filled.error };
  } catch (error) {
    noteSuppressedError("workspace-append-source.read", error, "probe");
    return {
      ok: false,
      error: `workspace_append cannot read from "${from}": ${unknownErrorMessage(error)}`
    };
  }
}
