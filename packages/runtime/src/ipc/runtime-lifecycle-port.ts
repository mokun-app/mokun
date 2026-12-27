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

/** The host's lifetime owner, as the IPC server reaches it. */
export interface RuntimeLifecyclePort {
  identity(): RuntimeIdentity;
  /** `releaseRuntime`: true when the runtime stays up without its starter. */
  release(): boolean;
  /**
   * A request is being answered: the runtime does not end before the returned function ran,
   * and its idle grace starts again.
   */
  requestStarted(): () => void;
}
