import { invoke } from "@tauri-apps/api/core";
import type { ModelFolderUse } from "@mokun/runtime/ipc/browser";

/** The runtime's own answer to a folder change, `{ success, code? }`; a failed call throws. */
async function answer(command: string, args: Record<string, string>): Promise<unknown> {
  const response = await invoke<{
    error?: { message?: unknown } | string | null;
    result?: unknown;
  }>(command, args);
  const { error, result } = response;
  if (!error) return result;
  throw new Error(typeof error === "string" ? error : String(error.message ?? ""));
}

/** Adds the folder the native dialog granted, or makes it the place for new models. */
export const useModelFolderFromGrant = (
  connectionId: string,
  grantId: string,
  usage: ModelFolderUse
): Promise<unknown> => answer("use_model_folder_from_grant", { connectionId, grantId, usage });

/** The same for a folder that is in the list already; native refuses any other. */
export const useListedModelFolder = (
  connectionId: string,
  path: string,
  usage: ModelFolderUse
): Promise<unknown> => answer("use_listed_model_folder", { connectionId, path, usage });

/** Shows a listed folder in the file manager. */
export async function openModelFolder(connectionId: string, path: string): Promise<void> {
  await invoke("open_model_folder", { connectionId, path });
}

/** Shows the file of a listed model in the file manager; it is never opened. */
export async function showModelFile(connectionId: string, file: string): Promise<void> {
  await invoke("show_model_file", { connectionId, file });
}
