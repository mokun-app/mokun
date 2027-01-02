/** Stops one running command or sub-agent; the answer goes on without it. */

import { useState, type JSX } from "react";
import type { ChatStepView } from "../../domain/presentation.js";
import { uiText } from "../../i18n/ui-text.js";
import { isRunning } from "./rail-beats.js";
import { useStepDetailHost } from "./step-detail-host.js";

export function StopCommandButtons({ steps }: { steps: readonly ChatStepView[] }): JSX.Element[] {
  const stop = useStepDetailHost()?.stopCommand;
  if (!stop) return [];
  return steps.flatMap((step) =>
    isRunning(step.phase) && step.shellTaskId
      ? [
          <StopButton
            key={step.shellTaskId}
            label={uiText("chat.turn.stopCommand")}
            {...(step.command ? { of: step.command } : {})}
            stop={() => stop(step.shellTaskId!)}
          />
        ]
      : []
  );
}

export function StopButton({
  label,
  of,
  stop
}: {
  label: string;
  /** What it stops, where the row does not show it whole. */
  of?: string;
  /** False when it could not be stopped. */
  stop: () => Promise<boolean>;
}): JSX.Element {
  const [stopping, setStopping] = useState(false);
  return (
    <button
      type="button"
      className="cx-stop-command cx-xfade-in"
      disabled={stopping}
      aria-label={label}
      title={of ? `${label}\n${of}` : label}
      onClick={() => {
        setStopping(true);
        void stop().then((stopped) => {
          if (!stopped) setStopping(false);
        });
      }}
    >
      <span aria-hidden="true" />
    </button>
  );
}
