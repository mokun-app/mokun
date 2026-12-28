/**
 * The settings record behind a schema pane: loaded once and again when `version` changes (a switch was
 * rewritten elsewhere), changed optimistically and written key by key with a rollback on failure. Text
 * edits are debounced and travel with the next save.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { saveSettingsPatch, type SettingsRecordPort } from "./save-settings-patch.js";
import { useDebouncedSave } from "./use-debounced-save.js";

const TEXT_SAVE_DEBOUNCE_MS = 180; // @provenance design

type SettingsRecord = Record<string, unknown>;

export interface SettingsRecordState {
  settings: SettingsRecord | null;
  loading: boolean;
  error: string | null;
  setError: (error: string | null) => void;
  commit: (patch: SettingsRecord, debounce: boolean) => void;
}

export function useSettingsRecord(port: SettingsRecordPort, version: number): SettingsRecordState {
  const [settings, setSettings] = useState<SettingsRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const textSave = useDebouncedSave(TEXT_SAVE_DEBOUNCE_MS);
  /** Keys changed and not sent yet: a debounced edit travels with the next save. */
  const unsaved = useRef<SettingsRecord>({});
  const saving = useRef(0);
  const load = port.load;
  const loadedWith = useRef(load);

  useEffect(() => {
    let cancelled = false;
    // Another record altogether: nothing of the one before may stay on screen.
    if (loadedWith.current !== load) setLoading(true);
    loadedWith.current = load;
    void load()
      .then((value) => {
        // What the user is changing right now is newer than what was read.
        const editing = saving.current > 0 || Object.keys(unsaved.current).length > 0;
        if (!cancelled && !editing) setSettings(value);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(unknownErrorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [load, version]);

  const persist = useCallback(
    async (previous: SettingsRecord): Promise<void> => {
      const patch = unsaved.current;
      unsaved.current = {};
      saving.current += 1;
      try {
        await saveSettingsPatch(port, patch);
      } catch (err) {
        setSettings(previous);
        setError(unknownErrorMessage(err));
      } finally {
        saving.current -= 1;
      }
    },
    [port]
  );

  const commit = (patch: SettingsRecord, debounce: boolean): void => {
    if (!settings) return;
    const previous = settings;
    setSettings({ ...previous, ...patch });
    unsaved.current = { ...unsaved.current, ...patch };
    setError(null);
    textSave.cancel();
    if (debounce) textSave.schedule(() => void persist(previous));
    else void persist(previous);
  };

  return { settings, loading, error, setError, commit };
}
