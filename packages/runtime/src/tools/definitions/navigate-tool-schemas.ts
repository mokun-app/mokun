import type { ProviderToolDefinition } from "../../provider/openai-compatible-gateway.js";

import { toolIcons } from "./tool-icons.js";
/**
 * One navigation frontdoor for code mode: the model picks
 * a mode instead of choosing between four similar tools. Each mode runs the
 * existing handler (`NAVIGATE_MODE_HANDLERS`); the chat surface keeps the
 * individual tools.
 */
export const NAVIGATE_TOOLS: ProviderToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "workspace_navigate",
      description:
        "Find code by binding, structure or meaning — not a text search (workspace_search) and not a whole-file read (workspace_read). " +
        "How: {mode, …}. mode=knowledge {query, level?, path?, scope?} — semantic search when you know WHAT but not WHERE; hits carry a ref for workspace_read. " +
        "mode=references {symbol, path?} — definitions and call sites (bindings), before a rename/signature change/delete. " +
        "mode=symbol {path, symbol, type?} — one function/class body by name, e.g. AuthService.login. " +
        "mode=structural {pattern, lang?, path?, include?} — AST-shape search with $NAME/$$$ holes; the pattern must parse as complete code. " +
        "mode=diagnostics {path} — current compiler / language-server errors and warnings for one file. " +
        "mode=type {symbol, path?, line?} — the language server's type, signature and docs for a symbol; for a local or parameter give path + the line it is on.",
      parameters: {
        type: "object",
        properties: {
          mode: {
            type: "string",
            enum: ["knowledge", "references", "symbol", "structural", "diagnostics", "type"],
            description: "Which navigation to run."
          },
          query: {
            type: "string",
            description: "knowledge: natural-language description of the behavior or concept."
          },
          symbol: {
            type: "string",
            description: "references/symbol/type: name or dotted path, e.g. MyClass.handleClick."
          },
          line: {
            type: "number",
            minimum: 1,
            description:
              "type: 1-based line where the symbol appears (needed for locals/parameters)."
          },
          path: {
            type: "string",
            description: "File or folder to narrow to (symbol: the file that defines it)."
          },
          type: {
            type: "string",
            description:
              "symbol: optional kind filter — function, method, class, interface, type, enum."
          },
          include_anchors: {
            type: "boolean",
            description: "symbol: include hash anchors on the extracted lines."
          },
          pattern: {
            type: "string",
            description:
              "structural: AST pattern with $NAME/$$$ holes, e.g. 'function $NAME($$$ARGS)'."
          },
          lang: {
            type: "string",
            description:
              "structural: pattern language (ts, tsx, js, python, go, rust, …); inferred when omitted."
          },
          include: {
            type: "array",
            items: { type: "string" },
            description: 'structural: only search paths matching these globs, e.g. ["src/**/*.ts"].'
          },
          level: {
            type: "string",
            enum: ["chunks", "files"],
            description:
              'knowledge: "files" = one card per matching file; "chunks" (default) = passages.'
          },
          scope: {
            type: "string",
            enum: ["all", "documents", "code"],
            description: "knowledge: all (default), documents only, or workspace code only."
          },
          maxResults: {
            type: "number",
            minimum: 1,
            maximum: 200,
            description: "Maximum results (knowledge ≤ 20, structural ≤ 200)."
          }
        },
        required: ["mode"]
      }
    }
  }
];

export const NAVIGATE_TOOL_SCHEMAS_ICONS = toolIcons({
  search: ["workspace_navigate"]
});
