import type { IpcServerDeps } from "../ipc-server-deps.js";
import { IPC_GLOBAL_SEARCH_METHODS, type IpcActionResult, type IpcMethod } from "../protocol.js";
import { emptyGlobalSearch, readGlobalSearchParams } from "../../agent/global-search.js";

/**
 * `searchEverything` — the ⌘K palette of every client. Not session-scoped: it
 * searches every chat project; the CLI wires `GlobalSearchService`
 * (`agent/global-search.ts`), a runtime without it answers empty groups.
 */
export async function handleGlobalSearchAction(
  context: { deps: IpcServerDeps },
  method: string,
  params: unknown
): Promise<IpcActionResult> {
  if (!IPC_GLOBAL_SEARCH_METHODS.has(method as IpcMethod)) return { handled: false };
  const search = readGlobalSearchParams(params);
  const result = context.deps.searchEverything
    ? await context.deps.searchEverything(search)
    : emptyGlobalSearch(search);
  return { handled: true, result };
}
