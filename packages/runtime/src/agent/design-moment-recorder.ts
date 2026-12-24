/**
 * Records design moments (`design/design-moments.ts`) on the conversation's
 * trace: while a submit runs, on the orchestrator's own `ReplayTraceRecorder`
 * with the submit's id; otherwise on the conversation's orchestrator recorder,
 * or — before any submit has built one — on one made by the same
 * `traceRecorderFactory`, kept for the conversation. Never a second telemetry
 * path, and a trace failure never reaches the caller.
 */

import { designMomentEvent, type DesignMomentInput } from "../design/design-moments.js";
import type { ReplayTraceRecorder } from "../replay/trace-recorder.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import type { AgentControllerDeps } from "./controller/agent-controller-deps.js";
import type { ControllerSessionState } from "./controller/agent-controller-session-state.js";
import type { AgentStore } from "./store/agent-store.js";

export class DesignMomentRecorder {
  /** Made on the first moment of a conversation no submit has run in yet. */
  private own: { sessionId: string; recorder: ReplayTraceRecorder } | null = null;

  constructor(
    private readonly deps: Pick<AgentControllerDeps, "traceRecorderFactory" | "getServingClass">,
    private readonly store: () => Pick<AgentStore, "getState">,
    private readonly session: Pick<ControllerSessionState, "activeOrchestrator">
  ) {}

  record(input: DesignMomentInput): void {
    try {
      const orchestrator = this.session.activeOrchestrator();
      const recorder = orchestrator?.traceRecorder ?? this.ownRecorder();
      if (!recorder) return;
      const submitId =
        this.store().getState().generating && orchestrator?.submitInput.traceSubmitId
          ? orchestrator.submitInput.traceSubmitId
          : undefined;
      const servingClass = this.deps.getServingClass?.();
      recorder.record(
        designMomentEvent(input, {
          ...(servingClass ? { servingClass } : {}),
          ...(submitId ? { submitId } : {})
        })
      );
    } catch (error) {
      noteSuppressedError("design-moment-recorder.record", error, "best-effort");
    }
  }

  private ownRecorder(): ReplayTraceRecorder | undefined {
    const sessionId = this.store().getState().sessionId;
    if (this.own?.sessionId !== sessionId) {
      const recorder = this.deps.traceRecorderFactory?.(sessionId);
      this.own = recorder ? { sessionId, recorder } : null;
    }
    return this.own?.recorder;
  }
}
