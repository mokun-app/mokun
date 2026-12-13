import {
  REPLACE_NEW_TEXT_KEYS,
  REPLACE_OLD_TEXT_KEYS
} from "../../tools/definitions/handlers/tool-arg-utils.js";

/**
 * What each normalization note means for the model. Every note the airlock can
 * emit (wire, semantic, in-band dialect, handler strategy) declares its kind
 * here, so a new note cannot become "lossy" by omission:
 *
 * - `shape`: the call's form changed (parsed, wrapped, re-keyed, coerced), every
 *   value arrived. Never rendered; the trace keeps the note.
 * - `interpretation`: the call was read a certain way (a match strategy, an
 *   inferred flag). Nothing is missing. Rendered only when `say` is declared,
 *   because it changes what the result means.
 * - `loss`: a value the model wrote went unused or got cut. Rendered, and
 *   the only kind that makes an outcome `ok_partial` on its own. A note nobody
 *   declared counts as loss (fail closed); the inventory test keeps that case
 *   from shipping.
 */
export type NormalizationKind = "shape" | "interpretation" | "loss";

export interface NormalizationDeclaration {
  kind: NormalizationKind;
  /** The one line the model reads for an interpretation note. */
  say?: string;
}

const SHAPE: NormalizationDeclaration = { kind: "shape" };
const SILENT_INTERPRETATION: NormalizationDeclaration = { kind: "interpretation" };
const LOSS: NormalizationDeclaration = { kind: "loss" };

/** Keyed by the note id: the text before the first `:` (the rest is a pointer or detail). */
const NOTES: Readonly<Record<string, NormalizationDeclaration>> = {
  strip_json_fence: SHAPE,
  repair_json_wire: {
    kind: "interpretation",
    say: "The arguments were not valid JSON and were repaired before the call ran."
  },
  wrap_string_as_array: SHAPE,
  unwrap_singleton_object: SHAPE,
  drop_null_argument: SHAPE,
  repair_glued_key: SHAPE,
  trim_padded_key: SHAPE,
  drop_grammar_filler: SHAPE,
  merge_repeated_parameter: SHAPE,
  // The stray opener held no value; the inner parameter arrived whole.
  stray_parameter_open: SHAPE,
  deduplicate_paths: SHAPE,
  merge_scalar_into_plural: SHAPE,
  // The value is the retired spelling of the one it became; the call means the same.
  map_retired_value: SHAPE,
  edits_object_to_array: SHAPE,
  edits_json_string: SHAPE,
  replace_edits_key_alias: SHAPE,
  replace_key_alias: SHAPE,
  replacements_json_string: SHAPE,
  replace_symbol_flat_to_replacements: SHAPE,
  workplan_steps_to_slices: SHAPE,
  workplan_slices_json_string: SHAPE,
  column_object_to_label: SHAPE,
  row_object_to_cells: SHAPE,
  todo_merge_to_boolean: SHAPE,
  content_scalar_to_string: SHAPE,
  // The stored bytes are not what the model wrote, and a task may need them exact.
  content_object_to_json_string: {
    kind: "interpretation",
    say: "The content was sent as an object, not a string, and was written as indented JSON; send a string to control the exact bytes."
  },
  todo_id_to_string: SHAPE,
  // The matched text differed from `old_string` only in whitespace; the result
  // already shows the edited region.
  replace_strategy: SILENT_INTERPRETATION,
  // The call keeps its original shape; the schema check or writer answers it.
  table_row_values_unmapped: SILENT_INTERPRETATION,
  // A grammar-glued value went to the only slot it fits; the model cannot change that.
  place_orphan_value: SILENT_INTERPRETATION,
  inferred_regex: {
    kind: "interpretation",
    say: "The query was run as a regular expression."
  },
  mangled_key: LOSS,
  foreclosed_key: LOSS,
  truncated_quote: LOSS,
  leaked_call_markup: LOSS,
  // The filter named a value the tool does not have, so the call ran without it.
  drop_unknown_filter_value: LOSS
};

const COERCE_NOTES = ["coerce_string_number", "coerce_number_string", "coerce_string_boolean"];
const STRINGIFIED_NOTES = ["decode", "repair", "unreadable"].flatMap((verb) =>
  ["array", "object"].map((type) => `${verb}_stringified_${type}`)
);
// `replace_symbol_<key>_to_text`: the keys `coerceReplaceSymbolArgs` aliases to `text`.
const SYMBOL_TEXT_NOTES = ["body", "content", "new_text", "newText", "replacement"].map(
  (key) => `replace_symbol_${key}_to_text`
);
// `replace_[edits_]<key>_<coercion>` over the handler's old/new text keys and
// the two coercions of `coerceFileContentArg` plus the plain `to_string`.
const REPLACE_COERCIONS = [
  "content_scalar_to_string",
  "content_object_to_json_string",
  "to_string"
];
const replaceTextNotes = (keys: readonly string[]): Array<[string, string]> =>
  keys.flatMap((key) =>
    REPLACE_COERCIONS.flatMap(
      (coercion): Array<[string, string]> => [
        [`replace_${key}_${coercion}`, coercion],
        [`replace_edits_${key}_${coercion}`, coercion]
      ]
    )
  );

const OBJECT_REPLACEMENT: NormalizationDeclaration = {
  kind: "interpretation",
  say: "The replacement text was sent as an object, not a string, and was written as indented JSON; send a string to control the exact bytes."
};

/**
 * Notes whose id is built at the emit site from the closed sets above. Each is a
 * shape change, except an object sent as NEW text: the written bytes are not
 * what the model wrote. An object as OLD text can only match its exact
 * serialisation, and the match diagnostics report a miss.
 */
const BUILT_NOTES: ReadonlyMap<string, NormalizationDeclaration> = new Map([
  ...[...COERCE_NOTES, ...STRINGIFIED_NOTES, ...SYMBOL_TEXT_NOTES].map(
    (id): [string, NormalizationDeclaration] => [id, SHAPE]
  ),
  ...replaceTextNotes(REPLACE_OLD_TEXT_KEYS).map(([id]): [string, NormalizationDeclaration] => [
    id,
    SHAPE
  ]),
  ...replaceTextNotes(REPLACE_NEW_TEXT_KEYS).map(
    ([id, coercion]): [string, NormalizationDeclaration] => [
      id,
      coercion === "content_object_to_json_string" ? OBJECT_REPLACEMENT : SHAPE
    ]
  )
]);

/** Every id with a declaration (the inventory test matches emit-site templates against it). */
export function declaredNoteIds(): string[] {
  return [...Object.keys(NOTES), ...BUILT_NOTES.keys()];
}

export function noteId(note: string): string {
  return note.split(":", 1)[0]!;
}

/** The declaration of a note, or undefined when nobody declared it (a test failure, never a runtime default). */
export function declaredNormalization(note: string): NormalizationDeclaration | undefined {
  const id = noteId(note);
  if (Object.hasOwn(NOTES, id)) return NOTES[id];
  return BUILT_NOTES.get(id);
}

/** True when the note says content was dropped or not used; an undeclared note counts. */
export function isLossNote(note: string): boolean {
  return (declaredNormalization(note)?.kind ?? "loss") === "loss";
}

/** The model-facing line of a note, when it has one. */
export function noteSaying(note: string): string | undefined {
  return declaredNormalization(note)?.say;
}
