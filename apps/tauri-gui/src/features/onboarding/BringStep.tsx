/** Step 3: bring what other assistants know — the shared import flow inside the onboarding frame. */

import type { JSX } from "react";
import { useMemo } from "react";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { ImportFlow } from "../import/ImportFlow.js";
import type { ImportKept } from "../import/use-import-flow.js";
import type { OnboardingDeps } from "./onboarding-deps.js";

export function BringStep({
  mode,
  deps,
  chosenModel,
  onKept
}: {
  mode: ThemeMode;
  deps: OnboardingDeps;
  /** The model picked on the model step; the settings record may not name it yet. */
  chosenModel: { provider: string; model: string } | null;
  onKept: (kept: ImportKept) => void;
}): JSX.Element {
  const importDeps = useMemo(
    () => ({
      ...deps.import,
      openUrl: deps.openUrl,
      context: () => deps.import.context(chosenModel ?? undefined)
    }),
    [deps.import, deps.openUrl, chosenModel]
  );
  return <ImportFlow mode={mode} deps={importDeps} onKept={onKept} />;
}
