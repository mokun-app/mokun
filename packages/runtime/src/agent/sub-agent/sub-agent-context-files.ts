/**
 * `ctx_files` of a spawn → the sub-agent's reference files. No file is dropped
 * silently (airlock rule: a tool never narrows its input without saying so):
 * each one is embedded whole, embedded as a head with the exact line to
 * continue from, or listed for the agent to open itself with the reason
 * (binary, over the embed budget, unreadable).
 *
 * The embed budget is a share of the sub-agent's prompt window — never an
 * absolute count of files or characters (AGENTS.md: context defaults scale
 * with the live window).
 */

import path from "node:path";
import { readFile, stat } from "node:fs/promises";

import { DEFAULT_MAX_CONTEXT_TOKENS } from "../../models/context-window-discovery.js";
import { recordWorkspaceRead } from "../../tools/workspace/workspace-tools.js";
import { fileLines } from "../../tools/workspace-write/diff.js";
import { isBinaryFile } from "../../tools/workspace-read/utils.js";
import { countTokens } from "../../utils/tokenizer.js";
import type {
  ProviderMessage,
  ProviderToolCall
} from "../../provider/openai-compatible-gateway.js";
import { parseNormalizedToolArguments } from "../dialect/tool-arg-normalize.js";
import { parentModifiedPathSinceSpawn, toolMessage } from "./sub-agent-executor-helpers.js";
import type { SubAgentToolCallContext } from "./sub-agent-tool-call-runner.js";
import type { SubAgentContextFile, SubAgentListedContextFile } from "./types.js";
import { unknownErrorMessage, noteSuppressedError } from "../../utils/unknown-error.js";

/** Share of the sub-agent's prompt window the embedded files may take. */
export const CONTEXT_FILE_WINDOW_SHARE = 0.3;
/**
 * A head shorter than this is not worth embedding; the file is listed instead.
 * @provenance design
 */
const MIN_PARTIAL_EMBED_TOKENS = 800;
const BINARY_SAMPLE_BYTES = 8_192;

export function contextFileBudgetTokens(maxPromptTokens: number | undefined): number {
  return Math.floor((maxPromptTokens ?? DEFAULT_MAX_CONTEXT_TOKENS) * CONTEXT_FILE_WINDOW_SHARE);
}

function resolveInside(workspaceRoot: string, filePath: string): string | null {
  const resolved = path.resolve(workspaceRoot, filePath);
  const relative = path.relative(workspaceRoot, resolved);
  return relative.startsWith("..") || path.isAbsolute(relative) ? null : resolved;
}

/** The longest head of `lines` that fits `budget` tokens (at least one line). */
function headWithinBudget(lines: string[], budget: number): number {
  let used = 0;
  let count = 0;
  for (const line of lines) {
    const cost = countTokens(`${line}\n`);
    if (count > 0 && used + cost > budget) break;
    used += cost;
    count += 1;
  }
  return count;
}

export async function readSubAgentContextFiles(input: {
  workspaceRoot: string;
  ctxFiles: readonly string[];
  maxPromptTokens: number | undefined;
  /** The parent's conversation: an embedded file counts as read there. */
  readStateSessionKey: string;
}): Promise<{ embedded: SubAgentContextFile[]; listed: SubAgentListedContextFile[] }> {
  const embedded: SubAgentContextFile[] = [];
  const listed: SubAgentListedContextFile[] = [];
  let remaining = contextFileBudgetTokens(input.maxPromptTokens);

  for (const filePath of [...new Set(input.ctxFiles.map((p) => p.trim()).filter(Boolean))]) {
    const resolved = resolveInside(input.workspaceRoot, filePath);
    if (!resolved) {
      listed.push({ path: filePath, reason: "unreadable", detail: "outside the workspace" });
      continue;
    }
    let buffer: Buffer;
    let metadata: Awaited<ReturnType<typeof stat>>;
    try {
      metadata = await stat(resolved);
      buffer = await readFile(resolved);
    } catch (error) {
      const message = unknownErrorMessage(error);
      listed.push({ path: filePath, reason: "unreadable", detail: message });
      continue;
    }
    if (
      isBinaryFile(path.extname(filePath).toLowerCase(), buffer.subarray(0, BINARY_SAMPLE_BYTES))
    ) {
      listed.push({ path: filePath, reason: "binary" });
      continue;
    }
    const content = buffer.toString("utf8");
    const tokens = countTokens(content);
    const base = {
      path: filePath,
      mtimeMs: metadata.mtimeMs,
      size: metadata.size,
      embeddedAtMs: Date.now()
    };
    if (tokens <= remaining) {
      embedded.push({ ...base, content });
      remaining -= tokens;
      await recordWorkspaceRead(input.workspaceRoot, filePath, [], input.readStateSessionKey).catch(
        (error: unknown) => {
          noteSuppressedError("sub-agent-context-files.readSubAgentContextFiles", error, "probe");
        }
      );
      continue;
    }
    if (remaining < MIN_PARTIAL_EMBED_TOKENS) {
      listed.push({ path: filePath, reason: "budget" });
      continue;
    }
    const lines = fileLines(content);
    const headLines = headWithinBudget(lines, remaining);
    const head = lines.slice(0, headLines).join("\n");
    embedded.push({ ...base, content: head, embeddedLines: headLines, totalLines: lines.length });
    remaining -= countTokens(head);
  }
  return { embedded, listed };
}

/** A whole-file read of a file the brief embeds, answered from the brief while the snapshot is current. */
export async function answerFromEmbeddedContext(
  toolCall: ProviderToolCall,
  ctx: SubAgentToolCallContext
): Promise<ProviderMessage | undefined> {
  const { config, filesModifiedInSubAgent } = ctx;
  // Short-circuit only while the embedded snapshot is still current. Any
  // parent/sub-agent write or post-embed filesystem change must go through the
  // real workspace_read tool and its middleware chain.
  if (toolCall.function.name !== "workspace_read" || config.contextFiles.length === 0) {
    return undefined;
  }
  const readArgs = parseNormalizedToolArguments(toolCall.function.arguments);
  // Only a whole-file read of a wholly embedded file is answered from the
  // brief; a range, or a file embedded as a head, goes to the real tool.
  const wholeFileRead = readArgs.offset === undefined && readArgs.limit === undefined;
  const hit =
    typeof readArgs.path === "string" && wholeFileRead
      ? config.contextFiles.find((f) => f.path === readArgs.path && f.embeddedLines === undefined)
      : undefined;
  if (!hit) return undefined;
  try {
    const currentPath = path.resolve(config.cwd ?? process.cwd(), hit.path);
    const metadata = await stat(currentPath);
    const parentWrote = parentModifiedPathSinceSpawn(
      config.parentFilesModifiedThisSession,
      config.parentFilesModifiedAtSpawn,
      hit.path,
      config.parentFileWriteGenerations,
      config.parentFileWriteGenerationsAtSpawn
    );
    const subAgentWrote = filesModifiedInSubAgent.has(hit.path);
    const snapshotIsFresh =
      hit.embeddedAtMs !== undefined &&
      metadata.mtimeMs <= hit.embeddedAtMs &&
      hit.mtimeMs === metadata.mtimeMs &&
      hit.size === metadata.size;
    if (!parentWrote && !subAgentWrote && snapshotIsFresh) {
      // The content is already in the brief (kept through compaction):
      // point at it instead of paying for the same file twice.
      return toolMessage(
        toolCall.id,
        `\`${hit.path}\` is unchanged since you were spawned; its full content is in ` +
          "REFERENCE FILES in your task message. Use that copy."
      );
    }
  } catch (error) {
    // Fall through to the real workspace_read tool when the snapshot path
    // disappeared or its metadata cannot be checked.
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== "ENOENT" && code !== "ENOTDIR") {
      console.warn("[sub-agent] embedded-context freshness check failed:", error);
    }
  }
  return undefined;
}
