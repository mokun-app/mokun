/**
 * The large tools of the connect step: the runtime's onboarding tool choices
 * and the tool switches (`chatDisabledTools`, `chatEnabledTools`) from the settings,
 * loaded once the runtime answers.
 * A switch saves at once (read-modify-write on a fresh record, so what another
 * step saved meanwhile stays) and is undone when the save fails. The summary reads how many are off even when
 * the connect step is skipped.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  isGroupOn,
  readToolSwitches,
  switchingGroup,
  withToolSwitches,
  type ActiveToolGroupView,
  type ToolSwitches
} from "../../domain/active-tools.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";
import type { OnboardingDeps } from "./onboarding-deps.js";

export interface LargeTools {
  /** Null until the catalog loaded. */
  groups: ActiveToolGroupView[] | null;
  switches: ToolSwitches;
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
  const [switches, setSwitches] = useState<ToolSwitches>({ disabled: [], enabled: [] });
  const [failure, setFailure] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [changed, setChanged] = useState(false);
  const writes = useRef<Promise<void>>(Promise.resolve());
  const { loadToolCatalog, settings } = deps;

  useEffect(() => {
    if (!runtimeReady) return;
    let cancelled = false;
    void Promise.all([loadToolCatalog(), settings.load()])
      .then(([catalog, loaded]) => {
        if (cancelled) return;
        // Without the stored switches, a flip would save lists that drop them.
        if (!loaded) {
          setFailure(uiText("settings.generic.noRecord"));
          return;
        }
        setSwitches(readToolSwitches(loaded));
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
      const previous = switches;
      setSwitches(switchingGroup(group, on, previous));
      setChanged(true);
      setSaveError(null);
      writes.current = writes.current.then(async () => {
        try {
          const current = await settings.load();
          if (!current) throw new Error(uiText("settings.generic.noRecord"));
          const next = switchingGroup(group, on, readToolSwitches(current));
          await settings.save(withToolSwitches(current, next));
        } catch (err: unknown) {
          setSwitches(previous);
          setSaveError(unknownErrorMessage(err));
        }
      });
    },
    [switches, settings]
  );

  const off = (groups ?? []).filter((group) => !isGroupOn(group, switches)).length;
  return { groups, switches, failure, saveError, changed, off, switchGroup };
}
