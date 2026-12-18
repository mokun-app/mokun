/**
 * The large tools of the connect step: the runtime's onboarding tool choices
 * and `chatDisabledTools` from the settings, loaded once the runtime answers.
 * A switch saves at once (read-modify-write on the record loaded here) and is
 * undone when the save fails. The summary reads how many are off even when
 * the connect step is skipped.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  isGroupOn,
  readDisabledTools,
  switchingGroup,
  type ActiveToolGroupView
} from "../../domain/active-tools.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import type { OnboardingDeps } from "./onboarding-deps.js";

export interface LargeTools {
  /** Null until the catalog loaded. */
  groups: ActiveToolGroupView[] | null;
  disabled: string[];
  /** The catalog could not be loaded. */
  failure: string | null;
  saveError: string | null;
  /** A switch was flipped by the user. */
  changed: boolean;
  /** How many of `groups` are switched off. */
  off: number;
  switchGroup: (group: ActiveToolGroupView, on: boolean) => void;
}

export function useLargeTools(deps: OnboardingDeps, runtimeReady: boolean): LargeTools {
  const [groups, setGroups] = useState<ActiveToolGroupView[] | null>(null);
  const [disabled, setDisabled] = useState<string[]>([]);
  const [failure, setFailure] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [changed, setChanged] = useState(false);
  const record = useRef<Record<string, unknown>>({});
  const { loadToolCatalog, settings } = deps;

  useEffect(() => {
    if (!runtimeReady) return;
    let cancelled = false;
    void Promise.all([loadToolCatalog(), settings.load()])
      .then(([catalog, loaded]) => {
        if (cancelled) return;
        record.current = loaded ?? {};
        setDisabled(readDisabledTools(record.current));
        if ("groups" in catalog) {
          setGroups(catalog.onboarding);
          setFailure(null);
        } else setFailure(catalog.error);
      })
      .catch((err: unknown) => {
        if (!cancelled) setFailure(unknownErrorMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, [loadToolCatalog, settings, runtimeReady]);

  const switchGroup = useCallback(
    (group: ActiveToolGroupView, on: boolean): void => {
      const previous = disabled;
      const next = switchingGroup(group, on, previous);
      record.current = { ...record.current, chatDisabledTools: next };
      setDisabled(next);
      setChanged(true);
      setSaveError(null);
      void settings.save(record.current).catch((err: unknown) => {
        record.current = { ...record.current, chatDisabledTools: previous };
        setDisabled(previous);
        setSaveError(unknownErrorMessage(err));
      });
    },
    [disabled, settings]
  );

  const off = (groups ?? []).filter((group) => !isGroupOn(group, disabled)).length;
  return { groups, disabled, failure, saveError, changed, off, switchGroup };
}
