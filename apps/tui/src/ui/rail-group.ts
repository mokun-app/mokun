/**
 * One group of thinking and tool steps: a quiet line that says what was done, and once opened the
 * thoughts and calls behind it. Which steps form a group and what they are called is the runtime's
 * and the desktop client's; this only draws it.
 */

import { visibleWidth } from "@earendil-works/pi-tui";

import { failureHeadline, resolveRowBody } from "../../../tauri-gui/src/features/chat/step-body.js";
import {
  chipDiff,
  chipOutcome,
  chipTargets,
  chipTitle,
  type BeatView,
  type ChipView
} from "../../../tauri-gui/src/features/chat/rail-beat-view.js";
import { isRunning } from "../../../tauri-gui/src/features/chat/rail-beats.js";
import {
  aggregateDiffStats,
  groupFallbackTitle,
  groupHeader,
  liveGroupLine
} from "../../../tauri-gui/src/features/chat/turn-group-header.js";
import type { TurnTimelineSegment } from "../../../tauri-gui/src/features/chat/turn-timeline-segments.js";
import type { ChatStepView } from "../../../tauri-gui/src/domain/presentation.js";
import type { SubAgentRun } from "../../../tauri-gui/src/domain/sub-agent-runs.js";
import { railHeader } from "../../../tauri-gui/src/domain/rail-header.js";
import { uiText } from "../../../tauri-gui/src/i18n/ui-text.js";

import { INSET } from "./grid.js";
import { elapsed, fit } from "./lines.js";
import { behind, plainRows, stacked, type Row } from "./rows.js";
import { liveMark } from "./spinner.js";
import { stepBody } from "./steps.js";
import { agentRows } from "./sub-agent.js";
import { paint } from "./theme.js";
import { extrasOf, type TurnContext } from "./turn-context.js";

export type GroupSegment = Extract<TurnTimelineSegment, { kind: "group" }>;

/** Last lines of a running command shown under its live line. @provenance design */
const LIVE_OUTPUT_ROWS = 3;
/** Columns of the line that ties an opened group together, with the space after it. @provenance design */
const RAIL = 3;

const chevron = (open: boolean): string => paint.muted(open ? "⌄" : "›");

function counts({ additions, deletions }: { additions: number; deletions: number }): string {
  return [
    additions ? paint.success(`+${additions}`) : "",
    deletions ? paint.danger(`−${deletions}`) : ""
  ]
    .filter(Boolean)
    .join(" ");
}

/** Left part cut to leave the facts after it readable. */
function line(lead: string, text: string, facts: readonly string[], width: number): string {
  const tail = facts.filter(Boolean).map((fact) => `  ${fact}`);
  const room = Math.max(1, width - 2 - visibleWidth(tail.join("")));
  return fit(`${lead} ${fit(text, room)}${tail.join("")}`, width);
}

function runningFor(steps: readonly ChatStepView[], now: number): string {
  const call = steps.findLast((step) => step.kind === "tool" && isRunning(step.phase));
  return call?.startedAt ? paint.muted(elapsed(now - call.startedAt)) : "";
}

function headerRow(segment: GroupSegment, open: boolean, live: boolean, context: TurnContext) {
  const { now, width } = context;
  const { group, steps } = segment;
  const header = groupHeader(group, steps, now);
  const parts = railHeader({
    ...header,
    headlineText: header.headline,
    expanded: open,
    hasFoldedRows: false
  });
  const lead = live ? liveMark(context.waiting, now) : chevron(open);
  // Agents have rows of their own under the line, which then keeps to counting them.
  const own = steps.filter((step) => !step.subAgentId);
  const happening = live && !open ? liveGroupLine(own, now) : null;
  if (happening) return line(lead, happening, [runningFor(steps, now)], width);
  const title = parts.title.length
    ? parts.title
        .map((part) => (part.failed ? paint.danger(part.text) : paint.muted(part.text)))
        .join(paint.muted(", "))
    : paint.muted(groupFallbackTitle(steps, now));
  const facts = [
    parts.showsDiff ? counts(aggregateDiffStats(steps)) : "",
    (live && runningFor(steps, now)) || paint.muted(parts.clock ?? parts.trailing ?? "")
  ];
  return line(lead, title, facts, width);
}

/** The newest output of the call in flight, so that a long command shows that it works. */
function liveOutput(steps: readonly ChatStepView[], width: number): string[] {
  const call = steps.findLast((step) => step.kind === "tool" && isRunning(step.phase));
  const printed = call?.liveOutput?.split("\n").filter((row) => row.trim()) ?? [];
  return printed
    .slice(-LIVE_OUTPUT_ROWS)
    .map((row) => paint.muted(fit(" ".repeat(INSET) + row, width)));
}

function thoughtRows(beat: BeatView, alone: boolean, width: number, context: TurnContext): Row[] {
  return stacked(
    beat.thoughtSteps.map((step) => {
      const running = isRunning(step.phase);
      const label = running
        ? (liveGroupLine([step], context.now) ?? "")
        : groupFallbackTitle([step], context.now);
      const text = context.thought(step, width);
      // The group's own line already says how long its only thought took.
      return plainRows([...(alone && !running ? [] : [paint.muted(label)]), ...text]);
    })
  );
}

/** The run behind a call that started or addressed a subagent, once the runtime names it. */
function agentOf(view: ChipView, context: TurnContext): SubAgentRun | undefined {
  if (view.chip.kind !== "agent") return undefined;
  const calls = view.members.flatMap((step) => step.toolCallId ?? []);
  return context.agent(calls, view.chip.agentId);
}

function chipRows(view: ChipView, width: number, context: TurnContext): Row[] {
  const { members, chip } = view;
  const agent = agentOf(view, context);
  if (agent) return agentRows(agent, width, context.now, context.openAgent);
  const running = isRunning(chip.phase);
  const failed = chip.phase === "failed";
  const messageFor = (id: string) => context.messageFor(id) ?? null;
  const body = resolveRowBody(members, messageFor);
  const opens = body !== null || members.some((step) => step.command);
  const key = `step:${view.key}`;
  const open = opens && context.folds.stepOpen(key);
  const title = view.card?.title || chipTitle(view);
  const targets = view.card?.host ?? chipTargets(view);
  const words = `${failed ? paint.danger(title) : title} ${paint.muted(targets)}`.trimEnd();
  const facts = [
    counts(chipDiff(view)),
    paint.muted(chipOutcome(view) ?? ""),
    running ? runningFor(members, context.now) : ""
  ];
  const row: Row = { text: line(opens ? chevron(open) : " ", words, facts, width) };
  if (opens) row.hit = { key, click: () => context.folds.turnStep(key) };
  const reason = failed && !open ? failureHeadline(body?.bodies[0] ?? null) : null;
  const inner = width - INSET;
  const under = open
    ? members.flatMap((step) => stepBody(step, inner, extrasOf(step, context)))
    : reason
      ? [paint.muted(fit(reason, inner))]
      : [];
  return [row, ...behind(plainRows(under), () => " ".repeat(INSET))];
}

/** Failures a later step got right: one quiet line, since nothing is wrong any more. */
function retryRows(view: ChipView, width: number, context: TurnContext): string[] {
  const count = view.retrySteps.length;
  if (!count) return [];
  const body = resolveRowBody(view.retrySteps, (id) => context.messageFor(id) ?? null);
  const reason = failureHeadline(body?.bodies[0] ?? null);
  const label = uiText("chat.turn.retries", { count });
  return [paint.muted(fit(`↻ ${label}${reason ? ` · ${reason}` : ""}`, width))];
}

function openedRows(beats: readonly BeatView[], alone: boolean, context: TurnContext): Row[] {
  const width = context.width - RAIL;
  const blocks = beats.flatMap((beat) => [
    thoughtRows(beat, alone, width, context),
    beat.chips.flatMap((view) => [
      ...chipRows(view, width, context),
      ...plainRows(retryRows(view, width, context))
    ])
  ]);
  const inside = stacked(blocks);
  if (!inside.length) return [];
  const rail = paint.faint("│");
  return [
    { text: rail },
    ...behind(inside, (row) => (row.text ? `${rail}  ` : rail)),
    { text: paint.faint("╵") }
  ];
}

/** What a shut group shows while it runs: its agents, else the newest output. */
function underLiveLine(
  segment: GroupSegment,
  beats: readonly BeatView[],
  context: TurnContext
): Row[] {
  const width = context.width - INSET;
  const agents = beats
    .flatMap((beat) => beat.chips.flatMap((view) => agentOf(view, context) ?? []))
    .flatMap((agent) => agentRows(agent, width, context.now, context.openAgent));
  if (agents.length) return behind(agents, () => " ".repeat(INSET));
  return plainRows(liveOutput(segment.steps, context.width));
}

export function groupRows(
  turnId: string,
  segment: GroupSegment,
  beats: readonly BeatView[],
  live: boolean,
  context: TurnContext
): Row[] {
  const { folds } = context;
  const id = `${turnId}:${segment.id}`;
  const open = folds.groupOpen(id, live);
  const row: Row = {
    text: headerRow(segment, open, live, context),
    hit: { key: `group:${id}`, click: () => folds.turnGroup(id, !open, live) }
  };
  if (!open) return [row, ...(live ? underLiveLine(segment, beats, context) : [])];
  context.opened();
  const alone = segment.steps.length === 1 && segment.steps[0]!.kind === "thinking";
  return [row, ...openedRows(beats, alone, context)];
}
