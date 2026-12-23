import path from "node:path";
import type { Node, QueryMatch } from "web-tree-sitter";
import { formatLineForModel } from "../tools/line-hashing.js";
import { AnchorStateManager } from "../tools/anchor-state-manager.js";
import { extractSymbolRange } from "../tools/file-skeleton.js";
import { readDecodedText } from "../tools/workspace-write/text-file-codec.js";
import { loadRequiredLanguageParsers, type LanguageParserMap } from "./language-parser.js";
import { parseFileDefinitions } from "./parse-file.js";
import type { SymbolRange } from "./types.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

/** Map tool-schema / model-facing kind labels onto query capture kinds. */
function normalizeSymbolKind(kind: string): string {
  switch (kind) {
    case "struct":
    case "record":
      return "class";
    case "protocol":
    case "trait":
      return "interface";
    default:
      return kind;
  }
}

function areTypesCompatible(defType: string, reqType?: string): boolean {
  if (!reqType || defType === reqType) return true;
  const normDef = normalizeSymbolKind(defType);
  const normReq = normalizeSymbolKind(reqType);
  if (normDef === normReq) return true;
  const callable = ["function", "method"];
  if (callable.includes(normDef) && callable.includes(normReq)) return true;
  // Rust/C enums are tagged @definition.class; models still pass type: "enum".
  if (normDef === "class" && normReq === "enum") return true;
  // Swift/Kotlin computed members are properties; models often say "method".
  const member = ["method", "property"];
  if (member.includes(normDef) && member.includes(normReq)) return true;
  return false;
}

function startsItsLine(content: string, node: Node): boolean {
  const lineStart = content.lastIndexOf("\n", node.startIndex - 1) + 1;
  return content.slice(lineStart, node.startIndex).trim() === "";
}

function getExtendedRange(
  targetNode: Node,
  fileContent: string
): { startIndex: number; endIndex: number; startLine: number } {
  let startIndex = targetNode.startIndex;
  let endIndex = targetNode.endIndex;
  let startLine = targetNode.startPosition.row;

  let currentNode = targetNode;
  const wrapperTypes = [
    "export_statement",
    "export_declaration",
    "ambient_declaration",
    "decorated_definition",
    "internal_module"
  ];

  while (currentNode.parent && wrapperTypes.includes(currentNode.parent.type)) {
    currentNode = currentNode.parent;
    startIndex = currentNode.startIndex;
    endIndex = currentNode.endIndex;
    startLine = currentNode.startPosition.row;
  }

  while (currentNode.previousNamedSibling) {
    const prev = currentNode.previousNamedSibling;
    const isComment = prev.type.includes("comment");
    const isAttachedMarkup = prev.type === "decorator" || prev.type === "attribute";
    // A comment belongs to the construct only when it is the line directly above
    // and starts its own line; a header block or a trailing `// note` does not.
    if (
      isAttachedMarkup ||
      (isComment && prev.endPosition.row + 1 === startLine && startsItsLine(fileContent, prev))
    ) {
      startIndex = prev.startIndex;
      startLine = prev.startPosition.row;
      currentNode = prev;
    } else {
      break;
    }
  }

  return { startIndex, endIndex, startLine };
}

const CONTAINER_SYMBOL_KINDS = new Set(["class", "interface", "module", "enum", "type"]);

function buildNodeToMatchMap(matches: QueryMatch[]): Map<number, QueryMatch> {
  const nodeToMatch = new Map<number, QueryMatch>();
  for (const match of matches) {
    const nameCapture = match.captures.find((c) => c.name.startsWith("name.definition"));
    const defCapture = match.captures.find((c) => c.name.startsWith("definition."));
    if (!nameCapture || !defCapture) continue;

    for (const capture of match.captures) {
      if (capture.name.startsWith("name.") || capture.name.startsWith("definition.")) {
        nodeToMatch.set(capture.node.id, match);
      }
    }

    const defKind = defCapture.name.split(".").pop() ?? "";
    if (!CONTAINER_SYMBOL_KINDS.has(defKind)) continue;

    // Query captures often put the container name on an inner node (Swift
    // `extension S` tags user_type, not class_declaration). Propagate scope
    // matches to ancestors so dotted lookups like S.greet resolve.
    let scopeNode: Node | null = defCapture.node;
    while (scopeNode?.parent) {
      scopeNode = scopeNode.parent;
      if (!nodeToMatch.has(scopeNode.id)) {
        nodeToMatch.set(scopeNode.id, match);
      }
    }
  }
  return nodeToMatch;
}

/** A grammar or query that fails to load leaves the lexical fallback, never a raw parser error. */
async function loadParsersOrNone(absolutePath: string): Promise<LanguageParserMap> {
  try {
    return await loadRequiredLanguageParsers([absolutePath]);
  } catch (error) {
    noteSuppressedError("symbol-bridge.loadParsersOrNone", error, "probe");
    return {};
  }
}

/** The definition lines a symbol lookup could have named — what an unknown name is told. */
export async function describeFoundSymbols(absolutePath: string, limit = 25): Promise<string> {
  const definitions = await parseFileDefinitions(
    absolutePath,
    await loadParsersOrNone(absolutePath)
  ).catch((error: unknown) => {
    noteSuppressedError("symbol-bridge.describeFoundSymbols", error, "probe");
    return null;
  });
  if (!definitions) {
    return "No symbols are indexed in this file (HTML inline <script> and some Swift constructs are not); use workspace_read and workspace_replace.";
  }
  const lines = definitions.slice(0, limit).map((d) => `  ${d.text.trim().slice(0, 120)}`);
  const more = definitions.length > limit ? `\n  … ${definitions.length - limit} more` : "";
  return `Symbols found:\n${lines.join("\n")}${more}`;
}

export async function getSymbolRange(
  absolutePath: string,
  symbol: string,
  type?: string
): Promise<SymbolRange | null> {
  const languageParsers = await loadParsersOrNone(absolutePath);
  const ext = path.extname(absolutePath).toLowerCase().slice(1);
  const { parser, query } = languageParsers[ext] || {};
  // The returned offsets index the text the editor splices.
  const fileContent = await readDecodedText(absolutePath);

  if (parser && query) {
    const tree = parser.parse(fileContent);
    if (tree?.rootNode) {
      try {
        const matches = query.matches(tree.rootNode);
        const nodeToMatch = buildNodeToMatchMap(matches);
        const normalizedRequestedSymbol = symbol.replace(/::/g, ".");

        for (const match of matches) {
          const nameCapture = match.captures.find((c: { name: string }) =>
            c.name.startsWith("name.definition")
          );
          const defCapture =
            match.captures.find((c: { name: string }) => c.name.startsWith("definition.")) ??
            match.captures.find((c: { name: string }) => !c.name.startsWith("name."));

          if (!nameCapture || !defCapture) continue;

          const nameText = fileContent.slice(
            nameCapture.node.startIndex,
            nameCapture.node.endIndex
          );
          const defType = defCapture.name.split(".").pop() ?? "";

          let fullName = nameText;
          let currentNode: Node = defCapture.node;
          const seenMatches = new Set<QueryMatch>([match]);
          while (currentNode.parent) {
            currentNode = currentNode.parent;
            const parentMatch = nodeToMatch.get(currentNode.id);
            if (parentMatch && !seenMatches.has(parentMatch)) {
              const parentNameCap = parentMatch.captures.find((c: { name: string }) =>
                c.name.startsWith("name.")
              );
              if (parentNameCap) {
                const parentNameText = fileContent.slice(
                  parentNameCap.node.startIndex,
                  parentNameCap.node.endIndex
                );
                fullName = `${parentNameText}.${fullName}`;
                seenMatches.add(parentMatch);
              }
            }
          }

          const normalizedFullName = fullName.replace(/::/g, ".");
          if (
            (normalizedFullName === normalizedRequestedSymbol ||
              normalizedFullName.endsWith("." + normalizedRequestedSymbol)) &&
            areTypesCompatible(defType, type)
          ) {
            const range = getExtendedRange(defCapture.node, fileContent);
            return { ...range, nameText };
          }
        }
      } catch (error) {
        // Invalid query / grammar mismatch — lexical fallback below.
        noteSuppressedError("symbol-bridge.getSymbolRange", error, "probe");
      } finally {
        tree.delete();
      }
    }
  }

  return extractSymbolRange(fileContent, symbol);
}

export async function getSymbolBlock(
  absolutePath: string,
  symbol: string,
  type?: string
): Promise<string | null> {
  const range = await getSymbolRange(absolutePath, symbol, type);
  if (!range) return null;
  const fileContent = await readDecodedText(absolutePath);
  return fileContent.slice(range.startIndex, range.endIndex);
}

export async function getFileSkeletonAst(
  absolutePath: string,
  options?: { includeAnchors?: boolean; sessionId?: string }
): Promise<string | null> {
  const languageParsers = await loadRequiredLanguageParsers([absolutePath]);
  const definitions = await parseFileDefinitions(absolutePath, languageParsers);
  if (!definitions) return null;

  const fileContent = await readDecodedText(absolutePath);
  const lines = fileContent.split("\n");
  const anchors = AnchorStateManager.reconcile(absolutePath, lines, options?.sessionId);
  const revealAnchors = options?.includeAnchors === true;

  let formattedOutput = "";
  let lastLineAdded = -1;

  for (const def of definitions) {
    const startLine = def.lineIndex;
    if (lastLineAdded !== -1 && startLine > lastLineAdded + 1) {
      formattedOutput += "|----\n";
    }
    if (startLine > lastLineAdded) {
      formattedOutput += `│${formatLineForModel(def.text, anchors[startLine] ?? "", revealAnchors)}\n`;
      if (def.lineCount !== undefined) {
        formattedOutput += `│${def.indentation}    # Lines: ${def.lineCount}\n`;
      }
      lastLineAdded = startLine;
    }
  }

  if (formattedOutput.length > 0) {
    return `|----\n${formattedOutput}|----\n`;
  }
  return null;
}
