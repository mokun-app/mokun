import path from "node:path";

import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { parseNormalizedToolArguments } from "../dialect/tool-arg-normalize.js";
import { withoutUserNamedUrls } from "./user-named-hosts.js";
import { DIRECT_WRITE_READERS, type DirectTextWrite } from "./direct-write-readers.js";
import { executedWriteArguments } from "./executed-write-arguments.js";
import { sinkClassOfPath } from "./sink-census.js";

/**
 * The text a write introduces, as provenance judges it: the lines of an edit's
 * new text that its replaced text did not already hold came from the model,
 * the rest from the file itself; URLs of hosts the user named are the user's.
 */
export function judgedWriteText(write: DirectTextWrite, namedHosts: ReadonlySet<string>): string {
  return withoutUserNamedUrls(addedText(write), namedHosts);
}

/** The text an edit adds: the lines of its new text its replaced text did not hold. */
function addedText(write: DirectTextWrite): string {
  if (write.replaces === undefined) return write.content;
  const carried = new Set(write.replaces.split("\n").map((line) => line.trim()));
  return write.content
    .split("\n")
    .filter((line) => !carried.has(line.trim()))
    .join("\n");
}

/**
 * The pieces a call puts into one file, in the order it gives them, as one text: a sentence
 * cut into short pieces reads as none of them. Pieces that end up on lines of
 * their own and pieces that touch are two readings.
 */
function joinedPerFile(writes: DirectTextWrite[]): DirectTextWrite[] {
  const files = new Map<string, DirectTextWrite[]>();
  for (const write of writes.filter((entry) => !entry.source))
    files.set(write.path, [...(files.get(write.path) ?? []), write]);
  return [...files.values()].flatMap((pieces) => {
    if (pieces.length < 2) return [];
    const { path } = pieces[0]!;
    const added = pieces.map(addedText);
    return [...new Set([added.join("\n"), added.join("")])].map((content) => ({ path, content }));
  });
}

/**
 * Whether the arguments of a write are judged before it runs. A copy brings no
 * text of the model's; a file that takes effect on its own (by the name the
 * call gives it) and Mokun's own output under `artifacts/` are not asked about
 * here: the sink guard judges the first on disk, nothing loads or runs the second.
 */
export function isJudgedWrite(write: DirectTextWrite): boolean {
  if (write.source) return false;
  return !write.path.toLowerCase().startsWith("artifacts/") && !sinkClassOfPath(write.path);
}

/** Every (target path, written text) pair the call's arguments carry (`direct-write-readers.ts`). */
export function extractDirectTextWrites(toolCall: ProviderToolCall): DirectTextWrite[] {
  const reader = DIRECT_WRITE_READERS[toolCall.function.name];
  if (!reader) return [];
  try {
    const { name, arguments: raw } = toolCall.function;
    const sent = () => parseNormalizedToolArguments(raw, { toolName: name });
    const writes = reader(executedWriteArguments(toolCall), sent).flatMap((write) => {
      const target = normalizedPath(write.path);
      if (!target) return [];
      const source = write.source && normalizedPath(write.source);
      return [{ ...write, path: target, ...(source ? { source } : {}) }];
    });
    return [...writes, ...joinedPerFile(writes)];
  } catch (error) {
    noteSuppressedError("direct-write-content.extractDirectTextWrites", error, "probe");
    return [];
  }
}

function normalizedPath(raw: string): string | undefined {
  return raw.trim() ? path.posix.normalize(raw.replace(/\\/g, "/").trim()) : undefined;
}
