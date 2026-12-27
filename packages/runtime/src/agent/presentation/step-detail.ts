/**
 * Shape check for a `StepDetail` that arrives as data (a handler's dual-channel
 * trailer): only the known fields survive, each with its type.
 */

import { isRecord } from "../../utils/unknown-record.js";
import type { DisplayPhrase } from "../../contracts/presentation-types.js";
import type {
  StepDetail,
  StepDetailCheck,
  StepDetailFact,
  StepDetailList,
  StepDetailRecord
} from "../../contracts/step-detail-types.js";

function phraseArgs(value: unknown): DisplayPhrase["args"] {
  if (!isRecord(value)) return undefined;
  const args: NonNullable<DisplayPhrase["args"]> = {};
  for (const [name, arg] of Object.entries(value)) {
    const nested = typeof arg === "string" || typeof arg === "number" ? arg : phraseOf(arg);
    if (nested !== undefined) args[name] = nested;
  }
  return args;
}

/** A `DisplayPhrase` read from data: the key is required, every other field keeps only its type. */
export function phraseOf(value: unknown): DisplayPhrase | undefined {
  if (!isRecord(value) || typeof value.key !== "string") return undefined;
  const args = phraseArgs(value.args);
  return {
    key: value.key,
    ...(args ? { args } : {}),
    ...(typeof value.capitalize === "boolean" ? { capitalize: value.capitalize } : {}),
    ...(typeof value.truncate === "number" ? { truncate: value.truncate } : {})
  };
}

function factOf(value: unknown): StepDetailFact | undefined {
  if (!isRecord(value) || typeof value.label !== "string" || typeof value.value !== "string") {
    return undefined;
  }
  const labelPhrase = phraseOf(value.labelPhrase);
  const valuePhrase = phraseOf(value.valuePhrase);
  return {
    label: value.label,
    value: value.value,
    ...(labelPhrase ? { labelPhrase } : {}),
    ...(valuePhrase ? { valuePhrase } : {})
  };
}

function checkOf(value: unknown): StepDetailCheck | undefined {
  if (!isRecord(value) || typeof value.label !== "string" || typeof value.passed !== "boolean") {
    return undefined;
  }
  return {
    label: value.label,
    passed: value.passed,
    ...(value.code === true ? { code: true } : {}),
    ...(typeof value.note === "string" && value.note ? { note: value.note } : {})
  };
}

function fieldOf(value: unknown): NonNullable<StepDetailRecord["fields"]>[number] | undefined {
  if (!isRecord(value) || typeof value.label !== "string" || typeof value.value !== "string") {
    return undefined;
  }
  const labelPhrase = phraseOf(value.labelPhrase);
  return { label: value.label, value: value.value, ...(labelPhrase ? { labelPhrase } : {}) };
}

function listOf(value: unknown): StepDetailList | undefined {
  if (!isRecord(value) || typeof value.rawLabel !== "string" || !Array.isArray(value.records)) {
    return undefined;
  }
  const records: StepDetailList["records"] = [];
  for (const entry of value.records) {
    if (!isRecord(entry) || typeof entry.title !== "string") continue;
    const fields = Array.isArray(entry.fields)
      ? entry.fields.flatMap((field) => fieldOf(field) ?? [])
      : [];
    records.push({
      title: entry.title,
      ...(typeof entry.url === "string" && entry.url ? { url: entry.url } : {}),
      ...(typeof entry.site === "string" && entry.site ? { site: entry.site } : {}),
      ...(fields.length > 0 ? { fields } : {})
    });
  }
  if (records.length === 0) return undefined;
  const rawLabelPhrase = phraseOf(value.rawLabelPhrase);
  const moreLabelPhrase = phraseOf(value.moreLabelPhrase);
  return {
    records,
    rawLabel: value.rawLabel,
    ...(rawLabelPhrase ? { rawLabelPhrase } : {}),
    ...(typeof value.moreLabel === "string" ? { moreLabel: value.moreLabel } : {}),
    ...(moreLabelPhrase ? { moreLabelPhrase } : {})
  };
}

/** The detail with only well-formed fields; undefined when nothing is left. */
export function parseStepDetail(raw: unknown): StepDetail | undefined {
  if (!isRecord(raw)) return undefined;
  const detail: StepDetail = {};
  const facts = Array.isArray(raw.facts)
    ? raw.facts.map(factOf).filter((fact): fact is StepDetailFact => fact !== undefined)
    : [];
  if (facts.length > 0) detail.facts = facts;
  const checks = Array.isArray(raw.checks)
    ? raw.checks.map(checkOf).filter((check): check is StepDetailCheck => check !== undefined)
    : [];
  if (checks.length > 0) detail.checks = checks;
  const list = listOf(raw.list);
  if (list) detail.list = list;
  const findings = Array.isArray(raw.findings)
    ? raw.findings.filter((row): row is string => typeof row === "string" && row.length > 0)
    : [];
  if (findings.length > 0) detail.findings = findings;
  const output = raw.output;
  if (isRecord(output) && typeof output.preview === "string" && output.preview) {
    const rawLabelPhrase = phraseOf(output.rawLabelPhrase);
    detail.output = {
      preview: output.preview,
      truncated: output.truncated === true,
      ...(typeof output.rawLabel === "string" && output.rawLabel
        ? { rawLabel: output.rawLabel }
        : {}),
      ...(rawLabelPhrase ? { rawLabelPhrase } : {}),
      ...(typeof output.command === "string" ? { command: output.command } : {}),
      ...(typeof output.exitCode === "number" ? { exitCode: output.exitCode } : {})
    };
  }
  if (typeof raw.failure === "string" && raw.failure) detail.failure = raw.failure;
  const failurePhrase = phraseOf(raw.failurePhrase);
  if (detail.failure && failurePhrase) detail.failurePhrase = failurePhrase;
  if (raw.failureTruncated === true) detail.failureTruncated = true;
  const images = Array.isArray(raw.images)
    ? raw.images.filter((row): row is string => typeof row === "string" && row.length > 0)
    : [];
  if (images.length > 0) detail.images = images;
  return Object.keys(detail).length > 0 ? detail : undefined;
}
