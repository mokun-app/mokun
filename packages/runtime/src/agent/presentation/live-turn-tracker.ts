import { randomUUID } from "node:crypto";
import { buildThinkingPresentation } from "./build-thinking-presentation.js";
import { buildToolPresentation } from "./build-tool-presentation.js";
import type { DisplayPhrase } from "../../contracts/presentation-types.js";
import type { StepTarget } from "./resolve-step-target.js";
import type { DesignStageSource } from "../../contracts/design-stage-types.js";
import { buildFilesChangedSummary, withDiffCounts } from "./build-files-changed-summary.js";
import { foldBrowserSteps, runningBrowserFacts } from "./browser-step-card.js";
import { turnCollapseFields } from "./build-turn-collapse-summary.js";
import type { LiveTurnSeedEntry } from "./live-turn-seed.js";
import { reuseFilesChangedSummary, reuseTurnGroups } from "./presentation-identity.js";
import type {
  LiveTurnPresentation,
  TurnFilesChangedSummary,
  TurnStepSnapshot
} from "../../contracts/presentation-types.js";
import type { TurnGroup } from "../../contracts/turn-group-types.js";
import type { ToolProgressUpdate } from "../../display-catalog/tool-progress.js";
import { harnessCheckStep } from "./harness-check-step.js";
import { answerStep, seededRail } from "./live-step-builders.js";
import { ThoughtEpisodes } from "./thought-episodes.js";
import {
  resolvesTo,
  withChangedFields,
  withResolvedTarget,
  withoutArgumentStream
} from "./live-step-fields.js";
import { PlanStamps, type PlanProgress } from "./plan-stamps.js";
import { toolCallWritesTodoList } from "../../tools/tool-effects.js";
import {
  argumentStreamActivity,
  cancelledStepFields,
  settleInFlightSteps,
  failedStepFields,
  isToolInFlight,
  openedToolStep,
  progressedToolStep,
  queueBehind,
  restreamedToolStep,
  settledToolStep,
  type LiveToolInput,
  type SettledToolPresentation
} from "./live-tool-steps.js";
import {
  openedThinkingStep,
  reopenedThinkingStep,
  sealedThinkingStep
} from "./live-thinking-steps.js";

/**
 * The rail is the one ordering owner of a user turn: thinking, tools and
 * mid-turn prose in the order they happened. Clients paint prose that is not
 * on the rail BELOW the whole rail, so every item of the turn must be on it.
 */
export class LiveTurnTracker {
  private turnId = "";
  private startedAt = 0;
  private steps: TurnStepSnapshot[] = [];
  private thinkingStepId: string | null = null;
  private readonly thoughts = new ThoughtEpisodes();
  private toolStepIds = new Map<string, string>();
  /** Tool steps the current model call streamed — its prose belongs above them. */
  private modelTurnToolStepIds = new Set<string>();
  /** Steps whose `activity` is the argument-stream line (cleared when the tool starts). */
  private argumentStreamSteps = new Set<string>();
  /** `liveTurnDelta` diffs `filesChanged` by reference — keep equal summaries identical. */
  private lastFilesChanged: TurnFilesChangedSummary | undefined;
  private lastGroups: TurnGroup[] | undefined;
  private readonly plan: PlanStamps;
  /** Shown behind the steps while it runs; a finished turn never holds it. */
  private harnessCheck: TurnStepSnapshot | undefined;

  /**
   * @param transcriptSeed the open user turn as transcript items. A tracker
   * that starts while the turn already has items (the rail was handed off to
   * an answer the run then continued past, a discard, a recreated bridge)
   * rebuilds from them, so the rail never restarts empty and prose keeps its
   * place between the tools.
   * @param plan the plan right now; a step that starts is stamped with its
   * item in progress (`PlanStamps`).
   */
  constructor(
    private readonly transcriptSeed?: () => readonly LiveTurnSeedEntry[],
    plan?: () => PlanProgress,
    private readonly designStage?: DesignStageSource
  ) {
    this.plan = new PlanStamps(plan);
  }

  /** Start (and seed) the rail on its first write of a user turn. */
  private ensureStarted(): void {
    if (this.turnId) return;
    this.reset();
    const entries = this.transcriptSeed?.() ?? [];
    if (entries.length === 0) return;
    const rail = seededRail(entries, this.startedAt);
    this.steps = rail.steps;
    this.startedAt = rail.startedAt;
    for (const [toolCallId, stepId] of rail.toolStepIds) this.toolStepIds.set(toolCallId, stepId);
  }

  /** A new model call starts: its streamed tools are the ones its prose sits above. */
  beginModelTurn(): void {
    this.modelTurnToolStepIds.clear();
  }

  reset(): void {
    this.turnId = `turn_${randomUUID().slice(0, 8)}`;
    this.startedAt = Date.now();
    this.steps = [];
    this.lastFilesChanged = undefined;
    this.lastGroups = undefined;
    this.harnessCheck = undefined;
    this.plan.begin();
    this.thinkingStepId = null;
    this.thoughts.clear();
    this.toolStepIds.clear();
    this.argumentStreamSteps.clear();
    this.modelTurnToolStepIds.clear();
  }

  clear(): LiveTurnPresentation | null {
    if (!this.turnId) return null;
    const { turnId, startedAt } = this;
    const snapshot: LiveTurnPresentation = { turnId, steps: [...this.steps], startedAt };
    this.reset();
    this.turnId = "";
    this.startedAt = 0;
    return snapshot;
  }

  getPresentation(): LiveTurnPresentation | null {
    if (!this.turnId) return null;
    // The collapse header ships with the LIVE snapshot too, not only with the
    // finalized one. Otherwise the client has to re-derive it while the turn
    // runs, and a second implementation of this label inevitably drifts from
    // this one — the rail then visibly changes text the moment a turn ends.
    // Stamped on the tracker's own steps so an unchanged step keeps its identity between snapshots.
    this.steps = withDiffCounts(this.steps);
    const shown = this.harnessCheck ? [...this.steps, this.harnessCheck] : this.steps;
    const collapse = turnCollapseFields(shown);
    const filesChanged = reuseFilesChangedSummary(
      this.lastFilesChanged,
      buildFilesChangedSummary(this.steps)
    );
    this.lastFilesChanged = filesChanged;
    const groups = reuseTurnGroups(this.lastGroups, collapse.groups);
    this.lastGroups = groups;
    return {
      turnId: this.turnId,
      steps: foldBrowserSteps(shown),
      startedAt: this.startedAt,
      ...this.designStage?.(this.steps),
      ...collapse,
      ...(groups ? { groups } : {}),
      ...(filesChanged ? { filesChanged } : {})
    };
  }

  /** What the harness's own check does now; null when it is over. */
  showHarnessCheck(progress: ToolProgressUpdate | null): LiveTurnPresentation | null {
    this.harnessCheck = progress ? harnessCheckStep(this.harnessCheck, progress) : undefined;
    return this.getPresentation();
  }

  /** True while any tool step is still in flight (blocks late reasoning revival). */
  hasRunningTool(): boolean {
    return this.steps.some(isToolInFlight);
  }

  /** The running thought's own text out of the cumulative reasoning stream (`ThoughtEpisodes.openBody`). */
  openThoughtBody(full: string): string {
    return this.thoughts.openBody(full);
  }

  /** `reasoning` is the wire head of the thought; `full` its whole text so far. */
  upsertThinking(reasoning: string, full?: string): LiveTurnPresentation | null {
    this.ensureStarted();
    // Tool streaming often overlaps trailing reasoning tokens. Completing thinking
    // for the tool boundary must stick — never reopen a green check into a spinner.
    if (this.hasRunningTool()) {
      return this.getPresentation();
    }
    if (full) this.thoughts.record(full);
    const presentation = buildThinkingPresentation({
      reasoningPreview: reasoning,
      phase: "running",
      startedAt: this.startedAt
    });
    // A completed thought is an episode boundary. Later reasoning belongs to a
    // new step so clients can distinguish active streaming from finished history.
    if (this.thinkingStepId) {
      const index = this.steps.findIndex((step) => step.id === this.thinkingStepId);
      if (index >= 0) {
        const current = this.steps[index]!;
        if (current.phase === "completed") {
          this.thinkingStepId = null;
        } else {
          this.steps[index] = reopenedThinkingStep(current, reasoning, presentation);
          return this.getPresentation();
        }
      }
    }
    // The cumulative stream rides on every answer delta: only reasoning beyond the
    // finished thoughts opens a new one, never their own text arriving again.
    if (full && this.thoughts.openBody(full) === "") {
      return this.getPresentation();
    }
    const id = `step_think_${randomUUID().slice(0, 8)}`;
    this.thinkingStepId = id;
    this.steps.push({ ...openedThinkingStep(id, reasoning, presentation), ...this.plan.now() });
    return this.getPresentation();
  }

  completeThinking(reasoning?: string): void {
    const body = this.thoughts.sealWith(reasoning);
    const index = this.thinkingStepId
      ? this.steps.findIndex((step) => step.id === this.thinkingStepId)
      : body
        ? this.steps.findLastIndex((step) => step.kind === "thinking")
        : -1;
    if (index >= 0) this.steps[index] = sealedThinkingStep(this.steps[index]!, body);
    this.thinkingStepId = null;
  }

  upsertTool(input: LiveToolInput): LiveTurnPresentation | null {
    this.ensureStarted();
    this.completeThinking();
    const streamActivity =
      input.streamedArgsChars !== undefined
        ? argumentStreamActivity(input.streamedArgsChars)
        : undefined;
    const presentation = buildToolPresentation({
      toolName: input.toolName,
      phase: "running",
      startedAt: Date.now(),
      ...(input.args ? { args: input.args } : {}),
      ...(input.argsPreview ? { argsPreview: input.argsPreview } : {})
    });
    const browser = runningBrowserFacts(input.toolName, input.args, !streamActivity);
    const facts = { input, presentation, browser, streamActivity };
    const index = this.indexOfCall(input.toolCallId);
    const current = this.steps[index];
    if (current) {
      // A straggling argument chunk after a settle must not reopen the step.
      if (!isToolInFlight(current)) return this.getPresentation();
      this.steps[index] = restreamedToolStep(current, facts);
      if (streamActivity || input.designDraft) this.argumentStreamSteps.add(current.id);
      return this.getPresentation();
    }
    const id = `step_tool_${randomUUID().slice(0, 8)}`;
    this.toolStepIds.set(input.toolCallId, id);
    this.modelTurnToolStepIds.add(id);
    this.steps.push(openedToolStep(id, facts, this.plan.now()));
    if (streamActivity || input.designDraft) this.argumentStreamSteps.add(id);
    return this.getPresentation();
  }

  /** Open the step of a call that settles without ever having announced itself. */
  ensureTool(input: LiveToolInput): void {
    this.ensureStarted();
    if (!this.toolStepIds.has(input.toolCallId)) this.upsertTool(input);
  }

  /** Rebuild the rail from the transcript now; null when the turn has nothing on it. */
  reseed(): LiveTurnPresentation | null {
    this.ensureStarted();
    if (this.steps.length > 0) return this.getPresentation();
    this.clear();
    return null;
  }

  private indexOfCall(toolCallId: string): number {
    const stepId = this.toolStepIds.get(toolCallId);
    return stepId ? this.steps.findIndex((step) => step.id === stepId) : -1;
  }

  /** The model call is complete: its first call is up, the rest wait. */
  queueTools(firstCallId: string | undefined): void {
    queueBehind(this.steps, firstCallId && this.toolStepIds.get(firstCallId));
  }

  /** A waiting call has its turn; calls that run beside it keep running. */
  startTool(toolCallId: string): boolean {
    const index = this.indexOfCall(toolCallId);
    if (this.steps[index]?.phase !== "pending") return false;
    this.steps[index] = { ...this.steps[index], phase: "running" };
    return true;
  }

  /** The running tool's file, resolved from complete arguments. Returns true when the step changed. */
  setResolvedPath(toolCallId: string, target: StepTarget | undefined): boolean {
    const index = this.indexOfCall(toolCallId);
    const current = this.steps[index];
    if (current?.phase !== "running" || resolvesTo(current, target)) return false;
    this.steps[index] = withResolvedTarget(current, target);
    return true;
  }

  /** A settled tool step takes display fields learned after it (its sub-agent run, its browser facts); false when none changes or no such step exists. */
  setStepFields(
    toolCallId: string,
    fields: Pick<TurnStepSnapshot, "subAgentId" | "browser">
  ): boolean {
    const index = this.indexOfCall(toolCallId);
    const changed = withChangedFields(this.steps[index], fields);
    if (changed) this.steps[index] = changed;
    return changed !== undefined;
  }

  /** The call's arguments are complete and the tool starts: drop the "Writing · N KB" line. */
  endArgumentStream(toolCallId: string): boolean {
    const index = this.indexOfCall(toolCallId);
    const current = this.steps[index];
    if (!current || !this.argumentStreamSteps.delete(current.id)) return false;
    this.steps[index] = withoutArgumentStream(current);
    return true;
  }

  /**
   * Live progress of a running tool (`display-catalog/tool-progress.ts`): `activity`
   * replaces the live line, `pages` extend the list of pages the row opens to,
   * `output` replaces the step's live output with its last lines.
   * Returns false when the step is unknown, no longer running or unchanged.
   */
  progressTool(toolCallId: string, update: ToolProgressUpdate): boolean {
    const index = this.indexOfCall(toolCallId);
    const current = this.steps[index];
    if (!current || !isToolInFlight(current)) return false;
    const progressed = progressedToolStep(current, update);
    if (!progressed) return false;
    this.steps[index] = progressed.step;
    if (progressed.activity) this.argumentStreamSteps.delete(current.id);
    return true;
  }

  completeTool(
    toolCallId: string,
    /** How the call settled; `cancelled` is a stop the result declared itself (a dismissed question), not an error. */
    outcome: "completed" | "failed" | "cancelled" = "completed",
    stats?: { additions?: number; deletions?: number },
    presentation?: SettledToolPresentation
  ): void {
    const index = this.indexOfCall(toolCallId);
    const current = this.steps[index];
    if (!current || current.phase === "cancelled") return;
    this.steps[index] = settledToolStep(current, outcome, stats, presentation);
    if (outcome === "completed" && current.toolName && toolCallWritesTodoList(current.toolName)) {
      this.steps = this.plan.afterUpdate(this.steps, index, this.modelTurnToolStepIds);
    }
  }

  cancelInFlightTools(summary: string): string[] {
    return settleInFlightSteps(this.steps, "cancelled", (rebuilt) =>
      cancelledStepFields(rebuilt, summary.trim())
    );
  }

  /**
   * Mark every in-flight tool as failed (stream abort / recovery discard).
   * Returns the failed toolCallIds so callers can mirror the phase onto store
   * tool messages and skip a duplicate system banner. `copy` is the catalog
   * phrase behind `summary`, shown in each client's language.
   */
  failInFlightTools(summary: string, copy?: DisplayPhrase): string[] {
    return settleInFlightSteps(this.steps, "failed", (rebuilt) =>
      failedStepFields(rebuilt, summary.trim(), copy)
    );
  }

  /**
   * Mid-loop narration ("I'll try the knowledge base…") onto the rail.
   *
   * The model writes prose before its tool calls, but streamed call previews
   * land on the rail before `turn_ended` commits the prose — so the answer goes
   * above the tools THIS model call streamed. Never above anything older: a
   * step of an earlier batch that is still marked running is not this prose's
   * successor.
   */
  appendAnswerStatus(text: string, messageId: string): LiveTurnPresentation | null {
    const trimmed = text.trim();
    if (!trimmed) return this.getPresentation();
    // A rail started by this call is seeded from a transcript that already
    // holds this prose (committed just before) — it is on the rail already.
    const seeded = !this.turnId;
    this.ensureStarted();
    this.completeThinking();
    if (seeded && this.steps.some((step) => step.messageId === messageId)) {
      return this.getPresentation();
    }
    const step = answerStep(trimmed, messageId);
    const firstStreamedTool = this.steps.findIndex((current) =>
      this.modelTurnToolStepIds.has(current.id)
    );
    this.steps.splice(firstStreamedTool >= 0 ? firstStreamedTool : this.steps.length, 0, step);
    return this.getPresentation();
  }
}
