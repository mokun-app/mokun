/**
 * The design moments the trace times (U1–U5 of the Design-Everywhere plan): the
 * wait between a user's action and its visible result. One vocabulary for the
 * runtime's own moments and the ones only a client can see (a paint), one
 * event (`design_moment` on the session's `ReplayTraceRecorder`), one report
 * (`replay/design-moment-report.ts`). Every row is split by serving class by
 * the recorder (`agent/controller/design-moment-recorder.ts`), never by model name.
 */

import type { ReplayDesignMomentEventV1 } from "./design-moment-event.js";
import { isRecord } from "../utils/unknown-record.js";

/** Moments the runtime measures itself, from the request it receives to the result it has written. */
export const RUNTIME_DESIGN_MOMENTS = [
  "first_draft",
  "quick_edit",
  "edit_saved",
  "history_step"
] as const;

/** Moments only the client sees (its preview painted), reported with `reportDesignTiming`. */
export const CLIENT_DESIGN_MOMENTS = [
  "draft_painted",
  "refine_painted",
  "edit_painted",
  "history_painted"
] as const;

export const DESIGN_MOMENTS = [...RUNTIME_DESIGN_MOMENTS, ...CLIENT_DESIGN_MOMENTS] as const;

export type DesignMoment =
  (typeof RUNTIME_DESIGN_MOMENTS)[number] | (typeof CLIENT_DESIGN_MOMENTS)[number];

/** `ok` is the moment the user wanted; `fallback` a lane that handed over to a turn; `failed` a refusal or an error. */
export type DesignMomentOutcome = "ok" | "fallback" | "failed";

/** What a call site says about a moment; the recorder adds the serving class and the submit. */
export interface DesignMomentInput {
  moment: DesignMoment;
  /** Which kind of the moment (`undo` / `redo`, `replace` / `edit`, …). */
  variant?: string;
  outcome: DesignMomentOutcome;
  durationMs: number;
}

export type DesignMomentSink = (input: DesignMomentInput) => void;

export type DesignMomentEventInput = Omit<ReplayDesignMomentEventV1, "sequence" | "recordedAt">;

/** The trace event of a moment; `servingClass` and `submitId` are the recorder's facts. */
export function designMomentEvent(
  input: DesignMomentInput,
  context: Pick<ReplayDesignMomentEventV1, "servingClass" | "submitId">
): DesignMomentEventInput {
  return {
    type: "design_moment",
    moment: input.moment,
    ...(input.variant ? { variant: input.variant } : {}),
    outcome: input.outcome,
    durationMs: Math.max(0, Math.round(input.durationMs)),
    ...(context.servingClass ? { servingClass: context.servingClass } : {}),
    ...(context.submitId ? { submitId: context.submitId } : {})
  };
}

/** Run `run`, then record how long it took with the outcome and variant `describe` reads off its result. */
export async function timedDesignMoment<T>(
  sink: DesignMomentSink,
  moment: DesignMoment,
  run: () => Promise<T>,
  describe: (result: T) => { outcome: DesignMomentOutcome; variant?: string }
): Promise<T> {
  const startedAt = performance.now();
  try {
    const result = await run();
    sink({ moment, ...describe(result), durationMs: performance.now() - startedAt });
    return result;
  } catch (error) {
    sink({ moment, outcome: "failed", durationMs: performance.now() - startedAt });
    throw error;
  }
}

/** A design method's `{ handled, result: { success } }` answer as a moment outcome. */
export function designResultOutcome(answer: { handled: boolean; result?: unknown }): {
  outcome: DesignMomentOutcome;
} {
  const ok = isRecord(answer.result) && answer.result.success === true;
  return { outcome: ok ? "ok" : "failed" };
}

/**
 * Longest wait a client may report; a longer one is a suspended window, not a
 * paint.
 * @provenance cap
 */
export const CLIENT_MOMENT_MAX_MS = 600_000;

const VARIANT_TOKEN = /^[a-z][a-z0-9_]{0,23}$/;

/** `text` as a variant when it is a bounded token (a reason code), else `other`. */
export function momentVariant(text: string): string {
  return VARIANT_TOKEN.test(text) ? text : "other";
}

/** A `reportDesignTiming` payload as a moment; null when it is not one a client can report. */
export function parseClientDesignMoment(params: unknown): DesignMomentInput | null {
  const args = isRecord(params) ? params : {};
  const moment = CLIENT_DESIGN_MOMENTS.find((candidate) => candidate === args.moment);
  const duration = args.durationMs;
  if (!moment || typeof duration !== "number" || !Number.isFinite(duration)) return null;
  if (duration < 0 || duration > CLIENT_MOMENT_MAX_MS) return null;
  return {
    moment,
    outcome: args.outcome === "failed" ? "failed" : "ok",
    durationMs: duration,
    ...(typeof args.variant === "string" ? { variant: momentVariant(args.variant) } : {})
  };
}
