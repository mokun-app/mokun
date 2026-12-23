/**
 * Resolve the END line of the syntactic block that BEGINS on a given line.
 *
 * This is the piece that lets an edit name a whole construct with a single
 * anchor. Counting a closing brace twenty lines down is exactly the task small
 * local models fail at, and the failure is silent and destructive: an
 * end-anchor that is one line short leaves a dangling `}`, one line long eats
 * the next declaration. Tree-sitter already knows where the block ends, so the
 * model should never be asked.
 */

import type { Node } from "web-tree-sitter";
import { readDecodedText } from "../tools/workspace-write/text-file-codec.js";
import { loadRequiredLanguageParsers } from "./language-parser.js";

export interface BlockRange {
  startLine: number;
  endLine: number;
  /** Node type, for the normalization note shown back to the model. */
  nodeType: string;
}

/** Node types that are containers rather than a construct a model would target. */
const NON_BLOCK_TYPES = new Set(["program", "source_file", "module", "translation_unit"]);

/**
 * The outermost multi-line node that starts exactly on `line`.
 *
 * Outermost matters: for `export function f() {}` the `function_declaration`
 * and the `export_statement` both start on the same line, and the model that
 * pointed at that line meant the exported thing, not its inner half.
 */
function findBlockNodeAtLine(root: Node, line: number): Node | null {
  let best: Node | null = null;
  const stack: Node[] = [root];
  while (stack.length > 0) {
    const node = stack.pop()!;
    if (node.endPosition.row < line || node.startPosition.row > line) continue;
    if (
      node.startPosition.row === line &&
      node.endPosition.row > line &&
      !NON_BLOCK_TYPES.has(node.type)
    ) {
      if (!best || node.endPosition.row > best.endPosition.row) best = node;
    }
    for (let i = 0; i < node.childCount; i++) {
      const child = node.child(i);
      if (child) stack.push(child);
    }
  }
  return best;
}

/**
 * Resolve the block starting at `startLine` (0-based).
 *
 * Returns null when the language is unsupported, the file does not parse, or
 * the line opens no multi-line construct. A null answer must surface as a
 * rejected edit, never as a silent fallback to a single-line edit: "replace
 * this whole function" and "replace this one line" are not interchangeable.
 */
export async function resolveBlockRange(
  absolutePath: string,
  startLine: number
): Promise<BlockRange | null> {
  const languageParsers = await loadRequiredLanguageParsers([absolutePath]);
  const ext = absolutePath.split(".").pop()?.toLowerCase() ?? "";
  const parser = languageParsers[ext]?.parser;
  if (!parser) return null;

  const content = await readDecodedText(absolutePath);
  const tree = parser.parse(content);
  try {
    if (!tree?.rootNode) return null;
    const node = findBlockNodeAtLine(tree.rootNode, startLine);
    if (!node) return null;
    return {
      startLine,
      endLine: node.endPosition.row,
      nodeType: node.type
    };
  } finally {
    tree?.delete();
  }
}
