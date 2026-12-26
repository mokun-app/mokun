/**
 * Schemas of the syntax-tree and binding-index tools, listed by the workspace
 * read schemas: by-symbol reads and edits, references, structural search.
 */

import type { ProviderToolDefinition } from "../../provider/openai-compatible-gateway.js";

export const WORKSPACE_SYMBOL_TOOL_SCHEMAS: ProviderToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "workspace_read_skeleton",
      description:
        "List top-level signatures without bodies (tree-sitter). Not a text search and not a whole-file read. How: {paths} (max 8). Cheaper than workspace_read when exploring; heuristic fallback when AST is unavailable.",
      parameters: {
        type: "object",
        properties: {
          paths: {
            type: "array",
            items: { type: "string" },
            description: "Relative file paths to extract skeletons from (max 8)."
          },
          include_anchors: {
            type: "boolean",
            description: "When true, include hash anchors on skeleton lines."
          }
        },
        required: ["paths"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "workspace_read_symbol",
      description:
        "Read one function/class body by name (tree-sitter). Not a text search and not a whole-file read. How: {path, symbol} e.g. AuthService.login. Dotted names and a kind filter are optional; heuristic fallback when AST is unavailable.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "Relative path to the source file." },
          symbol: {
            type: "string",
            description: "Symbol name or dotted path, e.g. MyClass.handleClick."
          },
          type: {
            type: "string",
            description:
              "Optional symbol kind filter: function, method, class, interface, type, enum."
          },
          include_anchors: {
            type: "boolean",
            description: "When true, include hash anchors on extracted lines."
          }
        },
        required: ["path", "symbol"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "workspace_replace_symbol",
      description:
        "Replace a whole function/class body by name (tree-sitter). Prefer this over old_string/new_string edits for structural edits. How: replacements[{path, symbol, text}]. Batch across files in one call.",
      parameters: {
        type: "object",
        properties: {
          replacements: {
            type: "array",
            description: "Symbol replacements to apply.",
            items: {
              type: "object",
              properties: {
                path: { type: "string", description: "Relative file path." },
                symbol: {
                  type: "string",
                  description: "Symbol name or dotted path, e.g. AuthService.login."
                },
                text: {
                  type: "string",
                  description: "Complete replacement source for the symbol."
                },
                type: {
                  type: "string",
                  description:
                    "Optional kind filter: function, method, class, struct, interface, protocol, type, enum, record, property."
                }
              },
              required: ["path", "symbol", "text"]
            }
          }
        },
        required: ["replacements"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "workspace_rename_symbol",
      description:
        "Rename a symbol across paths via the AST index. Prefer this over search-then-replace edits for identifier renames. How: {existing_symbol, new_symbol, paths}.",
      parameters: {
        type: "object",
        properties: {
          existing_symbol: {
            type: "string",
            description: "Exact symbol name to rename."
          },
          new_symbol: { type: "string", description: "New symbol name." },
          paths: {
            type: "array",
            items: { type: "string" },
            description: "Relative directories or files to rename within."
          }
        },
        required: ["existing_symbol", "new_symbol", "paths"]
      }
    }
  }
];

export const WORKSPACE_CODE_INDEX_TOOL_SCHEMAS: ProviderToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "workspace_find_references",
      description:
        "Find definitions and call sites (bindings, not text). Not a text search. How: {symbol, path?}. Use before rename/signature/delete, or when a name is ambiguous (same method on two classes, re-exports). SCIP when indexed; otherwise language server — reports clearly when neither can resolve the symbol.",
      parameters: {
        type: "object",
        properties: {
          symbol: {
            type: "string",
            description: "Symbol name, e.g. resolveSamplingParams or handleClick."
          },
          path: {
            type: "string",
            description:
              "Optional relative file the symbol is defined in — disambiguates a name that occurs in several files."
          }
        },
        required: ["symbol"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "workspace_search_structural",
      description:
        "Search code by AST shape with $NAME/$$$. Not a text search, not a filesystem path or English phrase. How: {pattern} e.g. 'export function $NAME($$$ARGS)'. Pattern must parse as complete code — match the whole try statement, not a bare catch clause. Paths/URL/phrases belong to workspace_search or search_project_knowledge. Prefer this when a regex would break on formatting; workspace_search for an exact literal.",
      parameters: {
        type: "object",
        properties: {
          pattern: {
            type: "string",
            description:
              "Structural AST pattern with $NAME / $$$ holes, e.g. 'export function $NAME($$$ARGS)' or 'console.log($$$)'. Never a filesystem path, URL route, or filename."
          },
          lang: {
            type: "string",
            description:
              "Language of the pattern: ts, tsx, js, jsx, python, go, rust, java, c, cpp, csharp, ruby, php, swift, kotlin. Inferred from `path`/`include` when omitted."
          },
          path: {
            type: "string",
            description: "Relative directory or file to search. Defaults to the workspace root."
          },
          include: {
            type: "array",
            items: { type: "string" },
            description: 'Only search paths matching these globs, e.g. ["src/**/*.ts"].'
          },
          maxResults: {
            type: "number",
            minimum: 1,
            maximum: 200,
            description: "Maximum matches to return. Default: 60."
          }
        },
        required: ["pattern"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "scip_index_workspace",
      description:
        "Build the SCIP binding index (TypeScript/JavaScript projects only) so reference lookups are complete. Not a search. How: no args. Run once per repo or after a large branch switch. A cold language server reports declarations only, which reads like 'nothing calls this'.",
      parameters: { type: "object", properties: {} }
    }
  }
];
