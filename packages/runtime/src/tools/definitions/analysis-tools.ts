import type { ProviderToolDefinition } from "../../provider/openai-compatible-gateway.js";
import { STEP_DESCRIPTION_PARAM } from "./step-description-param.js";

import { toolIcons } from "./tool-icons.js";
export const ANALYSIS_TOOLS: ProviderToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "run_analysis",
      description: `Analyze a file. Start with just path, without code: returns a text/JSON preview or, for tables, row count, column names, data types, five sample rows and numeric summaries. With multiple attachments, omitting path analyzes all current documents independently; pass files=[...] to select a subset. If an explicitly supplied path is missing and exactly one current attachment exists, the runtime recovers to that attachment and reports the analyzed path. No directory search or separate reader is needed.

For a specific question, add a Python program. Declared files arrive preloaded: df/dfs for tables, data for parsed JSON, file_text for text/documents, texts for the text of each input. The program may also read the workspace and any granted folder itself — pd.read_csv/read_excel, open(), glob, pathlib, sqlite3, zipfile, email — and any document (PDF, Office, scans, mails, images) through read_document(ref), which returns {text, units, tables} from the same extractor every tool uses. Relative paths start where the other tools' do: the working folder when one is attached (artifacts/ files are under WORKSPACE). To read a folder outside them, name it in read: [...] — the user is asked to approve it. \`file_text\` is decoded content, not a path; \`file\` and \`path\` are tool arguments only. pd (pandas), np (numpy) and json are ready to use. Encoding, delimiter, metadata preambles and duplicate headers are handled by the loader for preloaded inputs; unambiguous numeric columns including decimal commas are converted automatically. Inspect dtypes before converting. Dates remain as supplied; parse them with an explicit format.

Assign the answer to result, or end with an expression, e.g. df["amount"].sum() or df.groupby("region")["amount"].sum(). The sandbox belongs to this session: variables and loaded inputs (dfs, texts) persist between calls until it restarts (idle, timeout, a new folder) — each result's sandbox field says whether it was reused and what it holds. rows/columns preserve the parsed source values; file_text contains decoded text for JSON or custom parsing. CSV, TSV, XLSX, JSON record arrays and JSONL records load as tables. JSON objects/scalar arrays also load as data. PDF, Word, PowerPoint, EPUB, OpenDocument and OCR images use the existing document decoders and expose extracted file_text (decoder availability applies).

Every sheet and every table found in a PDF page, slide or Word document is a DataFrame in dfs (keys: sheet names like "Costs", or "p4_t1", "slide7_t1", "table2"); df is set when there is exactly one. The header row is detected (titles above it are skipped) — pass header_row (source row number) to override. row_refs(frame) returns the source ref of each row (e.g. "Licenses.xlsx#Costs!A5:E5") for a loaded frame or a filtered/sorted slice of it; call it before aggregating and cite those refs. To compare, join or total several files, pass inputs=[refs] — all load into ONE sandbox: tables in dfs (keys prefixed by input name, or the input name when it has one table) and the extracted text of every input in texts (input name → text, e.g. texts["Invoice-001"]; file_text joins them under "## name" headings). A PDF/Word file without tables has no frame — read it via texts. A folder ref ("Invoices/") loads every file directly inside it. files=[...] instead runs the same code once per file. A ref may narrow a file: "Budget.xlsx#Plan", "Budget.xlsx#Plan!A1:D13", "Report.pdf#p=4". For formula/format inspection of a workbook, openpyxl.load_workbook(workbook_bytes(), data_only=False) opens it read-only in memory. Image OCR extracts text, not visual meaning. Unsupported/corrupt formats return extraction errors.

Writing: OUT_DIR is the one writable dir. Data files (.csv/.json/.jsonl/.md/.txt/.yaml) written there are saved as artifacts/data/<name> and reported in files[] — deliverables read them with from:"artifacts/data/<name>.csv" instead of re-typed rows; images (plt.savefig(os.path.join(OUT_DIR, "name.png"), dpi=150), also .svg/.pdf/.jpg/.webp, up to 6) are saved as artifacts/charts/<name> and reported in plots[]. Workbooks, documents, decks and web pages are rendered by the deliverable tools from such a data file, not written by the program. PLOT_DIR is the same dir. A program that wrote data files is kept as artifacts/scripts/<name>.py (re-run it with script when the sources change); a long one that failed may be kept as a draft — fix the failing line in the file the error names and re-run with script.

Set output_file to write the FULL result deterministically: .xlsx renders a real workbook (result must be tabular: records or {columns, rows}; the host renders the file), records or {columns, rows} to .csv/.tsv as a table, objects/lists as JSON, lists to .jsonl/.ndjson as records, strings verbatim. Return aggregates rather than all rows; print is for short diagnostics. Bundled: pandas, numpy, openpyxl, matplotlib, PIL, tabulate, bs4, yaml, rapidfuzz and the stdlib for files and formats. No network, no pip, no subprocesses; limits: 300-second timeout, 10 minutes CPU, 4 GB memory.`,
      parameters: {
        type: "object",
        properties: {
          read: {
            type: "array",
            items: { type: "string" },
            description:
              "Folders outside the workspace this program reads (absolute paths); the user is asked to approve them once."
          },
          script: {
            type: "string",
            description:
              "Saved program to run (artifacts/scripts/name.py); with code, saves code there first. Programs that wrote data files, and long ones that failed, are saved for you — fix a line in the file instead of re-sending the program."
          },
          // `file` (and filename/source) stay host-side aliases of `path`.
          path: {
            type: "string",
            description:
              "Optional workspace-relative path to a file (tables, JSON, text/code, PDF, Office, EPUB or an OCR image), as in DOC_CONTEXT path=. If omitted with multiple attachments, all current documents are analyzed independently; use `files` to select a subset."
          },
          files: {
            type: "array",
            items: { type: "string" },
            maxItems: 32,
            description:
              "Optional workspace-relative paths for multiple attachments. Omit path/files to analyze all current document attachments independently."
          },
          inputs: {
            type: "array",
            items: { type: "string" },
            // One sandbox, bounded by the payload caps — MAX_ANALYSIS_INPUT_FILES.
            maxItems: 200,
            description:
              'Refs or a folder/, all in ONE sandbox: tables in dfs, each text in texts[name]. E.g. ["Licenses.xlsx#Costs", "Invoices/2025.pdf#p=2"] or ["Invoices/"] (every file inside). Use to compare, join or total files; use files=[...] to run each file separately.'
          },
          header_row: {
            type: "integer",
            minimum: 1,
            description:
              "Optional source row number holding the column names when detection picked the wrong row."
          },
          description: STEP_DESCRIPTION_PARAM,
          // After the inputs: a model names the file first, and an order-enforcing
          // grammar would otherwise turn the program into a bare file overview.
          code: {
            type: "string",
            description:
              "Optional Python: preloaded df, dfs, texts, data, file_text, pd, np, json; may read files and read_document(ref), write to OUT_DIR. Omit for a file overview. Assign result or end with an expression."
          },
          output_file: {
            type: "string",
            description:
              "Optional workspace-relative path. When set, the FULL result is written here by the host (.xlsx renders a real workbook from a tabular result; a table for .csv/.tsv from records; pretty JSON for objects/lists; one-record-per-line for .jsonl/.ndjson; verbatim for strings). Use this to materialize large/derived files deterministically instead of pasting data into workspace_create."
          }
        },
        required: []
      }
    }
  }
];

export const ANALYSIS_TOOLS_ICONS = toolIcons({
  document: ["run_analysis"]
});
