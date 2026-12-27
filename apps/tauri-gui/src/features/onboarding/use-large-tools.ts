/**
 * The large tools of the connect step: the runtime's onboarding tool choices,
 * loaded once the runtime answers. A switch saves at once (read-modify-write on
 * a fresh record, so what another step saved meanwhile stays) and is undone when
 * the save fails. The summary reads how many are off even when the connect step
 * is skipped.
 */

import { useCallback, useState } from "react";
import { isGroupOn, type ActiveToolGroupView } from "../../domain/active-tools.js";
import { useToolSwitches } from "../settings/use-tool-switches.js";
import type { OnboardingDeps } from "./onboarding-deps.js";

export interface LargeTools {
  /** Null until the catalog loaded. */
  groups: ActiveToolGroupView[] | null;
  /** Flips not yet saved, by tool name. */
  pending: ReadonlyMap<string, boolean>;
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
  const { catalog, failure, saveError, pending, flip } = useToolSwitches(
    deps.loadToolCatalog,
    deps.settings,
    runtimeReady
  );
  const [changed, setChanged] = useState(false);
  const switchGroup = useCallback(
    (group: ActiveToolGroupView, on: boolean): void => {
      setChanged(true);
      flip(group.tools, on);
    },
    [flip]
  );
  const groups = catalog?.onboarding ?? null;
  const off = (groups ?? []).filter((group) => !isGroupOn(group, pending)).length;
  return { groups, pending, failure, saveError, changed, off, switchGroup };
}
