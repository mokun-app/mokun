import type { RuntimeLifetime } from "../platform/lockfile.js";
import type { ProviderCredential } from "../settings/connected-providers.js";

/** What a runtime that several clients can share says about itself. */
export interface RuntimeIdentity {
  instanceId: string;
  lifetime: RuntimeLifetime;
  sandboxFloor: string | null;
  features: string[];
  /**
   * The credential of the provider new chats run on, as this runtime holds it: `missing` for a
   * runtime no app handed its keys to and whose settings store none.
   */
  modelCredential?: ProviderCredential;
}

/** `waiting`: an open question is all there is to do. */
export type RuntimeWork = "working" | "waiting" | "idle";

/** The host's lifetime owner, as the IPC server reaches it. */
export interface RuntimeLifecyclePort {
  identity(): RuntimeIdentity;
  /** `releaseRuntime`: true when the runtime stays up without its starter. */
  release(): boolean;
  /**
   * A request is being answered: the runtime does not end before the returned function ran,
   * and its idle grace starts again. An `action` is also work until it settled; observing
   * routes are never reported (`IPC_OBSERVING_ROUTES`).
   */
  requestStarted(kind?: "action"): () => void;
  /** What keeps this runtime from being stopped now, its connected clients aside. */
  work(): RuntimeWork;
  /**
   * Whether something a person started or is waited on for is going: a chat running or asking,
   * an agent or script run, a sub-agent, a command still waited on. Never housekeeping.
   */
  tasks(): boolean;
  /** It is shutting down: new requests are refused as `runtime_ending`. */
  ending(): boolean;
}
