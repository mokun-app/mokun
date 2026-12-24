/** The calls behind Mokun's own models (`IpcLocalModelMethods`); the app builds them in `local-model-ipc-actions.ts`. */

import type {
  HubMaker,
  LocalLibraryErrorCode,
  LocalLibraryView,
  LocalModelChoices,
  LocalModelSetup,
  LocalRepositoryView,
  LocalSearchRow,
  ModelFolderUse
} from "@mokun/runtime/ipc/browser";
import { uiText } from "../../i18n/ui-text.js";
import { withCheckedModels, type ProviderSetupPorts } from "../providers/provider-key-setup.js";
import { changeSettingsRecord } from "../settings/save-settings-patch.js";
import { asRecord } from "../../domain/is-record.js";
import type { SettingsRecord } from "../providers/provider-settings-model.js";

/** The wire id of Mokun's own engine among the providers. */
export const LOCAL_ENGINE_PROVIDER = "mokun";
export const LOCAL_ENGINE_NAME = "Mokun";
/** Where the models come from: a name, the same in every language. */
export const MODEL_HUB_NAME = "Hugging Face";

export type DownloadStep = "resume" | "pause" | "cancel";

export type HubAccountStep = "signIn" | "cancel" | "signOut";

export interface LocalModelActions {
  library: () => Promise<LocalLibraryView>;
  /** Starts looking for a suggestion; it arrives with the state. */
  suggest: () => Promise<void>;
  /** Empty words: good picks for this computer. */
  search: (words: string) => Promise<LocalSearchRow[]>;
  /** Names and logos of accounts on Hugging Face; those that did not answer are left out. */
  makers: (ids: string[]) => Promise<HubMaker[]>;
  versions: (repo: string, measure: boolean) => Promise<LocalRepositoryView>;
  download: (repo: string, version: string) => Promise<void>;
  changeDownload: (step: DownloadStep, id: string) => Promise<void>;
  remove: (id: string) => Promise<void>;
  unload: () => Promise<void>;
  /** Deletes what the engine has read and kept on disk. */
  clearSaved: () => Promise<void>;
  /** The sign-in at Hugging Face; how it goes comes with the state (`LocalEngineStatus.account`). */
  changeHubAccount: (step: HubAccountStep) => Promise<void>;
  /** What the engine printed before it failed. */
  log: () => Promise<string>;
  /** What a model comes to with these choices, or the saved ones; with `downloadBytes`, as another version of that size. */
  setup: (
    id: string,
    choices?: LocalModelChoices,
    downloadBytes?: number
  ) => Promise<LocalModelSetup>;
  customize: (id: string, choices: LocalModelChoices) => Promise<void>;
  /** The native folder dialog: a one-time grant for the folder, or null when it was closed. */
  pickFolder: (use: "downloads" | "search") => Promise<string | null>;
  /** Adds the granted folder to the list, or makes it the place for new models. */
  takeFolder: (grantId: string, use: "downloads" | "search") => Promise<void>;
  /** Makes a listed folder the place for new models, or takes it out of the list; no file moves. */
  useFolder: (path: string, use: ModelFolderUse) => Promise<void>;
  /** Shows a models folder in the file manager. */
  openFolder: (path: string) => Promise<void>;
  /** Shows a model's file in the file manager. */
  showFile: (file: string) => Promise<void>;
  /** The same for a `llama-server` of the user's own. */
  pickEngineFile: () => Promise<string | null>;
  /** Opens a page in the browser. */
  openPage: (url: string) => Promise<void>;
}

export type LocalModelsRefusalCode = LocalLibraryErrorCode | "unavailable";

function refusalText(code: LocalModelsRefusalCode): string {
  switch (code) {
    case "not-found":
      return uiText("localModels.failure.gone");
    case "gated":
      return uiText("localModels.failure.gated");
    case "busy":
      return uiText("localModels.failure.busy");
    case "unreachable":
      return uiText("localModels.failure.unreachable");
    case "unavailable":
      return uiText("localModels.failure.unavailable");
    case "in-use":
      return uiText("localModels.failure.inUse");
    case "too-wide":
      return uiText("localModels.failure.tooWide");
    case "refused":
      return uiText("localModels.failure.refused");
  }
}

/** The runtime said no; the message is the one to show. */
export class LocalModelsRefusal extends Error {
  constructor(readonly code: LocalModelsRefusalCode) {
    super(refusalText(code));
    this.name = "LocalModelsRefusal";
  }
}

/** What the user chose for the engine (`AppSettings.localEngine`), as far as this client writes it. */
export interface LocalEngineChoices {
  /** A `llama-server` of the user's own instead of the bundled one. */
  engineFile?: string | undefined;
  useOtherAppsModels?: boolean;
  /** Faster engines the user does not want to hear about again. */
  hiddenEngines?: string[];
}

export function usesOtherAppsModels(settings: SettingsRecord | null): boolean {
  return asRecord(settings?.localEngine)?.useOtherAppsModels === true;
}

/** Something about this model is not automatic. */
export function isCustomized(settings: SettingsRecord | null, id: string): boolean {
  const models = asRecord(asRecord(settings?.localEngine)?.models);
  return Object.keys(asRecord(models?.[id]) ?? {}).length > 0;
}

export type LocalModelPorts = Pick<
  ProviderSetupPorts,
  "settings" | "syncToRuntime" | "chooseModel"
>;

/** Changes the named choices, given the saved ones; the others in the record stay as they are. */
export async function changeLocalEngine(
  ports: LocalModelPorts,
  change: (saved: LocalEngineChoices) => LocalEngineChoices
): Promise<void> {
  await changeSettingsRecord(ports.settings, (record) => {
    const saved: LocalEngineChoices = asRecord(record.localEngine) ?? {};
    return { ...record, localEngine: { ...saved, ...change(saved) } };
  });
  await ports.syncToRuntime();
}

/** Puts a model that is on this computer into the chat menu and makes it the one chats run on. */
export async function chooseLocalModel(ports: LocalModelPorts, id: string): Promise<void> {
  await changeSettingsRecord(ports.settings, (record) =>
    withCheckedModels(record, LOCAL_ENGINE_PROVIDER, [id], new Set([id]))
  );
  await ports.syncToRuntime();
  if (!(await ports.chooseModel(id, LOCAL_ENGINE_PROVIDER))) {
    throw new Error(uiText("onboarding.model.useFailed"));
  }
}
