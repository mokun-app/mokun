/**
 * The shell's code runtimes of the workspaces not in front (`runtime_pool.rs`): their chats'
 * activity for the Code tree, and "Put to sleep" for a parked one. The shell never hands the
 * webview a port or token; the probe returns what each runtime said, unvalidated —
 * `readWorkspaceRuntimes` reads it.
 */

import { invoke } from "@tauri-apps/api/core";

export async function probeWorkspaceRuntimes(): Promise<unknown> {
  return invoke<unknown>("probe_workspace_runtimes");
}

/** Stops the parked runtime of `workspace`; rejects while a chat there runs. */
export async function sleepWorkspaceRuntime(workspace: string): Promise<boolean> {
  return invoke<boolean>("sleep_workspace_runtime", { workspace });
}
