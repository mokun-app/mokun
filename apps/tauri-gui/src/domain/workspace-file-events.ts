/**
 * Client-local file identity events: the explorer announces renames/moves,
 * deletions and creations it performed (or undid) so editor tabs and the
 * Quick Open history follow the file instead of waiting for the disk watcher
 * (`workspaceFilesRevision`), which only says *that* something changed.
 */

export type WorkspaceFileEvent =
  | { kind: "renamed"; from: string; to: string }
  | { kind: "deleted"; path: string }
  | { kind: "created"; path: string; isDirectory: boolean };

export interface WorkspaceFileEvents {
  emit(event: WorkspaceFileEvent): void;
  subscribe(listener: (event: WorkspaceFileEvent) => void): () => void;
}

export function createWorkspaceFileEvents(): WorkspaceFileEvents {
  const listeners = new Set<(event: WorkspaceFileEvent) => void>();
  return {
    emit(event) {
      for (const listener of [...listeners]) listener(event);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }
  };
}
