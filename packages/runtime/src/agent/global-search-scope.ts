/**
 * Scope and kind filters of the global search: which chats a request may see
 * and which result groups it pays for. Parsing is lenient (unknown values drop).
 */

export type GlobalSearchKind = "chat" | "project" | "artifact";

/**
 * - `all`: every chat project's chats plus the served code workspace's.
 * - `workspace`: the chats of the workspace the runtime serves, nothing else.
 * - `archived`: archived chats only, across every project.
 */
export type GlobalSearchScope = "all" | "workspace" | "archived";

export const GLOBAL_SEARCH_KINDS: readonly GlobalSearchKind[] = ["chat", "project", "artifact"];
const SCOPES: readonly GlobalSearchScope[] = ["all", "workspace", "archived"];

export function readGlobalSearchScope(raw: unknown): GlobalSearchScope {
  return SCOPES.find((scope) => scope === raw) ?? "all";
}

/** The known kinds a request names, in catalog order; empty when none survive. */
export function readGlobalSearchKinds(raw: unknown): GlobalSearchKind[] {
  if (!Array.isArray(raw)) return [];
  return GLOBAL_SEARCH_KINDS.filter((kind) => raw.includes(kind));
}

export interface ScopableChat {
  meta: { archivedAt?: number };
  /** The chat's workspace is the one the runtime serves. */
  served: boolean;
}

export function chatsInScope<T extends ScopableChat>(
  chats: readonly T[],
  scope: GlobalSearchScope
): T[] {
  if (scope === "workspace") return chats.filter((chat) => chat.served);
  if (scope === "archived") return chats.filter((chat) => chat.meta.archivedAt !== undefined);
  return [...chats];
}

/** An empty query lists live chats; the archived scope lists the archive itself. */
export function recentChatsInScope<T extends ScopableChat>(
  chats: readonly T[],
  scope: GlobalSearchScope
): T[] {
  return scope === "archived"
    ? [...chats]
    : chats.filter((chat) => chat.meta.archivedAt === undefined);
}

export interface GlobalSearchInventory {
  /** The scopes worth offering, in catalog order; one entry means there is nothing to switch. */
  scopes: GlobalSearchScope[];
  /** The kinds worth offering in the requested scope, in catalog order. */
  kinds: GlobalSearchKind[];
}

export interface InventoryFacts {
  chats: readonly ScopableChat[];
  projects: ReadonlyArray<{ id: string; isSharedChatSpace?: boolean }>;
  /** The chat project whose root is the served workspace. */
  servedProjectId: string | null;
  /** The runtime serves a workspace at all. */
  hasServedWorkspace: boolean;
  /** The requested scope lists at least one artifact. */
  hasArtifacts: boolean;
}

/**
 * What exists, independent of the query — clients offer only this:
 * - `archived` needs an archived chat.
 * - `workspace` needs a served workspace; `all` then needs something outside it
 *   (another project or a chat of another project), else it equals `workspace`.
 *   Without a served workspace `all` is the base scope.
 * - `project` needs a project that is neither the served one nor the shared
 *   chat space (that alone counts as no projects) and only exists in `all`.
 * - `chat` and `artifact` need one of them in the requested scope.
 */
export function searchInventory(
  facts: InventoryFacts,
  scope: GlobalSearchScope
): GlobalSearchInventory {
  const scopes: GlobalSearchScope[] = [];
  const outside =
    facts.projects.some((project) => project.id !== facts.servedProjectId) ||
    facts.chats.some((chat) => !chat.served);
  if (!facts.hasServedWorkspace || outside) scopes.push("all");
  if (facts.hasServedWorkspace) scopes.push("workspace");
  if (facts.chats.some((chat) => chat.meta.archivedAt !== undefined)) scopes.push("archived");
  const kinds = GLOBAL_SEARCH_KINDS.filter((kind) => {
    if (kind === "chat") return chatsInScope(facts.chats, scope).length > 0;
    if (kind === "artifact") return facts.hasArtifacts;
    return (
      scope === "all" &&
      facts.projects.some(
        (project) => !project.isSharedChatSpace && project.id !== facts.servedProjectId
      )
    );
  });
  return { scopes, kinds };
}
