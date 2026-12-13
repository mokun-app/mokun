import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Node, Tree } from "web-tree-sitter";
import type { LanguageParserMap } from "./language-parser.js";
import type { ParsedDefinition } from "./types.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

export async function parseFileDefinitions(
  filePath: string,
  languageParsers: LanguageParserMap
): Promise<ParsedDefinition[] | null> {
  const fileContent = await readFile(filePath, "utf8");
  const ext = path.extname(filePath).toLowerCase().slice(1);
  const { parser, query } = languageParsers[ext] || {};
  if (!parser || !query) return null;

  const definitions: ParsedDefinition[] = [];
  let tree: Tree | null = null;

  try {
    tree = parser.parse(fileContent);
    if (!tree?.rootNode) return null;

    const captures = query.captures(tree.rootNode);
    captures.sort(
      (a: { node: Node }, b: { node: Node }) => a.node.startPosition.row - b.node.startPosition.row
    );

    const lines = fileContent.split("\n");
    const definitionNodes = new Map<number, string>();
    for (const capture of captures) {
      if (capture.name.includes("definition") && !capture.name.includes("name.definition")) {
        definitionNodes.set(capture.node.id, capture.name);
      }
    }

    let lastLineAdded = -1;
    for (const capture of captures) {
      const { node, name } = capture;
      const startLine = node.startPosition.row;
      if (!name.includes("name.definition") || !lines[startLine]) continue;
      if (startLine <= lastLineAdded) continue;

      const def: ParsedDefinition = {
        lineIndex: startLine,
        text: lines[startLine],
        indentation: lines[startLine].match(/^\s*/)?.[0] ?? ""
      };

      let definitionNode: Node | null = null;
      let current: Node | null = node;
      while (current) {
        if (definitionNodes.has(current.id)) {
          definitionNode = current;
          break;
        }
        current = current.parent;
      }
      if (definitionNode) {
        def.lineCount = definitionNode.endPosition.row - definitionNode.startPosition.row + 1;
      }

      definitions.push(def);
      lastLineAdded = startLine;
    }
  } catch (error) {
    noteSuppressedError("parse-file.parseFileDefinitions", error, "probe");
    return null;
  } finally {
    tree?.delete();
  }

  return definitions.length > 0 ? definitions : null;
}
