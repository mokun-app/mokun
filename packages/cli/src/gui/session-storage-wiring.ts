// ── Session storage (sessions directory + persisted-credential scrub) ───────
import { getSessionSearchDirs, getSessionsDir } from "@mokun/runtime";

import { runSessionCredentialScrub } from "./migrations.js";

import type { GuiRuntimeContext } from "./gui-runtime-context.js";

/**
 * Wires `ctx.sessionsDir` (the user-configured session path when auto-save
 * points there, otherwise the default) and scrubs credentials that older
 * builds persisted into saved session files — once per directory, through the
 * startup-migration journal.
 */
export function setupSessionStorage(ctx: GuiRuntimeContext): void {
  ctx.sessionsDir =
    ctx.settings.sessionAutoSave && ctx.settings.sessionPath
      ? ctx.settings.sessionPath
      : getSessionsDir();
  const sanitized = runSessionCredentialScrub({
    configDir: ctx.configDir,
    sessionsDirs: [...getSessionSearchDirs(), ctx.sessionsDir]
  });
  if (sanitized > 0) {
    console.info(`[security] Removed persisted credentials from ${sanitized} session file(s).`);
  }
}
