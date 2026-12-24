import type { IpcActionProcessor } from "../action-router.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { handleDeletedFilesAction } from "./deleted-files-processor.js";
import { handleKeptWorktreesAction } from "./kept-worktrees-processor.js";
import { handleProjectContextFilesAction } from "./project-context-files-processor.js";

/** The processors of a project's files beyond the chat-files catalog: marking In context, the recently-deleted store and kept sub-agent worktrees. */
export function projectFileProcessors(context: {
  deps: IpcServerDeps;
  broadcastSessionListUpdated(): void;
}): IpcActionProcessor[] {
  return [
    {
      name: "project-context-files",
      handle: (method, params) =>
        Promise.resolve(
          handleProjectContextFilesAction(
            {
              deps: context.deps,
              broadcastSessionListUpdated: () => context.broadcastSessionListUpdated()
            },
            method,
            params
          )
        )
    },
    {
      name: "deleted-files",
      handle: (method, params) =>
        Promise.resolve(handleDeletedFilesAction({ deps: context.deps }, method, params))
    },
    {
      name: "kept-worktrees",
      handle: (method, params) => handleKeptWorktreesAction({ deps: context.deps }, method, params)
    }
  ];
}
