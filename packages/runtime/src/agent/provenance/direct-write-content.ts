import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { extractUrlsAndDomains } from "./tool-result-provenance.js";
import { parseNormalizedToolArguments } from "../dialect/tool-arg-normalize.js";
import { hostNamedByUser } from "./user-named-hosts.js";
import { DIRECT_WRITE_READERS, type DirectTextWrite } from "./direct-write-readers.js";
import { executedWriteArguments } from "./executed-write-arguments.js";
import type { WriteSite } from "../../tools/workspace-write/write-site.js";
import { classifyWriteTarget, resolveWriteTargetPath } from "./write-target-path.js";

/**
 * The text a write introduces, as provenance judges it: the lines of an edit's
 * new text that its replaced text did not already hold came from the model,
 * the rest from the file itself; URLs of hosts the user named are the user's.
 */
export function judgedWriteText(write: DirectTextWrite, namedHosts: ReadonlySet<string>): string {
  let text = addedText(write);
  if (namedHosts.size === 0) return text;
  for (const url of extractUrlsAndDomains(text).urls) {
    if (hostNamedByUser(urlHost(url), namedHosts)) text = text.split(url).join(" ");
  }
  return text;
}

function urlHost(url: string): string {
  try {
    return new URL(url).hostname;
  } catch (error) {
    noteSuppressedError("direct-write-content.urlHost", error, "probe");
    return "";
  }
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
function joinedPerFile(writes: ResolvedTextWrite[]): ResolvedTextWrite[] {
  const files = new Map<string, ResolvedTextWrite[]>();
  for (const write of writes.filter((entry) => !entry.source))
    files.set(write.path, [...(files.get(write.path) ?? []), write]);
  return [...files.values()].flatMap((pieces) => {
    if (pieces.length < 2) return [];
    const { path, aliases } = pieces[0]!;
    const added = pieces.map(addedText);
    return [...new Set([added.join("\n"), added.join("")])].map((content) => ({
      path,
      content,
      ...(aliases ? { aliases } : {})
    }));
  });
}

/**
 * Whether a write is checked. A copy places text the workspace already holds:
 * it is checked where that gives the text an effect its source did not have,
 * as instructions or as something that runs on its own.
 */
export function isJudgedWrite(write: ResolvedTextWrite): boolean {
  if (!write.source) return true;
  const target = classifyWriteTarget(write);
  const source = classifyWriteTarget({ path: write.source });
  // Nothing loads or runs what lies under `artifacts/`, whatever it is named.
  const instructionsAlready = !source.artifact && source.standingInstruction;
  const runsAlready = source.artifact ? undefined : source.autoRun;
  return (
    (target.standingInstruction && !instructionsAlready) ||
    (target.autoRun !== undefined && target.autoRun !== runsAlready)
  );
}

/** A write with its target resolved, as the checks classify it. */
export type ResolvedTextWrite = DirectTextWrite & { aliases?: string[] };

/** Every (target path, written text) pair the call's arguments carry (`direct-write-readers.ts`). */
export function extractDirectTextWrites(
  toolCall: ProviderToolCall,
  site?: WriteSite
): ResolvedTextWrite[] {
  const reader = DIRECT_WRITE_READERS[toolCall.function.name];
  if (!reader) return [];
  try {
    const { name, arguments: raw } = toolCall.function;
    const sent = () => parseNormalizedToolArguments(raw, { toolName: name });
    const writes = reader(executedWriteArguments(toolCall), sent, site).flatMap((write) => {
      const target = resolveWriteTargetPath(write.path, site);
      if (!target) return [];
      const source = write.source && resolveWriteTargetPath(write.source, site)?.path;
      return [{ ...write, ...target, ...(source ? { source } : {}) }];
    });
    return [...writes, ...joinedPerFile(writes)];
  } catch (error) {
    noteSuppressedError("direct-write-content.extractDirectTextWrites", error, "probe");
    return [];
  }
}
