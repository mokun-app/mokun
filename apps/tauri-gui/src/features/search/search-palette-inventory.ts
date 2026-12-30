/**
 * What the palette offers (pure). The runtime reports what exists
 * (`inventory` of `searchEverything`, `searchInventory` in
 * `agent/global-search-scope.ts`); this module narrows the client's own scope
 * list and kind tabs to it. Unknown (before the first answer, an older
 * runtime): everything is offered. Swift twin: `GlobalSearchInventory`.
 */

import { isRecord } from "../../domain/is-record.js";
import {
  SEARCH_KINDS,
  type SearchHit,
  type SearchKind,
  type SearchScope
} from "./search-palette-model.js";

export interface SearchInventory {
  scopes: readonly SearchScope[];
  kinds: readonly SearchHit["kind"][];
}

export function readInventory(value: unknown): SearchInventory | null {
  if (!isRecord(value)) return null;
  const { scopes, kinds } = value;
  if (!Array.isArray(scopes) || !Array.isArray(kinds)) return null;
  return {
    scopes: (["all", "workspace", "archived"] as const).filter((s) => scopes.includes(s)),
    kinds: (["chat", "project", "artifact"] as const).filter((k) => kinds.includes(k))
  };
}

/** The scopes to offer: the client's own list narrowed to the inventory; never empty. */
export function offeredScopes(
  base: readonly SearchScope[],
  inventory: SearchInventory | null
): SearchScope[] {
  if (!inventory) return [...base];
  const offered = base.filter((scope) => inventory.scopes.includes(scope));
  return offered.length > 0 ? offered : [...base];
}

/** A scope no longer offered falls back to the first one that is. */
export function shownScopeOf(scope: SearchScope, offered: readonly SearchScope[]): SearchScope {
  return offered.includes(scope) ? scope : (offered[0] ?? "all");
}

/** A single scope is no choice: the control only shows from two. */
export function scopeControlShown(offered: readonly SearchScope[]): boolean {
  return offered.length >= 2;
}

/** The kind tabs to show: "All" plus the kinds that exist; none below two kinds. */
export function offeredKinds(inventory: SearchInventory | null): readonly SearchKind[] {
  if (!inventory) return SEARCH_KINDS;
  if (inventory.kinds.length < 2) return [];
  return ["all", ...inventory.kinds];
}

/** The selected tab when it is still offered, else "All". */
export function shownKindOf(kind: SearchKind, offered: readonly SearchKind[]): SearchKind {
  return offered.includes(kind) ? kind : "all";
}

/**
 * What the palette shows for a selection: the offered scopes and tabs, and the
 * scope and tab actually searched (a choice that is not offered falls back; the
 * archive only holds chats, so it has no tab).
 */
export function paletteOffers(
  baseScopes: readonly SearchScope[],
  inventory: SearchInventory | null,
  scope: SearchScope,
  kind: SearchKind,
  linesOffered = false
): {
  scopes: SearchScope[];
  kinds: readonly SearchKind[];
  shownScope: SearchScope;
  shownKind: SearchKind;
} {
  const scopes = offeredScopes(baseScopes, inventory);
  const listed = offeredKinds(inventory);
  // The "In files" tab needs "All" beside it, even where the listing alone would have no tabs.
  const kinds: readonly SearchKind[] = linesOffered
    ? [...(listed.length > 0 ? listed : ["all" as const, ...(inventory?.kinds ?? [])]), "lines"]
    : listed;
  const shownScope = shownScopeOf(scope, scopes);
  return {
    scopes,
    kinds,
    shownScope,
    shownKind: shownScope === "archived" ? "all" : shownKindOf(kind, kinds)
  };
}
