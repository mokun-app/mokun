import path from "node:path";
import type { FileIndexEntry } from "../../symbols/types.js";
import { initializeSymbolIndex } from "../../symbols/symbol-index.js";
import { computePageRank } from "./pagerank.js";
import { mentionedIdentsFromMessage } from "./personalization.js";
import type {
  GraphPersonalization,
  RankedFileEntry,
  RankedSymbolTag,
  WeightedEdge
} from "./types.js";
import { readProjectStateText } from "../../project-state/project-state-dir.js";
import { admitIndexedRelPath } from "../../tools/workspace-scan-utils.js";
import { HARNESS_FILE_MAX_BYTES } from "../../tools/workspace-write/harness-fs.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

const SYMBOL_INDEX_ENTRY = path.join("symbol-index", "index.json");

export function readSymbolIndexFilesIfPresent(
  workspaceRoot: string
): Record<string, FileIndexEntry> {
  try {
    const raw = readProjectStateText(workspaceRoot, SYMBOL_INDEX_ENTRY, HARNESS_FILE_MAX_BYTES);
    if (raw === null) return {};
    const parsed = JSON.parse(raw) as { version?: number; files?: Record<string, FileIndexEntry> };
    if (parsed.version === 1 && parsed.files) return admitIndexedFiles(parsed.files);
  } catch (error) {
    noteSuppressedError("symbol-graph.readSymbolIndexFilesIfPresent", error, "probe");
  }
  return {};
}

function admitIndexedFiles(files: Record<string, FileIndexEntry>): Record<string, FileIndexEntry> {
  const admitted: Record<string, FileIndexEntry> = {};
  for (const [key, entry] of Object.entries(files)) {
    const rel = admitIndexedRelPath(key);
    if (rel !== null) admitted[rel] = entry;
  }
  return admitted;
}

export async function loadSymbolIndexFiles(
  workspaceRoot: string
): Promise<Record<string, FileIndexEntry>> {
  const existing = readSymbolIndexFilesIfPresent(workspaceRoot);
  if (Object.keys(existing).length > 0) return existing;
  await initializeSymbolIndex(workspaceRoot);
  return readSymbolIndexFilesIfPresent(workspaceRoot);
}

function edgeWeightMultiplier(
  ident: string,
  mentioned: Set<string>,
  referencerInChat: boolean
): number {
  let mul = 1;
  const isSnake = ident.includes("_");
  const isKebab = ident.includes("-");
  const isCamel = /[a-z]/.test(ident) && /[A-Z]/.test(ident);
  if (mentioned.has(ident)) mul *= 10;
  if ((isSnake || isKebab || isCamel) && ident.length >= 8) mul *= 10;
  if (ident.startsWith("_")) mul *= 0.1;
  if (referencerInChat) mul *= 50;
  return mul;
}

export function rankFilesFromSymbolIndex(input: {
  files: Record<string, FileIndexEntry>;
  personalization: GraphPersonalization;
  userMessage: string;
  chatPaths?: Set<string>;
}): { rankedFiles: RankedFileEntry[]; edges: WeightedEdge[] } {
  const defines = new Map<string, Set<string>>();
  const references = new Map<string, string[]>();
  const definitions = new Map<string, Array<{ line: number }>>();

  const allPaths = Object.keys(input.files).map((p) => p.replace(/\\/g, "/"));
  const chatPaths = input.chatPaths ?? new Set<string>();
  const mentioned = mentionedIdentsFromMessage(input.userMessage);

  for (const [relPath, entry] of Object.entries(input.files)) {
    const normalized = relPath.replace(/\\/g, "/");
    for (const sym of entry.symbols) {
      const name = sym.n;
      if (!name) continue;
      if (sym.t === "d") {
        if (!defines.has(name)) defines.set(name, new Set());
        defines.get(name)!.add(normalized);
        const key = `${normalized}::${name}`;
        const list = definitions.get(key) ?? [];
        list.push({ line: sym.r[0] });
        definitions.set(key, list);
      } else {
        const list = references.get(name) ?? [];
        list.push(normalized);
        references.set(name, list);
      }
    }
  }

  const idents = new Set([...defines.keys()].filter((name) => references.has(name)));
  const edges: WeightedEdge[] = [];
  const nodes = new Set(allPaths);

  for (const ident of idents) {
    const definers = defines.get(ident) ?? new Set<string>();
    const refs = references.get(ident) ?? [];
    const refCounts = new Map<string, number>();
    for (const ref of refs) refCounts.set(ref, (refCounts.get(ref) ?? 0) + 1);

    let mul = edgeWeightMultiplier(ident, mentioned, false);
    if (definers.size > 5) mul *= 0.1;

    for (const [referencer, count] of refCounts) {
      const useMul = edgeWeightMultiplier(ident, mentioned, chatPaths.has(referencer)) * mul;
      const weight = useMul * Math.sqrt(count);
      for (const definer of definers) {
        if (referencer === definer) {
          edges.push({ from: referencer, to: definer, weight: weight * 0.1 });
        } else {
          edges.push({ from: referencer, to: definer, weight });
        }
        nodes.add(referencer);
        nodes.add(definer);
      }
    }
  }

  for (const ident of defines.keys()) {
    if (references.has(ident)) continue;
    for (const definer of defines.get(ident) ?? []) {
      edges.push({ from: definer, to: definer, weight: 0.1 });
    }
  }

  const fileRanks = computePageRank([...nodes], edges, input.personalization);

  const rankedSymbols: RankedSymbolTag[] = [];
  for (const [key, defs] of definitions) {
    const [relPath, ident] = key.split("::");
    if (!relPath || !ident) continue;
    if (chatPaths.has(relPath)) continue;
    const fileRank = fileRanks[relPath] ?? 0;
    const refCount = (references.get(ident) ?? []).length;
    const score = fileRank * (1 + Math.log1p(refCount));
    for (const def of defs) {
      rankedSymbols.push({ relPath, name: ident, line: def.line, rank: score });
    }
  }

  rankedSymbols.sort((a, b) => b.rank - a.rank);

  const byFile = new Map<string, RankedSymbolTag[]>();
  for (const tag of rankedSymbols) {
    const list = byFile.get(tag.relPath) ?? [];
    list.push(tag);
    byFile.set(tag.relPath, list);
  }

  const rankedFiles: RankedFileEntry[] = [...nodes]
    .map((relPath) => ({
      relPath,
      fileRank: fileRanks[relPath] ?? 0,
      symbols: (byFile.get(relPath) ?? []).slice(0, 12)
    }))
    .sort((a, b) => b.fileRank - a.fileRank);

  // Files without symbols still appear by file rank
  for (const relPath of allPaths) {
    if (!rankedFiles.some((f) => f.relPath === relPath)) {
      rankedFiles.push({ relPath, fileRank: fileRanks[relPath] ?? 0, symbols: [] });
    }
  }

  rankedFiles.sort((a, b) => b.fileRank - a.fileRank);
  return { rankedFiles, edges };
}
