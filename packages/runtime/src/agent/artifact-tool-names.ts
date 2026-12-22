/**
 * Tool names used for artifact/deliverable diagnostics and chat overlays.
 * Includes workspace_create/append because chat artifact flows write via those
 * tools — do NOT treat the whole set as code demand-only (writers must stay
 * on the coding surface).
 */
import { CHAT_DOCUMENT_GROUP } from "../tools/chat-tool-groups.js";

export const ARTIFACT_TOOL_NAMES = new Set([
  "artifact",
  "create_inline_widget",
  "list_artifacts",
  "read_artifact",
  "get_artifact_craft",
  "create_whiteboard_artifact",
  "create_artifact",
  "create_document",
  "create_spreadsheet",
  "create_presentation",
  "update_artifact",
  "patch_artifact",
  "validate_artifact",
  "workspace_create",
  "workspace_append"
]);

/**
 * HTML / widget stack and Office renderers — chat surface only.
 * Filtered out of the code capability pool in `prepare-tools` (same mechanism
 * as `CHAT_PROJECT_ONLY_TOOLS`). Code mode builds with workspace writers +
 * `workspace_browser_verify`. Word/Excel/PPT stay on chat groups.
 */
export const CHAT_SURFACE_ARTIFACT_TOOLS = [
  "artifact",
  "create_inline_widget",
  "list_artifacts",
  "read_artifact",
  "get_artifact_craft",
  "create_whiteboard_artifact",
  "create_artifact",
  "update_artifact",
  "patch_artifact",
  "validate_artifact",
  ...CHAT_DOCUMENT_GROUP
] as const;

export const CHAT_SURFACE_ARTIFACT_TOOL_SET = new Set<string>(CHAT_SURFACE_ARTIFACT_TOOLS);
