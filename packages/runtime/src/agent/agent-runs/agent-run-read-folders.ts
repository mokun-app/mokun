// ── Read folders of a run ───────────────────────────────────────────────────
// A folder trigger's folder is the run's input: that run's session may read it
// without asking, and nothing else may. The folders join the session's
// read-only grants (`sessionWorkspaceGrants`), so every file tool resolves them
// through the one grant plane; they end with the scope. A leaf module: the
// session scope and the tool executor import it.
import path from "node:path";

const folders = new WeakMap<object, Map<string, string[]>>();

export function setRunReadFolders(ctx: object, sessionId: string, list: readonly string[]): void {
  let bySession = folders.get(ctx);
  if (!bySession) {
    bySession = new Map<string, string[]>();
    folders.set(ctx, bySession);
  }
  if (list.length === 0) bySession.delete(sessionId);
  else bySession.set(sessionId, [...new Set(list.map((f) => path.resolve(f)))]);
}

export function runReadFolders(ctx: object, sessionId: string): string[] {
  return folders.get(ctx)?.get(sessionId) ?? [];
}

export function clearRunReadFolders(ctx: object, sessionId: string): void {
  folders.get(ctx)?.delete(sessionId);
}
