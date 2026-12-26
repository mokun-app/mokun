/**
 * Builds the expanded body of a tool whose display card is `none`, `text` or
 * `fields` (`tools/definitions/tool-display-card.ts`): the card names the result keys that
 * are facts, the items that become a list or a pass / fail checklist and the
 * text that is the output block. Nothing is guessed from key names; a key the
 * card does not name stays out.
 */

import type {
  DisplayFactSpec,
  DisplayItemsSpec,
  ToolDisplayCard
} from "../../tools/definitions/tool-display-card.js";
import { truncate } from "../../utils/text-utils.js";
import { isRecord } from "../../utils/unknown-record.js";
import { phrase, renderBasePhrase } from "../../display-catalog/render-phrase.js";
import type {
  StepDetail,
  StepDetailCheck,
  StepDetailFact,
  StepDetailRecord
} from "../../contracts/presentation-types.js";
import { formatValue, labelledFact } from "./display-detail-facts.js";
import { detailList, MAX_LIST_RECORDS, MAX_RECORD_FIELDS } from "./display-detail-list.js";
import { outputBlock, plainTextOutput, withoutOutcomeLead } from "./display-detail-output.js";

type FieldSpec = NonNullable<DisplayItemsSpec["fields"]>[number];

/** One card-declared title or field value in the row. @provenance cap */
const MAX_CARD_TEXT_CHARS = 160;
/** Checks shown before the rest is cut; failed ones come first. @provenance cap */
const MAX_CHECKS = 20;
/** Entries of an array-valued field. @provenance cap */
const MAX_FIELD_ENTRIES = 3;

/** The value at a dotted path (`result.count`) of nested records. */
export function valueAt(record: Record<string, unknown>, path: string): unknown {
  let value: unknown = record;
  for (const step of path.split(".")) {
    if (!isRecord(value)) return undefined;
    value = value[step];
  }
  return value;
}

function cardScalar(value: unknown): string | undefined {
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : undefined;
  if (typeof value !== "string") return undefined;
  const text = value.replace(/\s+/g, " ").trim();
  return text ? truncate(text, MAX_CARD_TEXT_CHARS, "…") : undefined;
}

/**
 * A field value in one line: a multi-line string is its first non-empty line, with "…" when more
 * lines follow or the line itself is cut. Lists and numbers read as `cardScalar`.
 */
function cardLine(value: unknown): string | undefined {
  if (typeof value !== "string") return cardScalar(value);
  const lines = value
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  const first = lines[0];
  if (first === undefined) return undefined;
  return truncate(lines.length > 1 ? `${first}…` : first, MAX_CARD_TEXT_CHARS, "…");
}

function cardText(value: unknown): string | undefined {
  if (!Array.isArray(value)) return cardLine(value);
  const parts = value.map(cardLine).filter((part): part is string => part !== undefined);
  if (parts.length === 0) return undefined;
  const shown = parts.slice(0, MAX_FIELD_ENTRIES).join(", ");
  return parts.length > MAX_FIELD_ENTRIES ? `${shown}, …` : shown;
}

function factsOf(record: Record<string, unknown>, specs: readonly DisplayFactSpec[]) {
  const facts: StepDetailFact[] = [];
  for (const spec of specs) {
    for (const key of spec.keys) {
      const value = formatValue(valueAt(record, key), spec.format ?? "text");
      if (value === undefined) continue;
      facts.push(labelledFact(spec.label, value));
      break;
    }
  }
  return facts;
}

/** The first of the spec's keys that holds an array with a record or a string in it. */
export function itemsOf(
  record: Record<string, unknown>,
  spec: DisplayItemsSpec
): unknown[] | undefined {
  for (const key of spec.keys) {
    const value = valueAt(record, key);
    if (!Array.isArray(value)) continue;
    const rows = value.filter((row) => isRecord(row) || typeof row === "string");
    if (rows.length > 0) return rows;
  }
  return undefined;
}

function titleOf(row: unknown, spec: DisplayItemsSpec): string | undefined {
  if (!isRecord(row)) return cardScalar(row);
  for (const key of spec.title) {
    const text = cardScalar(valueAt(row, key));
    if (text !== undefined) return text;
  }
  return undefined;
}

function fieldsOf(row: unknown, fields: readonly FieldSpec[]) {
  if (!isRecord(row)) return [];
  const shown: NonNullable<StepDetailRecord["fields"]> = [];
  for (const field of fields) {
    const value = cardText(valueAt(row, field.key));
    if (value === undefined) continue;
    const labelPhrase = phrase(field.label);
    shown.push({ label: renderBasePhrase(labelPhrase), value, labelPhrase });
  }
  return shown;
}

export function failedItem(
  row: unknown,
  failedWhen: NonNullable<DisplayItemsSpec["failedWhen"]>
): boolean {
  if (!isRecord(row)) return false;
  const keys = typeof failedWhen.key === "string" ? [failedWhen.key] : failedWhen.key;
  for (const key of keys) {
    const value = valueAt(row, key);
    if (typeof value === "string" || typeof value === "boolean") {
      return failedWhen.equals.includes(value);
    }
  }
  return false;
}

function checksOf(rows: unknown[], spec: DisplayItemsSpec): StepDetailCheck[] {
  const { failedWhen } = spec;
  if (!failedWhen) return [];
  const checks: StepDetailCheck[] = [];
  for (const row of rows) {
    const label = titleOf(row, spec);
    if (label === undefined) continue;
    const note = fieldsOf(row, spec.fields ?? [])[0]?.value;
    checks.push({ label, passed: !failedItem(row, failedWhen), ...(note ? { note } : {}) });
  }
  return [...checks.filter((c) => !c.passed), ...checks.filter((c) => c.passed)].slice(
    0,
    MAX_CHECKS
  );
}

function listRecords(rows: unknown[], spec: DisplayItemsSpec): StepDetailRecord[] {
  const records: StepDetailRecord[] = [];
  for (const row of rows.slice(0, MAX_LIST_RECORDS)) {
    const title = titleOf(row, spec);
    if (title === undefined) continue;
    const fields = fieldsOf(row, spec.fields ?? []).slice(0, MAX_RECORD_FIELDS);
    records.push({ title, ...(fields.length > 0 ? { fields } : {}) });
  }
  return records;
}

function textValue(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (!Array.isArray(value)) return undefined;
  const lines = value.filter((line): line is string => typeof line === "string");
  return lines.length > 0 ? lines.join("\n") : undefined;
}

/** The body of a `none`, `text` or `fields` card; undefined when the result has nothing to show. */
export function cardDetail(
  card: ToolDisplayCard,
  body: string,
  record: Record<string, unknown> | null,
  previewChars: number
): StepDetail | undefined {
  if (card.kind === "text") {
    const output = plainTextOutput(body, previewChars);
    return output ? { output } : undefined;
  }
  if (card.kind !== "fields") return undefined;
  if (!record) {
    // The harness's `OK:` lead would read as a `key: value` line, which has no output of its own.
    const text = withoutOutcomeLead(body);
    const output = plainTextOutput(text, previewChars);
    if (output) return { output };
    const note = card.plainNote ? cardLine(text) : undefined;
    return note ? { facts: [labelledFact("detail.note", note)] } : undefined;
  }
  const detail: StepDetail = {};
  const facts = factsOf(record, card.facts ?? []);
  if (facts.length > 0) detail.facts = facts;
  const rows = card.items ? itemsOf(record, card.items) : undefined;
  if (card.items && rows) {
    if (card.items.failedWhen) {
      const checks = checksOf(rows, card.items);
      if (checks.length > 0) detail.checks = checks;
    } else {
      const records = listRecords(rows, card.items);
      if (records.length > 0) detail.list = detailList(records, rows.length);
    }
  }
  for (const key of card.text ?? []) {
    const value = textValue(valueAt(record, key));
    const output = value === undefined ? undefined : outputBlock(value, previewChars);
    if (output) {
      detail.output = output;
      break;
    }
  }
  return Object.keys(detail).length > 0 ? detail : undefined;
}
