import type { ProviderMessage } from "../provider/openai-compatible-gateway.js";
import { getWorkspaceReader } from "./definitions/workspace-tools.js";
import { hashLinesStateful } from "../workspace/anchor-state-manager.js";
import { validateSandbox } from "../workspace/guards.js";
import { countTokensMemo } from "../utils/tokenizer.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

/** One run for the whole path: a group per folder would try every split of a long path. */
const FILE_PATH_RE =
  /(?:^|\s)(?:[-*]\s*)?`?([\w@./-]+\.(?:ts|tsx|js|jsx|mjs|cjs|py|go|rs|swift|java|kt|cs|rb|php|vue|svelte|json|yaml|yml|md|toml|css|scss|html))`?(?:\s*[:—-]\s*|$)/gi;

export function extractRelevantFilePaths(bridgeSummary: string, maxFiles = 8): string[] {
  const paths = new Set<string>();
  const relevantSection = bridgeSummary.match(/##\s*Relevant Files\s*([\s\S]*?)(?=\n##\s|\n$|$)/i);
  const searchText = relevantSection?.[1] ?? bridgeSummary;

  for (const match of searchText.matchAll(FILE_PATH_RE)) {
    const candidate = match[1]?.trim();
    if (!candidate || candidate.includes("(")) continue;
    paths.add(candidate.replace(/^\.\//, ""));
    if (paths.size >= maxFiles) break;
  }

  return Array.from(paths);
}

function normalizeRelPath(p: string): string {
  return p.replace(/\\/g, "/").replace(/^\.\//, "");
}

/**
 * Re-load the files the run touched last (write ledger, then reads) with hash
 * anchors. The bridge's own file list is the source only when no ledger exists
 * (`/compact` between runs): it names files from the whole conversation, which
 * the current task may never have opened. Paths whose content the request
 * already carries (`excludePaths`: system-prompt instruction files, admitted
 * nested instructions) are skipped, and so are files that no longer exist — a
 * deleted file is not context, it would only cost an `(unavailable)` stub.
 *
 * `maxTokens` is the room the compaction left under its target: a file that
 * does not fit is skipped, so re-hydration cannot push the request back over
 * the line the compaction just got it under.
 */
export async function buildCompactionRehydrationMessage(
  workspaceRoot: string,
  bridgeSummary: string,
  options?: {
    maxFiles?: number;
    taskId?: string;
    readOnlyRoots?: string[];
    /** Files the run touched, most recent first; when given, bridge text adds none. */
    recentPaths?: readonly string[];
    /** Token room for all sections together; absent means unbounded, 0 means none. */
    maxTokens?: number;
    /** Paths already present in the system prompt / submit context blocks. */
    excludePaths?: Iterable<string>;
  }
): Promise<ProviderMessage | null> {
  const maxFiles = options?.maxFiles ?? 5;
  const excluded = new Set([...(options?.excludePaths ?? [])].map(normalizeRelPath));
  const candidates: string[] = [];
  for (const raw of options?.recentPaths ?? extractRelevantFilePaths(bridgeSummary, maxFiles * 2)) {
    const relPath = normalizeRelPath(raw);
    if (!relPath || excluded.has(relPath) || candidates.includes(relPath)) continue;
    candidates.push(relPath);
  }
  if (candidates.length === 0) return null;

  const readOnlyRoots = options?.readOnlyRoots ?? [];
  const reader = getWorkspaceReader(workspaceRoot, readOnlyRoots);
  const sections: string[] = [];
  let usedTokens = 0;

  for (const relPath of candidates) {
    if (sections.length >= maxFiles) break;
    let content: string;
    try {
      const result = await reader.execute(relPath, { limit: 200 });
      if (!result.success || "entries" in result) continue;
      content = result.content;
    } catch (error) {
      noteSuppressedError(
        "compaction-rehydration.buildCompactionRehydrationMessage",
        error,
        "probe"
      );

      continue;
    }
    try {
      const abs = validateSandbox(workspaceRoot, relPath, readOnlyRoots);
      content = hashLinesStateful(abs, content, options?.taskId);
    } catch (error) {
      // Keep plain content: anchors need a sandboxed absolute path.
      console.debug(`[compaction] re-hydrating ${relPath} without anchors:`, error);
    }
    const section = `=== ${relPath} (re-hydrated after compaction) ===\n${content}`;
    const sectionTokens = countTokensMemo(section);
    if (options?.maxTokens !== undefined && usedTokens + sectionTokens > options.maxTokens)
      continue;
    usedTokens += sectionTokens;
    sections.push(section);
  }

  if (sections.length === 0) return null;

  return {
    role: "system",
    content: `## POST-COMPACTION FILE RE-HYDRATION\nThe following files were re-loaded with hash anchors after context compaction. Use these anchors for workspace_edit_anchored.\n\n${sections.join("\n\n")}`
  };
}

/**
 * Append a compaction rehydration notice at most once for identical content.
 *
 * Compaction under budget pressure re-runs every turn, and assemble can invoke
 * rehydration several times in one request. Using plain `addMessage` produced
 * up to six byte-identical RE-HYDRATION blocks in a single prompt (Lauf E),
 * with the earliest copy sitting at history index 2 — an early KV-prefix break.
 * `addSystemNoticeOnce` keeps the first copy cached and only appends when the
 * snapshot actually changed.
 */
export function commitCompactionRehydration(
  history: { addSystemNoticeOnce(content: string): boolean },
  message: ProviderMessage | null
): boolean {
  if (!message || typeof message.content !== "string" || message.content.length === 0) {
    return false;
  }
  return history.addSystemNoticeOnce(message.content);
}
