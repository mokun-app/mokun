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
import { admitIndexedRelPath } from "../../workspace/workspace-scan-utils.js";
import { HARNESS_FILE_MAX_BYTES } from "../../utils/harness-fs.js";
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

/** Who defines and who references each identifier, and where definitions sit. */
function collectSymbolTables(files: Record<string, FileIndexEntry>) {
  const defines = new Map<string, Set<string>>();
  const references = new Map<string, string[]>();
  const definitions = new Map<string, Array<{ line: number }>>();
  for (const [relPath, entry] of Object.entries(files)) {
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
  return { defines, references, definitions };
}

/** The reference graph between files, weighted by how telling each identifier is. */
function referenceEdges(input: {
  allPaths: readonly string[];
  defines: ReadonlyMap<string, Set<string>>;
  references: ReadonlyMap<string, string[]>;
  mentioned: ReturnType<typeof mentionedIdentsFromMessage>;
  chatPaths: ReadonlySet<string>;
}) {
  const { allPaths, defines, references, mentioned, chatPaths } = input;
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
  return { nodes, edges };
}

function rankSymbols(
  definitions: ReadonlyMap<string, Array<{ line: number }>>,
  references: ReadonlyMap<string, string[]>,
  fileRanks: Record<string, number>,
  chatPaths: ReadonlySet<string>
): RankedSymbolTag[] {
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
  return rankedSymbols;
}

function rankedFileList(input: {
  nodes: ReadonlySet<string>;
  allPaths: readonly string[];
  rankedSymbols: readonly RankedSymbolTag[];
  fileRanks: Record<string, number>;
}): RankedFileEntry[] {
  const { nodes, allPaths, rankedSymbols, fileRanks } = input;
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
  return rankedFiles;
}

export function rankFilesFromSymbolIndex(input: {
  files: Record<string, FileIndexEntry>;
  personalization: GraphPersonalization;
  userMessage: string;
  chatPaths?: Set<string>;
}): { rankedFiles: RankedFileEntry[]; edges: WeightedEdge[] } {
  const { defines, references, definitions } = collectSymbolTables(input.files);

  const allPaths = Object.keys(input.files).map((p) => p.replace(/\\/g, "/"));
  const chatPaths = input.chatPaths ?? new Set<string>();
  const mentioned = mentionedIdentsFromMessage(input.userMessage);

  const { nodes, edges } = referenceEdges({
    allPaths,
    defines,
    references,
    mentioned,
    chatPaths
  });

  const fileRanks = computePageRank([...nodes], edges, input.personalization);

  const rankedSymbols = rankSymbols(definitions, references, fileRanks, chatPaths);
  const rankedFiles = rankedFileList({ nodes, allPaths, rankedSymbols, fileRanks });
  return { rankedFiles, edges };
}
