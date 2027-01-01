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

/** What a quit would end in any of the shell's runtimes; `readRunningWork` reads it. */
export async function probeRunningWork(): Promise<unknown> {
  return invoke<unknown>("probe_running_work");
}

/** Stops the parked runtime of `workspace`; rejects while a chat there runs. */
export async function sleepWorkspaceRuntime(workspace: string): Promise<boolean> {
  return invoke<boolean>("sleep_workspace_runtime", { workspace });
}

/** Each folder with its links resolved, in order; one that cannot be resolved stays as given. */
export async function resolveFolderPaths(paths: readonly string[]): Promise<string[]> {
  return invoke<string[]>("resolve_folder_paths", { paths });
}
