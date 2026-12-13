/** What a project contributes to a session-list row (the host's classification of a session's folder). */
export interface SessionProjectClass {
  kind: "chat" | "code";
  projectId: string;
  projectName: string;
  icon?: string | undefined;
  color?: string | undefined;
  pinned?: boolean | undefined;
}

/** The project fields a row carries: the companion's and the host's tree rows share them. */
export function projectRowFields(c: SessionProjectClass, design: boolean | undefined) {
  return {
    projectId: c.projectId,
    projectName: c.projectName,
    kind: c.kind,
    ...(c.icon ? { projectIcon: c.icon } : {}),
    ...(c.color ? { projectColor: c.color } : {}),
    ...(c.pinned ? { projectPinned: true } : {}),
    ...(c.kind === "chat" && design ? { projectDesign: true } : {})
  };
}

/**
 * One row of the companion's chat list: the stored meta with its project's id and
 * name. A chat keeps its project's folder (the key the phone addresses the project
 * by); a code conversation is named by repo and branch only — no folder,
 * worktree or other Mac path is on its row.
 */
export function companionListRow<M extends { workspaceRoot?: string; worktreePath?: string }>(
  meta: M,
  c: SessionProjectClass,
  extra: { design?: boolean }
) {
  const { workspaceRoot, worktreePath: _worktree, ...rest } = meta;
  return {
    ...rest,
    ...(c.kind === "chat" && workspaceRoot ? { workspaceRoot } : {}),
    ...projectRowFields(c, extra.design)
  };
}
