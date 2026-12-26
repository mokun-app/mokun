// ── Mokun's own engine ──────────────────────────────────────────────────────
// Gives the runtime's library this process's settings: a model that arrived
// joins the chat menu, a deleted one leaves it.
import {
  hubAccount,
  LocalLibrary,
  noteSuppressedError,
  withOfferedModel,
  withoutOfferedModel,
  type AppSettings
} from "@mokun/runtime";

import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import type { SettingsUpdater } from "./settings-apply.js";

/** The runtime's one library. */
export function localLibraryFor(ctx: GuiRuntimeContext, updater: SettingsUpdater): LocalLibrary {
  const change = (next: (settings: AppSettings) => AppSettings): Promise<void> =>
    updater.changeSettings(next);
  if (ctx.localLibrary) return ctx.localLibrary;
  const library = new LocalLibrary({
    settings: () => ctx.settings.localEngine,
    offer: (modelId) => change((settings) => withOfferedModel(settings, modelId)),
    withdraw: (modelId) => change((settings) => withoutOfferedModel(settings, modelId)),
    save: (next) =>
      change((settings) => ({ ...settings, localEngine: next(settings.localEngine) })),
    onChange: () => ctx.ipcServer?.broadcastState(),
    account: hubAccount()
  });
  ctx.localLibrary = library;
  void library
    .start()
    .catch((error: unknown) =>
      noteSuppressedError("local-library-wiring.start", error, "best-effort")
    );
  return library;
}
