/**
 * The single exit of every step detail (`sealStepDetail`): whatever a builder
 * produced, no text a person reads starts with JSON. Structured data is either
 * turned into readable lines (a failure), dropped (a fact or a list value) or
 * put behind the raw control (`output.rawLabel`); a program's own output block
 * is the one place verbatim data may show directly. Pure and total.
 */

import { parseJsonLenient } from "../dialect/json-repair.js";
import type { ToolDisplayCard } from "../../tools/definitions/tool-display-card.js";
import { latinEquivalentLength } from "../../utils/text-segmentation.js";
import { asRecord } from "../../utils/unknown-record.js";
import { phrase, renderBasePhrase } from "../../display-catalog/render-phrase.js";
import type { DisplayPhrase } from "../../contracts/presentation-types.js";
import type {
  StepDetail,
  StepDetailList,
  StepDetailOutput
} from "../../contracts/step-detail-types.js";
import { readableFields } from "./display-detail-list.js";
import { errorLines, outputBlock } from "./display-detail-output.js";

/** Lines of a failure built from a record's readable fields. @provenance cap */
const MAX_FAILURE_FIELD_LINES = 6;

const STRUCTURED_RE = /^[{[]/;
/** `[Errno 2] No such file`: a bracketed tag leading prose, not data. */
const BRACKET_TAG_RE = /^\[[^\]\n]{1,40}\]\s+\S/;
const STRING_PAIR_RE = /"([^"\\\n]{1,60})"\s*:\s*"((?:[^"\\]|\\.)*)"/g;

/** Text a program reads: it opens with a JSON object or array. */
export function isStructuredText(text: string): boolean {
  const head = text.trimStart();
  return STRUCTURED_RE.test(head) && !BRACKET_TAG_RE.test(head);
}

function unescapeJsonString(text: string): string {
  return text.replace(/\\n|\\t/g, " ").replace(/\\(["\\/])/g, "$1");
}

/** The `"key": "string"` pairs of JSON text that does not parse (cut off mid-value). */
function salvageStringPairs(text: string): Record<string, unknown> {
  const record: Record<string, unknown> = {};
  for (const match of text.matchAll(STRING_PAIR_RE)) {
    const [, key, value] = match;
    if (key !== undefined && value !== undefined && !(key in record)) {
      record[key] = unescapeJsonString(value);
    }
  }
  return record;
}

function recordOfStructured(text: string): Record<string, unknown> {
  const parsed = parseJsonLenient(text, { extractFromProse: false, expectRoot: "container" });
  if (!parsed.ok) return salvageStringPairs(text);
  const value: unknown = parsed.value;
  const record = Array.isArray(value) ? value.map(asRecord).find(Boolean) : asRecord(value);
  return record ?? salvageStringPairs(text);
}

/** A structured failure as lines a person reads: its error keys, else its readable fields. */
function readableFailure(text: string): string | undefined {
  const record = recordOfStructured(text);
  const lines = errorLines(record);
  if (lines.length === 0) {
    for (const field of readableFields(record, MAX_FAILURE_FIELD_LINES)) {
      lines.push(`${field.label}: ${field.value}`);
    }
  }
  const joined = lines.join("\n");
  return joined && !isStructuredText(joined) ? joined : undefined;
}

/** A not-found envelope that names no message: the catalog says so instead of its `Kind: not_found` field. */
function notFoundReason(failure: string): DisplayPhrase | undefined {
  const record = recordOfStructured(failure);
  return record.kind === "not_found" && errorLines(record).length === 0
    ? phrase("detail.not_found")
    : undefined;
}

function sealFailure(detail: StepDetail, previewChars: number): StepDetail {
  const failure = detail.failure;
  if (failure === undefined || !isStructuredText(failure)) return detail;
  const notFound = notFoundReason(failure);
  const readable = notFound ? undefined : readableFailure(failure);
  const noReason =
    notFound ?? (readable === undefined ? phrase("detail.failed_no_reason") : undefined);
  const raw = detail.output ? undefined : outputBlock(failure, previewChars);
  const output: StepDetailOutput | undefined = raw && {
    ...raw,
    rawLabel: renderBasePhrase(phrase("detail.show_raw")),
    rawLabelPhrase: phrase("detail.show_raw")
  };
  return {
    ...detail,
    failure: readable ?? renderBasePhrase(noReason ?? phrase("detail.failed_no_reason")),
    ...(noReason ? { failurePhrase: noReason } : {}),
    ...(output ? { output } : {})
  };
}

function sealList(list: StepDetailList): StepDetailList | undefined {
  const records = list.records
    .filter((record) => !isStructuredText(record.title))
    .map((record) => {
      const fields = record.fields?.filter((field) => !isStructuredText(field.value));
      const { fields: _dropped, snippet, ...bare } = record;
      return {
        ...bare,
        ...(snippet && !isStructuredText(snippet) ? { snippet } : {}),
        ...(fields && fields.length > 0 ? { fields } : {})
      };
    });
  return records.length > 0 ? { ...list, records } : undefined;
}

function sealOutput(
  output: StepDetailOutput,
  card: ToolDisplayCard | undefined,
  hasList: boolean
): StepDetailOutput {
  // A list already puts the output behind its own raw control.
  if (output.rawLabel !== undefined || hasList || card?.kind === "program") return output;
  if (!isStructuredText(output.preview)) return output;
  const rawLabelPhrase = phrase("detail.show_raw");
  return { ...output, rawLabel: renderBasePhrase(rawLabelPhrase), rawLabelPhrase };
}

/**
 * `detail` with the exit rules applied: a structured failure becomes readable,
 * structured facts and list values are dropped, a structured output goes behind
 * the raw control unless the card says a program printed it. `previewChars`
 * bounds an output made from a failure's body.
 */
export function sealStepDetail(
  detail: StepDetail,
  card: ToolDisplayCard | undefined,
  previewChars: number = Number.POSITIVE_INFINITY
): StepDetail {
  const { facts, checks, list, findings, ...rest } = detail;
  const sealed: StepDetail = sealFailure(rest, previewChars);
  const keptFacts = facts?.filter(
    (fact) => !isStructuredText(fact.value) && !isStructuredText(fact.label)
  );
  if (keptFacts && keptFacts.length > 0) sealed.facts = keptFacts;
  const keptChecks = checks
    ?.filter((check) => !isStructuredText(check.label))
    .map((check) => {
      const { note, ...bare } = check;
      return note && !isStructuredText(note) ? { ...bare, note } : bare;
    });
  if (keptChecks && keptChecks.length > 0) sealed.checks = keptChecks;
  const keptFindings = findings?.filter((finding) => !isStructuredText(finding));
  if (keptFindings && keptFindings.length > 0) sealed.findings = keptFindings;
  const keptList = list ? sealList(list) : undefined;
  if (keptList) sealed.list = keptList;
  if (sealed.output) sealed.output = sealOutput(sealed.output, card, sealed.list !== undefined);
  return sealed;
}

/**
 * The longest outcome the collapsed row's right edge holds, in Latin-equivalent characters.
 * @provenance design
 */
export const MAX_OUTCOME_CHARS = 40;

/**
 * The exit rule of `outcome`: one line of readable words, never structured text, never longer
 * than `MAX_OUTCOME_CHARS`, never empty. Anything else is no outcome.
 */
export function sealStepOutcome(text: string): string | undefined {
  const outcome = text.replace(/\s+/g, " ").trim();
  if (!outcome || isStructuredText(outcome)) return undefined;
  return latinEquivalentLength(outcome) <= MAX_OUTCOME_CHARS ? outcome : undefined;
}
