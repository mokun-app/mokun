/** IPC adapter for Mokun's own models: a refusal carries its code, a lost connection its message. */

import type { IpcLocalModelMethods } from "@mokun/runtime/ipc/browser";
import type { RuntimePort } from "../application/project-port.js";
import { isRecord } from "../domain/is-record.js";
import {
  LocalModelsRefusal,
  type DownloadStep,
  type LocalModelActions,
  type LocalModelsRefusalCode
} from "../features/local-models/local-model-actions.js";
import { pickDirectory } from "../infrastructure/tauri/desktop-bridge.js";
import { uiText } from "../i18n/ui-text.js";

const DOWNLOAD_METHODS = {
  resume: "resumeLocalDownload",
  pause: "pauseLocalDownload",
  cancel: "cancelLocalDownload"
} as const satisfies Record<DownloadStep, keyof IpcLocalModelMethods>;

type Answer<M extends keyof IpcLocalModelMethods> = Extract<
  IpcLocalModelMethods[M]["result"],
  { success: true }
>;

const REFUSALS: ReadonlySet<string> = new Set<LocalModelsRefusalCode>([
  "not-found",
  "gated",
  "busy",
  "unreachable",
  "unavailable"
]);

export function localModelActionsFor(chatStore: RuntimePort): LocalModelActions {
  const call = async <M extends keyof IpcLocalModelMethods>(
    method: M,
    params: IpcLocalModelMethods[M]["params"]
  ): Promise<Answer<M>> => {
    const outcome = await chatStore.executeRaw(method, params);
    if (outcome.kind !== "ok") throw new Error(outcome.message);
    const { result } = outcome;
    if (isRecord(result) && result.success === true) return result as Answer<M>;
    const code = isRecord(result) ? result.code : undefined;
    if (typeof code === "string" && REFUSALS.has(code)) {
      throw new LocalModelsRefusal(code as LocalModelsRefusalCode);
    }
    throw new Error(uiText("app.errors.noResponse"));
  };
  return {
    library: async () => (await call("getLocalLibrary", undefined)).library,
    suggest: async () => void (await call("suggestLocalModel", undefined)),
    search: async (words) => (await call("searchLocalModels", { words })).models,
    versions: async (repo, measure) =>
      (await call("getLocalModelVersions", { repo, measure })).repository,
    download: async (repo, version) => void (await call("downloadLocalModel", { repo, version })),
    changeDownload: async (step, id) => void (await call(DOWNLOAD_METHODS[step], { id })),
    remove: async (id) => void (await call("removeLocalModel", { id })),
    unload: async () => void (await call("unloadLocalModel", undefined)),
    pickFolder: async () => {
      const picked = await pickDirectory({
        title: uiText("localModels.page.pickFolder"),
        purpose: "modelsFolder"
      });
      return picked?.displayPath ?? null;
    }
  };
}
