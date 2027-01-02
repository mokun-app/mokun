/**
 * The user's stop of one sub-agent. The agent that started it goes on and gets what it has so far,
 * with the user named as the one who stopped it, so that it does not simply start the work again.
 */

const BY_USER = Symbol("sub-agent stopped by the user");

/** The runs in progress, by agent id. */
const running = new Map<string, AbortController>();

/** Opens the run of `agentId` to `stopRunningSubAgent`, until the returned function is called. */
export function allowUserStop(agentId: string, abort: AbortController): () => void {
  running.set(agentId, abort);
  return () => {
    if (running.get(agentId) === abort) running.delete(agentId);
  };
}

/** False when no run of `agentId` goes on. */
export function stopRunningSubAgent(agentId: string): boolean {
  const abort = running.get(agentId);
  abort?.abort(BY_USER);
  return abort !== undefined;
}

/** What the report of a cancelled run ends with. */
export function cancelMarker(signal: AbortSignal | undefined): string {
  return signal?.reason === BY_USER ? "[sub-agent stopped by the user]" : "[sub-agent cancelled]";
}
