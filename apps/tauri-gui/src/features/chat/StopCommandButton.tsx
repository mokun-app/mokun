/** Stops the one command a running call waits on; the answer goes on without it. */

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
          <StopCommandButton
            key={step.shellTaskId}
            taskId={step.shellTaskId}
            {...(step.command ? { command: step.command } : {})}
            stop={stop}
          />
        ]
      : []
  );
}

function StopCommandButton({
  taskId,
  command,
  stop
}: {
  taskId: string;
  command?: string;
  stop: (taskId: string) => Promise<boolean>;
}): JSX.Element {
  const [stopping, setStopping] = useState(false);
  const label = uiText("chat.turn.stopCommand");
  return (
    <button
      type="button"
      className="cx-stop-command cx-xfade-in"
      disabled={stopping}
      aria-label={label}
      title={command ? `${label}\n${command}` : label}
      onClick={() => {
        setStopping(true);
        void stop(taskId).then((stopped) => {
          if (!stopped) setStopping(false);
        });
      }}
    >
      <span aria-hidden="true" />
    </button>
  );
}
