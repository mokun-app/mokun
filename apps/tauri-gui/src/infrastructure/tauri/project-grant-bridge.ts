import { invoke } from "@tauri-apps/api/core";

/**
 * Set a grant-resolved directory as a chat project's working folder: every chat of the project may read
 * and write there. The runtime's refusal comes back in its own words.
 */
export async function setProjectWorkingFolderFromGrant(
  connectionId: string,
  projectId: string,
  grantId: string
): Promise<{ ok: true } | { ok: false; error?: string }> {
  const response = await invoke<{
    error?: { message?: unknown } | string;
    result?: { success?: unknown; error?: unknown };
  }>("set_working_folder_from_grant", { connectionId, grantId, projectId });
  if (response.result?.success === true) return { ok: true };
  const fromEnvelope =
    typeof response.error === "string" ? response.error : response.error?.message;
  const error = response.result?.error ?? fromEnvelope;
  return { ok: false, ...(typeof error === "string" && error ? { error } : {}) };
}

/**
 * Copy a picked or dropped file into a chat project's files (`addChatProjectLibraryFile`). The
 * grant is the chat-attachment kind a picker or an OS drop issues; the runtime's refusal comes back
 * in its own words.
 */
export async function addProjectLibraryFileFromGrant(
  connectionId: string,
  projectId: string,
  grantId: string
): Promise<{ ok: true } | { ok: false; error?: string }> {
  const response = await invoke<{
    error?: { message?: unknown } | string;
    result?: { success?: unknown; error?: unknown };
  }>("add_project_library_file_from_grant", { connectionId, projectId, grantId });
  if (response.result?.success === true) return { ok: true };
  const fromEnvelope =
    typeof response.error === "string" ? response.error : response.error?.message;
  const error = response.result?.error ?? fromEnvelope;
  return { ok: false, ...(typeof error === "string" && error ? { error } : {}) };
}
