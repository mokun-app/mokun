/**
 * The one write path of a settings pane: only what the pane changed, taken
 * against the record as it is now. Several panes are on screen at once (search
 * results) and several clients share a runtime, so a pane that wrote back its
 * own copy would undo what the others saved.
 */

import { uiText } from "../../i18n/ui-text.js";
import { settingsPatchBetween, type SettingsPatch } from "./settings-patch.js";

export interface SettingsRecordPort {
  load: () => Promise<Record<string, unknown> | null>;
  /** `patch` is what to write, `settings` the whole record as it stands after it. */
  save: (settings: Record<string, unknown>, patch: SettingsPatch) => Promise<void>;
}

/** Writes run one after another: a change reads what the one before it wrote. */
let writes: Promise<unknown> = Promise.resolve();

/** Saves what `change` makes of the stored record; nothing changed saves nothing. */
export function changeSettingsRecord(
  port: SettingsRecordPort,
  change: (record: Record<string, unknown>) => Record<string, unknown>
): Promise<void> {
  const write = writes.then(async () => {
    const record = await port.load();
    if (!record) throw new Error(uiText("settings.generic.noRecord"));
    const next = change(record);
    const patch = settingsPatchBetween(record, next);
    if (Object.keys(patch).length > 0) await port.save(next, patch);
  });
  writes = write.catch(() => undefined);
  return write;
}

export function saveSettingsPatch(
  port: SettingsRecordPort,
  patch: Record<string, unknown>
): Promise<void> {
  return changeSettingsRecord(port, (record) => ({ ...record, ...patch }));
}
