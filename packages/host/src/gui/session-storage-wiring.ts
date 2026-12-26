// ── Session storage (sessions directory) ────────────────────────────────────
import { getSessionsDir } from "@mokun/runtime";

import type { GuiRuntimeContext } from "./gui-runtime-context.js";

/** Wires `ctx.sessionsDir`: the user-configured session path when auto-save points there, otherwise the default. */
export function setupSessionStorage(ctx: GuiRuntimeContext): void {
  ctx.sessionsDir =
    ctx.settings.sessionAutoSave && ctx.settings.sessionPath
      ? ctx.settings.sessionPath
      : getSessionsDir();
}
