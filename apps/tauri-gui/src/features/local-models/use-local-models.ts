/**
 * The local models of one screen and the actions on them, shared by the
 * onboarding and Settings › Providers. Engine, downloads and suggestions come
 * with the runtime's state; the library is read when something changed.
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type {
  LocalDownloadRow,
  LocalEngineStatus,
  LocalLibraryView,
  LocalModelChoices,
  LocalModelRow,
  ModelFolderUse
} from "@mokun/runtime/ipc/browser";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import {
  changeLocalEngine,
  chooseLocalModel,
  type HubAccountStep,
  type LocalEngineChoices,
  type LocalModelActions,
  type LocalModelPorts
} from "./local-model-actions.js";
import { downloadStands, localModelOffer, type LocalModelOffer } from "./local-model-offer.js";
import { useModelMakers, type ModelMakers } from "./use-model-makers.js";

export interface LocalModelsInput {
  status: LocalEngineStatus | null;
  actions: LocalModelActions;
  ports: LocalModelPorts;
  /** The local model chats run on. */
  inUse: string | null;
  /** The screen that needs the models is up and the runtime answers. */
  active: boolean;
  /** Reads the settings on screen again. */
  onSettingsChanged: () => void;
}

export interface LocalModels {
  makers: ModelMakers;
  actions: LocalModelActions;
  status: LocalEngineStatus | null;
  library: LocalLibraryView | null;
  loading: boolean;
  offer: LocalModelOffer | null;
  /** Why the last action did not work. */
  error: string | null;
  /** What that action was for: a model, a repository, a folder. */
  errorId: string | null;
  /** Why the models could not be read. */
  loadError: string | null;
  /** The model or repository an action is running for. */
  busyId: string | null;
  prefersSmaller: boolean;
  setPrefersSmaller: (smaller: boolean) => void;
  /** Reads the library and asks for a suggestion. */
  prepare: () => void;
  download: (repo: string, version: string) => Promise<boolean>;
  pauseOrResume: (download: LocalDownloadRow) => void;
  cancel: (download: LocalDownloadRow) => void;
  remove: (id: string) => void;
  unload: () => void;
  clearSaved: () => void;
  /** Signs in or out at Hugging Face, for this repository where there is one. */
  changeHubAccount: (step: HubAccountStep, repo?: string) => void;
  use: (id: string) => Promise<boolean>;
  /** Asks for the folder new models go to, or for one more to look in; answers whether one was taken. */
  chooseFolder: (use: "downloads" | "search") => Promise<boolean>;
  useFolder: (path: string, use: ModelFolderUse) => Promise<boolean>;
  /** Shows it in the file manager. */
  openFolder: (path: string) => void;
  /** Shows a model's file in the file manager. */
  showFile: (model: LocalModelRow) => void;
  setUseOtherApps: (on: boolean) => void;
  /** Saves these choices for a model; `fetch` is the version they are for when it is not here yet. */
  customize: (
    id: string,
    choices: LocalModelChoices,
    fetch: { repo: string; version: string } | null
  ) => Promise<boolean>;
  /** Takes these engines out of the hint for good. */
  hideEngines: (ids: readonly string[]) => void;
  chooseEngineFile: () => void;
  useOwnEngine: () => void;
}

const NO_DOWNLOADS: LocalDownloadRow[] = [];
/** The id of actions that belong to the engine, not to one model. */
const ENGINE = "";

interface LibraryState {
  library: LocalLibraryView | null;
  loading: boolean;
  loadError: string | null;
  arriving: LocalDownloadRow | null;
  load: () => Promise<void>;
}

/** The library, read again when a download has left the list. */
function useLibrary(actions: LocalModelActions, downloads: readonly LocalDownloadRow[]) {
  const [library, setLibrary] = useState<LocalLibraryView | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [arriving, setArriving] = useState<LocalDownloadRow | null>(null);
  const round = useRef(0);
  const followed = useRef(downloads);

  const load = useCallback(async (): Promise<void> => {
    round.current += 1;
    const mine = round.current;
    setLoading(true);
    let failure: string | null = null;
    const answer = await actions.library().catch((cause: unknown) => {
      failure = unknownErrorMessage(cause);
      return null;
    });
    if (mine !== round.current) return;
    if (answer) setLibrary(answer);
    setLoadError(failure);
    setArriving(null);
    setLoading(false);
  }, [actions]);

  // Before the paint: the card goes from the download to the model without the suggestion between.
  useLayoutEffect(() => {
    const left = followed.current.find((old) => !downloads.some((row) => row.id === old.id));
    followed.current = downloads;
    if (!left) return;
    setArriving(left);
    void load();
  }, [downloads, load]);

  return { library, loading, loadError, arriving, load } satisfies LibraryState;
}

export function useLocalModels(input: LocalModelsInput): LocalModels {
  const { status, actions, active } = input;
  const { library, loading, loadError, arriving, load } = useLibrary(
    actions,
    status?.downloads ?? NO_DOWNLOADS
  );
  const makers = useModelMakers(actions.makers);
  const [failure, setFailure] = useState<{ id: string; text: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [prefersSmaller, setPrefersSmaller] = useState(false);

  const prepare = useCallback(() => {
    void load();
    // The answer arrives with the state, as `failed` when the hub cannot be reached.
    void actions.suggest().catch(() => undefined);
  }, [actions, load]);

  const ready = active && status !== null;
  useEffect(() => {
    if (ready) prepare();
  }, [ready, prepare]);
  // Files may have been put into a folder while the user was in another app.
  useEffect(() => {
    if (!ready) return;
    const lookAgain = (): void => void load();
    window.addEventListener("focus", lookAgain);
    return () => window.removeEventListener("focus", lookAgain);
  }, [ready, load]);

  const act = async (id: string, work: () => Promise<void>): Promise<boolean> => {
    setBusyId(id);
    setFailure(null);
    try {
      await work();
      return true;
    } catch (cause) {
      setFailure({ id, text: unknownErrorMessage(cause) });
      return false;
    } finally {
      setBusyId(null);
    }
  };
  const changeFrom = (next: (saved: LocalEngineChoices) => LocalEngineChoices): Promise<boolean> =>
    act(ENGINE, async () => {
      await changeLocalEngine(input.ports, next);
      input.onSettingsChanged();
      await load();
    });
  const change = (choices: LocalEngineChoices): Promise<boolean> => changeFrom(() => choices);
  const pick = (
    ask: () => Promise<string | null>,
    take: (picked: string) => Promise<boolean>
  ): Promise<boolean> =>
    ask().then(
      (picked) => (picked ? take(picked) : false),
      (cause: unknown) => {
        setFailure({ id: ENGINE, text: unknownErrorMessage(cause) });
        return false;
      }
    );
  const changeFolders = (id: string, work: () => Promise<void>): Promise<boolean> =>
    act(id, async () => {
      await work();
      input.onSettingsChanged();
      await load();
    });

  return {
    makers,
    actions,
    status,
    library,
    loading,
    offer: localModelOffer({ status, library, arriving, inUse: input.inUse, prefersSmaller }),
    error: failure?.text ?? null,
    errorId: failure?.id ?? null,
    loadError,
    busyId,
    prefersSmaller,
    setPrefersSmaller,
    prepare,
    download: (repo, version) => act(repo, () => actions.download(repo, version)),
    pauseOrResume: (download) =>
      void act(download.id, () =>
        actions.changeDownload(downloadStands(download) ? "resume" : "pause", download.id)
      ),
    cancel: (download) =>
      void act(download.id, () => actions.changeDownload("cancel", download.id)),
    remove: (id) =>
      void act(id, async () => {
        await actions.remove(id);
        input.onSettingsChanged();
        await load();
      }),
    unload: () => void act(ENGINE, actions.unload),
    clearSaved: () =>
      void act(ENGINE, async () => {
        await actions.clearSaved();
        await load();
      }),
    changeHubAccount: (step, repo = ENGINE) => void act(repo, () => actions.changeHubAccount(step)),
    use: (id) =>
      act(id, async () => {
        await chooseLocalModel(input.ports, id);
        input.onSettingsChanged();
      }),
    customize: (id, choices, fetch) =>
      act(id, async () => {
        await actions.customize(id, choices);
        if (fetch) await actions.download(fetch.repo, fetch.version);
        input.onSettingsChanged();
        await load();
      }),
    hideEngines: (ids) =>
      void changeFrom(({ hiddenEngines = [] }) => ({ hiddenEngines: [...hiddenEngines, ...ids] })),
    chooseFolder: (use) =>
      pick(
        () => actions.pickFolder(use),
        (grantId) => changeFolders(ENGINE, () => actions.takeFolder(grantId, use))
      ),
    useFolder: (path, use) => changeFolders(path, () => actions.useFolder(path, use)),
    openFolder: (path) => void act(path, () => actions.openFolder(path)),
    showFile: ({ id, file }) => void act(id, () => actions.showFile(file)),
    chooseEngineFile: () =>
      void pick(actions.pickEngineFile, (engineFile) => change({ engineFile })),
    useOwnEngine: () => void change({ engineFile: undefined }),
    setUseOtherApps: (on) => void change({ useOtherAppsModels: on })
  };
}
