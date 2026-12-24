/**
 * "Find models": the results of a search on Hugging Face, or good picks for
 * this computer without one, and the versions of the selected repository. The
 * versions show at once; what each needs here follows.
 */

import { useEffect, useRef, useState } from "react";
import type {
  HubAccountStatus,
  LocalPacking,
  LocalRepositoryView,
  LocalSearchRow,
  LocalVersionRow
} from "@mokun/runtime/ipc/browser";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import type { LocalModelActions } from "./local-model-actions.js";

/** Long enough not to ask for every letter. @provenance design */
const TYPING_PAUSE_MS = 400;

interface VersionsState {
  repo: string | null;
  repository: LocalRepositoryView | null;
  measuring: boolean;
  error: string | null;
  showsAll: boolean;
  /** The version the user picked. */
  chosen: string | null;
}

const NO_VERSIONS: VersionsState = {
  repo: null,
  repository: null,
  measuring: false,
  error: null,
  showsAll: false,
  chosen: null
};

export interface FindModels {
  query: string;
  setQuery: (query: string) => void;
  onlyFitting: boolean;
  setOnlyFitting: (only: boolean) => void;
  searching: boolean;
  searchError: string | null;
  searchAgain: () => void;
  /** The results belong to words, not to an empty field. */
  isAnswer: boolean;
  /** Something was found, maybe nothing that fits. */
  hasResults: boolean;
  shown: LocalSearchRow[];
  selected: LocalSearchRow | null;
  select: (repo: string) => void;
  /** Where the selected model's files come from; the row names its most used one. */
  repo: string | null;
  packing: LocalPacking | null;
  takeFrom: (repo: string) => void;
  repository: LocalRepositoryView | null;
  measuring: boolean;
  versionsError: string | null;
  /** The few versions that differ noticeably, or all of them. */
  versions: LocalVersionRow[];
  version: LocalVersionRow | null;
  chooseVersion: (version: string) => void;
  showsAll: boolean;
  setShowsAll: (all: boolean) => void;
}

function useSearch(search: LocalModelActions["search"], query: string) {
  const [answer, setAnswer] = useState<{ words: string; models: LocalSearchRow[] }>({
    words: "",
    models: []
  });
  const [searching, setSearching] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const typed = useRef(false);

  useEffect(() => {
    let cancelled = false;
    const words = query.trim();
    const ask = async (): Promise<void> => {
      setSearching(true);
      setError(null);
      try {
        const models = await search(words);
        if (!cancelled) setAnswer({ words, models });
      } catch (cause) {
        if (cancelled) return;
        // Those of the words before would pass for the answer to these.
        setAnswer({ words, models: [] });
        setError(unknownErrorMessage(cause));
      } finally {
        if (!cancelled) setSearching(false);
      }
    };
    const timer = setTimeout(() => void ask(), typed.current ? TYPING_PAUSE_MS : 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, search, round]);

  return {
    answer,
    searching,
    error,
    again: () => setRound((count) => count + 1),
    onType: () => (typed.current = true)
  };
}

/** The version the button acts on: the user's, else the recommended one, else the smallest that was measured. */
function selectedVersion(state: VersionsState): LocalVersionRow | null {
  const { repository } = state;
  if (!repository) return null;
  const wanted = state.chosen ?? repository.recommended;
  if (wanted) return repository.versions.find((row) => row.version === wanted) ?? null;
  if (!repository.versions.some((row) => row.fit)) return null;
  return bySize(repository.versions.filter((row) => row.main))[0] ?? null;
}

const bySize = (rows: readonly LocalVersionRow[]): LocalVersionRow[] =>
  [...rows].sort((a, b) => a.downloadBytes - b.downloadBytes);

/** The versions of a repository, read again with every attempt; what is known stays until the answer is there. */
function useVersions(read: LocalModelActions["versions"], repo: string | null, attempt: string) {
  const [state, setState] = useState(NO_VERSIONS);

  useEffect(() => {
    if (!repo) return;
    let cancelled = false;
    const update = (change: Partial<VersionsState>): void => {
      if (!cancelled) setState((current) => ({ ...current, ...change }));
    };
    setState((current) => ({
      ...(current.repo === repo && current.repository ? current : { ...NO_VERSIONS, repo }),
      measuring: true
    }));
    void (async () => {
      try {
        for (const measure of [false, true]) {
          const repository = await read(repo, measure);
          if (cancelled) return;
          update({ repository });
          if (repository.gated) break;
        }
      } catch (cause) {
        const error = unknownErrorMessage(cause);
        // With the versions there, only what they need here stays open.
        if (!cancelled) setState((state) => (state.repository ? state : { ...state, error }));
      }
      update({ measuring: false });
    })();
    return () => {
      cancelled = true;
    };
  }, [repo, read, attempt]);

  // Between two repositories the state still belongs to the first.
  return { state: state.repo === repo ? state : NO_VERSIONS, setState };
}

export function useFindModels(
  actions: Pick<LocalModelActions, "search" | "versions">,
  account: HubAccountStatus | undefined
): FindModels {
  const [query, setQuery] = useState("");
  const [onlyFitting, setOnlyFitting] = useState(true);
  const [picked, setPicked] = useState<string | null>(null);
  const [source, setSource] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const { answer, searching, error, again, onType } = useSearch(actions.search, query);

  const shown = onlyFitting ? answer.models.filter((row) => row.fit !== "tooLarge") : answer.models;
  const selected = shown.find((row) => row.repo === picked) ?? shown[0] ?? null;
  // A source of the model selected before is none of this one's.
  const packing =
    selected?.packings.find(({ repo }) => repo === source) ?? selected?.packings[0] ?? null;
  const repo = packing?.repo ?? selected?.repo ?? null;
  const { state, setState } = useVersions(
    actions.versions,
    repo,
    `${attempt} ${account?.state === "signed-in"}`
  );
  const waitsForAgreement = state.repository?.gated === true;
  // The agreement is given in the browser.
  useEffect(() => {
    if (!waitsForAgreement) return;
    const lookAgain = (): void => setAttempt((count) => count + 1);
    window.addEventListener("focus", lookAgain);
    return () => window.removeEventListener("focus", lookAgain);
  }, [waitsForAgreement]);
  const version = selectedVersion(state);
  const all = bySize(state.repository?.versions ?? []);

  return {
    query,
    setQuery: (next) => {
      onType();
      setQuery(next);
    },
    onlyFitting,
    setOnlyFitting,
    searching,
    searchError: error,
    searchAgain: again,
    isAnswer: answer.words !== "",
    hasResults: answer.models.length > 0,
    shown,
    selected,
    repo,
    packing,
    takeFrom: setSource,
    select: (row) => {
      setPicked(row);
      // The same row again after an error asks once more.
      if (state.error) setAttempt((count) => count + 1);
    },
    repository: state.repository,
    measuring: state.measuring,
    versionsError: state.error,
    versions: state.showsAll
      ? all
      : all.filter((row) => row.main || row.version === version?.version),
    version,
    chooseVersion: (chosen) => setState((current) => ({ ...current, chosen })),
    showsAll: state.showsAll,
    setShowsAll: (showsAll) => setState((current) => ({ ...current, showsAll }))
  };
}
