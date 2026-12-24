/** Mokun's own engine over IPC: checks the call and hands it to the library (`local-engine/local-library.ts`). */

import { ModelInUseError } from "../../local-engine/engine-client.js";
import { HubError } from "../../local-engine/hub-library.js";
import type { LocalLibrary } from "../../local-engine/local-library.js";
import { FolderTooWide } from "../../local-engine/model-folders.js";
import { RefusedStartOption } from "../../local-engine/start-options.js";
import type { IpcActionProcessor } from "../action-router.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { IPC_LOCAL_MODEL_METHODS, type IpcActionResult, type IpcMethod } from "../protocol.js";
import type { IpcLocalModelMethods, LocalModelsRefused } from "../protocol/local-models.js";

type Methods = IpcLocalModelMethods;
type Answer<M extends keyof Methods> = Exclude<Methods[M]["result"], LocalModelsRefused>;
type Handlers = {
  [M in keyof Methods]: (library: LocalLibrary, params: Methods[M]["params"]) => Promise<Answer<M>>;
};

const DONE = { success: true } as const;

const HANDLERS: Handlers = {
  getLocalLibrary: async (library) => ({ success: true, library: await library.view() }),
  suggestLocalModel: (library) => {
    library.suggest();
    return Promise.resolve(DONE);
  },
  searchLocalModels: async (library, { words }) => ({
    success: true,
    models: await library.search(words)
  }),
  getModelMakers: async (library, { ids }) => ({
    success: true,
    makers: await library.makers(ids.filter((id) => typeof id === "string"))
  }),
  getLocalModelVersions: async (library, { repo, measure = false }) => ({
    success: true,
    repository: await library.repository(repo, { measure })
  }),
  downloadLocalModel: async (library, { repo, version }) => ({
    success: true,
    id: await library.download(repo, version)
  }),
  resumeLocalDownload: async (library, { id }) => {
    await library.resume(id);
    return DONE;
  },
  pauseLocalDownload: async (library, { id }) => {
    await library.pause(id);
    return DONE;
  },
  cancelLocalDownload: async (library, { id }) => {
    await library.cancel(id);
    return DONE;
  },
  removeLocalModel: async (library, { id }) => {
    await library.remove(id);
    return DONE;
  },
  getLocalModelSetup: async (library, { id, choices, downloadBytes }) => ({
    success: true,
    setup: await library.setup(id, choices ?? undefined, downloadBytes ?? undefined)
  }),
  customizeLocalModel: async (library, { id, choices }) => {
    await library.customize(id, choices);
    return DONE;
  },
  useLocalModelFolder: async (library, { path, use }) => {
    await library.useFolder(path, use);
    return DONE;
  },
  getLocalEngineLog: (library) => Promise.resolve({ success: true, log: library.log() }),
  clearLocalEngineSaved: (library) => {
    library.clearSaved();
    return Promise.resolve(DONE);
  },
  signInToHub: ({ account }) => {
    account.signIn();
    return Promise.resolve(DONE);
  },
  cancelHubSignIn: async ({ account }) => {
    await account.cancelSignIn();
    return DONE;
  },
  signOutOfHub: async ({ account }) => {
    await account.signOut();
    return DONE;
  },
  unloadLocalModel: async (library) => {
    await library.unload();
    return DONE;
  }
};

export async function handleLocalModelAction(
  { deps }: { deps: Pick<IpcServerDeps, "localLibrary"> },
  method: string,
  params: unknown
): Promise<IpcActionResult> {
  if (!IPC_LOCAL_MODEL_METHODS.has(method as IpcMethod)) return { handled: false };
  const refused = (code: LocalModelsRefused["code"]): IpcActionResult => ({
    handled: true,
    result: { success: false, code } satisfies LocalModelsRefused
  });
  if (!deps.localLibrary) return refused("unavailable");
  // The router checked the parameters against the method's shape.
  const handle = HANDLERS[method as keyof Methods] as (
    library: LocalLibrary,
    params: unknown
  ) => Promise<unknown>;
  try {
    return { handled: true, result: await handle(deps.localLibrary, params) };
  } catch (error) {
    if (
      error instanceof HubError ||
      error instanceof RefusedStartOption ||
      error instanceof FolderTooWide ||
      error instanceof ModelInUseError
    ) {
      return refused(error.code);
    }
    throw error;
  }
}

export function localModelProcessor(context: { deps: IpcServerDeps }): IpcActionProcessor {
  return {
    name: "local-model",
    handle: (method, params) => handleLocalModelAction(context, method, params)
  };
}
