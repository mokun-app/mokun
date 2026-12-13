import type { VerificationBlockerFingerprint } from "../verification-enablement.js";
import type { LatchedExplorationVoice } from "./explore-budget-policy.js";
import type { TurnBudgetSnapshot } from "./turn-budget-rollback.js";

/** An explore streak: the counter with the fingerprint identity and subjects that move with it. */
export interface ExploreStreak {
  turns: number;
  fingerprint: VerificationBlockerFingerprint | null;
  subjects: string[];
}

/** The run's explore-only budget: stagnant-streak counters, their steer latches and the localized paths. */
export class ExploreBudgetState {
  private exploreTurns = 0;
  private streakFingerprint: VerificationBlockerFingerprint | null = null;
  private streakSubjects: string[] = [];
  private stash: ExploreStreak | null = null;
  private entryBudgets?: TurnBudgetSnapshot;
  private autoLocateDone = false;
  private localized: string[] = [];

  /**
   * Exploration voices that already spoke for their current streak (floor
   * discovery, outside-only shell). One latch set for the one exploration
   * ladder — see `explore-budget-policy.ts` `dueExplorationVoices`.
   */
  readonly steerLatches = new Set<LatchedExplorationVoice>();

  /**
   * Consecutive *stagnant* explore-only turns (same files and line windows
   * re-read). New files or new offsets reset this — see explore-budget plane.
   */
  get turns(): number {
    return this.exploreTurns;
  }

  /** Outcome fingerprint for explore-only streaks (unique subjects). */
  get fingerprint(): VerificationBlockerFingerprint | null {
    return this.streakFingerprint;
  }

  /** Unique subjects the current streak has read. */
  get subjects(): readonly string[] {
    return this.streakSubjects;
  }

  /**
   * The explore streak as it stood before `chargeExploreBudgets` reset it for
   * the batch now executing (a non-explore name sat in it). If execution
   * refusals leave only research behind, `settleExploreBudgetAfterRefusals`
   * restores it and charges the turn — otherwise a blocked shell call would buy
   * the next search. Re-baselined by every pre-guard charge, consumed by the
   * settle.
   */
  get streakBeforeReset(): ExploreStreak | null {
    return this.stash;
  }

  /**
   * Budget counters as they stood when this turn's batch entered the guards.
   * Post-effects restores them when the harness itself refused every call —
   * see `turn-budget-rollback.ts`. Undefined before the first guarded batch.
   */
  get turnEntryBudgets(): TurnBudgetSnapshot | undefined {
    return this.entryBudgets;
  }

  /**
   * High-rung auto-locate already ran for the current recovery episode.
   * Reset via `markHighRungRecoveryArmed` when floor/shallow/craft arms again.
   */
  get highRungAutoLocateDone(): boolean {
    return this.autoLocateDone;
  }

  /** Workspace-relative files pre-localization already put in the prompt. */
  get localizedPaths(): readonly string[] {
    return this.localized;
  }

  /** The counters as they stand now, the subjects copied. */
  snapshot(): TurnBudgetSnapshot {
    return {
      exploreOnlyTurns: this.exploreTurns,
      exploreBudgetFingerprint: this.streakFingerprint,
      exploreBudgetSubjects: [...this.streakSubjects]
    };
  }

  /** Puts the counters back to a snapshot, the subjects copied. */
  restore(snapshot: TurnBudgetSnapshot): void {
    this.exploreTurns = snapshot.exploreOnlyTurns;
    this.streakFingerprint = snapshot.exploreBudgetFingerprint;
    this.streakSubjects = [...snapshot.exploreBudgetSubjects];
  }

  /** Records the counters this turn's batch entered the guards with. */
  noteTurnEntry(snapshot: TurnBudgetSnapshot): void {
    this.entryBudgets = snapshot;
  }

  /** The streak ends: counter, fingerprint and subjects start over. */
  resetStreak(): void {
    this.exploreTurns = 0;
    this.streakFingerprint = null;
    this.streakSubjects = [];
  }

  /** Sets the streak counter alone. */
  setTurns(turns: number): void {
    this.exploreTurns = turns;
  }

  /** Sets the fingerprint and subjects of the streak. */
  setOutcome(fingerprint: VerificationBlockerFingerprint | null, subjects: string[]): void {
    this.streakFingerprint = fingerprint;
    this.streakSubjects = subjects;
  }

  /** Saves the standing streak for the execution settle, then resets it. */
  stashStreakAndReset(): void {
    this.stash = {
      turns: this.exploreTurns,
      fingerprint: this.streakFingerprint,
      subjects: this.streakSubjects
    };
    this.resetStreak();
  }

  /** Drops the saved streak. */
  clearStash(): void {
    this.stash = null;
  }

  /** Puts a saved streak back as the standing one. */
  restoreStreak(streak: ExploreStreak): void {
    this.exploreTurns = streak.turns;
    this.streakFingerprint = streak.fingerprint;
    this.streakSubjects = streak.subjects;
  }

  /** A high-rung recovery episode ran its one auto-locate attempt. */
  markHighRungAutoLocateDone(): void {
    this.autoLocateDone = true;
  }

  /** A new high-rung episode may run its auto-locate attempt again. */
  rearmHighRungAutoLocate(): void {
    this.autoLocateDone = false;
  }

  /** Replaces the paths pre-localization put in the prompt. */
  setLocalizedPaths(paths: string[]): void {
    this.localized = paths;
  }

  /** Adds a path to the localized set unless it is already in it. */
  addLocalizedPath(path: string): void {
    if (!this.localized.includes(path)) this.localized.push(path);
  }
}
