import { designFailure, typedFailure } from "../../design/design-error.js";
import type { SessionProcessorContext } from "./session-processor-types.js";

export function handleListProjects(context: SessionProcessorContext, params: unknown): unknown {
  const { deps } = context;
  const { detail, includeArchivedProjects } = (params ?? {}) as {
    detail?: boolean;
    includeArchivedProjects?: boolean;
  };
  const shown = (project: { archived?: unknown; archivedAt?: unknown }) =>
    includeArchivedProjects === true || !(project.archived || project.archivedAt);
  return {
    projects: deps.listProjects ? deps.listProjects().filter(shown) : [],
    designFolders: deps.listDesignFolders ? deps.listDesignFolders() : [],
    ...(detail === true && deps.listChatProjectRecords
      ? { records: (deps.listChatProjectRecords() as Array<Record<string, unknown>>).filter(shown) }
      : {})
  };
}

export function handleRebuildChatProjectIndex(context: SessionProcessorContext): unknown {
  const { deps } = context;
  if (!deps.rebuildChatProjectIndex) {
    return { success: false, error: "not available" };
  }
  const count = deps.rebuildChatProjectIndex();
  context.broadcastSessionListUpdated();
  return { success: true, count };
}

export function handleAttachChatProjectDocument(
  context: SessionProcessorContext,
  params: unknown
): unknown {
  const { deps } = context;
  if (!deps.attachChatProjectDocument) {
    throw new Error("attachChatProjectDocument not available");
  }
  const p = (params ?? {}) as { id?: string; path?: string; filename?: string };
  if (!p.id?.trim() || !p.path?.trim()) {
    return { success: false, error: "id and path are required" };
  }
  const result = deps.attachChatProjectDocument({
    id: p.id,
    path: p.path,
    ...(p.filename !== undefined ? { filename: p.filename } : {})
  });
  context.broadcastSessionListUpdated();
  return result;
}

export function handleRemoveChatProjectDocument(
  context: SessionProcessorContext,
  params: unknown
): unknown {
  const { deps } = context;
  if (!deps.removeChatProjectDocument) {
    throw new Error("removeChatProjectDocument not available");
  }
  const p = (params ?? {}) as { id?: string; storedPath?: string };
  if (!p.id?.trim() || !p.storedPath?.trim()) {
    return { success: false, error: "id and storedPath are required" };
  }
  const result = deps.removeChatProjectDocument({ id: p.id, storedPath: p.storedPath });
  context.broadcastSessionListUpdated();
  return result;
}

export function handleAttachChatProjectReadOnlyPath(
  context: SessionProcessorContext,
  params: unknown
): unknown {
  const { deps } = context;
  if (!deps.attachChatProjectReadOnlyPath) {
    throw new Error("attachChatProjectReadOnlyPath not available");
  }
  const p = (params ?? {}) as { id?: string; path?: string; label?: string };
  if (!p.id?.trim() || !p.path?.trim()) {
    return { success: false, error: "id and path are required" };
  }
  const result = deps.attachChatProjectReadOnlyPath({
    id: p.id,
    path: p.path,
    ...(p.label !== undefined ? { label: p.label } : {})
  });
  context.broadcastSessionListUpdated();
  return result;
}

export function handleAddChatProjectLibraryFile(
  context: SessionProcessorContext,
  params: unknown
): unknown {
  const { deps } = context;
  if (!deps.addChatProjectLibraryFile) throw new Error("addChatProjectLibraryFile not available");
  const p = (params ?? {}) as { id?: string; path?: string; filename?: string };
  if (!p.id?.trim() || !p.path?.trim())
    return { success: false, error: "id and path are required" };
  const result = deps.addChatProjectLibraryFile({
    id: p.id,
    path: p.path,
    ...(p.filename !== undefined ? { filename: p.filename } : {})
  });
  context.broadcastSessionListUpdated();
  return result;
}

export function handleSetChatProjectWorkingFolder(
  context: SessionProcessorContext,
  params: unknown
): unknown {
  const { deps } = context;
  if (!deps.setChatProjectWorkingFolder) {
    throw new Error("setChatProjectWorkingFolder not available");
  }
  const p = (params ?? {}) as { id?: string; path?: string | null };
  if (!p.id?.trim()) return { success: false, error: "id is required" };
  const result = deps.setChatProjectWorkingFolder({ id: p.id, path: p.path ?? null });
  context.broadcastSessionListUpdated();
  context.broadcastState?.();
  return result;
}

export function handleRemoveChatProjectReadOnlyPath(
  context: SessionProcessorContext,
  params: unknown
): unknown {
  const { deps } = context;
  if (!deps.removeChatProjectReadOnlyPath) {
    throw new Error("removeChatProjectReadOnlyPath not available");
  }
  const p = (params ?? {}) as { id?: string; path?: string };
  if (!p.id?.trim() || !p.path?.trim()) {
    return { success: false, error: "id and path are required" };
  }
  const result = deps.removeChatProjectReadOnlyPath({ id: p.id, path: p.path });
  context.broadcastSessionListUpdated();
  return result;
}

export async function handleDeleteProject(
  context: SessionProcessorContext,
  params: unknown
): Promise<unknown> {
  const { deps } = context;
  const { projectId, workspaceRoot } = params as {
    projectId?: string;
    workspaceRoot: string;
  };
  if (!deps.deleteProject) throw new Error("deleteProject not available");
  const { deletedSessionIds } = await deps.deleteProject({
    workspaceRoot,
    ...(projectId ? { projectId } : {})
  });
  context.broadcastSessionListUpdated();
  return { success: true, deletedSessionIds };
}

export function handleCreateChatProject(
  context: SessionProcessorContext,
  params: unknown
): unknown {
  const { deps } = context;
  if (!deps.createChatProject) throw new Error("createChatProject not available");
  const { name, icon, color, summary, design, brief } = params as {
    name?: string;
    icon?: string;
    color?: string;
    summary?: string;
    design?: unknown;
    brief?: unknown;
  };
  const project = deps.createChatProject({
    name: typeof name === "string" ? name : "",
    ...(icon ? { icon } : {}),
    ...(color ? { color } : {}),
    ...(summary ? { summary } : {}),
    ...(design !== undefined ? { design } : {}),
    ...(typeof brief === "string" && brief.trim() ? { brief } : {})
  });
  context.broadcastSessionListUpdated();
  return { project };
}

export function handleUpdateChatProject(
  context: SessionProcessorContext,
  params: unknown
): unknown {
  const { deps } = context;
  if (!deps.updateChatProject) throw new Error("updateChatProject not available");
  const p = (params ?? {}) as {
    id?: string;
    name?: string;
    icon?: string | null;
    color?: string | null;
    instructions?: string;
    summary?: string;
    pinned?: boolean;
    archived?: boolean;
    memoryLinks?: string[];
    documents?: unknown[];
    readOnlyPaths?: unknown[];
    design?: unknown;
    designSystem?: string | null;
  };
  if (!p.id?.trim()) throw new Error("project id is required");
  const project = deps.updateChatProject({
    id: p.id,
    ...(p.name !== undefined ? { name: p.name } : {}),
    ...(p.icon !== undefined ? { icon: p.icon } : {}),
    ...(p.color !== undefined ? { color: p.color } : {}),
    ...(p.instructions !== undefined ? { instructions: p.instructions } : {}),
    ...(p.summary !== undefined ? { summary: p.summary } : {}),
    ...(p.pinned !== undefined ? { pinned: p.pinned } : {}),
    ...(typeof p.archived === "boolean" ? { archived: p.archived } : {}),
    ...(Array.isArray(p.memoryLinks) ? { memoryLinks: p.memoryLinks } : {}),
    ...(Array.isArray(p.documents) ? { documents: p.documents } : {}),
    ...(Array.isArray(p.readOnlyPaths) ? { readOnlyPaths: p.readOnlyPaths } : {}),
    ...(p.design !== undefined ? { design: p.design } : {}),
    ...(typeof p.designSystem === "string" || p.designSystem === null
      ? { designSystem: p.designSystem }
      : {})
  });
  context.broadcastSessionListUpdated();
  return { project };
}

export async function handleOpenChatProject(
  context: SessionProcessorContext,
  params: unknown
): Promise<unknown> {
  const { deps } = context;
  const { projectId, sessionId } = (params ?? {}) as {
    projectId?: unknown;
    sessionId?: unknown;
  };
  if (typeof projectId !== "string" || !projectId.trim()) return designFailure("invalid_params");
  if (!deps.openChatProject) return designFailure("unavailable");
  const result = await deps.openChatProject({
    projectId: projectId.trim(),
    ...(typeof sessionId === "string" && sessionId.trim() ? { sessionId: sessionId.trim() } : {})
  });
  if (result.success) {
    // The listing follows the served project; the focused chat changed.
    context.broadcastSessionListUpdated();
    context.broadcastState?.();
  }
  return typedFailure(result);
}

export async function handleCreateDesignSystemSetupProject(
  context: SessionProcessorContext,
  params: unknown
): Promise<unknown> {
  const { deps } = context;
  if (!deps.createDesignSystemSetupProject) {
    return { success: false, warnings: [], error: "not available" };
  }
  const p = (params ?? {}) as Record<string, unknown>;
  const list = (value: unknown): string[] =>
    Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
  const text = (key: string): Record<string, string> => {
    const value = p[key];
    return typeof value === "string" && value.trim() ? { [key]: value } : {};
  };
  const result = await deps.createDesignSystemSetupProject({
    name: typeof p.name === "string" ? p.name : "",
    ...text("blurb"),
    ...text("notes"),
    ...text("icon"),
    ...text("color"),
    githubUrls: list(p.githubUrls),
    urls: list(p.urls),
    folders: list(p.folders),
    figFiles: list(p.figFiles),
    officeFiles: list(p.officeFiles),
    assetFiles: list(p.assetFiles)
  });
  if (result.success) context.broadcastSessionListUpdated();
  return result;
}

export function handleMarkChatProjectViewed(
  context: SessionProcessorContext,
  params: unknown
): unknown {
  const { deps } = context;
  const { projectId } = (params ?? {}) as { projectId?: unknown };
  if (typeof projectId !== "string" || !projectId.trim()) {
    return { success: false, error: "projectId is required" };
  }
  if (!deps.markChatProjectViewed) {
    return { success: false, error: "not available" };
  }
  const project = deps.markChatProjectViewed(projectId.trim());
  if (!project) return { success: false, error: "unknown project" };
  // Listings carry `lastViewedAt`: every client re-reads them on this signal.
  context.broadcastSessionListUpdated();
  return { success: true, project };
}

export function handleReorderChatProjects(
  context: SessionProcessorContext,
  params: unknown
): unknown {
  const { deps } = context;
  const { ids } = (params ?? {}) as { ids?: unknown };
  if (!Array.isArray(ids)) return { success: false, error: "ids is required" };
  if (!deps.reorderChatProjects) return { success: false, error: "not available" };
  const order = deps.reorderChatProjects(ids.filter((id): id is string => typeof id === "string"));
  context.broadcastSessionListUpdated();
  return { success: true, order };
}

export function handleGetChatProject(context: SessionProcessorContext, params: unknown): unknown {
  const { deps } = context;
  if (!deps.getChatProject) return { project: null };
  const { id } = (params ?? {}) as { id?: string };
  if (!id?.trim()) throw new Error("project id is required");
  return { project: deps.getChatProject(id) };
}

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
