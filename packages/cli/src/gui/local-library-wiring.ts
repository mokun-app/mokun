// ── Mokun's own engine ──────────────────────────────────────────────────────
// Gives the runtime's library this process's settings: a model that arrived
// joins the chat menu, a deleted one leaves it.
import {
  LocalLibrary,
  noteSuppressedError,
  withOfferedModel,
  withoutOfferedModel,
  type AppSettings
} from "@mokun/runtime";

import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import type { SettingsUpdater } from "./settings-apply.js";

/** The runtime's one library; `enqueue` runs a settings write after those already asked for. */
export function localLibraryFor(
  ctx: GuiRuntimeContext,
  updater: SettingsUpdater,
  enqueue: (apply: () => Promise<void>) => Promise<void>
): LocalLibrary {
  const change = (next: (settings: AppSettings) => AppSettings): Promise<void> =>
    enqueue(() => {
      updater.syncInMemorySettingsFromGlobalProvider();
      return updater.applySettingsUpdate(next(ctx.settings));
    });
  if (ctx.localLibrary) return ctx.localLibrary;
  const library = new LocalLibrary({
    settings: () => ctx.settings.localEngine,
    offer: (modelId) => change((settings) => withOfferedModel(settings, modelId)),
    withdraw: (modelId) => change((settings) => withoutOfferedModel(settings, modelId)),
    save: (next) =>
      change((settings) => ({ ...settings, localEngine: next(settings.localEngine) })),
    onChange: () => ctx.ipcServer?.broadcastState()
  });
  ctx.localLibrary = library;
  void library
    .followDownloads()
    .catch((error: unknown) =>
      noteSuppressedError("local-library.follow-downloads", error, "best-effort")
    );
  return library;
}
