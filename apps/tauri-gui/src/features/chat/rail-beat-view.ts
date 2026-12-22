/**
 * What a beat paints, from its projection (`rail-beats.ts`): the thoughts it carries,
 * its chips with the steps behind each, and the words a chip prints. Built once per rail
 * change so beat identity — and the memo of what draws it — survives frames that touch
 * nothing else.
 */

import type { ChatStepView, TurnGroupRunView } from "../../domain/presentation.js";
import type { BrowserStepCardView } from "../../domain/presentation-browser-step.js";
import { railRowFacts } from "../../domain/rail-row-facts.js";
import { uiText } from "../../i18n/ui-text.js";
import { isBrowserCardStep, isRunning, type BeatProjection, type RailChip } from "./rail-beats.js";
import { trimTrailing } from "../../domain/char-trim.js";

export interface ChipView {
  /** First step id: stable while the chip grows or its fold changes. */
  key: string;
  chip: RailChip;
  members: ChatStepView[];
  /** Failed steps a later step retried; drawn as a quiet retry line under the beat. */
  retrySteps: ChatStepView[];
  /** The run behind a `run` chip. */
  run?: TurnGroupRunView;
  /** The stretch card a lone browser step is drawn as instead of a chip. */
  card?: BrowserStepCardView;
}

export interface BeatView {
  /** First thought id, else the first chip's key: stable while the beat grows. */
  key: string;
  thoughtSteps: ChatStepView[];
  chips: ChipView[];
}

export function targetsDetail(chip: RailChip): string {
  const listed = chip.targets.join(", ");
  // The other targets are words in the reader's language, never a bare "+2" beside a diff count.
  return chip.moreTargets > 0
    ? uiText("chat.turn.moreTargets", { targets: listed, count: chip.moreTargets })
    : listed;
}

export function beatViews(
  projection: BeatProjection,
  steps: readonly ChatStepView[],
  runs: readonly TurnGroupRunView[] = []
): BeatView[] {
  const byId = new Map(steps.map((step) => [step.id, step]));
  const pick = (ids: readonly string[]): ChatStepView[] =>
    ids.flatMap((id) => {
      const step = byId.get(id);
      return step ? [step] : [];
    });
  return projection.beats.flatMap((beat) => {
    const thoughtSteps = pick(beat.thoughtIds);
    const chips = beat.chips.flatMap((chip): ChipView[] => {
      const members = pick(chip.stepIds);
      const first = members[0];
      if (!first) return [];
      const card =
        chip.kind === "tool" && isBrowserCardStep(first) ? first.browser?.card : undefined;
      const run = chip.kind === "run" ? runs.find((each) => each.id === chip.runId) : undefined;
      return [
        {
          key: first.id,
          chip,
          members,
          retrySteps: pick(chip.retryIds ?? []),
          ...(run ? { run } : {}),
          ...(card ? { card } : {})
        }
      ];
    });
    const key = thoughtSteps[0]?.id ?? chips[0]?.key;
    return key ? [{ key, thoughtSteps, chips }] : [];
  });
}

/** The title a running step shows: its own, with the ellipsis of work in flight. */
export function runningLabel(step: ChatStepView): string {
  const title = step.title.trim();
  if (title.endsWith("…") || title.endsWith("...")) return title;
  return title ? `${trimTrailing(title, ".")}…` : uiText("chat.turn.working");
}

/** The words a chip prints besides its targets: what it did, in the running form while a step runs. */
export function chipTitle(view: ChipView): string {
  const { chip, members } = view;
  const running = isRunning(chip.phase);
  if (chip.kind === "explore") {
    return running ? uiText("chat.turn.exploring") : uiText("chat.turn.explored");
  }
  if (chip.kind === "run") return view.run?.title ?? members[0]?.title ?? "";
  const head = members.find((step) => isRunning(step.phase)) ?? members[0];
  if (!head) return "";
  if (running) return runningLabel(head);
  if (chip.phase === "failed") return head.title || uiText("chat.turn.failed");
  const title = head.title || uiText("chat.turn.done");
  return chip.count > 1 && chip.targets.length === 0
    ? uiText("chat.turn.times", { title, n: chip.count })
    : title;
}

/** The targets a chip lists after its title; a run names its file. */
export function chipTargets(view: ChipView): string {
  if (view.chip.kind === "run") return view.run?.targetLabel ?? "";
  if (view.chip.kind === "agent") return "";
  // What a lone running tool does right now outranks its target.
  const live =
    view.chip.kind === "tool" ? view.members.find((step) => isRunning(step.phase)) : undefined;
  return live?.activity?.trim() || targetsDetail(view.chip);
}

/** The outcome a lone settled step reports (a count, an exit); merged chips report none. */
export function chipOutcome(view: ChipView): string | null {
  const { chip, members } = view;
  if (chip.kind === "run") {
    const edits = view.run?.rounds.reduce((sum, round) => sum + round.edits, 0) ?? 0;
    return edits > 0 ? uiText("chat.turn.runEdits", { count: edits }) : null;
  }
  const head = members[0];
  if (!head || chip.kind !== "tool") return null;
  return railRowFacts({
    title: chipTitle(view),
    detail: chipTargets(view),
    programs: [],
    outcome: head.outcome,
    running: isRunning(chip.phase),
    failed: chip.phase === "failed" || chip.phase === "cancelled",
    merged: members.length > 1
  }).outcome;
}

export function chipDiff(view: ChipView): { additions: number; deletions: number } {
  const own = view.members.filter((step) => step.phase !== "failed");
  return {
    additions: own.reduce((sum, step) => sum + (step.additions ?? 0), 0),
    deletions: own.reduce((sum, step) => sum + (step.deletions ?? 0), 0)
  };
}
