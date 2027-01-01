/**
 * What a check the harness runs on its own is doing, for the live rail. No tool call of the model
 * stands for such a check, so the rail would keep showing the last finished step for its whole time.
 */
import { runWithToolProgress, type ToolProgressUpdate } from "../display-catalog/tool-progress.js";
import type { AgentEventEmitter, OrchestratorId } from "./events.js";

/** Takes the newest progress of the running checks; null when they are over. */
export type HarnessCheckSink = (progress: ToolProgressUpdate | null) => void;

/**
 * Checks that end sooner stay unseen: a row that flashes up after every edit says nothing.
 * @provenance design
 */
const SHOW_AFTER_MS = 1_000;

/** Runs the harness's checks; once they take time, `sink` hears what they do until they are over. */
export async function withShownCheckProgress<T>(
  sink: HarnessCheckSink | undefined,
  run: () => Promise<T>
): Promise<T> {
  if (!sink) return run();
  let latest: ToolProgressUpdate = {};
  let shown = false;
  const timer = setTimeout(() => {
    shown = true;
    sink(latest);
  }, SHOW_AFTER_MS);
  try {
    return await runWithToolProgress((update) => {
      latest = { ...latest, ...update };
      if (shown) sink(latest);
    }, run);
  } finally {
    clearTimeout(timer);
    if (shown) sink(null);
  }
}

/** The sink of a main run: its event reaches the live rail. */
export function harnessCheckEvents(host: {
  eventEmitter: Pick<AgentEventEmitter, "emit">;
  id: OrchestratorId;
}): HarnessCheckSink {
  return (progress) =>
    host.eventEmitter.emit({ type: "harness_check", orchestratorId: host.id, progress });
}
