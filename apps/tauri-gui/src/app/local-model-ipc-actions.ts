/** IPC adapter for Mokun's own models: a refusal carries its code, a lost connection its message. */

import type { IpcLocalModelMethods } from "@mokun/runtime/ipc/browser";
import type { RuntimePort } from "../application/project-port.js";
import { isRecord } from "../domain/is-record.js";
import {
  LocalModelsRefusal,
  type DownloadStep,
  type HubAccountStep,
  type LocalModelActions,
  type LocalModelsRefusalCode
} from "../features/local-models/local-model-actions.js";
import {
  openExternalUrl,
  pickDirectory,
  pickFile
} from "../infrastructure/tauri/desktop-bridge.js";
import {
  openModelFolder,
  showModelFile,
  useListedModelFolder,
  useModelFolderFromGrant
} from "../infrastructure/tauri/model-folder-bridge.js";
import { uiText } from "../i18n/ui-text.js";

const DOWNLOAD_METHODS = {
  resume: "resumeLocalDownload",
  pause: "pauseLocalDownload",
  cancel: "cancelLocalDownload"
} as const satisfies Record<DownloadStep, keyof IpcLocalModelMethods>;

const HUB_ACCOUNT_METHODS = {
  signIn: "signInToHub",
  cancel: "cancelHubSignIn",
  signOut: "signOutOfHub"
} as const satisfies Record<HubAccountStep, keyof IpcLocalModelMethods>;

type Answer<M extends keyof IpcLocalModelMethods> = Extract<
  IpcLocalModelMethods[M]["result"],
  { success: true }
>;

const REFUSALS = {
  "not-found": true,
  gated: true,
  busy: true,
  unreachable: true,
  unavailable: true,
  refused: true,
  "too-wide": true,
  "in-use": true
} as const satisfies Record<LocalModelsRefusalCode, true>;

/** What the runtime answered, or its refusal as an error the page can word. */
function accepted(result: unknown): Record<string, unknown> {
  if (isRecord(result) && result.success === true) return result;
  const code = isRecord(result) ? result.code : undefined;
  if (typeof code === "string" && code in REFUSALS) {
    throw new LocalModelsRefusal(code as LocalModelsRefusalCode);
  }
  throw new Error(uiText("app.errors.noResponse"));
}

export function localModelActionsFor(chatStore: RuntimePort): LocalModelActions {
  const connection = (): string => {
    const { connectionId } = chatStore.getSnapshot().stream;
    if (!connectionId) throw new Error(uiText("app.errors.notConnectedRuntime"));
    return connectionId;
  };
  const call = async <M extends keyof IpcLocalModelMethods>(
    method: M,
    params: IpcLocalModelMethods[M]["params"]
  ): Promise<Answer<M>> => {
    const outcome = await chatStore.executeRaw(method, params);
    if (outcome.kind !== "ok") throw new Error(outcome.message);
    return accepted(outcome.result) as Answer<M>;
  };
  return {
    library: async () => (await call("getLocalLibrary", undefined)).library,
    suggest: async () => void (await call("suggestLocalModel", undefined)),
    search: async (words) => (await call("searchLocalModels", { words })).models,
    makers: async (ids) => (await call("getModelMakers", { ids })).makers,
    versions: async (repo, measure) =>
      (await call("getLocalModelVersions", { repo, measure })).repository,
    download: async (repo, version) => void (await call("downloadLocalModel", { repo, version })),
    changeDownload: async (step, id) => void (await call(DOWNLOAD_METHODS[step], { id })),
    remove: async (id) => void (await call("removeLocalModel", { id })),
    unload: async () => void (await call("unloadLocalModel", undefined)),
    clearSaved: async () => void (await call("clearLocalEngineSaved", undefined)),
    changeHubAccount: async (step) => void (await call(HUB_ACCOUNT_METHODS[step], undefined)),
    log: async () => (await call("getLocalEngineLog", undefined)).log,
    setup: async (id, choices, downloadBytes) =>
      (
        await call("getLocalModelSetup", {
          id,
          ...(choices ? { choices } : {}),
          ...(downloadBytes === undefined ? {} : { downloadBytes })
        })
      ).setup,
    customize: async (id, choices) => void (await call("customizeLocalModel", { id, choices })),
    openPage: openExternalUrl,
    pickEngineFile: async () => {
      const picked = await pickFile({
        title: uiText("localModels.engineFile.pick"),
        purpose: "engineFile"
      });
      return picked?.displayPath ?? null;
    },
    takeFolder: async (grantId, use) =>
      void accepted(await useModelFolderFromGrant(connection(), grantId, use)),
    useFolder: async (path, use) =>
      void accepted(await useListedModelFolder(connection(), path, use)),
    openFolder: async (path) => openModelFolder(connection(), path),
    showFile: async (file) => showModelFile(connection(), file),
    pickFolder: async (use) => {
      const picked = await pickDirectory({
        title: uiText(
          use === "downloads" ? "localModels.folders.pickTarget" : "localModels.folders.pickSource"
        ),
        purpose: "modelsFolder"
      });
      return picked?.grantId ?? null;
    }
  };
}
