/** One tool step. Titles, subjects and outcomes are the runtime's own wording. */

import {
  decideStepDetail,
  type StepDetailView
} from "../../../tauri-gui/src/domain/presentation-detail.js";
import type { ChatStepView } from "../../../tauri-gui/src/domain/presentation-step.js";

import { diffLines } from "./diff.js";
import { elapsed, fit, wrap } from "./lines.js";
import { paint } from "./theme.js";

/** What a finished step opens to: its tool row's detail and diff. */
export interface StepExtras {
  detail?: StepDetailView | undefined;
  diff?: string | undefined;
}

/** Rows of output or diff shown before a step is expanded. @provenance design */
const PREVIEW_ROWS = 6;

function glyph(step: ChatStepView): string {
  if (step.phase === "completed") return paint.success("✓");
  if (step.phase === "failed") return paint.danger("✗");
  if (step.phase === "cancelled") return paint.muted("⊘");
  return paint.warning("●");
}

function header(step: ChatStepView, width: number): string {
  const subject = step.subtitle ?? step.summary;
  const parts = [glyph(step), paint.bold(step.title)];
  if (subject && !step.title.includes(subject)) parts.push(subject);
  if (step.additions) parts.push(paint.success(`+${step.additions}`));
  if (step.deletions) parts.push(paint.danger(`−${step.deletions}`));
  if (step.outcome) parts.push(paint.muted(`· ${step.outcome}`));
  if (step.phase === "running" && step.startedAt) {
    parts.push(paint.muted(elapsed(Date.now() - step.startedAt)));
  }
  return fit(parts.join(" "), width);
}

/** The labelled parts of a detail, listed once the step is opened. */
function listedRows(detail: StepDetailView, width: number): string[] {
  const facts = (detail.facts ?? []).map((fact) => `${fact.label}: ${fact.value}`);
  const checks = (detail.checks ?? []).map(
    (check) => `${check.passed ? "✓" : "✗"} ${check.label}${check.note ? ` · ${check.note}` : ""}`
  );
  const records = (detail.list?.records ?? []).map((record) =>
    record.url ? `${record.title} · ${record.url}` : record.title
  );
  const rows = [...facts, ...checks, ...records, ...(detail.findings ?? [])];
  if (detail.list?.moreLabel) rows.push(detail.list.moreLabel);
  return rows.flatMap((row) => wrap(row, width));
}

/** The end of what the tool printed; a quiet step shows it only once opened. */
function outputRows(
  step: ChatStepView,
  detail: StepDetailView,
  width: number,
  expanded: boolean
): string[] {
  const text = detail.output?.preview.trimEnd();
  if (!text || step.liveOutput) return [];
  const direct = decideStepDetail(detail).showsOutputDirectly;
  const mutating = step.command !== undefined || step.phase === "failed";
  if (!expanded && !(mutating && direct)) return [];
  const all = wrap(text, width);
  const shown = expanded ? all : all.slice(-PREVIEW_ROWS);
  const cut = all.length - shown.length;
  return [...(cut ? [paint.muted(`… ${cut} more`)] : []), ...shown.map(paint.muted)];
}

function bodyRows(
  step: ChatStepView,
  width: number,
  expanded: boolean,
  { detail, diff }: StepExtras
): string[] {
  const limit = expanded ? Infinity : PREVIEW_ROWS;
  const failure = detail?.failure ? wrap(detail.failure.trimEnd(), width).slice(0, limit) : [];
  return [
    ...failure.map(paint.danger),
    ...(expanded && detail ? listedRows(detail, width) : []),
    ...(diff ? diffLines(diff, width, limit) : []),
    ...(detail ? outputRows(step, detail, width, expanded) : [])
  ];
}

export function stepLines(
  step: ChatStepView,
  width: number,
  expanded: boolean,
  extras: StepExtras = {}
): string[] {
  if (step.kind === "thinking") {
    const head = fit(`${paint.muted("∴")} ${paint.muted(step.title)}`, width);
    if (!expanded || !step.reasoning) return [head];
    return [head, ...wrap(step.reasoning, width, "  ").map(paint.muted)];
  }
  const inner = width - 4;
  const body: string[] = [];
  if (step.command) body.push(fit(`$ ${step.command.split("\n")[0]}`, inner));
  if (step.activity) body.push(paint.muted(fit(step.activity, inner)));
  if (step.liveOutput) {
    body.push(...wrap(step.liveOutput.trimEnd(), inner).slice(-PREVIEW_ROWS).map(paint.muted));
  }
  body.push(...bodyRows(step, inner, expanded, extras));
  const bar = paint.faint("  │ ");
  return [header(step, width), ...body.map((line) => bar + line)];
}
