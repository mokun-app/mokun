/**
 * The Design tab's native commands (out of `desktop-bridge.ts`): picker
 * grants for design systems, brief files and design-system sources —
 * consumed in Rust, so the renderer never learns a path — and the export
 * save dialog. Rust only forwards to the canonical runtime actions.
 */

import { invoke } from "@tauri-apps/api/core";
import type { PickedDesignSystem } from "../../domain/design-catalog.js";
import {
  readImportWarnings,
  type DesignSystemImportOutcome
} from "../../domain/design-import-notes.js";
import type { DesignExportFormat, DesignExportOptions } from "../../domain/design-export.js";
import { isRecord } from "../../domain/is-record.js";
import { actionResultOf, type SelectedPath } from "./desktop-bridge.js";

/**
 * Pick a design system to import (Design tab): a folder, or a `.zip`,
 * Markdown, Figma `.fig` or PowerPoint template (`.pptx` / `.potx`) file. The grant is consumed by
 * {@link importDesignSystemFromGrant}.
 */
export async function pickDesignSystem(directory: boolean): Promise<PickedDesignSystem | null> {
  const picked = await invoke<SelectedPath | null>("show_file_picker", {
    options: directory
      ? { title: "Choose a design system folder", directory: true, purpose: "designSystem" }
      : {
          title: "Choose a design system (.zip, Markdown, Figma .fig or PowerPoint template)",
          extensions: ["zip", "md", "markdown", "fig", "pptx", "potx"],
          purpose: "designSystem"
        }
  });
  return picked ? { grantId: picked.grantId, name: picked.name, directory } : null;
}

/** Import a picked design system into the runtime's library (runtime `importDesignSystem`). */
export async function importDesignSystemFromGrant(
  connectionId: string,
  picked: PickedDesignSystem
): Promise<DesignSystemImportOutcome> {
  const response = await invoke<{
    error?: unknown;
    result?: {
      success?: unknown;
      system?: { id?: unknown; title?: unknown };
      warnings?: unknown;
      error?: unknown;
    };
  }>("import_design_system_from_grant", {
    connectionId,
    grantId: picked.grantId,
    directory: picked.directory
  });
  const systemId = response.result?.system?.id;
  if (response.result?.success === true && typeof systemId === "string" && systemId) {
    const title = response.result.system?.title;
    return {
      success: true,
      systemId,
      ...(typeof title === "string" ? { title } : {}),
      warnings: readImportWarnings(response.result.warnings)
    };
  }
  const error = response.result?.error ?? response.error;
  return { success: false, ...(typeof error === "string" ? { error } : {}) };
}

/** Keep a picked file for a new design's brief (runtime `addChatProjectBriefFile`). */
export async function attachBriefFileFromGrant(
  connectionId: string,
  projectId: string,
  grantId: string
): Promise<{ success: boolean; error?: string }> {
  const response = await invoke<{
    error?: unknown;
    result?: { success?: unknown; error?: unknown };
  }>("attach_brief_file_from_grant", { connectionId, projectId, grantId });
  if (response.result?.success === true) return { success: true };
  const error = response.result?.error ?? response.error;
  return { success: false, ...(typeof error === "string" ? { error } : {}) };
}

/** A source picked for "Set up your design system": its grant, name and slot. */
export interface PickedDesignSource {
  grantId: string;
  name: string;
  kind: "folder" | "fig" | "office" | "asset";
}

/**
 * Pick one source for the design-system setup (a code folder, a `.fig` file, a
 * PowerPoint template or a font / logo / asset file). The grant is consumed with the form by
 * {@link prepareDesignSystemSetupFromGrants}; the renderer never sees a path.
 */
export async function pickDesignSource(
  kind: PickedDesignSource["kind"]
): Promise<PickedDesignSource | null> {
  const options =
    kind === "folder"
      ? { title: "Choose a code folder", directory: true, purpose: "designSource" }
      : kind === "fig"
        ? { title: "Choose a Figma file (.fig)", extensions: ["fig"], purpose: "designSource" }
        : kind === "office"
          ? {
              title: "Choose a PowerPoint template (.pptx, .potx)",
              extensions: ["pptx", "potx"],
              purpose: "designSource"
            }
          : { title: "Choose a font, logo or asset", purpose: "designSource" };
  const picked = await invoke<SelectedPath | null>("show_file_picker", { options });
  return picked ? { grantId: picked.grantId, name: picked.name, kind } : null;
}

/** The typed half of the setup form; the picked sources travel as grants. */
export interface DesignSetupFields {
  name: string;
  blurb?: string;
  notes?: string;
  githubUrls?: string[];
  /** Website addresses (https), each captured once by the runtime. */
  urls?: string[];
}

/**
 * Consume the picked sources in Rust and run the runtime's
 * `createDesignSystemSetupProject` with the form: it reads the sources, creates
 * the design_system project and attaches the brief files and read-only folders
 * host-side (`{ success, project, warnings }`) — no path ever reaches the
 * renderer. A refusal is `{ success: false, error }`; `error` is in the UI
 * language (`code` names the cause).
 */
export async function prepareDesignSystemSetupFromGrants(
  connectionId: string,
  fields: DesignSetupFields,
  sources: readonly PickedDesignSource[]
): Promise<Record<string, unknown>> {
  const grants = (kind: PickedDesignSource["kind"]): string[] =>
    sources.filter((source) => source.kind === kind).map((source) => source.grantId);
  const response = await invoke<unknown>("prepare_design_system_setup_from_grants", {
    connectionId,
    ...fields,
    folderGrants: grants("folder"),
    figGrants: grants("fig"),
    officeGrants: grants("office"),
    assetGrants: grants("asset")
  });
  // A refused action arrives as the envelope's `{ error: { message } }`.
  if (isRecord(response) && isRecord(response.error) && !("result" in response)) {
    const { message, reason } = response.error;
    return {
      success: false,
      error: typeof message === "string" ? message : "Request failed.",
      ...(typeof reason === "string" ? { reason } : {})
    };
  }
  return actionResultOf(response);
}

/**
 * Link a repository to an open design as read-only context: Rust has the
 * runtime fetch it (shallow, the user's own git sign-in) and attaches the clone
 * itself, so the renderer sends the link and the project and never a path.
 * `error` is the runtime's reason in the UI language, absent when it gave none.
 */
export async function linkDesignRepository(
  connectionId: string,
  projectId: string,
  url: string
): Promise<{ success: boolean; error?: string; reason?: string }> {
  const outcome = await invoke<unknown>("link_design_repository", {
    connectionId,
    projectId,
    url
  });
  if (!isRecord(outcome)) return { success: false };
  if (outcome.linked === true) return { success: true };
  const response = isRecord(outcome.response) ? outcome.response : null;
  const result = actionResultOf(response);
  const envelope = response && isRecord(response.error) ? response.error : undefined;
  const error = typeof result.error === "string" && result.error ? result.error : envelope?.message;
  return {
    success: false,
    ...(typeof error === "string" && error ? { error } : {}),
    ...(typeof envelope?.reason === "string" ? { reason: envelope.reason } : {})
  };
}

/** The runtime's percent-encoded export remark as text; a garbled one is dropped. */
function decodedNote(encoded: string | null | undefined): string | null {
  if (!encoded) return null;
  try {
    return decodeURIComponent(encoded);
  } catch {
    return null;
  }
}

/**
 * Design tab export: the runtime renders the HTML artifact (`?export=`, a
 * recording with its optional `duration` in seconds) and Rust writes it where
 * the user picks in the native save dialog. Null when the user cancelled.
 */
export async function saveArtifactExport(
  connectionId: string,
  sessionId: string,
  relativePath: string,
  format: DesignExportFormat,
  options: DesignExportOptions = {}
): Promise<string | null> {
  // An abort stops the native request in flight; the save then resolves null.
  // A cancel that cannot be delivered leaves the export running; the save still reports its result.
  const cancel = (): void => void invoke("cancel_artifact_export").catch(() => false);
  options.signal?.addEventListener("abort", cancel, { once: true });
  try {
    // Where the user saved it (the OS dialog's choice) and the runtime's remark on the
    // export, if any; null when cancelled.
    const saved = await invoke<{ path: string; noteText?: string | null } | null>(
      "save_artifact_export",
      {
        connectionId,
        sessionId,
        relativePath,
        format,
        ...(options.duration !== undefined ? { duration: options.duration } : {}),
        ...(options.fps !== undefined ? { fps: options.fps } : {}),
        ...(options.device !== undefined ? { device: options.device } : {})
      }
    );
    const remark = decodedNote(saved?.noteText);
    if (remark) options.onNote?.(remark);
    return saved?.path ?? null;
  } finally {
    options.signal?.removeEventListener("abort", cancel);
  }
}

/**
 * Stage a design page for the native preview frame (`src-tauri/src/design_preview.rs`):
 * the `mokun-design:` URL Rust serves it from — the runtime's `?view=design`
 * route behind the private token, the page's own folder only, an opaque
 * `sandbox allow-scripts allow-modals allow-forms` origin.
 */
export async function stageDesignPreview(
  connectionId: string,
  sessionId: string,
  pageRef: string
): Promise<string> {
  return invoke<string>("stage_design_preview", { connectionId, sessionId, pageRef });
}

/** Drop a staged page (the frame shows another one or unmounts). */
export async function releaseDesignPreview(url: string): Promise<void> {
  await invoke("release_design_preview", { url });
}

/** The code folder a hand-off goes into: a picked folder's grant, or a recent's lease. */
export type DesignHandoffTarget = { grantId: string } | { recentId: string };

/** A prepared hand-off: the runtime's prompt and the code workspace to open. */
export type DesignHandoffOutcome =
  | {
      success: true;
      prompt: string;
      workspace: { recentId: string; name: string; root: string };
    }
  | {
      success: false;
      /** The runtime's reason in the UI language; empty for a refusal Rust made (`code` only). */
      error: string;
      /** The failure code (the runtime's `design-error.ts` codes, also Rust's own refusals). */
      code?: string;
    };

/** Refusals Rust makes before the runtime is asked: a code, never a sentence. */
const NATIVE_HANDOFF_CODES: ReadonlySet<string> = new Set([
  "choose_code_folder",
  "code_folder_missing",
  "code_folder_reserved"
]);

/**
 * Continue in Code: Rust resolves the target (picker grant or recent lease),
 * refuses Mokun's own data folder, and forwards the runtime's
 * `prepareDesignHandoff { id, target }` — the renderer never names the path.
 * On success the folder is the most recent code workspace (its lease opens
 * the Code tab). A runtime refusal is `{ success: false, error, code }`; a
 * refusal Rust made carries the `code` alone.
 */
export async function prepareDesignHandoffInto(
  connectionId: string,
  projectId: string,
  target: DesignHandoffTarget
): Promise<DesignHandoffOutcome> {
  let outcome: unknown;
  try {
    outcome = await invoke<unknown>("prepare_design_handoff_into_workspace", {
      connectionId,
      projectId,
      ...target
    });
  } catch (error) {
    const reason = typeof error === "string" ? error : "";
    return NATIVE_HANDOFF_CODES.has(reason)
      ? { success: false, error: "", code: reason }
      : { success: false, error: reason };
  }
  const response = isRecord(outcome) ? outcome.response : null;
  const workspace = isRecord(outcome) && isRecord(outcome.workspace) ? outcome.workspace : null;
  if (isRecord(response) && isRecord(response.error) && !("result" in response)) {
    const message = response.error.message;
    return { success: false, error: typeof message === "string" ? message : "" };
  }
  const result = actionResultOf(response);
  if (
    result.success === true &&
    typeof result.prompt === "string" &&
    workspace &&
    typeof workspace.id === "string" &&
    typeof workspace.name === "string" &&
    typeof workspace.displayPath === "string"
  ) {
    return {
      success: true,
      prompt: result.prompt,
      workspace: { recentId: workspace.id, name: workspace.name, root: workspace.displayPath }
    };
  }
  return {
    success: false,
    error: typeof result.error === "string" ? result.error : "",
    ...(typeof result.code === "string" ? { code: result.code } : {})
  };
}
