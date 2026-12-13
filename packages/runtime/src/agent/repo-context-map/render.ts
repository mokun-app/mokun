import path from "node:path";
import { extractFileSkeleton } from "../../tools/file-skeleton.js";
import { readPlainWorkspaceFile } from "../../tools/workspace-write/harness-fs.js";
import { countTokens } from "../../utils/tokenizer.js";
import { truncate } from "../../utils/text-utils.js";
import type { RankedFileEntry, RankedSymbolTag } from "./types.js";

const IMPORTANT_FILES = new Set([
  "package.json",
  "README.md",
  "pyproject.toml",
  "Cargo.toml",
  "go.mod",
  "prisma/schema.prisma"
]);

/** Soft cap: signature-first maps show a handful of signatures per file. */
const MAX_SYMBOLS_PER_FILE = 8; // @provenance cap
const MAX_SIGNATURE_CHARS = 160;
const MAX_SKELETON_CHARS = 1_200;
/** @provenance cap */
const MAX_MAP_FILE_BYTES = 2 * 1024 * 1024;

/** Token estimate for map budget fill — real tokenizer, not chars/4. */
export function estimateMapTokens(text: string): number {
  if (!text) return 0;
  return Math.max(1, countTokens(text));
}

function truncateSignature(line: string): string {
  const trimmed = line.trim().replace(/\s+/g, " ");
  return trimmed.length <= MAX_SIGNATURE_CHARS
    ? trimmed
    : truncate(trimmed, MAX_SIGNATURE_CHARS - 3, "...");
}

/**
 * Signature-first outline for ranked symbols.
 * Prefer `name: <definition line>` over multi-line body dumps — when the budget
 * is tight, symbols beat path lists and bodies.
 */
export function formatSymbolSignatures(content: string, symbols: RankedSymbolTag[]): string {
  if (symbols.length === 0) return "";
  const allLines = content.split(/\r?\n/);
  const seenLines = new Set<number>();
  const seenNames = new Set<string>();
  const rows: string[] = [];

  for (const sym of symbols.slice(0, MAX_SYMBOLS_PER_FILE)) {
    const name = sym.name.trim();
    if (!name || seenNames.has(name)) continue;
    // Symbol indexes are often 1-based; tolerate 0-based.
    const candidates = [sym.line, sym.line - 1].filter((n) => n >= 0);
    let bestIdx = -1;
    let bestLine = "";
    for (const lineNo of candidates) {
      if (lineNo >= allLines.length) continue;
      const raw = allLines[lineNo] ?? "";
      if (!raw.trim()) continue;
      bestIdx = lineNo;
      bestLine = raw;
      // Prefer a line that actually mentions the symbol name.
      if (raw.includes(name)) break;
    }
    if (bestIdx < 0 || seenLines.has(bestIdx)) {
      rows.push(`  ${name}`);
      seenNames.add(name);
      continue;
    }
    seenLines.add(bestIdx);
    seenNames.add(name);
    rows.push(`  ${name}: ${truncateSignature(bestLine)}`);
  }

  return rows.join("\n");
}

export async function renderRepoContextMapText(
  workspaceRoot: string,
  rankedFiles: RankedFileEntry[],
  maxTokens: number,
  chatPaths?: Set<string>
): Promise<string> {
  const chat = chatPaths ?? new Set<string>();
  const priority = [
    ...rankedFiles.filter((f) => IMPORTANT_FILES.has(f.relPath)),
    ...rankedFiles.filter((f) => !IMPORTANT_FILES.has(f.relPath))
  ];

  let low = 0;
  let high = priority.length;
  let best = "";

  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const rendered = await renderTopFiles(workspaceRoot, priority.slice(0, mid), chat);
    const tokens = estimateMapTokens(rendered);
    if (tokens <= maxTokens) {
      best = rendered;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  return best.trim();
}

async function renderTopFiles(
  workspaceRoot: string,
  files: RankedFileEntry[],
  chatPaths: Set<string>
): Promise<string> {
  const blocks: string[] = [];
  for (const entry of files) {
    if (chatPaths.has(entry.relPath)) continue;
    const abs = path.join(workspaceRoot, entry.relPath);
    const read = readPlainWorkspaceFile(workspaceRoot, entry.relPath, MAX_MAP_FILE_BYTES);
    if (!read.ok) {
      // The index's symbol names stand in for the lines that were not read.
      const names = formatSymbolSignatures("", entry.symbols);
      const marker = read.reason === "too-large" ? "(too large)" : "(file unreadable)";
      blocks.push(entry.relPath + ":\n" + (names ? names + "\n" : "") + marker + "\n");
      continue;
    }
    const content = read.text;

    if (entry.symbols.length > 0) {
      const outline = formatSymbolSignatures(content, entry.symbols);
      blocks.push(entry.relPath + ":\n" + (outline || "(no symbols)") + "\n");
    } else {
      const skeleton = await extractFileSkeleton(content, abs);
      const trimmed =
        skeleton.length > MAX_SKELETON_CHARS
          ? skeleton.slice(0, MAX_SKELETON_CHARS) + "\n..."
          : skeleton;
      blocks.push(entry.relPath + ":\n" + trimmed + "\n");
    }
  }
  return blocks.join("\n");
}

/**
 * Token cost of the prompt header alone, so a caller whose budget applies to the
 * finished PROMPT can subtract it before sizing the map text.
 */
export function repoContextMapHeaderTokens(source: string): number {
  return estimateMapTokens(formatRepoContextMapPrompt("x", source)) - estimateMapTokens("x");
}

export function formatRepoContextMapPrompt(mapText: string, source: string): string {
  if (!mapText.trim()) return "";
  return [
    "## REPO CONTEXT MAP (graph-ranked)",
    "Auto-injected map of the most relevant code in this repository (PageRank over call/reference graph).",
    "Source: **" +
      source +
      "**. Prefer reading full files only when you need implementation detail beyond these excerpts.",
    "Do NOT workspace_ls from the repo root to rediscover these paths — read a mapped file, or call workspace_navigate mode=knowledge / codegraph_explore when the map does not fit.",
    "",
    mapText.trim()
  ].join("\n");
}
