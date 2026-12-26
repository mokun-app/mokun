import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import {
  declaredNormalization,
  declaredNoteIds,
  isLossNote,
  noteId,
  noteSaying
} from "./normalization-kinds.js";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const EMIT_SITES = [
  "agent/airlock/wire-normalizer.ts",
  "agent/airlock/grammar-key-order.ts",
  "agent/airlock/declared-argument-rules.ts",
  "agent/airlock/semantic-normalizer.ts",
  "agent/airlock/fidelity-registry.ts",
  "agent/airlock/truncated-quote.ts",
  "agent/dialect/inband-scanner.ts"
];
/** Stands for a template expression the emit site builds at runtime. */
const WILDCARD = "\u0001";
const NOTE_LISTS = new Set(["notes", "normalizations", "norms"]);

/** Every spelling of every note a source file can push, with placeholders filled in. */
function emittedNotes(file: string): string[] {
  const source = ts.createSourceFile(
    file,
    readFileSync(path.join(SRC, file), "utf8"),
    ts.ScriptTarget.Latest,
    true
  );
  const constants = new Map<string, string>();
  const visit = (node: ts.Node, found: ts.Node[]): void => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text.endsWith("_NOTE") &&
      node.initializer &&
      ts.isStringLiteral(node.initializer)
    ) {
      constants.set(node.name.text, node.initializer.text);
    }
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === "push" &&
      NOTE_LISTS.has(node.expression.expression.getText(source).split(".").pop() ?? "")
    ) {
      found.push(...node.arguments);
    }
    ts.forEachChild(node, (child) => visit(child, found));
  };
  const pushed: ts.Node[] = [];
  visit(source, pushed);

  const spellings = (expression: ts.Expression): string[] => {
    if (ts.isStringLiteral(expression) || ts.isNoSubstitutionTemplateLiteral(expression)) {
      return [expression.text];
    }
    if (ts.isConditionalExpression(expression)) {
      return [...spellings(expression.whenTrue), ...spellings(expression.whenFalse)];
    }
    if (ts.isParenthesizedExpression(expression)) return spellings(expression.expression);
    if (ts.isIdentifier(expression)) {
      const value = constants.get(expression.text);
      return value === undefined ? [WILDCARD] : [value];
    }
    if (ts.isTemplateExpression(expression)) {
      return expression.templateSpans.reduce(
        (heads, span) =>
          heads.flatMap((head) =>
            spellings(span.expression).map((s) => head + s + span.literal.text)
          ),
        [expression.head.text]
      );
    }
    return [WILDCARD];
  };
  const notes = pushed
    .filter((arg): arg is ts.Expression => !ts.isSpreadElement(arg))
    .flatMap(spellings);
  // Notes returned as array literals, built from the `_NOTE` constants.
  const returned = [...constants.values()].map((value) => `${value}x`);
  return [...notes, ...returned];
}

/** Notes `coerceFileContentArg` returns as `normalization: "<id>"`; the airlock pushes them from a variable. */
function returnedFileContentNotes(): string[] {
  const file = "utils/tool-arg-utils.ts";
  const source = ts.createSourceFile(
    file,
    readFileSync(path.join(SRC, file), "utf8"),
    ts.ScriptTarget.Latest,
    true
  );
  const found: string[] = [];
  const visit = (node: ts.Node, inside: boolean): void => {
    const here =
      inside || (ts.isFunctionDeclaration(node) && node.name?.text === "coerceFileContentArg");
    if (
      here &&
      ts.isPropertyAssignment(node) &&
      node.name.getText(source) === "normalization" &&
      ts.isStringLiteral(node.initializer)
    ) {
      found.push(node.initializer.text);
    }
    ts.forEachChild(node, (child) => visit(child, here));
  };
  visit(source, false);
  return found;
}

describe("normalization note kinds", () => {
  it("declares the notes coerceFileContentArg returns", () => {
    const returned = returnedFileContentNotes();
    expect(returned.sort()).toEqual(["content_object_to_json_string", "content_scalar_to_string"]);
    expect(returned.filter((note) => declaredNormalization(note) === undefined)).toEqual([]);
  });

  it("every note the airlock can emit declares its kind", () => {
    const ids = declaredNoteIds();
    const declared = (note: string): boolean => {
      if (!note.includes(WILDCARD)) return declaredNormalization(note) !== undefined;
      // A built id must match at least one id of its enumerated closed set.
      const pattern = new RegExp(
        `^${noteId(note)
          .split(WILDCARD)
          .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
          .join(".+")}$`
      );
      return ids.some((id) => pattern.test(id));
    };
    const undeclared = EMIT_SITES.flatMap((file) =>
      emittedNotes(file)
        .filter((note) => note.replaceAll(WILDCARD, "") !== "" && !declared(note))
        .map((note) => `${file}: ${note}`)
    );
    expect(undeclared).toEqual([]);
  });

  it("finds the emit sites it is meant to guard", () => {
    const all = EMIT_SITES.flatMap(emittedNotes).map(noteId);
    for (const id of ["strip_json_fence", "mangled_key", "drop_null_argument", "inferred_regex"]) {
      expect(all).toContain(id);
    }
    expect(all.length).toBeGreaterThan(30);
  });

  it("an undeclared note fails closed as loss, and built ids stay inside their closed sets", () => {
    expect(declaredNormalization("invented_note_zz:/a")).toBeUndefined();
    expect(isLossNote("invented_note_zz:/a")).toBe(true);
    for (const outside of [
      "replace_invented",
      "replace_old_string_to_number",
      "replace_edits_bogus_to_string",
      "coerce_boolean_string",
      "coerce_string_object:/x",
      "decode_stringified_string",
      "replace_symbol_text_to_text"
    ]) {
      expect(declaredNormalization(outside)).toBeUndefined();
    }
    for (const inside of ["coerce_string_number:/limit", "replace_edits_old_text_to_string"]) {
      expect(isLossNote(inside)).toBe(false);
    }
  });

  it("an object sent as new replacement text is explained, as old text is not", () => {
    for (const note of [
      "replace_new_string_content_object_to_json_string",
      "replace_edits_newText_content_object_to_json_string"
    ]) {
      expect(isLossNote(note)).toBe(false);
      expect(noteSaying(note)).toContain("replacement text was sent as an object");
    }
    for (const note of [
      "replace_old_string_content_object_to_json_string",
      "replace_edits_search_content_object_to_json_string",
      "replace_new_string_content_scalar_to_string"
    ]) {
      expect(isLossNote(note)).toBe(false);
      expect(noteSaying(note)).toBeUndefined();
    }
  });

  it("only notes that drop or ignore a value are loss", () => {
    for (const note of ["mangled_key:/code", "foreclosed_key:/path<limit"]) {
      expect(isLossNote(note)).toBe(true);
    }
    for (const note of [
      "replace_strategy:eol",
      "inferred_regex",
      "drop_null_argument:/limit",
      "coerce_string_number:/limit",
      "wrap_string_as_array:/queries"
    ]) {
      expect(isLossNote(note)).toBe(false);
    }
  });
});
