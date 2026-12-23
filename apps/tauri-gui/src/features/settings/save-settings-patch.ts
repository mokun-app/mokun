/**
 * The one write path of a settings pane: only the keys the pane changed, laid
 * over the record as it is now. `updateSettings` takes the whole record, and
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

export function saveSettingsPatch(
  port: SettingsRecordPort,
  patch: Record<string, unknown>
): Promise<void> {
  const write = writes.then(async () => {
    const record = await port.load();
    if (!record) throw new Error(uiText("settings.generic.noRecord"));
    await port.save({ ...record, ...patch });
  });
  writes = write.catch(() => undefined);
  return write;
}
