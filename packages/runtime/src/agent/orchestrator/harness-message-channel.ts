/**
 * Every harness-originated system message names its channel.
 * - "history": durable, append-only, canary-free notice recorded in history.
 * - "steering": ephemeral guidance for future turns — MUST reference a
 *   registered run-control key; served via the tail, never appended to history.
 * Free-floating steering prose is unrepresentable: the steering variant
 * without a controlKey does not compile.
 */
export type HarnessMessageChannel =
  | { channel: "history" }
  | { channel: "steering"; controlKey: string };

export const HISTORY_CHANNEL: HarnessMessageChannel = { channel: "history" };

/** Named ephemeral steering — free-floating prose is unrepresentable without a key. */
export function steeringChannel(controlKey: string): HarnessMessageChannel {
  return { channel: "steering", controlKey };
}

/** Deps a sink needs to route a harness message by channel. */
export interface HarnessMessageRouteDeps {
  /** Durable append-only history (`addSystemNoticeOnce`). */
  onHistory: (content: string) => void;
  /** Named run-control registration for `channel: "steering"`. */
  onSteering: (controlKey: string, content: string) => void;
}

/**
 * Single routing branch for sink implementations — avoids copy-pasting the
 * history/steering split across guard and post-effect constructions.
 */
export function routeHarnessMessage(
  deps: HarnessMessageRouteDeps,
  content: string,
  channel: HarnessMessageChannel
): void {
  if (channel.channel === "steering") {
    deps.onSteering(channel.controlKey, content);
    return;
  }
  deps.onHistory(content);
}
