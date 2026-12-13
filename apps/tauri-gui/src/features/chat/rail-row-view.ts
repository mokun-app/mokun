/**
 * What a rail row paints, from its projection (`rail-rows.ts`): the head step
 * a row line reads (a merged row speaks as one step with the localized
 * "{title}, N times" and its targets as detail), the tool steps behind it and
 * the thoughts it carries. Built once per rail change so row identity — and
 * the row memo — survives frames that touch nothing else.
 */

import type { ChatStepView, TurnGroupRunView } from "../../domain/presentation.js";
import { uiText } from "../../i18n/ui-text.js";
import type { RailProjection, RailRow } from "./rail-rows.js";

export interface RailRowView {
  /** First step id: stable while the row grows or its fold changes. */
  key: string;
  row: RailRow;
  head: ChatStepView;
  members: ChatStepView[];
  thoughtSteps: ChatStepView[];
  /** Failed steps a later step retried; drawn as a quiet retry line under the row. */
  retrySteps: ChatStepView[];
  /** The run behind a `run` row. */
  run?: TurnGroupRunView;
}

export function targetsDetail(row: RailRow): string {
  const listed = row.targets.join(", ");
  return row.moreTargets > 0 ? `${listed} +${row.moreTargets}` : listed;
}

function mergedHead(first: ChatStepView, members: ChatStepView[], row: RailRow): ChatStepView {
  const { toolCallId: _call, mcpApp: _app, subtitle: _target, ...rest } = first;
  const additions = members.reduce((sum, step) => sum + (step.additions ?? 0), 0);
  const deletions = members.reduce((sum, step) => sum + (step.deletions ?? 0), 0);
  return {
    ...rest,
    phase: row.phase,
    title: uiText("chat.turn.times", { title: first.title, n: row.count }),
    summary: targetsDetail(row),
    additions,
    deletions
  };
}

export function railRowViews(
  projection: RailProjection,
  steps: readonly ChatStepView[],
  runs: readonly TurnGroupRunView[] = []
): RailRowView[] {
  const byId = new Map(steps.map((step) => [step.id, step]));
  const pick = (ids: readonly string[]): ChatStepView[] =>
    ids.flatMap((id) => {
      const step = byId.get(id);
      return step ? [step] : [];
    });
  return projection.rows.flatMap((row) => {
    const own = pick(row.stepIds);
    const first = own[0];
    if (!first) return [];
    if (row.kind === "thought") {
      return [{ key: first.id, row, head: first, members: [], thoughtSteps: own, retrySteps: [] }];
    }
    const run =
      row.kind === "run" ? runs.find((candidate) => candidate.id === row.runId) : undefined;
    const head = own.length > 1 && row.kind === "tool" ? mergedHead(first, own, row) : first;
    return [
      {
        key: first.id,
        row,
        head,
        members: own,
        thoughtSteps: pick(row.thoughtIds),
        retrySteps: pick(row.retryIds ?? []),
        ...(run ? { run } : {})
      }
    ];
  });
}
