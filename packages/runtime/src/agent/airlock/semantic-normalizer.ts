import { isRecord } from "../../utils/unknown-record.js";
import { coerceLooseJsonValue } from "../../tools/tool-arg-normalize.js";
import {
  coerceFileContentArg,
  REPLACE_NEW_TEXT_KEYS,
  REPLACE_OLD_TEXT_KEYS
} from "../../tools/definitions/handlers/tool-arg-utils.js";

export interface SemanticNormalizationResult {
  value: Record<string, unknown>;
  normalizations: string[];
}

const FILE_CONTENT_WRITE_TOOLS = new Set(["workspace_create", "workspace_append"]);

const REPLACE_TEXT_TOOLS = new Set(["workspace_replace"]);

/**
 * Local models write OR/escape patterns without setting regex:true. Literal
 * mode then searches for the whole string including `|` and returns zero hits.
 * Detect that shape once here — reported as inferred_regex — rather than
 * teaching every caller to remember the flag.
 */
// `\n` is absent on purpose: a line-based search can never match a newline, so
// `split('\n')` is the literal source text and the regex reading finds nothing.
const REGEX_ESCAPE_RE = /\\[sdwWtr.|+*?()[\]{}]/;
const REGEX_QUANTIFIED_DOT_RE = /\.[*+?]/;
// Code operators, not alternation: `a || b`, `string | null` — an empty or
// space-padded branch would turn the regex into a match-all or a near one.
const LITERAL_PIPE_RE = /\|\||^\||\|$|\s\||\|\s/;

export function looksLikeRegexSearchQuery(query: string): boolean {
  if (!query) return false;
  if (REGEX_ESCAPE_RE.test(query)) return true;
  if (REGEX_QUANTIFIED_DOT_RE.test(query)) return true;
  return query.includes("|") && !LITERAL_PIPE_RE.test(query);
}

/**
 * Intent-preserving rules — always applied, including under `strict`
 * normalization. These do not invent or drop model intent: they interpret a
 * wire shape the query already encodes (e.g. `|` means regex OR). Skipping
 * them under strict made capable models silently get literal `-F` searches
 * and false "No matches".
 */
export function normalizeIntentPreservingToolArguments(
  toolName: string,
  input: Record<string, unknown>
): SemanticNormalizationResult {
  const value = structuredClone(input);
  const normalizations: string[] = [];
  applyInferredRegex(toolName, value, normalizations);
  applyTodoIdStringCoercion(toolName, value, normalizations);
  return { value, normalizations };
}

export function normalizeSemanticToolArguments(
  toolName: string,
  input: Record<string, unknown>
): SemanticNormalizationResult {
  const value = structuredClone(input);
  const normalizations: string[] = [];

  // Intent-preserving first (also run alone under strict).
  applyInferredRegex(toolName, value, normalizations);

  // Lossy / coerce rules — skipped when profile normalization is strict so
  // the model sees real validation/fidelity surfaces. Named + reported.
  if (toolName === "project_map") {
    const paths = coerceLooseJsonValue(value.paths);
    if (Array.isArray(paths)) {
      const strings = paths.filter((entry): entry is string => typeof entry === "string");
      const deduped = [...new Set(strings)];
      if (deduped.length !== strings.length) normalizations.push("deduplicate_paths");
      value.paths = deduped;
    }
  }

  if (toolName === "create_document" || toolName === "create_spreadsheet") {
    normalizeDocumentTables(value, normalizations);
  }

  if (FILE_CONTENT_WRITE_TOOLS.has(toolName) && "content" in value) {
    const coerced = coerceFileContentArg(value.content);
    if (coerced.content !== undefined && coerced.normalization) {
      value.content = coerced.content;
      normalizations.push(coerced.normalization);
    } else if (coerced.content !== undefined && typeof value.content !== "string") {
      value.content = coerced.content;
    }
  }

  if (REPLACE_TEXT_TOOLS.has(toolName)) {
    // Single edit object without wrapping array — same class as document blocks.
    if (value.edits && typeof value.edits === "object" && !Array.isArray(value.edits)) {
      value.edits = [value.edits];
      normalizations.push("edits_object_to_array");
    }
    if (typeof value.edits === "string") {
      const editsLoose = coerceLooseJsonValue(value.edits);
      if (Array.isArray(editsLoose)) {
        value.edits = editsLoose;
        normalizations.push("edits_json_string");
      }
    }
    coerceReplaceTextFields(value, normalizations);
  }

  if (toolName === "workspace_edit_anchored") {
    coerceAnchoredEditText(value, normalizations);
  }

  if (toolName === "workspace_replace_symbol") {
    coerceReplaceSymbolArgs(value, normalizations);
  }

  if (toolName === "workplan") {
    coerceWorkplanSliceAliases(value, normalizations);
  }

  return { value, normalizations };
}

/** Flat `{path,symbol,text}` → `replacements[]`; JSON-string arrays; text aliases. */
function coerceReplaceSymbolArgs(value: Record<string, unknown>, normalizations: string[]): void {
  const loose = coerceLooseJsonValue(value.replacements);
  if (typeof value.replacements === "string" && Array.isArray(loose)) {
    value.replacements = loose;
    normalizations.push("replacements_json_string");
  }
  if (
    (value.replacements === undefined || value.replacements === null) &&
    typeof value.path === "string" &&
    typeof value.symbol === "string" &&
    (typeof value.text === "string" ||
      typeof value.body === "string" ||
      typeof value.content === "string" ||
      typeof value.new_text === "string")
  ) {
    const text =
      (typeof value.text === "string" && value.text) ||
      (typeof value.body === "string" && value.body) ||
      (typeof value.content === "string" && value.content) ||
      (typeof value.new_text === "string" && value.new_text) ||
      "";
    value.replacements = [
      {
        path: value.path,
        symbol: value.symbol,
        text,
        ...(typeof value.type === "string" ? { type: value.type } : {})
      }
    ];
    delete value.path;
    delete value.symbol;
    delete value.text;
    delete value.body;
    delete value.content;
    delete value.new_text;
    delete value.type;
    normalizations.push("replace_symbol_flat_to_replacements");
  }
  if (!Array.isArray(value.replacements)) return;
  for (const raw of value.replacements) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const row = raw as Record<string, unknown>;
    if (typeof row.text !== "string") {
      for (const key of ["body", "content", "new_text", "newText", "replacement"] as const) {
        if (typeof row[key] === "string") {
          row.text = row[key];
          normalizations.push(`replace_symbol_${key}_to_text`);
          break;
        }
      }
    }
  }
}

/** An anchored edit's new content under `workspace_replace`'s vocabulary takes its own name, `text`. */
function coerceAnchoredEditText(value: Record<string, unknown>, normalizations: string[]): void {
  const files: unknown[] = Array.isArray(value.files) ? value.files : [];
  for (const file of files) {
    if (!isRecord(file) || !Array.isArray(file.edits)) continue;
    for (const edit of file.edits) {
      if (!isRecord(edit)) continue;
      renameAlias(edit, "text", REPLACE_NEW_TEXT_KEYS, "anchored_edits_key_alias", normalizations);
    }
  }
}

/** `steps[]` on replan is the step vocabulary applied to slices — alias once. */
function coerceWorkplanSliceAliases(
  value: Record<string, unknown>,
  normalizations: string[]
): void {
  const action = typeof value.action === "string" ? value.action : "";
  if (action !== "replan" && action !== "insert_slice") return;
  if (value.slices == null && value.steps != null) {
    value.slices = value.steps;
    normalizations.push("workplan_steps_to_slices");
  }
  if (typeof value.slices === "string") {
    const loose = coerceLooseJsonValue(value.slices);
    if (Array.isArray(loose)) {
      value.slices = loose;
      normalizations.push("workplan_slices_json_string");
    }
  }
}

/** Coerce old_string/new_string (and aliases / edits[]) the same way as create content. */
function coerceReplaceTextFields(value: Record<string, unknown>, normalizations: string[]): void {
  renameReplaceAliases(value, "replace_key_alias", normalizations);
  for (const key of [...REPLACE_OLD_TEXT_KEYS, ...REPLACE_NEW_TEXT_KEYS]) {
    if (!(key in value)) continue;
    const coerced = coerceFileContentArg(value[key]);
    if (coerced.content === undefined) continue;
    if (typeof value[key] === "string" && !coerced.normalization) continue;
    value[key] = coerced.content;
    if (coerced.normalization) {
      normalizations.push(`replace_${key}_${coerced.normalization}`);
    } else {
      normalizations.push(`replace_${key}_to_string`);
    }
  }

  if (!Array.isArray(value.edits)) return;
  for (const raw of value.edits) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const edit = raw as Record<string, unknown>;
    renameReplaceAliases(edit, "replace_edits_key_alias", normalizations);
    for (const key of [...REPLACE_OLD_TEXT_KEYS, ...REPLACE_NEW_TEXT_KEYS]) {
      if (!(key in edit)) continue;
      const coerced = coerceFileContentArg(edit[key]);
      if (coerced.content === undefined) continue;
      if (typeof edit[key] === "string" && !coerced.normalization) continue;
      edit[key] = coerced.content;
      if (coerced.normalization) {
        normalizations.push(`replace_edits_${key}_${coerced.normalization}`);
      } else {
        normalizations.push(`replace_edits_${key}_to_string`);
      }
    }
  }
}

/**
 * The handlers read only the canonical `old_string` / `new_string`, so an alias a
 * model emits (`old_text`, `search`, …) takes the canonical name here, on the
 * call and on every `edits[]` entry. The first alias present, in the declared
 * order, wins; a canonical key that holds nothing usable gives way to it.
 */
function renameReplaceAliases(
  target: Record<string, unknown>,
  note: string,
  normalizations: string[]
): void {
  renameAlias(target, "old_string", REPLACE_OLD_TEXT_KEYS, note, normalizations);
  renameAlias(target, "new_string", REPLACE_NEW_TEXT_KEYS, note, normalizations);
}

function renameAlias(
  target: Record<string, unknown>,
  canonical: string,
  aliases: readonly string[],
  note: string,
  normalizations: string[]
): void {
  if (target[canonical] != null) return;
  const alias = aliases.find((key) => key !== canonical && target[key] != null);
  if (!alias) return;
  target[canonical] = target[alias];
  delete target[alias];
  normalizations.push(note);
}

function applyInferredRegex(
  toolName: string,
  value: Record<string, unknown>,
  normalizations: string[]
): void {
  if (toolName !== "workspace_search" || value.regex === true) return;
  const query = typeof value.query === "string" ? value.query : "";
  if (!looksLikeRegexSearchQuery(query)) return;
  value.regex = true;
  normalizations.push("inferred_regex");
}

/**
 * Local models often emit todo `id` as a JSON number. Schema requires string —
 * coerce before AJV so the write path is not rejected for wire shape.
 */
function applyTodoIdStringCoercion(
  toolName: string,
  value: Record<string, unknown>,
  normalizations: string[]
): void {
  if (toolName !== "update_todo_list") return;
  if (typeof value.merge === "string") {
    const folded = value.merge.trim().toLowerCase();
    if (folded === "true" || folded === "false") {
      value.merge = folded === "true";
      normalizations.push("todo_merge_to_boolean");
    }
  }
  const todos = value.todos;
  if (!Array.isArray(todos)) return;
  let coerced = 0;
  for (const entry of todos) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const item = entry as Record<string, unknown>;
    if (typeof item.id === "number" && Number.isFinite(item.id)) {
      item.id = String(item.id);
      coerced += 1;
    }
  }
  if (coerced > 0) normalizations.push("todo_id_to_string");
}

interface TableColumn {
  label: string;
  /** Row-object keys that name this column, most specific first. */
  keys: string[];
}

function tableColumn(column: unknown): TableColumn | null {
  if (typeof column === "string") return { label: column, keys: [column] };
  if (!isRecord(column)) return null;
  const key = typeof column.key === "string" ? column.key : undefined;
  const label = typeof column.label === "string" ? column.label : undefined;
  const shown = label ?? key;
  if (shown === undefined) return null;
  return { label: shown, keys: [key, label].filter((name): name is string => name !== undefined) };
}

/** Cells in column order, or null when a row value would have no column to land in. */
function rowObjectToCells(row: Record<string, unknown>, columns: TableColumn[]): unknown[] | null {
  const byLowerKey = new Map(Object.keys(row).map((name) => [name.toLowerCase(), name]));
  const used = new Set<string>();
  const cells = columns.map(({ keys }) => {
    for (const name of keys) {
      const hit = Object.hasOwn(row, name) ? name : byLowerKey.get(name.toLowerCase());
      if (hit === undefined) continue;
      used.add(hit);
      return row[hit];
    }
    return "";
  });
  const carried = Object.keys(row).every(
    (name) => used.has(name) || row[name] === undefined || row[name] === null || row[name] === ""
  );
  return carried ? cells : null;
}

/**
 * `{key,label}` columns and `{key: value}` rows become the canonical
 * `columns: string[]` / `rows: unknown[][]`. Rows are keyed by `key` while the
 * column becomes its label, so cells are resolved before columns shrink. A
 * table whose row value has no column keeps its original shape: the schema
 * check or the writer then reports it instead of a blank cell.
 */
function normalizeDocumentTables(value: Record<string, unknown>, notes: string[]): void {
  const blocks: unknown[] = Array.isArray(value.blocks) ? value.blocks : [];
  const sheets: unknown[] = Array.isArray(value.sheets) ? value.sheets : [];
  for (const raw of [...blocks, ...sheets]) {
    if (!isRecord(raw)) continue;
    const table = isRecord(raw.table) ? raw.table : raw;
    if (!Array.isArray(table.columns)) continue;
    const columns = table.columns.map(tableColumn);
    if (columns.some((column) => column === null)) continue;
    const resolved = columns as TableColumn[];
    const rows: unknown[] | undefined = Array.isArray(table.rows) ? table.rows : undefined;
    const converted = rows?.map((row) => (isRecord(row) ? rowObjectToCells(row, resolved) : row));
    if (converted?.some((row) => row === null)) {
      notes.push("table_row_values_unmapped");
      continue;
    }
    for (const column of table.columns) if (isRecord(column)) notes.push("column_object_to_label");
    table.columns = resolved.map((column) => column.label);
    if (rows && converted) {
      for (const row of rows) if (isRecord(row)) notes.push("row_object_to_cells");
      table.rows = converted;
    }
  }
}
