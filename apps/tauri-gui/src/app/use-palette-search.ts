/**
 * The ⌘K palette's two reads. `usePaletteSearch`: the debounced
 * `searchEverything` call (`fresh` once per opening and after a refresh, so
 * keystrokes and tab changes reuse the runtime's listing snapshot; stale
 * answers are dropped) with the totals of the last "All" answer.
 * `usePaletteAutomations`: the user's automations, listed once per opening for
 * the Automations group (the same listing the Automations page reads).
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { createAgentsApi } from "../application/agents-api.js";
import type { ChatStore } from "../application/chat-store.js";
import type { AgentView } from "../domain/agents.js";
import {
  EMPTY_SEARCH_RESULT,
  readSearchResult,
  searchParams,
  type SearchKind,
  type SearchResult,
  type SearchScope
} from "../features/search/search-palette-model.js";
import type { SearchInventory } from "../features/search/search-palette-inventory.js";
import { rememberTotals, type TotalsMemory } from "../features/search/search-palette-totals.js";
import { uiText } from "../i18n/ui-text.js";

/** Keystrokes settle before a request; the opening request goes at once. @provenance design */
const SEARCH_DEBOUNCE_MS = 120;

export interface PaletteSearch {
  result: SearchResult;
  searching: boolean;
  error: string | null;
  totals: TotalsMemory | null;
  /** What exists, from the last answer that carried it; it stays across queries of one opening. */
  inventory: SearchInventory | null;
  /** Asks again for the same query, from a fresh listing (after Archive / Restore, or "Try again"). */
  refresh: () => void;
  /** A new opening: nothing of the last one stays. */
  reset: () => void;
  /** The palette closed: an answer still on its way is dropped. */
  stop: () => void;
}

export function usePaletteSearch(
  chatStore: ChatStore,
  active: boolean,
  request: { query: string; scope: SearchScope; kind: SearchKind }
): PaletteSearch {
  const { query, scope, kind } = request;
  const [result, setResult] = useState<SearchResult>(EMPTY_SEARCH_RESULT);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [totals, setTotals] = useState<TotalsMemory | null>(null);
  const [inventory, setInventory] = useState<SearchInventory | null>(null);
  const [refreshes, setRefreshes] = useState(0);
  const latest = useRef(0);
  const fresh = useRef(true);

  const refresh = useCallback(() => {
    fresh.current = true;
    setRefreshes((count) => count + 1);
  }, []);
  const reset = useCallback(() => {
    fresh.current = true;
    setResult(EMPTY_SEARCH_RESULT);
    setTotals(null);
    setInventory(null);
    setError(null);
  }, []);
  const stop = useCallback(() => {
    latest.current += 1;
    setSearching(false);
  }, []);

  useEffect(() => {
    if (!active) return;
    const id = ++latest.current;
    const opening = fresh.current;
    fresh.current = false;
    setSearching(true);
    const timer = window.setTimeout(
      () => {
        void chatStore
          .executeRaw("searchEverything", searchParams({ query, scope, kind, fresh: opening }))
          .then((outcome) => {
            if (id !== latest.current) return;
            setSearching(false);
            const read = outcome.kind === "ok" ? readSearchResult(outcome.result) : null;
            if (!read) {
              setError(outcome.kind === "ok" ? uiText("nav.search.unavailable") : outcome.message);
              return;
            }
            setResult(read);
            if (read.inventory) setInventory(read.inventory);
            setTotals((previous) => rememberTotals(previous, { query, scope, kind }, read));
            setError(null);
          });
      },
      opening ? 0 : SEARCH_DEBOUNCE_MS
    );
    return () => window.clearTimeout(timer);
  }, [active, query, scope, kind, refreshes, chatStore]);

  return { result, searching, error, totals, inventory, refresh, reset, stop };
}

/** The automations a palette opening can match: every project's in the Chat tab, the workspace's in Code. */
export function usePaletteAutomations(
  chatStore: ChatStore,
  active: boolean,
  allProjects: boolean
): AgentView[] {
  const [agents, setAgents] = useState<AgentView[]>([]);
  useEffect(() => {
    if (!active) {
      setAgents([]);
      return;
    }
    let current = true;
    const api = createAgentsApi((method, params, options) =>
      chatStore.executeRaw(method, params, options)
    );
    void (allProjects ? api.listAll() : api.list(null)).then((outcome) => {
      if (current && outcome.ok) setAgents(outcome.value.agents);
    });
    return () => {
      current = false;
    };
  }, [chatStore, active, allProjects]);
  return agents;
}
