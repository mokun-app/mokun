/**
 * Which control the bar's trailing slot shows. One function so the matrix of
 * "can I send, is a run going, is a stop in flight" lives in one place.
 */

export type SendControl =
  /** Nothing to send, or not connected: a muted arrow. */
  | "disabled"
  /** The apricot send arrow. */
  | "ready"
  /** A run is going and the field is empty: Stop. */
  | "stop"
  /** A run is going and there is something to send: Stop beside a labeled Queue pill. */
  | "stop-queue"
  /** The cancel round-trip is in flight: a spinner, not clickable. */
  | "stopping";

export function sendControl(input: {
  generating: boolean;
  stopping: boolean;
  sendable: boolean;
}): SendControl {
  if (!input.generating) return input.sendable ? "ready" : "disabled";
  if (input.stopping) return "stopping";
  return input.sendable ? "stop-queue" : "stop";
}

/**
 * No model to send with: the composer is ready, offers a way to pick one, and
 * nothing is selected. Pressing send then opens that choice instead of sending.
 */
export function modelIsMissing(input: {
  ready: boolean;
  canChoose: boolean;
  /** `undefined`: this surface does not know its model, so nothing is missing. */
  activeModel: string | null | undefined;
}): boolean {
  return (
    input.ready && input.canChoose && input.activeModel !== undefined && !input.activeModel?.trim()
  );
}
