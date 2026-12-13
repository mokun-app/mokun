import type { ProviderToolDefinition } from "../../provider/openai-compatible-gateway.js";

import { toolIcons } from "./tool-icons.js";
export const WORKSPACE_READ_TOOL_SCHEMAS: ProviderToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "workspace_pwd",
      description: "Return the current working directory of the workspace.",
      parameters: { type: "object", properties: {} }
    }
  },
  {
    type: "function",
    function: {
      name: "workspace_ls",
      description:
        "List files and directories in the given workspace path, or find files by glob: with `pattern` (** recurses, e.g. src/**/*.ts) the matches under `path` are returned instead of one directory. If no path is provided, lists the workspace root. Optional details/sort/kind/modified_after/offset return size, mtime and kind per entry, newest-first or largest-first ordering, filters and paging. A pattern returns at most 120 matches unless limit raises it (max 500).",
      parameters: {
        type: "object",
        properties: {
          // Before path: a glob call names its pattern first, and an
          // order-enforcing grammar would otherwise foreclose it after path.
          pattern: {
            type: "string",
            description:
              'Glob to find files recursively under path instead of listing one directory (e.g. "*.ts", "src/**/*.json").'
          },
          path: {
            type: "string",
            description: "Relative path within the workspace. Defaults to current directory."
          },
          details: {
            type: "boolean",
            description:
              "Add size, modified time and kind (pdf/word/spreadsheet/presentation/image/email/…) to each entry."
          },
          sort: {
            type: "string",
            enum: ["name", "mtime", "size"],
            description:
              "Order entries by name (default), mtime (newest first) or size (largest first)."
          },
          order: {
            type: "string",
            enum: ["asc", "desc"],
            description: "Override the sort direction."
          },
          kind: {
            type: "string",
            enum: [
              "folder",
              "pdf",
              "word",
              "spreadsheet",
              "presentation",
              "image",
              "email",
              "audio",
              "video",
              "archive",
              "code",
              "text",
              "other"
            ],
            description: "Only entries of this kind."
          },
          modified_after: {
            type: "string",
            description: "ISO date/time — only entries modified at or after it (e.g. 2025-01-01)."
          },
          offset: {
            type: "integer",
            description: "Skip this many entries (paging; see nextOffset)."
          },
          limit: {
            type: "integer",
            description:
              "Entries per page with a listing option (default 200, max 1000). With pattern alone: max matches returned (default 120, max 500)."
          }
        },
        required: []
      }
    }
  },
  {
    type: "function",
    function: {
      name: "workspace_read",
      description:
        "Read a file. How: {path} or {paths}; output has line numbers. Do not cat/head/sed via shell_exec. Reading a .png/.jpg/.webp path AUTO-ATTACHES the image for visual inspection on the next vision turn (screenshots, contact sheets, mockups — no Playwright or file server needed). Also extracts text from common binary documents/images (PDF, DOCX, PPTX, XLSX, PNG/JPG via OCR) when direct text read is not possible. Documents (PDF/DOCX/PPTX/XLSX/CSV) read by ref — copy it from search hits or unit headings: file#Sheet!A1:F40, file#p=4, file#slide=7, file#table=2; long reads end with the next ref to continue. pages/slides/sheets also fetch units; set include_vision=true to rasterize key pages/slides at 1280px (max 3) for the vision model. For exploration use view=skeleton, then view=full before workspace_replace / workspace_replace_symbol. Hashline profiles prefix Word§ anchors on reads automatically — they are display chrome, stripped from all edit/search arguments, and do not make duplicate lines unique. Otherwise set include_anchors=true only before workspace_edit_anchored recovery (not for workspace_replace). If path/paths are omitted and the user attached a document or image this turn, that attachment is used. Supports full, excerpt, skeleton, and reduced views; pagination; indentation blocks; multi-path parallel reads; and a 50 KB cap.",
      parameters: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description:
              "Relative path to the file or directory within the workspace (or an attachment path= from [ATTACHMENT_EVIDENCE])."
          },
          paths: {
            type: "array",
            items: { type: "string" },
            description:
              "PREFERRED when reading 2-5 related files: all are read in parallel, each section labeled with its path."
          },
          ref: {
            type: "string",
            description:
              'Document address to read, copied verbatim: "Licenses.xlsx#Costs!A14:F40", "Report.pdf#p=4" (or p=4-6), "Deck.pptx#slide=7", "Contract.docx#table=2", "…#section=3", "…#offset=812". A bare anchor ("Costs!A1:C9") applies to path.'
          },
          offset: {
            type: "integer",
            description: "1-based line number to start reading from. Defaults to 1."
          },
          limit: {
            type: "integer",
            description:
              "Maximum number of lines to read. Defaults to 800. Increase up to 2000 for large files. Output also capped at 50 KB."
          },
          mode: {
            type: "string",
            description:
              '"slice" (default) for offset/limit pagination, or "indentation" for semantic code block extraction around anchor_line.'
          },
          anchor_line: {
            type: "integer",
            description:
              "1-based absolute file line. When mode is omitted: with limit → slice seek from this line (limit honored); without limit → indentation block extraction. With mode=slice, treated as offset. With mode=indentation, always extracts the enclosing block."
          },
          include_header: {
            type: "boolean",
            description: "When mode=indentation: include import/require statements above the block."
          },
          include_anchors: {
            type: "boolean",
            description:
              "On hashline profiles the harness prefixes Word§ anchors even when omitted — they are display chrome stripped from edit/search arguments, not uniqueness handles. Otherwise set true only before workspace_edit_anchored recovery. Default on replace/whole profiles is plain line numbers for workspace_replace / workspace_replace_symbol."
          },
          pages: {
            type: "array",
            items: { type: "integer" },
            description: "1-based PDF page indexes to extract (structured units)."
          },
          slides: {
            type: "array",
            items: { type: "integer" },
            description: "1-based PowerPoint slide indexes to extract (structured units)."
          },
          sheets: {
            type: "array",
            items: { type: "integer" },
            description: "1-based spreadsheet sheet indexes to extract (structured units)."
          },
          include_vision: {
            type: "boolean",
            description:
              "For PDF/PPTX: rasterize selected pages/slides (or first units) at 1280px long edge and attach for the next vision turn. Max 3 images."
          },
          archive_entry: {
            type: "string",
            description:
              "For a ZIP path only: read one exact safe text entry returned by the archive inventory. Omit to list the bounded inventory. Nested archives, active content, unsafe paths, oversized entries, and binary entries are never extracted."
          },
          intent: {
            type: "string",
            enum: ["explore", "verify"],
            description:
              'Use "verify" after you wrote a file and only need to confirm saved contents — does not count toward read-loop limits.'
          },
          view: {
            type: "string",
            enum: ["full", "excerpt", "skeleton", "reduce"],
            description:
              "Compact frontdoor view: full (default), excerpt (head/tail), skeleton (signatures), or reduce (auto budget-aware). Delegates to the existing readers."
          },
          max_chars: {
            type: "integer",
            description:
              "Maximum characters returned, any view; a longer read is cut with a note. excerpt/reduce default 8000 (max 24000). With `paths`, shared by the files."
          }
        },
        required: []
      }
    }
  },
  {
    type: "function",
    function: {
      name: "workspace_reduce",
      description:
        "Return a context-budget-friendly view of a file: structural skeleton (signatures) or head/tail excerpt. Prefer this over workspace_read when exploring large files on local models.",
      parameters: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description: "Relative path to the file within the workspace."
          },
          mode: {
            type: "string",
            enum: ["auto", "skeleton", "excerpt"],
            description:
              '"auto" (default) uses skeleton when it fits the budget, otherwise excerpt. "skeleton" signatures only. "excerpt" numbered head/tail lines.'
          },
          max_chars: {
            type: "integer",
            description: "Maximum characters to return (default 8000, max 24000)."
          }
        },
        required: ["path"]
      }
    }
  },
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
  },
  {
    type: "function",
    function: {
      name: "workspace_glob",
      description:
        "Find files matching a glob pattern. Supports ** for recursive matching. Prefer this over shell `find`/`fd`.",
      parameters: {
        type: "object",
        properties: {
          pattern: {
            type: "string",
            description: 'Glob pattern to match (e.g., "*.ts", "src/**/*.json").'
          },
          path: {
            type: "string",
            description: "Directory to search in (default: the working folder or workspace root)."
          },
          max_matches: {
            type: "integer",
            description: "Maximum number of matches to return. Defaults to 120."
          },
          details: {
            type: "boolean",
            description:
              "Add size, modified time and kind (pdf/word/spreadsheet/presentation/image/email/…) to each entry."
          },
          sort: {
            type: "string",
            enum: ["name", "mtime", "size"],
            description:
              "Order entries by name (default), mtime (newest first) or size (largest first)."
          },
          order: {
            type: "string",
            enum: ["asc", "desc"],
            description: "Override the sort direction."
          },
          kind: {
            type: "string",
            enum: [
              "folder",
              "pdf",
              "word",
              "spreadsheet",
              "presentation",
              "image",
              "email",
              "audio",
              "video",
              "archive",
              "code",
              "text",
              "other"
            ],
            description: "Only entries of this kind."
          },
          modified_after: {
            type: "string",
            description: "ISO date/time — only entries modified at or after it (e.g. 2025-01-01)."
          },
          offset: {
            type: "integer",
            description: "Skip this many entries (paging; see nextOffset)."
          },
          limit: {
            type: "integer",
            description: "Entries per page with any listing option (default 200, max 1000)."
          }
        },
        required: ["pattern"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "workspace_search",
      description:
        'Search file contents across the workspace (ripgrep-backed). Prefer this over shell `rg`/`grep`/`git grep`. Returns matching lines with file:line. The query is a LITERAL string by default — pass regex=true to use a pattern. Queries that clearly look like regex (e.g. containing `|` or `\\s`) are auto-promoted to regex mode, and the result says so. Matching is smart-case: lowercase queries match any case, a query containing an uppercase letter matches exactly. Narrow big searches with include/exclude globs (`include: ["*.ts"]`) rather than raising max_matches. Use output_mode="files" when you only need which files match, or "count" for per-file totals. PDF/Word/Excel/PowerPoint content is searched too: document hits are listed as `file#ref  text` (e.g. `Licenses.xlsx#Costs!A5:F5`) — open one with workspace_read {ref}. Numbers match any spelling (13800 = 13.800 = 13,800.00 €). max_matches is a total across files.',
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Text to search for in file contents." },
          path: {
            type: "string",
            description: "Directory or file to search within. Defaults to current directory."
          },
          regex: {
            type: "boolean",
            description:
              "Treat query as a regular expression. Default false (literal) — leave off unless you actually need a pattern."
          },
          case_sensitive: {
            type: "boolean",
            description: "Force exact-case matching. Default false (smart-case)."
          },
          include: {
            type: "array",
            items: { type: "string" },
            description:
              'Only search paths matching these globs (relative to path or the workspace root), e.g. ["*.ts", "src/**"].'
          },
          exclude: {
            type: "array",
            items: { type: "string" },
            description: 'Skip paths matching these globs, e.g. ["*.test.ts"].'
          },
          output_mode: {
            type: "string",
            enum: ["content", "files", "count"],
            description:
              "content (default) = matching lines, files = matching paths only, count = matches per file."
          },
          context_lines: {
            type: "integer",
            description: "Lines of context around each match in content mode. Defaults to 0."
          },
          max_matches: {
            type: "integer",
            description: "Maximum number of matches to return. Defaults to 60."
          }
        },
        required: ["query"]
      }
    }
  },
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

export const WORKSPACE_READ_TOOL_SCHEMAS_ICONS = toolIcons({
  read: [
    "workspace_pwd",
    "workspace_ls",
    "workspace_read",
    "workspace_reduce",
    "workspace_read_skeleton",
    "workspace_read_symbol"
  ],
  search: [
    "workspace_glob",
    "workspace_search",
    "workspace_find_references",
    "workspace_search_structural",
    "scip_index_workspace"
  ],
  write: ["workspace_replace_symbol", "workspace_rename_symbol"]
});
