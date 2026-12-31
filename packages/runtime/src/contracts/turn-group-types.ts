/** How a turn's steps fold: groups under one header, their chips and edit-and-check runs. */

import type { DisplayPhrase } from "./presentation-types.js";

/** One chip of a group's collapsed header; `text` is the base-language rendering of `phrase`. */
export interface TurnGroupChip {
  phrase: DisplayPhrase;
  text: string;
  /** A failed-count chip (drawn in the danger tone). */
  failed?: boolean;
}

/**
 * A run of non-answer steps between answer steps (`buildTurnGroups`): the unit a client folds under
 * one header. `id` is anchored on the first step, so a later step never changes it.
 */
export interface TurnGroup {
  id: string;
  /** The group's steps in rail order — thinking and tool steps, running ones included. */
  stepIds: string[];
  /** Two or more tool steps: the group folds under its header; fewer stay plain rows. */
  collapses: boolean;
  /** The model's own description of the step now running, else of the group's only step; absent once several are done and when it is not described: the chips say it then. */
  headline?: DisplayPhrase;
  /** Base-language rendering of `headline`. */
  headlineText?: string;
  /** Activity counts of the settled steps, in header order; empty when the group has none. */
  chips: TurnGroupChip[];
  /** Edit → check loops on one file; each folds into one rail chip (`contracts/rail-beats.json`). */
  runs?: TurnGroupRun[];
  /**
   * Failed tool steps a later step of the group retried with success. Clients draw them as a quiet
   * retry on the row after them, never in the danger tone.
   */
  recoveredStepIds?: string[];
  /** The run was stopped in the group's last step: its work is not done, whatever ran before it. */
  stopped?: true;
  /** The plan item every step of the group ran under; its content is the group's headline. */
  todo?: TurnStepTodo;
}

/** A plan item (`update_todo_list`) as a step or group carries it. */
export interface TurnStepTodo {
  id: string;
  content: string;
}

/** One edit → check round of a run: the steps up to and including the checks that close it. */
export interface TurnRunRound {
  /** Tool steps of the round in rail order: edits, lookups, checks, retried failures. */
  stepIds: string[];
  edits: number;
  /** Reads and searches between the edits. */
  lookups: number;
  checks: number;
  /** Failed steps of the round a later step retried with success. */
  retries: number;
  /** Finished thoughts that led into the round's steps. */
  thoughts: number;
  /** The round ends with a successful check; false for a trailing round nobody checked yet. */
  checked: boolean;
  /** How long the round's last check took (ms). */
  checkMs?: number;
}

/**
 * A loop of edits and checks on one file (`build-turn-runs.ts`): at least two edits and one check.
 * `id` is anchored on its first step.
 */
export interface TurnGroupRun {
  id: string;
  /** Every tool step of the run in rail order; thinking steps are counted on the rounds instead. */
  stepIds: string[];
  targetPath: string;
  /** The file as every row of the turn names it. */
  targetLabel: string;
  /** What the run did — the title of its last edit (e.g. "Edited board"). */
  title: string;
  /** Catalog phrase behind `title`, when it is one. */
  titlePhrase?: DisplayPhrase;
  rounds: TurnRunRound[];
}
