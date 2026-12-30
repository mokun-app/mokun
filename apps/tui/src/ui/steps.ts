/** What one tool step opens to. */

import type { StepDetailView } from "../../../tauri-gui/src/domain/presentation-detail.js";
import type { ChatStepView } from "../../../tauri-gui/src/domain/presentation-step.js";

import { diffLines, isDiff } from "./diff.js";
import { wrap } from "./lines.js";
import { paint } from "./theme.js";

/** What a finished step opens to: its tool row's detail and diff. */
export interface StepExtras {
  detail?: StepDetailView | undefined;
  diff?: string | undefined;
}

/** The labelled parts of a detail, listed once the step is opened. */
function listedRows(detail: StepDetailView, width: number): string[] {
  const facts = (detail.facts ?? []).map((fact) => `${fact.label}: ${fact.value}`);
  const checks = (detail.checks ?? []).map((check) =>
    [`${check.passed ? "✓" : "✗"} ${check.label}`, check.note, check.place]
      .filter(Boolean)
      .join(" · ")
  );
  const records = (detail.list?.records ?? []).map((record) =>
    record.url ? `${record.title} · ${record.url}` : record.title
  );
  const rows = [...facts, ...checks, ...records, ...(detail.findings ?? [])];
  if (detail.list?.moreLabel) rows.push(detail.list.moreLabel);
  return rows.flatMap((row) => wrap(row, width));
}

/** What a call printed; a diff among it, such as that of `git diff`, reads as one. */
const printed = (output: string, width: number): string[] =>
  isDiff(output) ? diffLines(output, width) : wrap(output, width).map(paint.muted);

/** Everything an opened step shows: its command, what it printed or changed, and why it failed. */
export function stepBody(step: ChatStepView, width: number, extras: StepExtras = {}): string[] {
  const { detail, diff } = extras;
  const output = step.liveOutput ?? detail?.output?.preview;
  return [
    ...(step.command ? wrap(`$ ${step.command.replace(/^\$\s+/, "")}`, width) : []),
    ...(detail?.failure ? wrap(detail.failure.trimEnd(), width).map(paint.danger) : []),
    ...(detail ? listedRows(detail, width) : []),
    ...(diff ? diffLines(diff, width) : []),
    ...(output?.trim() ? printed(output.trimEnd(), width) : [])
  ];
}
