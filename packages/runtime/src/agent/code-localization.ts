/**
 * Deterministic pre-localization.
 *
 * The discovery ladder tells the model to search before it reads, but a ladder
 * is advice: a small model under uncertainty picks the tool whose result it can
 * predict, and `workspace_ls` always returns *something*. So it lists, reads
 * whole files to find one function, and burns the turn budget navigating.
 *
 * This runs the search the ladder was asking for — before the turn, on the
 * harness side — and hands the model the symbol bodies retrieval found. The
 * model then starts from the right five files instead of having to earn them.
 * Retrieval is not authoritative, so the block is framed as candidates: a wrong
 * hit must cost a second look, never a wrong edit.
 */

import path from "node:path";

import { countTokens } from "../utils/tokenizer.js";
import { isSourceCodePath } from "../project-knowledge/project-knowledge-helpers.js";
import { DEFAULT_PROJECT_LAYER_BUDGET_TOKENS } from "./project-layer-renderer.js";
import type { KnowledgeSearchOptions } from "../project-knowledge/project-knowledge-index-types.js";
import {
  MAX_KNOWLEDGE_SEARCH_RESULTS,
  PROJECT_SEARCH_DEADLINE_MS,
  type ProjectKnowledgeSearchResult
} from "../project-knowledge/project-knowledge-types.js";
import { failOpenBounds, withLearnedDeadline } from "../utils/deadline.js";
import { opClass } from "../utils/learned-deadline.js";
import { latinEquivalentLength } from "../utils/text-segmentation.js";
import { truncateWithin } from "../utils/text-utils.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

export const CODE_LOCALIZATION_BLOCK_ID = "code-localization";
/**
 * Share of the project layer the localized symbol bodies may take: enough for
 * a handful of them, the repo map still needs room. Derived from the former
 * absolute 1,400 tokens of the 6,000-token default layer (not measured).
 * @provenance derived
 */
const LOCALIZATION_LAYER_SHARE = 1_400 / DEFAULT_PROJECT_LAYER_BUDGET_TOKENS;

export function localizationTokensForLayer(layerBudgetTokens: number): number {
  return Math.round(layerBudgetTokens * LOCALIZATION_LAYER_SHARE);
}
const DEFAULT_MAX_HITS = 6; // @provenance cap
/**
 * Shortest request worth a search, in Latin-character equivalents of token
 * cost (`latinEquivalentLength`): four CJK characters already clear it.
 */
const MIN_QUERY_CHARS = 12;
/** One oversized chunk must not eat the whole block. @provenance cap */
const MAX_CHUNK_TOKENS = 420;

/** The index search the harness may run before the turn (`AgentOrchestratorConfig.searchProjectKnowledge`). */
export type KnowledgeSearchFn = (
  query: string,
  maxResults: number,
  options?: KnowledgeSearchOptions
) => Promise<ProjectKnowledgeSearchResult[]>;

export interface CodeLocalizationInput {
  userMessage: string;
  search: KnowledgeSearchFn;
  /** Paths are reported workspace-relative so the model can read them as-is. */
  workspaceRoot?: string;
  maxTokens?: number;
  /** Tools on this request — the block names only offered ones; absent means every tool is named. */
  offeredToolNames?: ReadonlySet<string> | undefined;
}

export interface CodeLocalizationResult {
  prompt: string;
  /** Files the block cites, so the caller can keep the repo map off them. */
  paths: string[];
}

const EMPTY: CodeLocalizationResult = { prompt: "", paths: [] };

/**
 * Retrieve and format the candidate symbols for this turn.
 *
 * Never throws and never blocks the turn: retrieval is an optimization, so a
 * slow or broken index degrades to the model searching for itself, which is the
 * behavior that existed before this ran at all.
 */
export async function buildCodeLocalizationBlock(
  input: CodeLocalizationInput
): Promise<CodeLocalizationResult> {
  const query = input.userMessage.trim();
  if (latinEquivalentLength(query) < MIN_QUERY_CHARS) return EMPTY;

  const hits = await retrieveWithin(() => input.search(query, DEFAULT_MAX_HITS));
  if (!hits || hits.length === 0) return EMPTY;

  return formatCodeLocalizationBlock(
    hits,
    input.maxTokens ?? localizationTokensForLayer(DEFAULT_PROJECT_LAYER_BUDGET_TOKENS),
    input.workspaceRoot,
    input.offeredToolNames
  );
}

/** A search that never throws and never holds the turn past its learned deadline (null then). */
async function retrieveWithin(
  search: () => Promise<ProjectKnowledgeSearchResult[]>
): Promise<ProjectKnowledgeSearchResult[] | null> {
  return withLearnedDeadline(
    opClass("search", "project-knowledge"),
    failOpenBounds(PROJECT_SEARCH_DEADLINE_MS),
    search,
    null
  ).catch((error: unknown) => {
    noteSuppressedError("code-localization.retrieveWithin", error, "probe");
    return null;
  });
}

/**
 * FTS rows carry a display path and vector rows carry an absolute one — the two
 * retrieval halves disagree. Normalize here so the model always sees the form it
 * can hand straight to `workspace_read`, and so callers can dedupe on it.
 */
export function toWorkspaceRelative(filePath: string, workspaceRoot?: string): string {
  if (!filePath) return filePath;
  if (!workspaceRoot || !path.isAbsolute(filePath)) return filePath.replace(/\\/g, "/");
  const relative = path.relative(workspaceRoot, filePath);
  if (relative.startsWith("..") || path.isAbsolute(relative)) return filePath.replace(/\\/g, "/");
  return relative.replace(/\\/g, "/");
}

export function formatCodeLocalizationBlock(
  hits: readonly ProjectKnowledgeSearchResult[],
  maxTokens: number,
  workspaceRoot?: string,
  offeredToolNames?: ReadonlySet<string>
): CodeLocalizationResult {
  const offers = (tool: string) => offeredToolNames === undefined || offeredToolNames.has(tool);
  const header = [
    "## LIKELY RELEVANT CODE (pre-retrieved for this request)",
    "Retrieved from the workspace index by matching your request against every indexed symbol — you did not have to search for it.",
    `Treat these as CANDIDATES: start here instead of listing directories. Confirm ${offers("workspace_read") ? "with workspace_read on" : "by reading"} these paths before editing.`,
    `${offers("workspace_ls") ? "Do NOT workspace_ls from the repo root to rediscover them. " : "Do not list the repo root to rediscover them. "}If none fit, ${offers("workspace_navigate") ? "call workspace_navigate to find the code" : "search for the code"} — then read.`,
    ""
  ].join("\n");

  let used = countTokens(header);
  const sections: string[] = [];
  const paths: string[] = [];

  for (const hit of hits) {
    const relPath = toWorkspaceRelative(hit.path, workspaceRoot);
    // The block promises code: a licence, lockfile or locale table that matched
    // the request's words is not where the change goes.
    if (!isSourceCodePath(relPath)) continue;
    const body = trimToTokens(hit.text.trim(), MAX_CHUNK_TOKENS);
    if (!body) continue;
    const section = `### ${hit.title || relPath}\n\`${relPath}\`\n\n\`\`\`\n${body}\n\`\`\``;
    const cost = countTokens(section);
    if (used + cost > maxTokens) {
      // Keep whole symbols: half a function body is worse than one fewer hit.
      if (sections.length > 0) break;
      continue;
    }
    sections.push(section);
    used += cost;
    if (relPath && !paths.includes(relPath)) paths.push(relPath);
  }

  if (sections.length === 0) return EMPTY;
  return { prompt: `${header}\n${sections.join("\n\n")}`, paths };
}

function trimToTokens(text: string, maxTokens: number): string {
  if (!text) return "";
  if (countTokens(text) <= maxTokens) return text;
  const lines = text.split("\n");
  const kept: string[] = [];
  let used = 0;
  for (const line of lines) {
    const cost = countTokens(line) + 1;
    if (used + cost > maxTokens) break;
    kept.push(line);
    used += cost;
  }
  if (kept.length === 0) return "";
  return `${kept.join("\n")}\n…`;
}

export const FOLDER_LOCALIZATION_BLOCK_ID = "folder-localization";
const FOLDER_EXCERPT_CHARS = 160;

export interface FolderLocalizationInput {
  userMessage: string;
  search: KnowledgeSearchFn;
  /** The chat's working folder: the search stays inside it, paths are shown relative to it. */
  folderRoot: string;
  /** Tools on this request — the block names only offered ones. */
  offeredToolNames: ReadonlySet<string>;
}

/**
 * The same move for a chat's working folder. Given a request that reads like
 * a plain data task ("a table per valid offer"), a small model opens the one
 * folder that matches and never the rules, the correction mail or the
 * calendar that change the answer — though it gets them right when asked
 * (live eval: 0/3 vs 3/3). Telling it to look did not help; the
 * folder index (`search_project_knowledge`) was called in 2 of 75 runs. So
 * the harness runs that search on the request and lists the files it found —
 * which also shows the model what the index finds. Candidates, never facts.
 *
 * The model reads close to exactly the files listed (live eval: a
 * correction mail left off an 8-file list was never opened, 0/3), so the list
 * is a full result page of distinct files — with the file-name feedback lane,
 * which brings in such a mail by the supplier name it shares with an offer —
 * in the fused order: reranking it cost 2.3–3.2 s per request and still
 * dropped that mail.
 */
export async function buildFolderLocalizationBlock(
  input: FolderLocalizationInput
): Promise<string> {
  const query = input.userMessage.trim();
  if (latinEquivalentLength(query) < MIN_QUERY_CHARS) return "";
  const hits = await retrieveWithin(() =>
    input.search(query, MAX_KNOWLEDGE_SEARCH_RESULTS, {
      pathPrefixes: [input.folderRoot],
      folderScoped: true,
      distinctFiles: true,
      rerank: false
    })
  );
  if (!hits || hits.length === 0) return "";
  return formatFolderLocalizationBlock(hits, input.folderRoot, input.offeredToolNames);
}

/** One line per file, best passage first: where it is and what it says. */
export function formatFolderLocalizationBlock(
  hits: readonly ProjectKnowledgeSearchResult[],
  folderRoot: string,
  offeredToolNames: ReadonlySet<string>
): string {
  const byFile = new Map<string, ProjectKnowledgeSearchResult>();
  for (const hit of hits) {
    const rel = toWorkspaceRelative(hit.path, folderRoot);
    if (rel && !byFile.has(rel)) byFile.set(rel, hit);
  }
  if (byFile.size === 0) return "";
  const lines = [...byFile.entries()].map(([rel, hit]) => {
    const excerpt = hit.text.replace(/\s+/g, " ").trim();
    const shown = truncateWithin(excerpt, FOLDER_EXCERPT_CHARS);
    return `- ${JSON.stringify(rel)}${hit.ref ? ` #${hit.ref}` : ""} — ${shown}`;
  });
  const more = offeredToolNames.has("search_project_knowledge")
    ? " `search_project_knowledge` searches the same index for anything else (any wording, any language)."
    : "";
  return [
    "[FOLDER INDEX] Your folder index matched this request against every file in the working folder:",
    ...lines,
    `These are candidates, not answers: rules, corrections or dates among them can change the result — read what bears on the request before you compute. What the files do or do not contain can only be stated after reading or searching them.${more}`
  ].join("\n");
}

/** A listed file's path is a JSON string, so no character in it can end the token early. */
const LISTED_FILE_RE = /^- ("(?:[^"\\]|\\.)*")/;

/**
 * The workspace-relative files a `[FOLDER INDEX]` block lists — the inverse of
 * the line format `formatFolderLocalizationBlock` writes (`- "rel" #ref — excerpt`).
 */
export function parseFolderLocalizationFiles(block: string): string[] {
  const files: string[] = [];
  for (const line of block.split("\n")) {
    const token = LISTED_FILE_RE.exec(line)?.[1];
    if (!token) continue;
    const rel: unknown = JSON.parse(token);
    if (typeof rel === "string" && rel && !files.includes(rel)) files.push(rel);
  }
  return files;
}
