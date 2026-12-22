import type { ProviderToolDefinition } from "../../provider/openai-compatible-gateway.js";
import { jsonSchemaMaxItems } from "../../provider/strict-tools.js";
import {
  CHART_SPEC_SCHEMA,
  DOCUMENT_BLOCK_SHAPES,
  DOCUMENT_BLOCK_TYPE_ENUM,
  DOCUMENT_TABLE_THEME_SCHEMA,
  OFFICE_INDEX_PATCH_PROPERTIES,
  OFFICE_MUTATE_MODE_SCHEMA,
  OFFICE_PROPERTIES_SCHEMA,
  SPREADSHEET_MODE_SCHEMA
} from "./artifact-spec-schemas.js";
import { OFFICE_LIMITS } from "../office-spec-limits.js";

import { toolIcons } from "./tool-icons.js";
/** 0-based merge ranges, row 0 = header row (docx tables and sheets). */
const MERGE_CELLS_SCHEMA = {
  type: "array" as const,
  items: {
    type: "object" as const,
    properties: {
      startRow: { type: "number" as const },
      startCol: { type: "number" as const },
      endRow: { type: "number" as const },
      endCol: { type: "number" as const }
    }
  }
};

/**
 * One Word block. Declares only its discriminator: grammar-constrained serving
 * (llama.cpp, llguidance) writes an object's declared keys in DECLARED order, and
 * a block is a union of ~15 shapes — no single order fits `heading` (type, level,
 * text) and `paragraph` (type, text, footnote) at once. With `text` declared
 * before `level`, every heading that wrote its level first lost its text. The
 * shapes live in the create_document card (`compact-tool-schemas.ts`); the parser
 * (`document-block-parse.ts`) stays tolerant of every key and alias.
 */
const DOCUMENT_BLOCK_ITEM_SCHEMA = {
  type: "object" as const,
  properties: {
    type: {
      type: "string" as const,
      enum: [...DOCUMENT_BLOCK_TYPE_ENUM],
      description: "Block kind; its fields follow in any order (see the tool description)."
    }
  },
  required: ["type"],
  additionalProperties: true
};

/**
 * No `required`: a grammar writes required keys BEFORE every optional one, so
 * `[columns, rows]` forced a model binding `from` to re-type the rows anyway.
 * Declared order is the natural writing order (`name, from` | `name, columns, rows`).
 */
const SPREADSHEET_SHEET_ITEM_SCHEMA = {
  type: "object" as const,
  properties: {
    name: { type: "string" as const },
    from: {
      type: "string" as const,
      description:
        'Sheet data from a file the chat can read ("data.csv", "export.xlsx#Costs!A1:F40"): columns and rows come from it — send no rows. columns may pick/order headers.'
    },
    columns: {
      type: "array" as const,
      minItems: 1,
      ...jsonSchemaMaxItems(OFFICE_LIMITS.xlsxColumns),
      items: { type: "string" as const }
    },
    rows: {
      type: "array" as const,
      ...jsonSchemaMaxItems(OFFICE_LIMITS.xlsxRows),
      items: {
        type: "array" as const,
        ...jsonSchemaMaxItems(OFFICE_LIMITS.xlsxColumns),
        description:
          "Cell values, or {value, formula, numFmt, bold, italic, fill, fontColor, align, wrap, link}."
      }
    },
    widths: {
      type: "array" as const,
      ...jsonSchemaMaxItems(OFFICE_LIMITS.xlsxColumns),
      items: { type: "number" as const }
    },
    zebra: { type: "boolean" as const },
    theme: DOCUMENT_TABLE_THEME_SCHEMA,
    freezePanes: {
      type: "object" as const,
      properties: {
        row: { type: "number" as const },
        col: { type: "number" as const }
      }
    },
    mergeCells: MERGE_CELLS_SCHEMA,
    chart: {
      ...CHART_SPEC_SCHEMA,
      description: `Chart picture beside the data. ${CHART_SPEC_SCHEMA.description}`
    }
  }
};

export const ARTIFACT_CREATE_TOOL_SCHEMAS: ProviderToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "create_artifact",
      description:
        'Create a durable chat artifact under artifacts/<short-meaningful-chat-name>/. Prefer this over generic workspace_create for chat artifacts. Use only for compact artifacts (roughly <=120 lines). For longer markdown/HTML, use workspace_create + workspace_append in chunks instead — local models truncate oversized create_artifact tool calls. For a dashboard / tracker / planner / workbench page, call get_artifact_craft with that family first, then write the page here. Before a designed page (deck, document, website, app mockup, …), call get_artifact_craft with its `medium` first and follow what it returns.\n\nICONS — write `<i class="ph ph-NAME" aria-hidden="true"></i>` with a plain Phosphor name (house, users, chart-bar, calendar, map-pin, currency-eur …). Misspelled names are resolved to a real Phosphor icon on save.',
      parameters: {
        type: "object" as const,
        properties: {
          path: {
            type: "string",
            description:
              "Recommended path under artifacts/, or a relative path beginning with artifacts/. Name the file after its content, e.g. artifacts/fitness-dashboard/fitness-dashboard.html. If you omit the file extension, Mokun infers it from the content (for example .html or .md) and names the file after the folder. If you omit path entirely, Mokun derives a folder name from the title or content."
          },
          content: { type: "string", description: "Artifact file contents." },
          pdf: {
            type: "boolean",
            description: "Also write a PDF copy (<name>.pdf) printed from the page."
          },
          title: {
            type: "string",
            description: "Optional human-readable artifact title for metadata."
          },
          template: {
            type: "string",
            description:
              "Optional artifact template/category such as dashboard, report, form, calculator, presentation, landing-page, tool, or generic."
          },
          source_prompt: {
            type: "string",
            description: "Optional short summary of the user request that produced the artifact."
          }
        },
        required: ["content"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "create_document",
      description:
        'Create or incrementally update a real Word (.docx) file — or, with format "pdf", a print PDF of the same spec — from a compact JSON spec. Use for Word documents, Hausarbeiten, reports, letters — not Excel (create_spreadsheet) and not PowerPoint (create_presentation). Charts: a {type:"chart", chart:{…}} block. ' +
        "Do not shell LibreOffice (`soffice`), python-docx, or pip/npm converters. " +
        `${DOCUMENT_BLOCK_SHAPES} One type per block — never figureList/bibliography/index/table flags on a paragraph. ` +
        'Large docs: mode append (end) or patch [{index, delete?, insert?, block?}]. Inventory in the result is the patch target list. For a real Word TOC pass {type:"toc", toc:{depth:3, title:"<heading in the document language>"}}; without a title the TOC has no heading — never fake one as numbered paragraphs. Never hand-write OOXML.',
      parameters: {
        type: "object" as const,
        properties: {
          mode: OFFICE_MUTATE_MODE_SCHEMA,
          title: {
            type: "string",
            description: "Document title (rendered as title; used for the default filename)."
          },
          path: {
            type: "string",
            description:
              "Optional path, e.g. price-list.docx. With a working folder attached, relative paths land in it (default <title>.docx, never overwriting a file Mokun did not create); otherwise under artifacts/ (default documents/<title>.docx). An explicit artifacts/ path stays an artifact. Required for append/patch."
          },
          template: {
            type: "string",
            description:
              "Optional template file (a .dotx/.potx/.xltx or any .docx/.pptx/.xlsx the chat can read): the new file takes its styles/theme, content comes from this call."
          },
          format: {
            type: "string",
            enum: ["docx", "pdf"],
            description: "docx (default, editable Word) or pdf (print PDF of the same blocks)."
          },
          pageNumber: { type: "boolean", description: "Show page numbers in the footer." },
          citationStyle: {
            type: "string",
            enum: ["apa", "mla", "chicago", "harvard", "din1505"],
            description: "Bibliography / in-text citation style. Default apa."
          },
          theme: DOCUMENT_TABLE_THEME_SCHEMA,
          properties: OFFICE_PROPERTIES_SCHEMA,
          header: {
            type: "object",
            properties: {
              text: { type: "string" },
              alignment: { type: "string", enum: ["left", "center", "right"] },
              pageNumber: { type: "boolean" }
            }
          },
          footer: {
            type: "object",
            properties: {
              text: { type: "string" },
              alignment: { type: "string", enum: ["left", "center", "right"] },
              pageNumber: { type: "boolean" }
            }
          },
          blocks: {
            type: "array",
            ...jsonSchemaMaxItems(OFFICE_LIMITS.docxBlocks),
            items: DOCUMENT_BLOCK_ITEM_SCHEMA,
            description:
              'Word blocks in order, each {type, …its fields} as in the tool description. Use runs[].footnote for a marker after a specific inline run; block footnote/footnotes attach at paragraph end. Scholarly lists are their own blocks ({type:"bibliography"} / figureList / index) and are static generated text, not native Word fields. toc inserts a real Word TOC field from heading styles; toc.title localizes its heading and toc.depth controls levels 1–3. Unsupported by this compact schema: endnotes, section-specific page setup, multi-column sections, and native citation/index fields.'
          },
          patch: {
            type: "array",
            description:
              'mode "patch": [{index, delete?, insert?: "before"|"after", block?}]. index is 0-based from inventory[].',
            items: {
              type: "object",
              properties: {
                ...OFFICE_INDEX_PATCH_PROPERTIES,
                block: {
                  type: "object" as const,
                  additionalProperties: true,
                  description: "One block, written as in blocks."
                }
              },
              required: ["index"]
            }
          }
        },
        required: []
      }
    }
  },
  {
    type: "function",
    function: {
      name: "create_spreadsheet",
      description:
        "Create or incrementally update a real Excel (.xlsx) workbook from a compact JSON spec. Use for spreadsheets, workbooks, Excel tables — not Word (create_document) and not PowerPoint (create_presentation). " +
        "Do not shell openpyxl/LibreOffice or pip extra packages. " +
        'Cells may be values or {value, formula, numFmt, bold, fill, link}. Large workbooks: mode "append" (end) or patch [{index, delete?, insert?, sheet?}]. Inventory in the result is the patch target list. To change cells of an existing workbook (uploads, the user\'s files) use edit_document. Never hand-write OOXML.',
      parameters: {
        type: "object" as const,
        properties: {
          mode: SPREADSHEET_MODE_SCHEMA,
          template: {
            type: "string",
            description:
              "Optional template file (a .xltx or any .xlsx the chat can read): the workbook is built on it (theme, cell styles, fonts); its sheets are replaced by this call's."
          },
          title: {
            type: "string",
            description: "Workbook title (used for the default filename)."
          },
          path: {
            type: "string",
            description:
              "Optional path, e.g. costs.xlsx. create/append/patch: with a working folder attached, relative paths land in it (default <title>.xlsx, never overwriting a file Mokun did not create); otherwise under artifacts/ (default documents/<title>.xlsx). Required for append/patch."
          },
          theme: DOCUMENT_TABLE_THEME_SCHEMA,
          properties: OFFICE_PROPERTIES_SCHEMA,
          sheets: {
            type: "array",
            ...jsonSchemaMaxItems(OFFICE_LIMITS.xlsxSheets),
            items: SPREADSHEET_SHEET_ITEM_SCHEMA,
            description:
              'Sheets: [{name?, columns: ["Month", "Amount"], rows: [["Jan", 100], [{formula:"SUM(B2:B13)", numFmt:"#,##0.00"}]], freezePanes?, mergeCells?}] or [{name, from: "data.csv"}] (rows read from the file).'
          },
          patch: {
            type: "array",
            description: 'mode "patch": [{index, delete?, insert?: "before"|"after", sheet?}].',
            items: {
              type: "object",
              properties: {
                ...OFFICE_INDEX_PATCH_PROPERTIES,
                sheet: SPREADSHEET_SHEET_ITEM_SCHEMA
              },
              required: ["index"]
            }
          }
        },
        required: []
      }
    }
  },
  {
    type: "function",
    function: {
      name: "create_whiteboard_artifact",
      description:
        'Create or change a whiteboard the user edits live on the Mokun canvas (frames holding text, shapes, and pen strokes; drag, resize, recolor, and comment without a prompt). Send structure, not pixels: without x/y/w/h, elements stack neatly and the frame grows. A MIND MAP is ONE element {mindmap:"Topic", children:["…", {text:"…", children:["…"]}]} — sized, colored, linked, and laid out for you; never hand-place its boxes. NEW board: pass `whiteboard` {title, board?:{color}, frames:[{name, x?, y?, w?, h?, notes?, elements:[…]}]} (a mind map may sit in top-level `elements`), e.g. {title:"Retro", frames:[{name:"Went well", elements:[{sticky:"Fast CI", color:"green"}, {sticky:"Pairing"}]}]}. Elements are flat — the kind key holds the words: {sticky:"…", color?:"yellow|pink|green|blue|orange|purple|gray"} | {text:"…", size?, color?, bold?} | {bullets:["…"]} | {shape:"rect|roundRect|ellipse|diamond|line", text?, color?} | {points:[{x,y}]} | the mindmap item; x/y/w/h are frame-relative. EXISTING board: send `ops` — {op:"add", frame:"Ideas", text:"…"}, {op:"update", id, text?/color?/size?/x?/y?/w?/h?}, {op:"move", id, x, y}, {op:"remove", id}, {op:"add_frame", name, elements?}, {op:"update_frame", frame, rename?/notes?/x?/y?/w?/h?}, {op:"remove_frame", frame}, {op:"update_board", title?, color?}, {op:"connect", from, to, label?}, {op:"disconnect", id}, {op:"comment", on, text}, {op:"resolve_comment", id}. `id` = the readable id in the returned `board` outline (el_chatbots_assistenten) or the item\'s exact words. Re-sending an item with the same words updates it (never a duplicate); re-sending a mind map, or {mindmap:"<a node\'s words>", children:[…]}, extends that map. The user edits the same board: nothing you leave out is deleted, and ops apply to the board as saved (with the user\'s edits). artifact action=read returns the current board outline with ids and open comments; user comments arrive with their ids — resolve them when done. The renderer owns all HTML/CSS: hex colors #rrggbb only; notes are presenter annotations, never page copy. For a rich board call get_artifact_craft("whiteboard"). Landing pages and free-form sites stay on artifact action=create.',
      parameters: {
        type: "object" as const,
        properties: {
          path: {
            type: "string",
            description:
              "Path under artifacts/. Reuse the board's path to change it. If omitted on create, Mokun derives a folder from the title."
          },
          title: {
            type: "string",
            description: "Optional artifact title. Defaults to whiteboard.title."
          },
          source_prompt: {
            type: "string",
            description: "Optional short summary of the user request that produced the artifact."
          },
          change_summary: {
            type: "string",
            description: "Optional one-line change note when updating an existing whiteboard."
          },
          // Content last: a grammar that writes declared keys in declared order
          // forecloses every key declared before the last one written. Declared
          // first, `whiteboard` is lost to a model that writes `path, title, …`
          // first — see tool-schema-grammar.inventory.test.ts.
          whiteboard: {
            type: "object",
            additionalProperties: true,
            description:
              "Whole board (create). {title, board:{color,font?,radius?,shadow?}, tweaks?, frames:[{id?, name, x?,y?,w?,h?, notes?, elements:[flat elements]}]}. On an existing board it merges: frames match by name, elements by id or by the same words (so re-sending moves them, never duplicates), new ones are added, nothing is removed unless it carries remove:true."
            // No declared keys: a grammar-constrained decoder would force their order (tool-schema-grammar.inventory.test.ts).
          },
          ops: {
            type: "array",
            description:
              "Targeted edits applied in order to the saved board. Target elements by the ids in the returned `board` outline (or their exact words); target frames by id or name. Plain JSON, double quotes.",
            items: {
              type: "object",
              additionalProperties: true,
              properties: {
                op: {
                  type: "string",
                  enum: [
                    "add",
                    "update",
                    "move",
                    "remove",
                    "add_frame",
                    "update_frame",
                    "remove_frame",
                    "update_board",
                    "connect",
                    "disconnect",
                    "comment",
                    "resolve_comment"
                  ]
                }
                // `id`, `frame`, … stay undeclared: declared optional keys get a forced order under a
                // grammar ("frame" before "id" came out as `"id "`) — see tool-schema-grammar.inventory.test.ts.
              },
              required: ["op"]
            }
          }
        },
        required: []
      }
    }
  }
];

export const ARTIFACT_CREATE_TOOL_SCHEMAS_ICONS = toolIcons({
  document: ["create_document", "create_spreadsheet"],
  write: ["create_artifact", "create_whiteboard_artifact"]
});
