/**
 * A change writes only what it names (`patchSettings`), so this client never overwrites what
 * another one on the same runtime saved. A change is a function of a record: applied to an empty
 * one it yields the patch, applied to the stored one the whole write an older runtime needs.
 */

import { writeSettingsPatch } from "../../../tauri-gui/src/application/settings-write.js";
import { settingsPatchBetween } from "../../../tauri-gui/src/features/settings/settings-patch.js";

import type { App } from "../app.js";
import { original } from "../runtime/sanitize.js";
import { isRecord } from "./values.js";

export async function changeSettings(
  app: App,
  change: (current: Record<string, unknown>) => Record<string, unknown>
): Promise<void> {
  await writeSettingsPatch(app.store, settingsPatchBetween({}, change({})), async () => {
    // Saved back as the runtime sent it, not as the screen shows it.
    const current = original(await app.call("getSettings"));
    if (!isRecord(current)) throw new Error("The runtime sent no settings");
    return change(current);
  });
}
