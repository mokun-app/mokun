import { handleCreateWhiteboardArtifact } from "./whiteboard-tool-handler.js";
import {
  handleListArtifacts,
  handleReadArtifact,
  handleValidateArtifact
} from "./artifact-read-handlers.js";
import { handleGetArtifactCraft } from "./artifact-template-handlers.js";
import type { DesignMediumEntryDeps } from "../../../design/design-medium-entry.js";
import { handleCreateOrUpdateArtifact, handlePatchArtifact } from "./artifact-write-handlers.js";
import type { WorkspaceGrant } from "../../sandbox-roots.js";
import type { FilmEvidenceDeps } from "./artifact-film-handlers.js";
import { resolveArtifactHandlerName } from "../../artifact/artifact-actions.js";
import { runFrontdoorDelegate } from "../../frontdoor-delegation.js";

export { resolveArtifactPath } from "../../artifact/artifact-resolve.js";

const ARTIFACT_TOOL_NAMES = new Set([
  "artifact",
  "list_artifacts",
  "read_artifact",
  "get_artifact_craft",
  "validate_artifact",
  "create_whiteboard_artifact",
  "create_artifact",
  "update_artifact",
  "patch_artifact"
]);

export async function handleArtifactTool(
  name: string,
  workspaceRoot: string,
  args: Record<string, unknown>,
  options: {
    readOnlyRoots?: string[];
    checkpointManager?: { recordBeforeWrite(filePath: string): void };
    /** Grants — chart `from` refs resolve through them; the project library is editable in place. */
    grants?: readonly WorkspaceGrant[];
    /** Session whose read state a `read_artifact` records into. */
    sessionId?: string;
    /** The design medium entry of `get_artifact_craft`; absent = the craft doctrine only. */
    designMediumEntry?: DesignMediumEntryDeps;
    /** `validate_artifact at_seconds`: the contact sheet is attached for vision through this. */
    film?: FilmEvidenceDeps;
  } = {}
): Promise<string | null> {
  if (!ARTIFACT_TOOL_NAMES.has(name)) return null;
  if (name === "artifact") {
    const legacyName = resolveArtifactHandlerName(args.action);
    if (!legacyName) {
      return JSON.stringify({
        success: false,
        error: "artifact requires action create|read|list|update|patch|validate"
      });
    }
    const { action: _action, ...forwarded } = args;
    return runFrontdoorDelegate(legacyName, () =>
      handleArtifactTool(legacyName, workspaceRoot, forwarded, options)
    );
  }
  const readOnlyRoots = options.readOnlyRoots;
  const roots = { grants: options.grants ?? [] };

  if (name === "list_artifacts") {
    return handleListArtifacts(workspaceRoot, args, roots);
  }
  if (name === "read_artifact") {
    return handleReadArtifact(workspaceRoot, args, roots, readOnlyRoots, options.sessionId ?? "");
  }
  if (name === "get_artifact_craft") {
    return handleGetArtifactCraft(args, workspaceRoot, options.designMediumEntry);
  }
  if (name === "validate_artifact") {
    return handleValidateArtifact(workspaceRoot, args, roots, options.grants ?? [], options.film);
  }
  if (name === "create_whiteboard_artifact") {
    return handleCreateWhiteboardArtifact(workspaceRoot, args, roots, options.checkpointManager);
  }
  if (name === "create_artifact" || name === "update_artifact") {
    return handleCreateOrUpdateArtifact(
      name,
      workspaceRoot,
      args,
      roots,
      options.checkpointManager
    );
  }
  if (name === "patch_artifact") {
    return handlePatchArtifact(workspaceRoot, args, roots, options.checkpointManager);
  }
  return null;
}
