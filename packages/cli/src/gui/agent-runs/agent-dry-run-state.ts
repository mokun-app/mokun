// ── Dry run state ───────────────────────────────────────────────────────────
// Which run chats are dry runs. A leaf: the controller wiring reads it per tool
// call and the scope disposal clears it, neither may import the run hub.
import type { DryRunSession } from "@mokun/runtime";

const sessions = new WeakMap<object, Map<string, DryRunSession>>();

export function dryRunOf(ctx: object, sessionId: string): DryRunSession | undefined {
  return sessions.get(ctx)?.get(sessionId);
}

export function setDryRun(ctx: object, sessionId: string, session: DryRunSession): void {
  const own = sessions.get(ctx) ?? new Map<string, DryRunSession>();
  own.set(sessionId, session);
  sessions.set(ctx, own);
}

export function endDryRun(ctx: object, sessionId: string): void {
  sessions.get(ctx)?.delete(sessionId);
}
