/** One tool step. Titles, subjects and outcomes are the runtime's own wording. */

import type { ChatStepView } from "../../../tauri-gui/src/domain/presentation-step.js";

import { diffLines } from "./diff.js";
import { elapsed, fit, wrap } from "./lines.js";
import { paint } from "./theme.js";

/** What a step carries beyond the live snapshot: the persisted tool row's detail. */
export interface StepExtras {
  diff?: string;
  output?: string;
}

/** Rows of output or diff shown before a step is expanded. */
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

export function stepLines(
  step: ChatStepView,
  width: number,
  expanded: boolean,
  extras: StepExtras = {}
): string[] {
  if (step.kind === "answer") return [];
  if (step.kind === "thinking") {
    const head = fit(`${paint.muted("∴")} ${paint.muted(step.title)}`, width);
    if (!expanded || !step.reasoning) return [head];
    return [head, ...wrap(step.reasoning, width, "  ").map(paint.muted)];
  }
  const rows = [header(step, width)];
  const inner = width - 4;
  const bar = paint.faint("  │ ");
  const block = (lines: string[]) => rows.push(...lines.map((line) => bar + line));
  if (step.command) block([fit(`$ ${step.command.split("\n")[0]}`, inner)]);
  if (step.activity) block([paint.muted(fit(step.activity, inner))]);
  if (step.liveOutput) {
    block(wrap(step.liveOutput.trimEnd(), inner).slice(-PREVIEW_ROWS).map(paint.muted));
  }
  const limit = expanded ? Infinity : PREVIEW_ROWS;
  if (extras.diff) block(diffLines(extras.diff, inner, limit));
  const mutating = step.command !== undefined || step.phase === "failed";
  if (extras.output && (expanded || mutating) && !step.liveOutput) {
    const output = wrap(extras.output.trimEnd(), inner);
    const shown = expanded ? output : output.slice(-PREVIEW_ROWS);
    if (output.length > shown.length)
      block([paint.muted(`… ${output.length - shown.length} more`)]);
    block(shown.map(paint.muted));
  }
  return rows;
}
