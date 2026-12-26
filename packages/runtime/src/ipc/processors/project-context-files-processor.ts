import type { IpcServerDeps } from "../ipc-server-deps.js";
import type { IpcActionResult, IpcMethod } from "../protocol.js";
import { resolveLibraryDocument, setFileInContext } from "../../chat/project-documents.js";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";

const CONTEXT_FILE_METHODS: ReadonlySet<IpcMethod> = new Set<IpcMethod>([
  "setChatProjectFileInContext"
]);

/** Marking a project file In context (`chat/project-documents.ts`). Host only: it edits what every chat of the project reads. */
export function handleProjectContextFilesAction(
  context: { deps: IpcServerDeps; broadcastSessionListUpdated(): void },
  method: string,
  params: unknown
): IpcActionResult {
  if (!CONTEXT_FILE_METHODS.has(method as IpcMethod)) return { handled: false };
  const { deps } = context;
  const args = (params ?? {}) as Record<string, unknown>;
  const id = typeof args.id === "string" ? args.id.trim() : "";
  const ref = typeof args.ref === "string" ? args.ref : "";
  const root = id ? (deps.resolveChatProjectRootById?.(id) ?? null) : null;
  const refuse = (error: string): IpcActionResult => ({
    handled: true,
    result: { success: false, error }
  });
  if (!root) return refuse("project not found");
  if (typeof args.inContext !== "boolean") return refuse("inContext must be true or false");
  try {
    const result = setFileInContext(root, ref, args.inContext);
    if (!result.success) return refuse(result.error);
    if (result.changed) {
      void Promise.resolve(deps.refreshWorkspaceSummary?.(root)).catch((error: unknown) => {
        noteSuppressedError("project-context-files-processor.refresh", error, "best-effort");
      });
      const abs = resolveLibraryDocument(root, ref);
      if (abs) deps.notifyWorkspaceFilesChanged?.([abs]);
      context.broadcastSessionListUpdated();
    }
    return { handled: true, result: { success: true, inContext: result.inContext } };
  } catch (error) {
    return refuse(unknownErrorMessage(error, "setChatProjectFileInContext failed"));
  }
}
