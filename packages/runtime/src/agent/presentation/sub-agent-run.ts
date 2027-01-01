/**
 * Sub-agent run record (`StoreMessage.subAgentRun`) — the one projection of a
 * sub-agent run for every client. Steps get their title / subtitle / icon from
 * `buildToolPresentation`, the same owner as the main agent's steps, so there
 * is no sub-agent label table and no progress string for clients to parse.
 */

import { parseNormalizedToolArguments } from "../dialect/tool-arg-normalize.js";
import { subAgentIconKey } from "./name-generator.js";
import type { SubAgentProgress } from "../../contracts/sub-agent-progress.js";
import { buildToolPresentation } from "./build-tool-presentation.js";
import { ACTIVITY_MAX_CHARS } from "./live-step-fields.js";
import type {
  StepDesignDraft,
  SubAgentRunPresentation,
  SubAgentRunStatus,
  SubAgentRunStep
} from "../../contracts/presentation-types.js";

/** Steps kept per run; older ones only count (`omittedSteps`). */
export const MAX_SUB_AGENT_RUN_STEPS = 200; // @provenance cap

export function createSubAgentRun(input: {
  agentId: string;
  name: string;
  agentType?: "explore" | "general";
  definition?: string;
  title: string;
  brief: string;
  resumed?: boolean;
  spawnToolCallId?: string;
  now: number;
}): SubAgentRunPresentation {
  return {
    agentId: input.agentId,
    name: input.name,
    icon: subAgentIconKey(input.name),
    ...(input.spawnToolCallId ? { spawnToolCallId: input.spawnToolCallId } : {}),
    ...(input.agentType ? { agentType: input.agentType } : {}),
    ...(input.definition ? { definition: input.definition } : {}),
    title: input.title,
    brief: input.brief,
    status: "running",
    ...(input.resumed ? { resumed: true } : {}),
    startedAt: input.now,
    steps: []
  };
}

function stepFor(
  progress: { toolCallId: string; toolName: string; argumentsJson: string; previewed?: true },
  phase: SubAgentRunStep["phase"],
  startedAt: number,
  completedAt?: number
): SubAgentRunStep {
  const presentation = buildToolPresentation({
    toolName: progress.toolName,
    args: parseNormalizedToolArguments(progress.argumentsJson),
    phase,
    ...(progress.previewed ? { previewed: true as const } : {})
  });
  const { title, subtitle } = presentation.phrases ?? {};
  const phrases = { ...(title ? { title } : {}), ...(subtitle ? { subtitle } : {}) };
  return {
    id: progress.toolCallId,
    toolName: progress.toolName,
    title: presentation.title,
    ...(presentation.subtitle ? { subtitle: presentation.subtitle } : {}),
    ...(Object.keys(phrases).length > 0 ? { phrases } : {}),
    icon: presentation.icon,
    phase,
    startedAt,
    ...(completedAt !== undefined ? { completedAt } : {})
  };
}

function activityText(text: string): string | undefined {
  const flat = text.replace(/\s+/g, " ").trim();
  if (!flat) return undefined;
  return flat.length > ACTIVITY_MAX_CHARS ? `${flat.slice(0, ACTIVITY_MAX_CHARS - 1)}…` : flat;
}

function withSteps(
  run: SubAgentRunPresentation,
  steps: SubAgentRunStep[]
): SubAgentRunPresentation {
  const overflow = steps.length - MAX_SUB_AGENT_RUN_STEPS;
  if (overflow <= 0) return { ...run, steps };
  return {
    ...run,
    steps: steps.slice(overflow),
    omittedSteps: (run.omittedSteps ?? 0) + overflow
  };
}

function addUsage(
  total: SubAgentRunPresentation["usage"],
  usage: NonNullable<Extract<SubAgentProgress, { kind: "turn" }>["usage"]>
): SubAgentRunPresentation["usage"] {
  const sum = (a: number | undefined, b: number | undefined): number | undefined =>
    a === undefined && b === undefined ? undefined : (a ?? 0) + (b ?? 0);
  const promptTokens = sum(total?.promptTokens, usage.promptTokens);
  const completionTokens = sum(total?.completionTokens, usage.completionTokens);
  const costUsd = sum(total?.costUsd, usage.costUsd);
  if (promptTokens === undefined && completionTokens === undefined && costUsd === undefined) {
    return total;
  }
  return {
    ...(promptTokens !== undefined ? { promptTokens } : {}),
    ...(completionTokens !== undefined ? { completionTokens } : {}),
    ...(costUsd !== undefined ? { costUsd } : {})
  };
}

/** Activity that is not a step title: its phrase (if any) no longer applies. */
function withProseActivity(
  run: SubAgentRunPresentation,
  activity: string
): SubAgentRunPresentation {
  const { activityPhrase: _prior, ...rest } = run;
  return { ...rest, activity };
}

/** The agent's current activity is this step, by its title. */
function withStepActivity(
  run: SubAgentRunPresentation,
  step: SubAgentRunStep
): SubAgentRunPresentation {
  const phrase = step.phrases?.title;
  return { ...withProseActivity(run, step.title), ...(phrase ? { activityPhrase: phrase } : {}) };
}

/** Put `step` into the run (replacing the step of its id) and make it the agent's current activity. */
function openStep(run: SubAgentRunPresentation, step: SubAgentRunStep): SubAgentRunPresentation {
  const earlier = run.steps.find((s) => s.id === step.id);
  const opened = earlier ? { ...step, startedAt: earlier.startedAt } : step;
  const steps = earlier
    ? run.steps.map((s) => (s.id === step.id ? opened : s))
    : [...run.steps, opened];
  return withSteps(withStepActivity(run, step), steps);
}

/** A write call that streams its page: the step stands for the call until it executes. */
function streamingStep(
  run: SubAgentRunPresentation,
  progress: Extract<SubAgentProgress, { kind: "tool_streaming" }>,
  designDraft: StepDesignDraft | undefined,
  now: number
): SubAgentRunPresentation {
  if (!designDraft) return run;
  const existing = run.steps.find((s) => s.id === progress.toolCallId);
  if (!existing) return openStep(run, { ...stepFor(progress, "running", now), designDraft });
  if (existing.phase !== "running" || existing.designDraft === designDraft) return run;
  return {
    ...run,
    steps: run.steps.map((s) => (s === existing ? { ...existing, designDraft } : s))
  };
}

/**
 * Fold one progress event into the run. Finished runs never change.
 * `designDraft` is what the session's draft holder published for a
 * `tool_streaming` call (`agent/design-page-draft.ts`); without one the call
 * has no step until it executes. A step carries a draft only while its call
 * streams, so the turn's end drops the steps that still do (the executing
 * steps follow).
 */
export function applySubAgentProgress(
  run: SubAgentRunPresentation,
  progress: SubAgentProgress,
  now: number,
  designDraft?: StepDesignDraft
): SubAgentRunPresentation {
  if (run.status !== "running") return run;
  switch (progress.kind) {
    case "tool_streaming":
      return streamingStep(run, progress, designDraft, now);
    case "tool_started":
      return openStep(run, stepFor(progress, "running", now));
    case "tool_finished": {
      const existing = run.steps.find((s) => s.id === progress.toolCallId);
      if (!existing) return run;
      const done = stepFor(
        progress,
        progress.failed ? "failed" : "completed",
        existing.startedAt,
        now
      );
      const steps = run.steps.map((s) => (s.id === done.id ? done : s));
      // "Listing" is over with its step; anything newer the agent said stays.
      return run.activity === existing.title
        ? { ...withStepActivity(run, done), steps }
        : { ...run, steps };
    }
    // Only the agent's own chat shows these (`event-bridge/sub-agent-chat.ts`).
    case "turn_started":
    case "parent_message":
    case "text_streaming":
      return run;
    case "tool_activity": {
      const step = run.steps.find((s) => s.id === progress.toolCallId);
      if (step?.phase !== "running") return run;
      const activity = activityText(progress.activity);
      if (!activity) return run;
      const prose = withProseActivity(run, activity);
      return progress.activityPhrase
        ? { ...prose, activityPhrase: progress.activityPhrase }
        : prose;
    }
    case "turn": {
      const usage = progress.usage ? addUsage(run.usage, progress.usage) : run.usage;
      const said = activityText(progress.content);
      return {
        ...(said ? withProseActivity(run, said) : run),
        steps: run.steps.some((s) => s.designDraft)
          ? run.steps.filter((s) => !s.designDraft)
          : run.steps,
        turns: progress.turn,
        ...(usage ? { usage } : {})
      };
    }
  }
}

/** Close the run: final status, end time, no live activity, no running step (a streaming call that never ran leaves none). */
export function finishSubAgentRun(
  run: SubAgentRunPresentation,
  status: Exclude<SubAgentRunStatus, "running">,
  now: number,
  report?: string
): SubAgentRunPresentation {
  const openPhase: SubAgentRunStep["phase"] = status === "completed" ? "completed" : "failed";
  const { activity: _activity, activityPhrase: _activityPhrase, ...rest } = run;
  return {
    ...rest,
    status,
    endedAt: now,
    ...(report ? { report } : {}),
    steps: run.steps
      .filter((step) => !step.designDraft)
      .map((step) =>
        step.phase === "running" ? { ...step, phase: openPhase, completedAt: now } : step
      )
  };
}
