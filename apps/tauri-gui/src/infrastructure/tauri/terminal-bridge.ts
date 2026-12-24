/**
 * The terminal's native lane (`terminal_runtimes.rs`): a shell-task method sent to the runtime of
 * a project folder, or to the runtime an earlier answer named. The webview never sees a port or
 * token.
 */

import { invoke } from "@tauri-apps/api/core";

export type TerminalTarget = { workspace: string } | { runtime: string };

export async function invokeTerminalAction(
  target: TerminalTarget,
  method: string,
  params: object,
  typed?: boolean
): Promise<{ runtime: string; result: unknown }> {
  return invoke("terminal_action", { ...target, method, params, ...(typed ? { typed } : {}) });
}
