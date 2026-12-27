/**
 * Mokun's own engine in the parity boot. `localModels=installed` starts with
 * chats on a model of its own, `localModels=failed` with one that does not start, `localModels=first` with no provider at all,
 * `localModels=off` is a build without the engine. A download runs through in
 * a few seconds.
 */

import type {
  LocalEngineStatus,
  LocalLibraryView,
  LocalModelChoices
} from "@mokun/runtime/ipc/browser";
import type { ConnectedProviderRow } from "../domain/connected-providers.js";
import { usesOtherAppsModels } from "../features/local-models/local-model-actions.js";
import { isRecord } from "../domain/is-record.js";
import type { FakeTransport } from "./fake-runtime.js";
import {
  emptyLibrary,
  engineOff,
  fasterEngines,
  makers,
  otherAppsModel,
  ownModel,
  repository,
  runningDownload,
  searchRows,
  setupOf,
  standardFolder
} from "./fixtures/local-models.js";

/** @provenance design */
const ENGINE_LOG = [
  "llama_model_load: error loading model: tensor 'blk.0.attn_q.weight' has wrong shape",
  "llama_model_load_from_file_impl: failed to load model",
  "srv    load_model: failed to load model"
].join("\n");
const DOWNLOAD = { steps: 12, everyMs: 500 } as const;

const MOKUN: ConnectedProviderRow = {
  provider: "mokun",
  label: "Mokun",
  kind: "local",
  enabledModelCount: 1,
  credential: "notRequired",
  isLive: true,
  selfHosted: true
};

export interface LocalModelsSnapshot {
  localEngine: LocalEngineStatus;
  connectedProviders?: ConnectedProviderRow[];
}

const addedFolder = {
  ...standardFolder,
  path: "/mnt/archive/gguf",
  standard: false,
  downloads: false,
  models: 4
};

/** What the runtime makes of the patches these pages send: the engine's choices, checked models. */
function patched(
  settings: Record<string, unknown>,
  patch: Record<string, unknown>
): Record<string, unknown> {
  const { enabledModels, ...plain } = patch;
  const next = { ...settings, ...plain };
  if (!isRecord(enabledModels)) return next;
  const checked = Object.entries(enabledModels).flatMap(([provider, models]) =>
    Object.keys(isRecord(models) ? models : {}).map((model) => ({ provider, model }))
  );
  const stored = Array.isArray(settings.enabledModels) ? settings.enabledModels : [];
  return { ...next, enabledModels: [...stored, ...checked] };
}

/** Settings a save changes, so the pane shows what it wrote. */
function keepSettings(
  transport: FakeTransport,
  first: Record<string, unknown>
): () => Record<string, unknown> {
  let settings = first;
  transport.respondOk("getSettings", () => structuredClone(settings));
  transport.respondOk("patchSettings", (params) => {
    if (isRecord(params) && isRecord(params.patch)) settings = patched(settings, params.patch);
    return { success: true };
  });
  return () => settings;
}

const hasModels = (mode: string | null): boolean => mode === "installed" || mode === "failed";

function engineAtFirst(mode: string | null): LocalEngineStatus {
  if (mode === "installed") {
    return { ...engineOff, phase: "ready", model: ownModel.id, usedMiB: 29_700 };
  }
  return mode === "failed"
    ? { ...engineOff, phase: "failed", model: ownModel.id, failure: "unknown", hasLog: true }
    : engineOff;
}

function firstSettings(mode: string | null): Record<string, unknown> {
  if (!hasModels(mode)) return {};
  return {
    provider: MOKUN.provider,
    defaultModel: ownModel.id,
    enabledModels: [{ provider: MOKUN.provider, model: ownModel.id }],
    localEngine: { useOtherAppsModels: true }
  };
}

function isPutAway(settings: Record<string, unknown>): boolean {
  const { localEngine } = settings;
  return isRecord(localEngine) && Array.isArray(localEngine.hiddenEngines);
}

function idOf(params: unknown): string {
  return isRecord(params) && typeof params.id === "string" ? params.id : "";
}

export function registerLocalModelResponders(
  transport: FakeTransport,
  params: URLSearchParams
): LocalModelsSnapshot | null {
  const mode = params.get("localModels");
  if (mode === "off") return null;
  let status = engineAtFirst(mode);
  let library: LocalLibraryView = hasModels(mode)
    ? {
        ...emptyLibrary,
        folders: [{ ...standardFolder, models: 1 }, addedFolder],
        models: [ownModel]
      }
    : emptyLibrary;
  const settings = mode ? keepSettings(transport, firstSettings(mode)) : () => ({});
  let timer: ReturnType<typeof setInterval> | undefined;
  const show = (next: LocalEngineStatus): void => {
    status = next;
    transport.emit("statePatch", { localEngine: status });
  };
  const run = (id: string): void => {
    clearInterval(timer);
    timer = setInterval(() => {
      const row = status.downloads.find((download) => download.id === id);
      if (!row) return clearInterval(timer);
      const bytes = row.bytes + row.totalBytes / DOWNLOAD.steps;
      if (bytes < row.totalBytes) {
        return show({ ...status, downloads: [{ ...row, phase: "running", bytes }] });
      }
      clearInterval(timer);
      library = {
        ...library,
        models: [{ ...ownModel, id, name: row.name, maker: row.maker }, ...library.models]
      };
      show({ ...status, downloads: [] });
    }, DOWNLOAD.everyMs);
  };

  transport.respondOk("getLocalLibrary", () => {
    const shared = usesOtherAppsModels(settings());
    const { models } = library;
    return {
      success: true,
      library: {
        ...library,
        models: shared ? [...models, otherAppsModel] : models,
        ...(isPutAway(settings()) ? {} : { faster: fasterEngines })
      }
    };
  });
  transport.respondOk("suggestLocalModel", () => ({ success: true }));
  transport.respondOk("searchLocalModels", (query) => {
    const words = isRecord(query) && typeof query.words === "string" ? query.words : "";
    const models = searchRows.filter((row) => row.name.toLowerCase().includes(words.toLowerCase()));
    return { success: true, models };
  });
  transport.respondOk("getModelMakers", (query) => ({
    success: true,
    makers: makers.filter(
      ({ id }) => isRecord(query) && Array.isArray(query.ids) && query.ids.includes(id)
    )
  }));
  const found = (repo: unknown) => {
    const row = searchRows.find(({ packings }) => packings.some((item) => item.repo === repo));
    return { row, packing: row?.packings.find((item) => item.repo === repo) };
  };
  transport.respondOk("getLocalModelVersions", (query) => {
    const { row, packing } = found(isRecord(query) ? query.repo : undefined);
    const { gated = false, ...source } = packing ?? {};
    return {
      success: true,
      repository: { ...repository, ...source, name: row?.name, gated }
    };
  });
  transport.respondOk("downloadLocalModel", (query) => {
    const { repo, version } = query as { repo: string; version: string };
    const { name = repo, maker = "" } = found(repo).row ?? {};
    const id = `${repo}:${version}`;
    show({
      ...status,
      downloads: [{ ...runningDownload, id, name, maker, quant: version, bytes: 0 }]
    });
    run(id);
    return { success: true, id };
  });
  let arriving: ReturnType<typeof setTimeout> | undefined;
  const signedOut = () => {
    clearTimeout(arriving);
    show({ ...status, account: { state: "signed-out" } });
    return { success: true };
  };
  transport.respondOk("signInToHub", () => {
    show({ ...status, account: { state: "signing-in" } });
    arriving = setTimeout(
      () => show({ ...status, account: { state: "signed-in", name: "alice" } }),
      DOWNLOAD.everyMs * DOWNLOAD.steps
    );
    return { success: true };
  });
  transport.respondOk("cancelHubSignIn", signedOut);
  transport.respondOk("signOutOfHub", signedOut);
  transport.respondOk("pauseLocalDownload", () => {
    clearInterval(timer);
    const downloads = status.downloads.map((row) => ({ ...row, phase: "paused" as const }));
    show({ ...status, downloads });
    return { success: true };
  });
  transport.respondOk("resumeLocalDownload", (query) => {
    run(idOf(query));
    return { success: true };
  });
  transport.respondOk("cancelLocalDownload", () => {
    clearInterval(timer);
    show({ ...status, downloads: [] });
    return { success: true };
  });
  transport.respondOk("removeLocalModel", (query) => {
    library = { ...library, models: library.models.filter((row) => row.id !== idOf(query)) };
    return { success: true };
  });
  const customized = new Map<string, LocalModelChoices>();
  transport.respondOk("getLocalModelSetup", (query) => {
    const { choices, downloadBytes } = query as {
      choices?: LocalModelChoices;
      downloadBytes?: number;
    };
    return {
      success: true,
      setup: setupOf(choices ?? customized.get(idOf(query)), downloadBytes)
    };
  });
  transport.respondOk("customizeLocalModel", (query) => {
    customized.set(idOf(query), (query as { choices: LocalModelChoices }).choices);
    return { success: true };
  });
  transport.respondOk("getLocalEngineLog", () => ({ success: true, log: ENGINE_LOG }));
  transport.respondOk("unloadLocalModel", () => {
    show({ phase: "off", downloads: status.downloads, account: status.account });
    return { success: true };
  });
  const connectedProviders = hasModels(mode) ? [MOKUN] : mode === "first" ? [] : undefined;
  return { localEngine: status, ...(connectedProviders ? { connectedProviders } : {}) };
}
