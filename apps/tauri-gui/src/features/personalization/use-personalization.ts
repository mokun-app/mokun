/**
 * The personalization fields as one editable value, shared by onboarding
 * (steps 4 and 5) and Settings › Personalization. Reads what `getSettings`
 * returns, shows it at once, and writes only the fields that changed, so a
 * concurrent save elsewhere (a provider, a connector) is never overwritten.
 * Free text is debounced; everything else saves directly.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  applyPersonalization,
  personalizationSupported,
  readPersonalization,
  type Personalization,
  type PersonalizationPatch
} from "../../domain/personalization.js";
import { cachePreferredName } from "../../application/preferred-name-cache.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";
import { changeSettingsRecord, type SettingsRecordPort } from "../settings/save-settings-patch.js";

export type PersonalizationActions = SettingsRecordPort;

export interface PersonalizationModel {
  value: Personalization;
  /** False until the first load answers, and when the runtime predates the fields. */
  supported: boolean;
  loading: boolean;
  error: string | null;
  /** Reads the settings again (an import wrote them behind this hook's back). */
  reload: () => void;
  /** Folds `patch` in now and saves it (`debounce`: after typing settles). */
  update: (patch: PersonalizationPatch, options?: { debounce?: boolean }) => void;
}

const EMPTY = readPersonalization(null);
/**
 * How long typing must pause before a free-text field is saved.
 * @provenance design — long enough to batch keystrokes, short enough that leaving the pane loses nothing.
 */
const TEXT_SAVE_DEBOUNCE_MS = 500;

/** Writes the fields of `patch` that differ; without a stored record nothing is written. */
function savePatch(actions: PersonalizationActions, patch: PersonalizationPatch): Promise<void> {
  const stored = async (): Promise<Record<string, unknown>> => {
    const record = await actions.load();
    if (!record) throw new Error(uiText("personalization.saveFailed"));
    return record;
  };
  return changeSettingsRecord({ load: stored, save: actions.save }, (record) =>
    applyPersonalization(record, patch)
  );
}

export function usePersonalization(actions: PersonalizationActions): PersonalizationModel {
  const actionsRef = useRef(actions);
  actionsRef.current = actions;
  const [value, setValue] = useState<Personalization>(EMPTY);
  const [supported, setSupported] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef<PersonalizationPatch>({});
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const mounted = useRef(true);

  const load = useCallback((): void => {
    void actionsRef.current
      .load()
      .then((record) => {
        if (!mounted.current) return;
        cachePreferredName(readPersonalization(record).preferredName);
        setValue((current) => ({
          ...readPersonalization(record),
          ...definedOnly(current, pending.current)
        }));
        setSupported(personalizationSupported(record));
        setError(null);
      })
      .catch(() => {
        if (mounted.current) setError(uiText("personalization.loadFailed"));
      })
      .finally(() => {
        if (mounted.current) setLoading(false);
      });
  }, []);

  useEffect(() => {
    mounted.current = true;
    load();
    return () => {
      mounted.current = false;
    };
  }, [load]);

  const flush = useCallback((): void => {
    const patch = pending.current;
    pending.current = {};
    if (Object.keys(patch).length === 0) return;
    queue.current = queue.current.then(async () => {
      try {
        await savePatch(actionsRef.current, patch);
        if (mounted.current) setError(null);
      } catch (err) {
        if (mounted.current)
          setError(unknownErrorMessage(err, uiText("personalization.saveFailed")));
      }
    });
  }, []);

  // Unsent text is saved on the way out.
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      flush();
    },
    [flush]
  );

  const update = useCallback(
    (patch: PersonalizationPatch, options?: { debounce?: boolean }): void => {
      setValue((current) => ({ ...current, ...patch }));
      if (patch.preferredName !== undefined) cachePreferredName(patch.preferredName.trim());
      pending.current = { ...pending.current, ...patch };
      if (timer.current) clearTimeout(timer.current);
      if (options?.debounce) {
        timer.current = setTimeout(flush, TEXT_SAVE_DEBOUNCE_MS);
        return;
      }
      timer.current = null;
      flush();
    },
    [flush]
  );

  return { value, supported, loading, error, update, reload: load };
}

/** The fields a user touched before the first load answered keep their edit. */
function definedOnly(
  current: Personalization,
  touched: PersonalizationPatch
): PersonalizationPatch {
  const out: PersonalizationPatch = {};
  for (const key of Object.keys(touched) as Array<keyof Personalization>) {
    (out as Record<string, unknown>)[key] = current[key];
  }
  return out;
}
