/** One source file's definitions and references, as the symbol index stores them. */

import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import type { Tree } from "web-tree-sitter";

import type { LanguageParserMap } from "./language-parser.js";
import type { FileIndexEntry } from "./types.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

const MAX_FILE_SIZE = 1024 * 1024; // @provenance cap

export type IndexedSymbol = FileIndexEntry["symbols"][number];

export function groupByName(symbols: readonly IndexedSymbol[]): Map<string, IndexedSymbol[]> {
  const grouped = new Map<string, IndexedSymbol[]>();
  for (const sym of symbols) {
    const list = grouped.get(sym.n);
    if (list) list.push(sym);
    else grouped.set(sym.n, [sym]);
  }
  return grouped;
}

export async function indexFile(
  absolutePath: string,
  languageParsers: LanguageParserMap
): Promise<FileIndexEntry | null> {
  try {
    const stats = await stat(absolutePath);
    if (stats.size > MAX_FILE_SIZE) return null;

    const fileContent = await readFile(absolutePath, "utf8");
    const ext = path.extname(absolutePath).toLowerCase().slice(1);
    const { parser, query } = languageParsers[ext] || {};
    if (!parser || !query) return null;

    let tree: Tree | null = null;
    try {
      tree = parser.parse(fileContent);
      if (!tree?.rootNode) return null;

      const symbols: FileIndexEntry["symbols"] = [];
      for (const capture of query.captures(tree.rootNode)) {
        const { node, name } = capture;
        if (name === "name.reference" || name.includes("name.definition")) {
          symbols.push({
            n: fileContent.slice(node.startIndex, node.endIndex),
            t: name.includes("name.definition") ? "d" : "r",
            ...(name.split(".").pop() ? { k: name.split(".").pop()! } : {}),
            r: [
              node.startPosition.row,
              node.startPosition.column,
              node.endPosition.row,
              node.endPosition.column
            ]
          });
        }
      }

      return { mtime: stats.mtimeMs, size: stats.size, symbols };
    } finally {
      tree?.delete();
    }
  } catch (error) {
    noteSuppressedError("symbol-index.indexFile", error, "probe");
    return null;
  }
}
