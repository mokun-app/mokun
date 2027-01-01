/** State and calls of Skills → Plugins (Swift `ClaudePluginsViewModel`). */

import { useCallback, useEffect, useRef, useState } from "react";
import { showToast } from "../../application/toast-store.js";
import {
  choiceRows,
  isPluginAddress,
  offerRows,
  readInstalledPlugins,
  readMarketplaces,
  readPluginAnswer,
  readPluginUpdates,
  replacedVersion,
  type InstalledPlugins,
  type MarketplaceList,
  type OfferRow,
  type PluginChoice,
  type PluginPreview,
  type PluginRequest
} from "../../domain/claude-plugins.js";
import { readActionError } from "../../domain/setup-share.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";

/** `chatStore.executeRaw` reduced to the result value (throws on transport errors). */
export type PluginCall = (method: string, params?: unknown) => Promise<unknown>;

export interface OpenedPlugin {
  request: PluginRequest;
  preview: PluginPreview;
}

interface Lists extends InstalledPlugins, MarketplaceList {}

export interface ClaudePlugins {
  /** Null until the first answer. */
  lists: Lists | null;
  updates: ReadonlyMap<string, string>;
  /** The search words, or an address on GitHub. */
  query: string;
  setQuery: (query: string) => void;
  /** The marketplace shown; null shows all. */
  marketplace: string | null;
  showMarketplace: (name: string | null) => void;
  /** The address in the field, until its plugins are listed. */
  address: PluginRequest | null;
  choice: PluginChoice | null;
  rows: OfferRow[];
  opened: OpenedPlugin | null;
  /** What is being fetched, for the spinner in its row. */
  opening: PluginRequest | null;
  adding: boolean;
  setAdding: (adding: boolean) => void;
  busy: boolean;
  /** The marketplaces are being looked up; an empty list is not the answer yet. */
  looking: boolean;
  error: string | null;
  open: (request: PluginRequest) => void;
  close: () => void;
  install: (allowHooks: boolean) => void;
  setHooks: (name: string, allowed: boolean) => void;
  uninstall: (name: string) => void;
  refresh: () => void;
  addMarketplace: (url: string) => void;
  removeMarketplace: (name: string) => void;
}

const NO_UPDATES: ReadonlyMap<string, string> = new Map();

/** One call at a time decides `busy` and `error`; a failed answer throws its message. */
function usePluginWork(call: PluginCall) {
  const [pending, setPending] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const ask = useCallback(
    async (method: string, params?: unknown): Promise<unknown> => {
      const raw = await call(method, params);
      const failure = readActionError(raw, uiText("skills.plugins.failed"));
      if (failure) throw new Error(failure);
      return raw;
    },
    [call]
  );
  const run = useCallback((work: () => Promise<void>): void => {
    setPending((count) => count + 1);
    setError(null);
    void work()
      .catch((reason: unknown) => setError(unknownErrorMessage(reason)))
      .finally(() => setPending((count) => count - 1));
  }, []);
  const clearError = useCallback(() => setError(null), []);
  return { ask, run, busy: pending > 0, error, clearError };
}

/** The installed plugins, the marketplaces and, once the network answered, the newer versions. */
function usePluginLists({ ask, run }: Pick<ReturnType<typeof usePluginWork>, "ask" | "run">) {
  const [lists, setLists] = useState<Lists | null>(null);
  const [updates, setUpdates] = useState(NO_UPDATES);
  const [looking, setLooking] = useState(true);
  const reload = useCallback(async (): Promise<void> => {
    const [installed, marketplaces] = await Promise.all([
      ask("listMokunPlugins"),
      ask("listClaudeMarketplaces")
    ]);
    setLists({ ...readInstalledPlugins(installed), ...readMarketplaces(marketplaces) });
  }, [ask]);
  const check = useCallback(
    async (refresh: boolean) => {
      const found = readPluginUpdates(await ask("checkMokunPluginUpdates", { refresh }));
      setUpdates(found.updates);
      return found;
    },
    [ask]
  );
  useEffect(() => {
    const look = async (): Promise<void> => {
      if ((await check(false)).hasNewMarketplaces) await reload();
    };
    run(async () => {
      await reload();
      // Not awaited: the page does not wait for the network, and "Look for new plugins" names a failure.
      void look()
        .catch(() => setUpdates(NO_UPDATES))
        .finally(() => setLooking(false));
    });
  }, [check, reload, run]);
  return { lists, updates, looking, reload, check };
}

type Work = ReturnType<typeof usePluginWork>;
type PluginLists = ReturnType<typeof usePluginLists>;

/** The field and the marketplace menu: which plugins the page offers. */
function usePluginSearch(lists: Lists | null) {
  const [query, setQueryText] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const [choice, setChoice] = useState<PluginChoice | null>(null);
  const current = useRef("");
  const setQuery = (next: string): void => {
    current.current = next;
    setQueryText(next);
    setChoice(null);
  };
  const words = query.trim();
  const address = !choice && isPluginAddress(words) ? { url: words } : null;
  const marketplaces = lists?.marketplaces ?? [];
  const marketplace = marketplaces.some(({ name }) => name === picked) ? picked : null;
  const found = choice ? choiceRows(choice) : offerRows(marketplaces, marketplace, words);
  const rows = address ? [] : found;
  /** The list an address answered with, unless the field has moved on since `asked`. */
  const showChoice = (next: PluginChoice, asked: string): void => {
    if (current.current === asked) setChoice(next);
  };
  return {
    shown: { query, setQuery, marketplace, showMarketplace: setPicked, address, choice, rows },
    showChoice,
    asked: () => current.current
  };
}

/** Looking at one plugin and installing it. */
function useOpenedPlugin(
  { ask, run, clearError }: Work,
  { reload }: PluginLists,
  search: ReturnType<typeof usePluginSearch>
) {
  const [opened, setOpened] = useState<OpenedPlugin | null>(null);
  const [opening, setOpening] = useState<PluginRequest | null>(null);
  const open = (request: PluginRequest): void => {
    if (opening) return;
    const asked = search.asked();
    setOpening(request);
    run(async () => {
      try {
        const answer = readPluginAnswer(await ask("previewClaudePlugin", request));
        if (!answer) throw new Error(uiText("skills.plugins.failed"));
        if ("preview" in answer) setOpened({ request, preview: answer.preview });
        else search.showChoice(answer.choice, asked);
      } finally {
        setOpening(null);
      }
    });
  };
  const close = (): void => {
    clearError();
    setOpened(null);
  };
  const install = (allowHooks: boolean): void => {
    if (!opened) return;
    const { request, preview } = opened;
    const expectedDigest = preview.digest;
    run(async () => {
      await ask("installClaudePlugin", { ...request, expectedDigest, allowHooks });
      setOpened(null);
      search.shown.setQuery("");
      await reload();
      const key = replacedVersion(preview) ? "updated" : "installedToast";
      showToast(uiText(`skills.plugins.${key}`, { name: preview.name }), { isError: false });
    });
  };
  return { opened, opening, open, close, install };
}

/** Changes to what is installed and to the marketplaces. */
function pluginActions(
  { ask, run }: Work,
  { reload, check }: PluginLists,
  added: (marketplace: string | null) => void
) {
  const change = (method: string, params: Record<string, unknown>): void =>
    run(async () => {
      await ask(method, params);
      await reload();
    });
  return {
    setHooks: (name: string, allowed: boolean) => change("setMokunPluginHooks", { name, allowed }),
    uninstall: (name: string) => change("uninstallMokunPlugin", { name }),
    removeMarketplace: (name: string) => change("removeClaudeMarketplace", { name }),
    refresh: () =>
      run(async () => {
        const { updates: newer, failed } = await check(true);
        await reload();
        const [name] = failed;
        if (name) showToast(uiText("skills.plugins.checkFailed", { name }), { isError: true });
        else if (newer.size === 0) showToast(uiText("skills.plugins.upToDate"), { isError: false });
      }),
    addMarketplace: (url: string) =>
      run(async () => {
        const raw = (await ask("addClaudeMarketplace", { url })) as { name?: unknown };
        await reload();
        added(typeof raw.name === "string" ? raw.name : null);
      })
  };
}

export function useClaudePlugins(call: PluginCall): ClaudePlugins {
  const work = usePluginWork(call);
  const lists = usePluginLists(work);
  const search = usePluginSearch(lists.lists);
  const [adding, setAdding] = useState(false);
  const actions = pluginActions(work, lists, (marketplace) => {
    setAdding(false);
    search.shown.setQuery("");
    search.shown.showMarketplace(marketplace);
  });
  return {
    lists: lists.lists,
    updates: lists.updates,
    looking: lists.looking,
    ...search.shown,
    ...useOpenedPlugin(work, lists, search),
    ...actions,
    adding,
    setAdding: (next) => {
      work.clearError();
      setAdding(next);
    },
    busy: work.busy,
    error: work.error
  };
}
