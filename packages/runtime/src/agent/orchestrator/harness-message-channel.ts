import type { HarnessMessageChannel } from "../policy/types.js";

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

export type { HarnessMessageChannel };
