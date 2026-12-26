import { randomUUID } from "node:crypto";
import { buildThinkingPresentation } from "./build-thinking-presentation.js";
import { buildToolPresentation } from "./build-tool-presentation.js";
import { outlineStamp } from "./conversation-outline.js";
import type { DisplayPhrase } from "../../contracts/presentation-types.js";
import type { StepTarget } from "./resolve-step-target.js";
import { buildFilesChangedSummary, withDiffCounts } from "./build-files-changed-summary.js";
import { foldBrowserSteps, runningBrowserFacts } from "./browser-step-card.js";
import { turnCollapseFields } from "./build-turn-collapse-summary.js";
import type { LiveTurnSeedEntry } from "./live-turn-seed.js";
import { reuseFilesChangedSummary, reuseTurnGroups } from "./presentation-identity.js";
import type {
  LiveTurnPresentation,
  StepPhrases,
  StepDesignDraft,
  TurnFilesChangedSummary,
  TurnStepSnapshot
} from "../../contracts/presentation-types.js";
import type { TurnGroup, TurnStepTodo } from "../../contracts/turn-group-types.js";
import type { ToolProgressUpdate } from "../../display-catalog/tool-progress.js";
import { answerStep, seededToolStep } from "./live-step-builders.js";
import { ThoughtEpisodes } from "./thought-episodes.js";
import {
  phrasesOf,
  withActivityPhrase,
  liveOutputTail,
  withoutArgumentStream,
  withoutLiveFields,
  ACTIVITY_MAX_CHARS,
  restampFrom
} from "./live-step-fields.js";
import { toolCallWritesTodoList } from "../../tools/tool-effects.js";

/** Expand log cap for progress lines; the oldest drop first. */
const MAX_TOOL_PROGRESS_ACTIONS = 40; // @provenance cap
/** Below this the arguments stream in well under a second — no progress line. */
const ARGUMENT_STREAM_ACTIVITY_MIN_CHARS = 2_048; // @provenance design

/**
 * Live line while the model is still writing a call's arguments. A 25 kB
 * create_document took ~200 s on a local model with nothing but "Building…"
 * on screen — the size says the model is working.
 */
export function argumentStreamActivity(chars: number): string | undefined {
  if (chars < ARGUMENT_STREAM_ACTIVITY_MIN_CHARS) return undefined;
  return `Writing · ${Math.round(chars / 1024)} KB`;
}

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

  /**
   * @param transcriptSeed the open user turn as transcript items. A tracker
   * that starts while the turn already has items (the rail was handed off to
   * an answer the run then continued past, a discard, a recreated bridge)
   * rebuilds from them, so the rail never restarts empty and prose keeps its
   * place between the tools.
   * @param activeTodo the plan item in progress right now; every step that
   * starts is stamped with it (`TurnStepSnapshot.todo`).
   */
  constructor(
    private readonly transcriptSeed?: () => readonly LiveTurnSeedEntry[],
    private readonly activeTodo?: () => TurnStepTodo | undefined
  ) {}

  private todoStamp(): { todo: TurnStepTodo } | Record<string, never> {
    const todo = this.activeTodo?.();
    return todo ? { todo } : {};
  }

  /** Start (and seed) the rail on its first write of a user turn. */
  private ensureStarted(): void {
    if (this.turnId) return;
    this.reset();
    const entries = this.transcriptSeed?.() ?? [];
    if (entries.length > 0) this.seedFromTranscript(entries);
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
    this.thinkingStepId = null;
    this.thoughts.clear();
    this.toolStepIds.clear();
    this.argumentStreamSteps.clear();
    this.modelTurnToolStepIds.clear();
  }

  clear(): LiveTurnPresentation | null {
    if (!this.turnId) return null;
    const snapshot: LiveTurnPresentation = {
      turnId: this.turnId,
      steps: [...this.steps],
      startedAt: this.startedAt
    };
    this.turnId = "";
    this.startedAt = 0;
    this.steps = [];
    this.thinkingStepId = null;
    this.thoughts.clear();
    this.toolStepIds.clear();
    this.argumentStreamSteps.clear();
    this.modelTurnToolStepIds.clear();
    this.lastFilesChanged = undefined;
    this.lastGroups = undefined;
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
    const collapse = turnCollapseFields(this.steps);
    const filesChanged = reuseFilesChangedSummary(
      this.lastFilesChanged,
      buildFilesChangedSummary(this.steps)
    );
    this.lastFilesChanged = filesChanged;
    const groups = reuseTurnGroups(this.lastGroups, collapse.groups);
    this.lastGroups = groups;
    return {
      turnId: this.turnId,
      steps: foldBrowserSteps(this.steps),
      startedAt: this.startedAt,
      ...collapse,
      ...(groups ? { groups } : {}),
      ...(filesChanged ? { filesChanged } : {})
    };
  }

  /** True while any tool step is still in flight (blocks late reasoning revival). */
  hasRunningTool(): boolean {
    return this.steps.some(
      (step) => step.kind === "tool" && (step.phase === "running" || step.phase === "pending")
    );
  }

  /** `reasoning` is the wire head of the thought; `full` its whole text so far. */
  /** The running thought's own text out of the cumulative reasoning stream (`ThoughtEpisodes.openBody`). */
  openThoughtBody(full: string): string {
    return this.thoughts.openBody(full);
  }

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
          const {
            completedAt: _completedAt,
            thinkingDurationMs: _thinkingDurationMs,
            ...base
          } = current;
          this.steps[index] = {
            ...base,
            reasoning,
            title: presentation.title,
            summary: presentation.summary,
            ...phrasesOf(presentation),
            phase: "running"
          };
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
    this.steps.push({
      id,
      kind: "thinking",
      phase: "running",
      title: presentation.title,
      summary: presentation.summary,
      ...phrasesOf(presentation),
      icon: presentation.icon,
      reasoning,
      startedAt: Date.now(),
      ...this.todoStamp()
    });
    return this.getPresentation();
  }

  completeThinking(reasoning?: string): void {
    const body = this.thoughts.sealWith(reasoning);
    const index = this.thinkingStepId
      ? this.steps.findIndex((step) => step.id === this.thinkingStepId)
      : body
        ? this.steps.findLastIndex((step) => step.kind === "thinking")
        : -1;
    if (index >= 0) {
      const current = this.steps[index]!;
      const completedAt = current.completedAt ?? Date.now();
      const thinkingDurationMs =
        current.thinkingDurationMs ??
        (current.startedAt !== undefined
          ? Math.max(0, completedAt - current.startedAt)
          : undefined);
      this.steps[index] = {
        ...current,
        phase: "completed",
        completedAt,
        ...(body ? { reasoning: body } : {}),
        ...(thinkingDurationMs !== undefined ? { thinkingDurationMs } : {})
      };
    }
    this.thinkingStepId = null;
  }

  upsertTool(input: {
    toolCallId: string;
    toolName: string;
    args?: Record<string, unknown>;
    argsPreview?: string;
    /** Length of the arguments streamed so far (while the model still writes them). */
    streamedArgsChars?: number;
    /** The page this write is drafting (`agent/design-page-draft.ts`). */
    designDraft?: StepDesignDraft;
  }): LiveTurnPresentation | null {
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
    const existingId = this.toolStepIds.get(input.toolCallId);
    if (existingId) {
      const index = this.steps.findIndex((step) => step.id === existingId);
      if (index >= 0) {
        const current = this.steps[index]!;
        // A straggling argument chunk after a settle must not reopen the step.
        if (current.phase !== "running" && current.phase !== "pending") {
          return this.getPresentation();
        }
        const {
          subtitle: _priorSubtitle,
          targetPath: _priorPath,
          resolvedPath: _priorResolved,
          resolvedAccess: _priorAccess,
          command: _priorCommand,
          program: _priorProgram,
          argsPreview: _priorArgs,
          outline: _priorOutline,
          ...base
        } = current;
        this.steps[index] = {
          ...base,
          title: presentation.title,
          summary: presentation.summary,
          ...phrasesOf(presentation),
          phase: "running",
          ...outlineStamp(presentation),
          ...browser,
          ...(presentation.subtitle ? { subtitle: presentation.subtitle } : {}),
          ...(presentation.targetPath ? { targetPath: presentation.targetPath } : {}),
          ...(presentation.command ? { command: presentation.command } : {}),
          ...(presentation.program ? { program: presentation.program } : {}),
          ...(input.argsPreview ? { argsPreview: input.argsPreview } : {}),
          ...(streamActivity ? { activity: streamActivity } : {}),
          ...(input.designDraft ? { designDraft: input.designDraft } : {})
        };
        if (streamActivity || input.designDraft) this.argumentStreamSteps.add(existingId);
        return this.getPresentation();
      }
    }
    const id = `step_tool_${randomUUID().slice(0, 8)}`;
    this.toolStepIds.set(input.toolCallId, id);
    this.modelTurnToolStepIds.add(id);
    this.steps.push({
      id,
      kind: "tool",
      phase: "running",
      title: presentation.title,
      summary: presentation.summary,
      ...phrasesOf(presentation),
      icon: presentation.icon,
      toolCallId: input.toolCallId,
      toolName: input.toolName,
      startedAt: Date.now(),
      ...outlineStamp(presentation),
      ...browser,
      ...this.todoStamp(),
      ...(presentation.mcpServer ? { mcpServer: presentation.mcpServer } : {}),
      ...(presentation.subtitle ? { subtitle: presentation.subtitle } : {}),
      ...(presentation.targetPath ? { targetPath: presentation.targetPath } : {}),
      ...(presentation.command ? { command: presentation.command } : {}),
      ...(presentation.program ? { program: presentation.program } : {}),
      ...(input.argsPreview ? { argsPreview: input.argsPreview } : {}),
      ...(streamActivity ? { activity: streamActivity } : {}),
      ...(input.designDraft ? { designDraft: input.designDraft } : {})
    });
    if (streamActivity || input.designDraft) this.argumentStreamSteps.add(id);
    return this.getPresentation();
  }

  /** The running tool's file, resolved from complete arguments. Returns true when the step changed. */
  setResolvedPath(toolCallId: string, target: StepTarget | undefined): boolean {
    const stepId = this.toolStepIds.get(toolCallId);
    const index = stepId ? this.steps.findIndex((step) => step.id === stepId) : -1;
    const current = index >= 0 ? this.steps[index] : undefined;
    if (
      !current ||
      current.phase !== "running" ||
      (current.resolvedPath === target?.path && current.resolvedAccess === target?.access)
    ) {
      return false;
    }
    const { resolvedPath: _prior, resolvedAccess: _priorAccess, ...rest } = current;
    this.steps[index] = target
      ? { ...rest, resolvedPath: target.path, resolvedAccess: target.access }
      : rest;
    return true;
  }

  /** A settled tool step takes display fields learned after it (its sub-agent run, its browser facts); false when none changes or no such step exists. */
  setStepFields(
    toolCallId: string,
    fields: Pick<TurnStepSnapshot, "subAgentId" | "browser">
  ): boolean {
    const index = this.steps.findIndex((step) => step.id === this.toolStepIds.get(toolCallId));
    const current = this.steps[index];
    const changed = Object.entries(fields).some(
      ([key, value]) => current?.[key as keyof typeof fields] !== value
    );
    if (!current || !changed) return false;
    this.steps[index] = { ...current, ...fields };
    return true;
  }

  /** The call's arguments are complete and the tool starts: drop the "Writing · N KB" line. */
  endArgumentStream(toolCallId: string): boolean {
    const stepId = this.toolStepIds.get(toolCallId);
    if (!stepId || !this.argumentStreamSteps.delete(stepId)) return false;
    const index = this.steps.findIndex((step) => step.id === stepId);
    if (index < 0) return false;
    this.steps[index] = withoutArgumentStream(this.steps[index]!);
    return true;
  }

  /**
   * Rebuild the open user turn in transcript order. A persisted segment is
   * cumulative from the turn start, so it replaces what came before it;
   * tools and prose after it append (each once).
   */
  private seedFromTranscript(entries: readonly LiveTurnSeedEntry[]): void {
    for (const entry of entries) {
      if (entry.kind === "segment") {
        this.steps = entry.steps.map((step) => ({ ...step }));
        this.toolStepIds.clear();
        for (const step of this.steps) {
          if (step.toolCallId) this.toolStepIds.set(step.toolCallId, step.id);
        }
        const first = this.steps[0]?.startedAt;
        if (first !== undefined) this.startedAt = Math.min(this.startedAt, first);
        continue;
      }
      if (entry.kind === "answer") {
        const text = entry.text.trim();
        // A message a persisted rail already paints (a run stopped after mid-turn narration).
        if (!text || this.steps.some((step) => step.messageId === entry.messageId)) continue;
        this.steps.push(answerStep(text, entry.messageId));
        continue;
      }
      if (this.toolStepIds.has(entry.toolCallId)) continue;
      if (entry.startedAt !== undefined) this.startedAt = Math.min(this.startedAt, entry.startedAt);
      const step = seededToolStep(entry, this.startedAt);
      this.toolStepIds.set(entry.toolCallId, step.id);
      this.steps.push(step);
    }
  }

  /**
   * Live progress of a running tool (`display-catalog/tool-progress.ts`): `activity`
   * replaces the live line, `actions` extend the expand log (newest kept past
   * the cap), `output` replaces the step's live output with its last lines.
   * Returns false when the step is unknown, no longer running or unchanged.
   */
  progressTool(toolCallId: string, update: ToolProgressUpdate): boolean {
    const stepId = this.toolStepIds.get(toolCallId);
    if (!stepId) return false;
    const index = this.steps.findIndex((step) => step.id === stepId);
    if (index < 0) return false;
    const current = this.steps[index]!;
    if (current.phase !== "running" && current.phase !== "pending") return false;
    const activity = update.activity?.trim().slice(0, ACTIVITY_MAX_CHARS);
    const added = (update.actions ?? []).map((line) => line.trim()).filter(Boolean);
    const liveOutput = update.output === undefined ? undefined : liveOutputTail(update.output);
    const printed = liveOutput !== undefined && liveOutput !== (current.liveOutput ?? "");
    if (!activity && added.length === 0 && !printed) return false;
    const actions =
      added.length > 0
        ? [...(current.actions ?? []), ...added].slice(-MAX_TOOL_PROGRESS_ACTIONS)
        : current.actions;
    this.steps[index] = {
      ...(activity ? withActivityPhrase(current, update.activityPhrase) : current),
      ...(activity ? { activity } : {}),
      ...(actions?.length ? { actions } : {}),
      ...(printed ? { liveOutput } : {})
    };
    if (activity) this.argumentStreamSteps.delete(stepId);
    return true;
  }

  completeTool(
    toolCallId: string,
    /** How the call settled; `cancelled` is a stop the result declared itself (a dismissed question), not an error. */
    outcome: "completed" | "failed" | "cancelled" = "completed",
    stats?: { additions?: number; deletions?: number },
    presentation?: {
      title?: string;
      summary?: string;
      subtitle?: string;
      /** Catalog keys behind the fields above (`StepPhrases`). */
      phrases?: StepPhrases;
      icon?: TurnStepSnapshot["icon"];
      command?: string;
      program?: string;
      /** The collapsed row's result phrase; its catalog keys ride in `phrases.outcome`. */
      outcome?: string;
      /** UI-only unified diff — light wire strips this; expand restores via fetchTurnDetails. */
      diff?: string;
      /** What each file of a multi-file write changed. */
      fileChanges?: TurnStepSnapshot["fileChanges"];
      /** Dual-channel expand-only actions — never model history. */
      actions?: string[];
      /** MCP App view binding (no result body — that stays on the tool message). */
      mcpApp?: TurnStepSnapshot["mcpApp"];
    }
  ): void {
    const stepId = this.toolStepIds.get(toolCallId);
    if (!stepId) return;
    const index = this.steps.findIndex((step) => step.id === stepId);
    if (index < 0) return;
    const current = this.steps[index]!;
    if (current.phase === "cancelled") return;
    const failed = outcome === "failed";
    const additions =
      stats?.additions !== undefined && stats.additions > 0 ? stats.additions : undefined;
    const deletions =
      stats?.deletions !== undefined && stats.deletions > 0 ? stats.deletions : undefined;
    const {
      subtitle: priorSubtitle,
      command: _priorCommand,
      diff: _priorDiff,
      ...base
    } = withoutLiveFields(current);
    this.steps[index] = {
      ...base,
      phase: outcome,
      completedAt: Date.now(),
      ...(additions !== undefined ? { additions } : {}),
      ...(deletions !== undefined ? { deletions } : {}),
      ...(presentation?.title ? { title: presentation.title } : {}),
      // A finished step's empty summary is deliberate: the running label ("Listing .") must not outlive the run.
      ...(presentation?.summary !== undefined ? { summary: presentation.summary } : {}),
      ...phrasesOf(presentation),
      // A completion built without the call's arguments must not blank the target the running row showed.
      ...(presentation?.subtitle || priorSubtitle
        ? { subtitle: presentation?.subtitle ?? priorSubtitle }
        : {}),
      ...(presentation?.icon ? { icon: presentation.icon } : {}),
      ...(presentation?.command ? { command: presentation.command } : {}),
      ...(presentation?.program ? { program: presentation.program } : {}),
      ...(presentation?.outcome ? { outcome: presentation.outcome } : {}),
      ...(presentation?.diff ? { diff: presentation.diff } : {}),
      ...(presentation?.fileChanges ? { fileChanges: presentation.fileChanges } : {}),
      ...(presentation?.actions?.length ? { actions: presentation.actions } : {}),
      ...(presentation?.mcpApp && !failed ? { mcpApp: presentation.mcpApp } : {})
    };
    if (outcome === "completed" && current.toolName && toolCallWritesTodoList(current.toolName)) {
      this.steps = restampFrom(this.steps, index, this.modelTurnToolStepIds, this.activeTodo?.());
    }
  }

  cancelInFlightTools(summary: string): string[] {
    const trimmed = summary.trim();
    return this.settleInFlightTools("cancelled", (rebuilt) =>
      rebuilt
        ? {
            title: rebuilt.title,
            ...phrasesOf(rebuilt),
            icon: rebuilt.icon,
            summary: trimmed ? trimmed.slice(0, 280) : rebuilt.summary
          }
        : trimmed
          ? { summary: trimmed.slice(0, 280) }
          : {}
    );
  }

  /**
   * Mark every in-flight tool as failed (stream abort / recovery discard).
   * Returns the failed toolCallIds so callers can mirror the phase onto store
   * tool messages and skip a duplicate system banner. `copy` is the catalog
   * phrase behind `summary`, shown in each client's language.
   */
  failInFlightTools(summary: string, copy?: DisplayPhrase): string[] {
    const trimmed = summary.trim();
    return this.settleInFlightTools("failed", (rebuilt) => ({
      ...(rebuilt ? { title: rebuilt.title, ...phrasesOf(rebuilt), icon: rebuilt.icon } : {}),
      ...(copy ? { phrases: { ...rebuilt?.phrases, summary: copy, subtitle: copy } } : {}),
      ...(trimmed
        ? { summary: trimmed.slice(0, 280), subtitle: trimmed.slice(0, 120) }
        : rebuilt?.summary
          ? {
              summary: rebuilt.summary,
              ...(rebuilt.subtitle ? { subtitle: rebuilt.subtitle } : {})
            }
          : {})
    }));
  }

  /** Moves every running / pending tool step to a terminal `phase`; returns their toolCallIds. */
  private settleInFlightTools(
    phase: "cancelled" | "failed",
    terminalFields: (
      rebuilt: ReturnType<typeof buildToolPresentation> | null
    ) => Partial<TurnStepSnapshot>
  ): string[] {
    const settledIds: string[] = [];
    const completedAt = Date.now();
    for (let i = 0; i < this.steps.length; i++) {
      const step = this.steps[i]!;
      if (step.kind !== "tool") continue;
      if (step.phase !== "running" && step.phase !== "pending") continue;
      const rebuilt = step.toolName
        ? buildToolPresentation({
            toolName: step.toolName,
            phase,
            ...(phase === "failed" ? { isError: true } : {}),
            ...(step.argsPreview ? { argsPreview: step.argsPreview } : {})
          })
        : null;
      this.steps[i] = {
        ...withoutLiveFields(step),
        phase,
        completedAt,
        ...terminalFields(rebuilt)
      };
      if (step.toolCallId) settledIds.push(step.toolCallId);
    }
    return settledIds;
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
