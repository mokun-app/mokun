/**
 * The expand body of a tool step (runtime `StepDetail`, `contracts/step-detail-types.ts`):
 * labelled facts, verbatim output, the whole failure and picture paths, all
 * already in the client's language. Malformed parts are dropped, never fatal.
 */

import { isRecord } from "./is-record.js";

export interface StepDetailFactView {
  label: string;
  value: string;
}

/** One verify check: `code` marks the label as a selector or expression, `note` says why it failed. */
export interface StepDetailCheckView {
  label: string;
  passed: boolean;
  code?: boolean;
  note?: string;
  /** Where a failed test failed (`test/tint.test.ts:12`) and the file link that opens it. */
  place?: string;
  url?: string;
}

export interface StepDetailOutputView {
  preview: string;
  /** The preview is shorter than the output; `fetchMessageDetails` returns it whole. */
  truncated: boolean;
  command?: string;
  exitCode?: number;
  /** Puts the output behind a raw control with this label (`contracts/step-detail.json`). */
  rawLabel?: string;
}

export interface StepDetailRecordView {
  title: string;
  fields: StepDetailFactView[];
  /** The page the record opens: its title is drawn as a link, `site` quietly beside it. */
  url?: string;
  site?: string;
  /** A short excerpt of the page. */
  snippet?: string;
}

/** A result that lists records, read for people; `rawLabel` reveals the verbatim output. */
export interface StepDetailListView {
  records: StepDetailRecordView[];
  moreLabel?: string;
  rawLabel: string;
}

export interface StepDetailView {
  facts?: StepDetailFactView[];
  checks?: StepDetailCheckView[];
  list?: StepDetailListView;
  /** What a research run found, one line each; drawn after the list. */
  findings?: string[];
  output?: StepDetailOutputView;
  failure?: string;
  failureTruncated?: boolean;
  images?: string[];
}

function readFacts(value: unknown): StepDetailFactView[] {
  if (!Array.isArray(value)) return [];
  const facts: StepDetailFactView[] = [];
  for (const entry of value) {
    if (!isRecord(entry)) continue;
    if (typeof entry.label !== "string" || typeof entry.value !== "string") continue;
    if (entry.label.trim() === "" || entry.value.trim() === "") continue;
    facts.push({ label: entry.label, value: entry.value });
  }
  return facts;
}

function readChecks(value: unknown): StepDetailCheckView[] {
  if (!Array.isArray(value)) return [];
  const checks: StepDetailCheckView[] = [];
  for (const entry of value) {
    if (!isRecord(entry)) continue;
    if (typeof entry.label !== "string" || typeof entry.passed !== "boolean") continue;
    if (entry.label.trim() === "") continue;
    const note = typeof entry.note === "string" && entry.note.trim() !== "" ? entry.note : "";
    checks.push({
      label: entry.label,
      passed: entry.passed,
      ...(entry.code === true ? { code: true } : {}),
      ...(note ? { note } : {}),
      ...(typeof entry.place === "string" && entry.place ? { place: entry.place } : {}),
      ...(typeof entry.url === "string" ? { url: entry.url } : {})
    });
  }
  return checks;
}

function readList(value: unknown): StepDetailListView | undefined {
  if (!isRecord(value) || typeof value.rawLabel !== "string" || !Array.isArray(value.records)) {
    return undefined;
  }
  const records: StepDetailRecordView[] = [];
  for (const entry of value.records) {
    if (!isRecord(entry) || typeof entry.title !== "string" || entry.title.trim() === "") continue;
    const url = typeof entry.url === "string" && entry.url.trim() !== "" ? entry.url.trim() : "";
    const site =
      url && typeof entry.site === "string" && entry.site.trim() ? entry.site.trim() : "";
    records.push({
      title: entry.title,
      fields: readFacts(entry.fields),
      ...(url ? { url } : {}),
      ...(site ? { site } : {}),
      ...(typeof entry.snippet === "string" && entry.snippet.trim()
        ? { snippet: entry.snippet.trim() }
        : {})
    });
  }
  if (records.length === 0) return undefined;
  const moreLabel = typeof value.moreLabel === "string" && value.moreLabel ? value.moreLabel : "";
  return {
    records,
    rawLabel: value.rawLabel,
    ...(moreLabel ? { moreLabel } : {})
  };
}

function readStrings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((row): row is string => typeof row === "string" && row.trim() !== "");
}

/** A value the list already shows as a record's title or address is not stated twice. */
function unlistedFacts(
  facts: StepDetailFactView[],
  list: StepDetailListView | undefined
): StepDetailFactView[] {
  if (!list) return facts;
  const listed = new Set(list.records.flatMap((record) => [record.title, record.url]));
  return facts.filter((fact) => !listed.has(fact.value));
}

function readOutput(value: unknown): StepDetailOutputView | undefined {
  if (!isRecord(value) || typeof value.preview !== "string") return undefined;
  const command = typeof value.command === "string" && value.command ? value.command : undefined;
  if (value.preview === "" && command === undefined) return undefined;
  return {
    preview: value.preview,
    truncated: value.truncated === true,
    ...(command !== undefined ? { command } : {}),
    ...(typeof value.exitCode === "number" && Number.isFinite(value.exitCode)
      ? { exitCode: value.exitCode }
      : {}),
    ...(typeof value.rawLabel === "string" && value.rawLabel ? { rawLabel: value.rawLabel } : {})
  };
}

/** Undefined when nothing displayable is left. */
export function readStepDetail(value: unknown): StepDetailView | undefined {
  if (!isRecord(value)) return undefined;
  const detail: StepDetailView = {};
  const list = readList(value.list);
  const facts = unlistedFacts(readFacts(value.facts), list);
  if (facts.length > 0) detail.facts = facts;
  const checks = readChecks(value.checks);
  if (checks.length > 0) detail.checks = checks;
  if (list) detail.list = list;
  const findings = readStrings(value.findings);
  if (findings.length > 0) detail.findings = findings;
  const output = readOutput(value.output);
  if (output) detail.output = output;
  if (typeof value.failure === "string" && value.failure.trim() !== "") {
    detail.failure = value.failure;
    if (value.failureTruncated === true) detail.failureTruncated = true;
  }
  const images = readStrings(value.images);
  if (images.length > 0) detail.images = images;
  return Object.keys(detail).length > 0 ? detail : undefined;
}

export type StepDetailBlock = "failure" | "facts" | "checks" | "list" | "output" | "images";

export interface StepDetailDecision {
  showsOutputDirectly: boolean;
  /** The label of the raw control; null when the output is direct or absent. */
  rawControlLabel: string | null;
  blocks: StepDetailBlock[];
}

/** `contracts/step-detail.json`: which blocks a detail draws and how its output is reached. */
export function decideStepDetail(detail: StepDetailView): StepDetailDecision {
  const output = detail.output;
  const rawControlLabel = output ? (output.rawLabel ?? detail.list?.rawLabel ?? null) : null;
  const behindControl = output !== undefined && (detail.list !== undefined || !!output.rawLabel);
  const blocks: StepDetailBlock[] = [];
  if (detail.failure) blocks.push("failure");
  if (detail.facts) blocks.push("facts");
  if (detail.checks) blocks.push("checks");
  if (detail.list) blocks.push("list");
  if (output) blocks.push("output");
  if (detail.images) blocks.push("images");
  return { showsOutputDirectly: output !== undefined && !behindControl, rawControlLabel, blocks };
}
