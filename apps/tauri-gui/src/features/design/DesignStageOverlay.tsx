/**
 * What lies over the preview while a design is made: the generating stage until the page is up, and
 * the one spoken status of the step, which outlives the stage and says each change of step once.
 */

import type { JSX } from "react";

import type { ThemeMode } from "../../ui/theme/tokens.js";
import { DesignGeneratingStage } from "./DesignGeneratingStage.js";
import type { DesignGeneratingFacts } from "./DesignPreviewPane.js";
import { runningStepName } from "./DesignProgressSteps.js";
import type { StageLayer } from "./use-design-stage.js";

const VISUALLY_HIDDEN = {
  position: "absolute",
  width: 1,
  height: 1,
  overflow: "hidden",
  clip: "rect(0 0 0 0)",
  whiteSpace: "nowrap"
} as const;

export function DesignStageOverlay(props: {
  mode: ThemeMode;
  generating: DesignGeneratingFacts | undefined;
  stage: StageLayer;
}): JSX.Element | null {
  const { generating, stage } = props;
  if (!generating) return null;
  const progress = generating.working ? (generating.progress ?? null) : null;
  return (
    <>
      {stage.mounted ? (
        <DesignGeneratingStage
          mode={props.mode}
          {...generating}
          caption={generating.step}
          leaving={stage.leaving}
        />
      ) : null}
      {progress ? (
        <div role="status" style={VISUALLY_HIDDEN}>
          {runningStepName(progress)}
        </div>
      ) : null}
    </>
  );
}
