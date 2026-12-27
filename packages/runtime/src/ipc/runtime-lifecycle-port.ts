import type { RuntimeLifetime } from "../platform/lockfile.js";

/** What a runtime that several clients can share says about itself. */
export interface RuntimeIdentity {
  instanceId: string;
  lifetime: RuntimeLifetime;
  sandboxFloor: string | null;
  features: string[];
}

/** The host's lifetime owner, as the IPC server reaches it. */
export interface RuntimeLifecyclePort {
  identity(): RuntimeIdentity;
  /** `releaseRuntime`: true when the runtime stays up without its starter. */
  release(): boolean;
}
