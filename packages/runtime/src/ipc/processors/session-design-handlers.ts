/** Session methods on design folders and on opening a page or repo in Design. */

import { designFailure, typedFailure } from "../../design/design-error.js";
import type { SessionProcessorContext } from "./session-processor-types.js";

function designFolderId(params: unknown, key: string = "id"): string | null {
  const value = ((params ?? {}) as Record<string, unknown>)[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function handleCreateDesignFolder(
  context: SessionProcessorContext,
  params: unknown
): unknown {
  const { deps } = context;
  if (!deps.createDesignFolder) return { success: false, error: "not available" };
  const { name, icon, color, designSystem } = (params ?? {}) as Record<string, unknown>;
  const result = deps.createDesignFolder({
    name: typeof name === "string" ? name : "",
    ...(typeof icon === "string" && icon ? { icon } : {}),
    ...(typeof color === "string" && color ? { color } : {}),
    ...(typeof designSystem === "string" && designSystem ? { designSystem } : {})
  });
  if (result.success) context.broadcastSessionListUpdated();
  return result;
}

export function handleUpdateDesignFolder(
  context: SessionProcessorContext,
  params: unknown
): unknown {
  const { deps } = context;
  if (!deps.updateDesignFolder) return { success: false, error: "not available" };
  const id = designFolderId(params);
  if (!id) return { success: false, error: "id is required" };
  const p = params as Record<string, unknown>;
  const result = deps.updateDesignFolder({
    id,
    ...(typeof p.name === "string" ? { name: p.name } : {}),
    ...(typeof p.icon === "string" || p.icon === null ? { icon: p.icon } : {}),
    ...(typeof p.color === "string" || p.color === null ? { color: p.color } : {}),
    ...(typeof p.pinned === "boolean" ? { pinned: p.pinned } : {}),
    ...(typeof p.designSystem === "string" || p.designSystem === null
      ? { designSystem: p.designSystem }
      : {})
  });
  if (result.success) context.broadcastSessionListUpdated();
  return result;
}

export function handleDeleteDesignFolder(
  context: SessionProcessorContext,
  params: unknown
): unknown {
  const { deps } = context;
  if (!deps.deleteDesignFolder) return { success: false, error: "not available" };
  const id = designFolderId(params);
  if (!id) return { success: false, error: "id is required" };
  const result = deps.deleteDesignFolder({ id });
  if (result.success) context.broadcastSessionListUpdated();
  return result;
}

export function handleMoveDesignToFolder(
  context: SessionProcessorContext,
  params: unknown
): unknown {
  const { deps } = context;
  if (!deps.moveDesignToFolder) return { success: false, error: "not available" };
  const id = designFolderId(params);
  const { folderId } = (params ?? {}) as { folderId?: unknown };
  if (!id || (folderId !== null && typeof folderId !== "string")) {
    return { success: false, error: "id and folderId (a folder id or null) are required" };
  }
  const result = deps.moveDesignToFolder({ id, folderId: folderId?.trim() || null });
  if (result.success) context.broadcastSessionListUpdated();
  return result;
}

export function handleAttachDesignFolderReadOnlyPath(
  context: SessionProcessorContext,
  params: unknown
): unknown {
  const { deps } = context;
  if (!deps.attachDesignFolderReadOnlyPath) return { success: false, error: "not available" };
  const id = designFolderId(params);
  const p = (params ?? {}) as { path?: unknown; label?: unknown };
  if (!id || typeof p.path !== "string" || !p.path.trim()) {
    return { success: false, error: "id and path are required" };
  }
  const result = deps.attachDesignFolderReadOnlyPath({
    id,
    path: p.path,
    ...(typeof p.label === "string" ? { label: p.label } : {})
  });
  if (result.success) context.broadcastSessionListUpdated();
  return result;
}

export function handleHandOffDesignToChatProject(
  context: SessionProcessorContext,
  params: unknown
): unknown {
  const { deps } = context;
  if (!deps.handOffDesignToChatProject) return designFailure("unavailable");
  const id = designFolderId(params);
  const targetProjectId = designFolderId(params, "targetProjectId");
  if (!id || !targetProjectId) return designFailure("invalid_params");
  const result = deps.handOffDesignToChatProject({ id, targetProjectId });
  if (!result.success) return typedFailure(result);
  context.broadcastSessionListUpdated();
  if (result.absolutePath) deps.notifyWorkspaceFilesChanged?.([result.absolutePath]);
  return result;
}

export function handleOpenRepoInDesign(context: SessionProcessorContext, params: unknown): unknown {
  const { deps } = context;
  if (!deps.openRepoInDesign) return designFailure("unavailable");
  const p = (params ?? {}) as Record<string, unknown>;
  const text = (key: string): string | undefined =>
    typeof p[key] === "string" && p[key].trim() ? p[key].trim() : undefined;
  const seedPage = text("seedPage");
  const outputType = text("outputType");
  const name = text("name");
  const folderId = designFolderId(params, "folderId");
  const result = deps.openRepoInDesign({
    workspaceRoot: deps.workspaceRoot,
    ...(seedPage ? { seedPage } : {}),
    ...(outputType ? { outputType } : {}),
    ...(name ? { name } : {}),
    ...(folderId ? { folderId } : {}),
    ...(p.duplicate === true ? { duplicate: true } : {})
  });
  if (!result.success) return typedFailure(result);
  if (!result.existingDesignId) context.broadcastSessionListUpdated();
  return result;
}

export function handleOpenInDesign(context: SessionProcessorContext, params: unknown): unknown {
  const { deps } = context;
  if (!deps.openInDesign) return designFailure("unavailable");
  const p = (params ?? {}) as Record<string, unknown>;
  const sessionId = designFolderId(params, "sessionId");
  const ref = designFolderId(params, "ref");
  const projectRoots = sessionId ? (deps.resolveChatProjectRoots?.(sessionId) ?? []) : [];
  if (!sessionId || !ref || projectRoots.length === 0) return designFailure("invalid_params");
  const folderId = designFolderId(params, "folderId");
  const result = deps.openInDesign({
    sessionId,
    projectRoots,
    ref,
    ...(folderId ? { folderId } : {}),
    ...(typeof p.name === "string" && p.name.trim() ? { name: p.name } : {}),
    ...(typeof p.brief === "string" && p.brief.trim() ? { brief: p.brief } : {}),
    ...(p.duplicate === true ? { duplicate: true } : {})
  });
  if (!result.success) return typedFailure(result);
  if (!result.existingDesignId) context.broadcastSessionListUpdated();
  return result;
}
