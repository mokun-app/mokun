/**
 * The one write path of a settings pane: only what the pane changed, applied
 * to the record as it is now. `updateSettings` takes the whole record, and
 * several panes are on screen at once (search results), so a pane that wrote
 * back its own copy would undo what its neighbours saved.
 */

import { uiText } from "../../i18n/ui-text.js";

export interface SettingsRecordPort {
  load: () => Promise<Record<string, unknown> | null>;
  save: (settings: Record<string, unknown>) => Promise<void>;
}

/** Writes run one after another: two read-modify-writes must not interleave. */
let writes: Promise<unknown> = Promise.resolve();

/** Saves what `change` makes of the stored record; the same record back saves nothing. */
export function changeSettingsRecord(
  port: SettingsRecordPort,
  change: (record: Record<string, unknown>) => Record<string, unknown>
): Promise<void> {
  const write = writes.then(async () => {
    const record = await port.load();
    if (!record) throw new Error(uiText("settings.generic.noRecord"));
    const next = change(record);
    if (next !== record) await port.save(next);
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
