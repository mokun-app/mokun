/**
 * One orchestrator's run lifecycle: its status, the run in flight and the run
 * the last Stop cancelled.
 */

import type { ImageAttachment } from "../../image/types.js";
import type { ModelRole } from "../../models/types.js";
import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";
import type { OrchestratorStatus } from "./types.js";
import { assertReadyForRun } from "./orchestrator-run-entry.js";
import { whenStopHooksSettled } from "./phases/finalize-turn-stop-hook.js";

export interface RunLifecycleDeps {
  /** Records what the user submitted, before the loop starts. */
  beginRun(
    message: string,
    attachments: ImageAttachment[] | undefined,
    contextMessages: ProviderMessage[]
  ): void;
  runLoop(role: ModelRole): Promise<string>;
  /** Signal of whatever holds the run's abort slot. */
  abortSignal(): AbortSignal | undefined;
  /** Aborts the provider streams and foreground shell commands of the run. */
  abortRun(): void;
}

export class RunLifecycle {
  private current: OrchestratorStatus = "idle";
  private liveRun?: Promise<string>;
  private cancelledRun: Promise<string> | undefined;
  private cancelledSignal: AbortSignal | undefined;

  constructor(private readonly deps: RunLifecycleDeps) {}

  get status(): OrchestratorStatus {
    return this.current;
  }

  setStatus(status: OrchestratorStatus): void {
    this.current = status;
  }

  async execute(
    message: string,
    attachments: ImageAttachment[] | undefined,
    role: ModelRole,
    contextMessages: ProviderMessage[]
  ): Promise<string> {
    assertReadyForRun(this.current);
    try {
      this.deps.beginRun(message, attachments, contextMessages);
    } catch (error) {
      this.setStatus("idle");
      throw error;
    }
    this.liveRun = this.deps.runLoop(role);
    return await this.liveRun;
  }

  cancel(): void {
    this.cancelledRun = this.liveRun;
    // A Stop with no run in flight keeps the last stopped one.
    this.cancelledSignal = this.deps.abortSignal() ?? this.cancelledSignal;
    this.deps.abortRun();
  }

  /**
   * Resolves once the last cancelled run has unwound (until then `execute`
   * refuses a new one) and no stop hook it left behind is still running.
   */
  async whenCancelledRunSettled(): Promise<void> {
    await Promise.allSettled([this.cancelledRun]);
    await whenStopHooksSettled(this.cancelledSignal);
  }
}
