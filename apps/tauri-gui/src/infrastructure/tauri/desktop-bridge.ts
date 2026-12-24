/**
 * Thin native desktop bridge for capabilities the webview cannot perform:
 * scoped artifact previews (token stays native) and the OS file picker.
 * Non-Tauri environments get explicit `unavailable` results rather than a
 * silent no-op so callers can show an honest state.
 */

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { isTauriRuntime } from "./tauri-transport.js";
import { readKeepAliveOutcome, type KeepAliveOutcome } from "../../domain/agent-keep-alive.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { isWebPage } from "../../domain/canvas-renderer.js";
import { activeUiLocale, uiText } from "../../i18n/ui-text.js";
import type { ExecuteOutcome } from "@mokun/runtime/ipc/browser";

export { actionResultOf } from "./desktop-action-result.js";
export * from "./desktop-bridge-skill-backup.js";
export * from "./desktop-bridge-save.js";

export interface PreviewHandle {
  previewId: string;
  sessionId: string;
  relativePath: string;
  mimeType: string;
  kind: "image" | "pdf" | "text" | "html" | "unsupported";
  byteLength: number;
}

export interface PreviewPayload {
  mimeType: string;
  kind: PreviewHandle["kind"];
  bytes: Uint8Array<ArrayBuffer>;
}

export interface SelectedPath {
  grantId: string;
  name: string;
  recentId?: string;
  displayPath?: string;
}

export interface RecentWorkspace {
  id: string;
  name: string;
  displayPath: string;
  lastOpened: number;
  /** Swift `WorkspaceInstructionFile.presentName` when present at the root. */
  instructionFile?: string;
}

export function desktopBridgeAvailable(): boolean {
  return isTauriRuntime();
}

export interface NativeCapabilities {
  platform: string;
  osShellSandboxRequired: boolean;
  homeDir: string;
  /** This copy was installed by `mokun-setup` and can update itself. */
  autoUpdate: boolean;
  /** The main window shows a Mica backdrop under the ground. */
  translucentGround: boolean;
}

/** Measured desktop capability report (build-time facts, not user settings). */
export async function getDesktopCapabilities(): Promise<NativeCapabilities | null> {
  const native = await invoke<Record<string, unknown> | null>("get_desktop_capabilities");
  if (!native || typeof native !== "object") return null;
  return {
    platform: typeof native.platform === "string" ? native.platform : "unknown",
    osShellSandboxRequired: native.osShellSandboxRequired === true,
    homeDir: typeof native.homeDir === "string" ? native.homeDir : "",
    autoUpdate: native.autoUpdate === true,
    translucentGround: native.translucentGround === true
  };
}

/** Launch flags native code reads from argv / env (`--onboarding`, `MOKUN_ONBOARDING`). */
export async function getLaunchFlags(): Promise<{ onboarding: boolean }> {
  const flags = await invoke<Record<string, unknown> | null>("get_launch_flags");
  return { onboarding: flags?.onboarding === true };
}

/** The browser pane's frame long poll as raw bytes (native `read_browser_pane_frame`). */
/**
 * A page's file chooser in the browser pane: Rust shows the native picker and
 * answers the runtime's `browserPanePrompt` itself — the renderer never sees
 * a path. Returns the raw IPC envelope.
 */
export async function answerBrowserFilePrompt(
  connectionId: string,
  sessionId: string,
  promptId: string,
  multiple: boolean
): Promise<unknown> {
  return invoke<unknown>("answer_browser_file_prompt", {
    connectionId,
    sessionId,
    promptId,
    multiple,
    title: uiText(multiple ? "app.pickers.uploadFiles" : "app.pickers.uploadFile")
  });
}

export async function readBrowserPaneFrame(
  connectionId: string,
  sessionId: string,
  afterSeq: number,
  waitMs: number
): Promise<ArrayBuffer> {
  return invoke<ArrayBuffer>("read_browser_pane_frame", {
    connectionId,
    sessionId,
    afterSeq,
    waitMs
  });
}

export async function prepareArtifactPreview(
  connectionId: string,
  sessionId: string,
  relativePath: string
): Promise<PreviewHandle> {
  return invoke<PreviewHandle>("prepare_artifact_preview", {
    connectionId,
    sessionId,
    relativePath
  });
}

/** Raw bytes arrive as an `ArrayBuffer`; mime type and kind are the prepared handle's. */
export async function readArtifactPreview(handle: PreviewHandle): Promise<PreviewPayload> {
  const buffer = await invoke<ArrayBuffer>("read_artifact_preview", {
    previewId: handle.previewId
  });
  return { mimeType: handle.mimeType, kind: handle.kind, bytes: new Uint8Array(buffer) };
}

export async function closeArtifactPreview(previewId: string): Promise<void> {
  await invoke("close_artifact_preview", { previewId });
}

export interface FilePickerOptions {
  title?: string;
  extensions?: string[];
  /** Select a directory (workspace root) instead of a file. */
  directory?: boolean;
  purpose?:
    | "open"
    | "workspace"
    | "projectDocument"
    | "projectReadOnlyPath"
    | "workingFolder"
    | "chatFolder"
    | "modelsFolder"
    | "engineFile"
    | "designSystem"
    | "designSource";
}

export async function pickFile(options?: FilePickerOptions): Promise<SelectedPath | null> {
  return invoke<SelectedPath | null>("show_file_picker", { options: options ?? null });
}

/** Directory picker for choosing a workspace root. */
export async function pickDirectory(
  options?: Omit<FilePickerOptions, "extensions">
): Promise<SelectedPath | null> {
  return invoke<SelectedPath | null>("show_file_picker", {
    options: { ...options, directory: true }
  });
}

/** Prepare the shared, app-owned workspace used by Chat Mode. */
export async function prepareChatWorkspace(): Promise<SelectedPath> {
  return invoke<SelectedPath>("prepare_chat_workspace");
}

export async function listRecentWorkspaces(): Promise<RecentWorkspace[]> {
  return invoke<RecentWorkspace[]>("list_recent_workspaces");
}

/**
 * Keep a background runtime for each of these recent workspaces (the runtime's
 * plan, most recent first) and, with `chat`, one for the chat space, so their
 * scheduled agents fire; the shell resolves the ids against its own recents
 * store and starts or stops exactly these (`keep_alive.rs`).
 */
export async function setKeepAliveWorkspaces(
  recentIds: readonly string[],
  chat = false
): Promise<KeepAliveOutcome> {
  return readKeepAliveOutcome(
    await invoke<unknown>("set_keep_alive_workspaces", { recentIds: [...recentIds], chat })
  );
}

/** A kept runtime exited or its restart backoff is over: run the keep-alive pass again. */
export function onKeepAliveResync(handler: () => void): Promise<() => void> {
  return listen("keep-alive-resync", handler);
}

/** The agents status of the background chat-space runtime; null when none runs. */
export async function backgroundChatStatus(): Promise<unknown> {
  return invoke<unknown>("background_chat_status", { uiLocale: activeUiLocale });
}

/**
 * An agent call for the background chat-space runtime (the tray's Run now and Pause/Resume for
 * rows that runtime owns); the shell allows only the agent methods and speaks the UI language.
 */
export async function backgroundChatExecute(
  method: string,
  params?: unknown
): Promise<ExecuteOutcome> {
  try {
    const result = await invoke<unknown>("background_chat_action", {
      method,
      params: params ?? null,
      uiLocale: activeUiLocale
    });
    return { kind: "ok", id: "background-chat", result };
  } catch (error) {
    return { kind: "transportError", id: "background-chat", message: unknownErrorMessage(error) };
  }
}

/**
 * A chat or design project record from the runtime-owned `Chat Projects/index.json`
 * (`chat_projects.rs`), read natively before any runtime is connected. Both
 * stamps are ms epoch; `updatedAt` is 0 when the record has none.
 */
export interface ChatProjectRecent {
  id: string;
  name: string;
  rootPath?: string;
  updatedAt: number;
  lastViewedAt?: number;
  isDesign: boolean;
}

/** The start screen's chat and design projects (read-only; empty when there is no index). */
export async function listChatProjectRecents(): Promise<ChatProjectRecent[]> {
  return invoke<ChatProjectRecent[]>("list_chat_project_recents");
}

export async function openRecentWorkspace(recentId: string): Promise<SelectedPath> {
  return invoke<SelectedPath>("open_recent_workspace", { recentId });
}

export async function removeRecentWorkspace(recentId: string): Promise<void> {
  await invoke("remove_recent_workspace", { recentId });
}

export async function attachProjectDocumentFromGrant(
  connectionId: string,
  projectId: string,
  grantId: string,
  filename?: string
): Promise<boolean> {
  const response = await invoke<{ error?: unknown; result?: { success?: unknown } }>(
    "attach_project_document_from_grant",
    { connectionId, projectId, grantId, ...(filename ? { filename } : {}) }
  );
  return response.result?.success === true;
}

/**
 * Attach a grant-resolved directory as the chat session working folder.
 * `sessionId` is the envelope id from `ChatStore.sessionScopeFor`.
 */
export async function setWorkingFolderFromGrant(
  connectionId: string,
  grantId: string,
  sessionId?: string
): Promise<boolean> {
  const response = await invoke<{ error?: unknown; result?: { success?: unknown } | boolean }>(
    "set_working_folder_from_grant",
    { connectionId, grantId, ...(sessionId ? { sessionId } : {}) }
  );
  if (response.error) return false;
  if (response.result === true) return true;
  if (response.result && typeof response.result === "object") {
    // Runtime returns `{ success: true, path }` — treat missing success as ok
    // when the envelope itself succeeded (no error).
    return response.result.success !== false;
  }
  // Empty result with no error still means the grant was applied.
  return response.error == null;
}

/** Append a grant-resolved read-only path to a project (renderer never gets the path). */
export async function attachProjectReadOnlyPathFromGrant(
  connectionId: string,
  projectId: string,
  grantId: string,
  label?: string
): Promise<boolean> {
  const response = await invoke<{ error?: unknown; result?: { success?: unknown } }>(
    "attach_project_read_only_path_from_grant",
    { connectionId, projectId, grantId, ...(label ? { label } : {}) }
  );
  return response.result?.success === true;
}

/**
 * The runtime's indexing plan for a picked folder. Rust looks at the grant
 * without consuming it, so the add that follows still holds it; the result is
 * `FolderIndexPlan | { error }` (read with `readFolderIndexPlan`).
 */
export async function getFolderIndexPlanFromGrant(
  connectionId: string,
  grantId: string,
  purpose: "projectReadOnlyPath" | "workingFolder"
): Promise<unknown> {
  const response = await invoke<{ result?: unknown }>("get_folder_index_plan_from_grant", {
    connectionId,
    grantId,
    purpose
  });
  return response.result;
}

/**
 * Multi-file picker for chat attachments. Rust keeps each selected path
 * behind a one-shot `chatAttachment` grant; the renderer only sees names.
 */
export async function pickChatAttachments(title?: string): Promise<SelectedPath[]> {
  const picked = await invoke<SelectedPath[] | null>("show_chat_attachment_picker", {
    title: title ?? uiText("app.pickers.attachFiles")
  });
  return Array.isArray(picked) ? picked : [];
}

/**
 * Consume a chat-attachment grant: Rust resolves the path and forwards the
 * canonical `attach {path}` action under `sessionId` (the envelope id from
 * `ChatStore.sessionScopeFor`). Returns the raw IPC envelope
 * (`{ result: AttachResult }` or `{ error }`).
 */
export async function attachChatFileFromGrant(
  connectionId: string,
  grantId: string,
  sessionId?: string
): Promise<unknown> {
  return invoke<unknown>("attach_chat_file_from_grant", {
    connectionId,
    grantId,
    ...(sessionId ? { sessionId } : {})
  });
}

/** Open an external http(s) URL through the OS opener (Citations, docs). */
export async function openExternalUrl(url: string): Promise<void> {
  await invoke("open_external_url", { url });
}

/**
 * Stage a runtime-built MCP App host page (`src-tauri/src/mcp_app_view.rs`);
 * returns the `mokun-mcp-app:` URL to frame. An `about:srcdoc` frame would
 * inherit the app CSP and block the page's inline bootstrap.
 */
export async function stageMcpAppView(html: string): Promise<string> {
  return invoke<string>("stage_mcp_app_view", { html });
}

export async function releaseMcpAppView(url: string): Promise<void> {
  await invoke("release_mcp_app_view", { url });
}

/** Reveal the leased workspace in the OS file manager (native lease resolution). */
export async function revealWorkspace(workspaceLeaseId: string): Promise<void> {
  await invoke("reveal_workspace", { workspaceLeaseId });
}

/**
 * Open or reveal a displayed deliverable/upload path. Rust validates the path
 * against the app's managed roots and the folders the runtime's document index
 * keeps searchable (asked natively) — displayed paths are data, not authority.
 * Rust also decides what "open" does with a path the model may have written:
 * folders and documents open, anything else is only shown in its folder.
 */
export async function openManagedPath(path: string, reveal = false): Promise<void> {
  await invoke("open_managed_path", { path, reveal });
}

/**
 * "Open" on a generated file (card, detail view, Library): a web page goes to
 * the browser, everything else through `openManagedPath`.
 */
export async function openDeliverable(path: string): Promise<void> {
  await (isWebPage(path) ? openPageInBrowser(path) : openManagedPath(path));
}

/**
 * "Open in external app" of the explorer and the editor: Rust opens any file of
 * a project folder it knows, and only shows one the system would run.
 */
export async function openProjectFile(path: string): Promise<void> {
  await invoke("open_project_file", { path });
}

/**
 * Open a web page in the browser. With its chat page named, the copy is the
 * runtime's single-file export, so linked styles and images come along.
 */
export async function openPageInBrowser(
  path: string,
  page?: { connectionId: string; sessionId: string; relativePath: string }
): Promise<void> {
  await invoke("open_page_in_browser", { path, ...(page ? { page } : {}) });
}

/**
 * Stage a Canvas recording for the player: Rust checks the format and the
 * managed roots, then answers an unguessable `mokun-media:` URL that streams
 * byte ranges to this webview only (`media_stream.rs`). Release on unmount.
 */
export async function stageMediaStream(path: string): Promise<string> {
  return invoke<string>("stage_media_stream", { path });
}

export async function releaseMediaStream(url: string): Promise<void> {
  await invoke("release_media_stream", { url });
}

/**
 * Save a copy of a displayed deliverable through the native save dialog
 * (Swift `ChatCreatedFileActions.download`). Rust applies the
 * `openManagedPath` root check to the source; false when the user cancelled.
 */
export async function saveManagedFileCopy(path: string, defaultFilename: string): Promise<boolean> {
  const saved = await invoke<string | null>("save_managed_file_copy", { path, defaultFilename });
  return saved !== null;
}

/** Stop the owned runtime and its descendants (sidecar lifecycle owner). */
export async function stopRuntime(connectionId: string): Promise<void> {
  await invoke("stop_runtime", { connectionId });
}
