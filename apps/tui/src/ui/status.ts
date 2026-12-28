/** Header and footer of a running chat. What the sidebar shows is repeated only when it is hidden. */

import type { Component } from "@earendil-works/pi-tui";

import type { ChatStoreView } from "../../../tauri-gui/src/application/chat-store.js";

import { elapsed, fit, spread, spreadKeepingRight } from "./lines.js";
import { paint } from "./theme.js";

export interface StatusSource {
  view(): ChatStoreView;
  folder(): string;
  title(): string;
  /** A short-lived line for the outcome of a command. */
  notice(): string | null;
  /** The focused chat is shared with the Mokun app. */
  shared(): boolean;
  runningSince(): number | null;
  sidebarShown(): boolean;
}

/** What is out of the ordinary about the connection or the chat. */
export function unusual(source: Pick<StatusSource, "view" | "shared">): string {
  const view = source.view();
  if (view.connection !== "ready") return paint.warning(`${view.connection} to the runtime`);
  if (view.incognito) return paint.warning("incognito");
  return source.shared() ? paint.muted("shared with the Mokun app") : "";
}

export class Header implements Component {
  constructor(private readonly source: StatusSource) {}

  invalidate(): void {}

  render(width: number): string[] {
    const name = this.source.sidebarShown() ? "" : ` ${this.source.title()}`;
    const left = `${paint.accentBold("mokun")}${name} ${paint.muted(this.source.folder())}`;
    return [spreadKeepingRight(left, unusual(this.source), width), paint.faint("─".repeat(width))];
  }
}

/** The runtime's one status word for the focused chat, in this client's words. */
export function runState(source: Pick<StatusSource, "view" | "runningSince">): string {
  const view = source.view();
  const { scalars } = view.stream;
  const activity = view.sessionActivity[view.focusedSessionId ?? ""];
  const waiting = activity?.status === "waiting_permission" || activity?.status === "waiting_input";
  if (waiting) return paint.warning("● waiting for you · /answer");
  if (activity?.status === "running") {
    const since = source.runningSince();
    return `${paint.brand("●")} working${since ? ` ${elapsed(Date.now() - since)}` : ""}`;
  }
  if (activity?.status === "failed") return paint.danger(activity.error ?? "failed");
  return scalars.canResumeGeneration === true ? paint.warning("paused · /continue") : "";
}

export class Footer implements Component {
  constructor(private readonly source: StatusSource) {}

  invalidate(): void {}

  render(width: number): string[] {
    const { scalars } = this.source.view().stream;
    const { contextTokens, maxContextTokens } = scalars;
    const share = Math.round((Number(contextTokens ?? 0) / Number(maxContextTokens)) * 100);
    const context =
      !this.source.sidebarShown() && Number(maxContextTokens) > 0 ? [`${share}% context`] : [];
    const keys = [
      ...context,
      scalars.generating === true ? "esc stop" : "shift+tab mode",
      "ctrl+p commands"
    ].join(" · ");
    const state = this.source.notice() ?? runState(this.source);
    const row = spreadKeepingRight(` ${state}`, paint.muted(keys), width);
    // A long outcome, such as why something failed, gets a row of its own.
    return spread(` ${state}`, keys, width) === fit(` ${state}`, width) && state
      ? [fit(` ${state}`, width), spreadKeepingRight("", paint.muted(keys), width)]
      : [row];
  }
}
