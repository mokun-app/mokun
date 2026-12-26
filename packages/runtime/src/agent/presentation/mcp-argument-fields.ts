/**
 * The arguments of an MCP call as the approval dialog shows them: a read-only
 * form, never JSON. The tool's input schema names and orders the fields (its
 * `title`, else the key in words), and says how a value reads (an enum's
 * title, a hidden secret); a value the model sent beyond the schema still
 * shows, under its key. Values are the model's: invisible and control
 * characters are removed so a field cannot read as something else.
 */

import { isDeepStrictEqual } from "node:util";

import { stripHiddenText } from "../../utils/hidden-text.js";
import { truncate } from "../../utils/text-utils.js";
import { ellipsizeToWidth, glyphWidthUnits } from "../../utils/text-segmentation.js";
import { isRecord } from "../../utils/unknown-record.js";
import { phrase, textPhrase } from "../../display-catalog/render-phrase.js";
import { humanizeIdentifier } from "./mcp-result-records.js";
import type { DisplayPhrase } from "../../contracts/presentation-types.js";
import type { PermissionFieldPhrases } from "../../contracts/permission-presentation.js";

/** Fields one dialog lists before it counts the rest. @provenance cap */
const MAX_FIELDS = 24;
/** Nesting levels shown as groups; deeper values show as one block. @provenance design */
const MAX_DEPTH = 3;
/** A wider value (in Latin glyph widths) reads as a block, not beside its label. @provenance design */
const INLINE_MAX_WIDTH = 120;
/** Characters of one block value. @provenance cap */
const BLOCK_MAX_CHARS = 4_000;
/** Width of a label, in Latin glyph widths. @provenance cap */
const LABEL_MAX_WIDTH = 60;
/** Width of a hint, in Latin glyph widths. @provenance cap */
const HINT_MAX_WIDTH = 200;

/** Marks a block cut at its cap. */
const ELLIPSIS = "…";
/** Control characters other than a line break or a tab. */
const CONTROL_RE = /[^\P{Cc}\n\t]/gu;

type Schema = Record<string, unknown>;

interface Walk {
  out: PermissionFieldPhrases[];
  hidden: number;
}

/** Model-written text without hidden or control characters; one line unless `block`. */
function cleanText(text: string, block: boolean): string {
  const visible = stripHiddenText(text).text.replace(/\r\n?/g, "\n").replace(CONTROL_RE, "");
  return block ? visible.trim() : visible.replace(/\s+/g, " ").trim();
}

function oneLine(text: string, maxWidth: number): string {
  const line = cleanText(text, false);
  return glyphWidthUnits(line) > maxWidth
    ? ellipsizeToWidth(line, maxWidth, glyphWidthUnits)
    : line;
}

function labelOf(key: string, schema: Schema | undefined): DisplayPhrase {
  const title = typeof schema?.title === "string" ? oneLine(schema.title, LABEL_MAX_WIDTH) : "";
  return textPhrase(title || humanizeIdentifier(key));
}

function hintOf(schema: Schema | undefined): DisplayPhrase | undefined {
  const text = typeof schema?.description === "string" ? schema.description : "";
  const hint = text ? oneLine(text, HINT_MAX_WIDTH) : "";
  return hint ? textPhrase(hint) : undefined;
}

/** The title an enum declares for `value` (`oneOf`/`anyOf` `const` + `title`, or `enumNames`). */
function enumTitle(value: unknown, schema: Schema | undefined): string | undefined {
  for (const key of ["oneOf", "anyOf"]) {
    const match = listOf(schema?.[key]).find(
      (option) => isRecord(option) && option.const === value
    );
    if (isRecord(match) && typeof match.title === "string") return match.title;
  }
  const values = listOf(schema?.enum);
  const name = listOf(schema?.enumNames)[values.indexOf(value)];
  return typeof name === "string" ? name : undefined;
}

function listOf(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? (value as unknown[]) : [];
}

function isSecret(schema: Schema | undefined): boolean {
  return schema?.writeOnly === true || schema?.format === "password";
}

function propertiesOf(schema: Schema | undefined): Schema {
  return isRecord(schema?.properties) ? schema.properties : {};
}

function itemSchemaOf(schema: Schema | undefined): Schema | undefined {
  return isRecord(schema?.items) ? schema.items : undefined;
}

/** Required fields first, then the schema's order, then what the model sent beyond it. */
function fieldOrder(value: Record<string, unknown>, schema: Schema | undefined): string[] {
  const declared = Object.keys(propertiesOf(schema));
  const required = new Set(listOf(schema?.required).filter((key) => typeof key === "string"));
  return [
    ...declared.filter((key) => required.has(key)),
    ...declared.filter((key) => !required.has(key)),
    ...Object.keys(value).filter((key) => !declared.includes(key))
  ].filter((key) => key in value);
}

function push(walk: Walk, field: PermissionFieldPhrases): void {
  if (walk.out.length < MAX_FIELDS) walk.out.push(field);
  else walk.hidden += 1;
}

/** A text value: inline when short and on one line, else a block. */
function textField(
  label: DisplayPhrase,
  text: string,
  depth: number,
  hint: DisplayPhrase | undefined
): PermissionFieldPhrases {
  const block = cleanText(text, true);
  const multiline = block.includes("\n") || glyphWidthUnits(block) > INLINE_MAX_WIDTH;
  return {
    label,
    value: textPhrase(
      multiline ? truncate(block, BLOCK_MAX_CHARS, ELLIPSIS) : cleanText(text, false)
    ),
    ...(hint ? { hint } : {}),
    ...(multiline ? { block: true as const } : {}),
    depth
  };
}

function scalarText(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value);
}

function arrayField(
  walk: Walk,
  label: DisplayPhrase,
  items: unknown[],
  schema: Schema | undefined,
  depth: number
): void {
  const hint = hintOf(schema);
  if (items.length > 0 && items.every(isRecord) && depth < MAX_DEPTH) {
    items.forEach((item, index) => {
      push(walk, {
        label: phrase("ask.field.item", { label, n: index + 1 }),
        value: textPhrase(""),
        depth
      });
      walkObject(walk, item, itemSchemaOf(schema), depth + 1);
    });
    return;
  }
  const texts = items.map((item) => cleanText(scalarText(item), false));
  const inline = texts.join(", ");
  push(
    walk,
    glyphWidthUnits(inline) <= INLINE_MAX_WIDTH && !texts.some((text) => text.includes(","))
      ? { label, value: textPhrase(inline), ...(hint ? { hint } : {}), depth }
      : textField(label, texts.join("\n"), depth, hint)
  );
}

function valueField(
  walk: Walk,
  key: string,
  value: unknown,
  schema: Schema | undefined,
  depth: number
): void {
  const label = labelOf(key, schema);
  const hint = hintOf(schema);
  const withHint = hint ? { hint } : {};
  if (Array.isArray(value)) return arrayField(walk, label, value, schema, depth);
  if (isRecord(value)) {
    if (depth >= MAX_DEPTH) {
      return push(walk, textField(label, JSON.stringify(value, null, 2), depth, hint));
    }
    push(walk, { label, value: textPhrase(""), ...withHint, depth });
    return walkObject(walk, value, schema, depth + 1);
  }
  if (isSecret(schema)) {
    return push(walk, { label, value: phrase("ask.field.hidden"), ...withHint, depth });
  }
  if (typeof value === "boolean") {
    const answer = phrase(value ? "ask.field.yes" : "ask.field.no");
    return push(walk, { label, value: answer, ...withHint, depth });
  }
  const title = enumTitle(value, schema);
  if (title)
    return push(walk, {
      label,
      value: textPhrase(oneLine(title, LABEL_MAX_WIDTH)),
      ...withHint,
      depth
    });
  push(walk, textField(label, scalarText(value), depth, hint));
}

/** Nothing to show: absent, blank text, or a container with nothing in it (it would read as a heading). */
function isEmptyValue(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (typeof value === "string") return cleanText(value, false) === "";
  if (Array.isArray(value)) return value.every(isEmptyValue);
  return isRecord(value) && Object.values(value).every(isEmptyValue);
}

function walkObject(
  walk: Walk,
  value: Record<string, unknown>,
  schema: Schema | undefined,
  depth: number
): void {
  const properties = propertiesOf(schema);
  for (const key of fieldOrder(value, schema)) {
    const field = value[key];
    if (isEmptyValue(field)) continue;
    const fieldSchema = isRecord(properties[key]) ? properties[key] : undefined;
    // A value equal to the schema's default says nothing the tool would not do anyway.
    if (fieldSchema && "default" in fieldSchema && isDeepStrictEqual(fieldSchema.default, field)) {
      continue;
    }
    valueField(walk, key, field, fieldSchema, depth);
  }
}

/** The call's arguments as form fields; `inputSchema` is the tool's, when its server listed one. */
export function mcpArgumentFields(
  args: Record<string, unknown>,
  inputSchema: Record<string, unknown> | undefined
): PermissionFieldPhrases[] {
  const walk: Walk = { out: [], hidden: 0 };
  walkObject(walk, args, inputSchema, 0);
  if (walk.hidden > 0) {
    walk.out.push({
      label: phrase("ask.field.more", { count: walk.hidden }),
      value: textPhrase(""),
      depth: 0
    });
  }
  return walk.out;
}
