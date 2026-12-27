/** Header and footer. What the sidebar shows is repeated here only when it is hidden. */

import type { Component } from "@earendil-works/pi-tui";

import type { ChatStoreView } from "../../../tauri-gui/src/application/chat-store.js";
import { modelDisplayName } from "../../../tauri-gui/src/domain/model-display-name.js";
import { approvalModeChrome } from "../../../tauri-gui/src/domain/approval-mode.js";

import { elapsed, fit, spread } from "./lines.js";
import { paint } from "./theme.js";

export interface StatusSource {
  view(): ChatStoreView;
  folder(): string;
  /** A short-lived line for the outcome of a command. */
  notice(): string | null;
  /** The focused chat is shared with the Mokun app. */
  shared(): boolean;
  runningSince(): number | null;
  sidebarShown(): boolean;
}

export class Header implements Component {
  constructor(private readonly source: StatusSource) {}

  invalidate(): void {}

  render(width: number): string[] {
    const view = this.source.view();
    const left = `${paint.accentBold("mokun")} ${paint.muted(this.source.folder())}`;
    const state =
      view.connection === "ready" ? "" : paint.warning(`${view.connection} to the runtime`);
    const incognito = view.incognito ? paint.warning("incognito") : "";
    return [spread(left, state || incognito, width), paint.faint("─".repeat(width))];
  }
}

/** The runtime's one status word for the focused chat, in this client's words. */
export function runState(source: StatusSource): string {
  const view = source.view();
  const { scalars } = view.stream;
  const activity = view.sessionActivity[view.focusedSessionId ?? ""];
  const waiting = activity?.status === "waiting_permission" || activity?.status === "waiting_input";
  if (waiting) return paint.warning("● waiting for you · /answer");
  if (activity?.status === "running") {
    const since = source.runningSince();
    return paint.warning(`● working${since ? ` ${elapsed(Date.now() - since)}` : ""}`);
  }
  if (activity?.status === "failed") return paint.danger(activity.error ?? "failed");
  return scalars.canResumeGeneration === true ? paint.warning("paused · /continue") : "";
}

/** The names the model picker shows; the wire ids only when the runtime lists no name. */
function modelLabel(view: ChatStoreView): string {
  const { activeModel, activeProvider } = view.models;
  if (!activeModel) return "";
  const choice = view.stream.modelChoices?.find(
    (entry) => entry.model === activeModel && entry.provider === activeProvider
  );
  const provider = view.stream.connectedProviders?.find((row) => row.provider === activeProvider);
  return [
    choice?.displayName ?? modelDisplayName(activeModel),
    choice?.providerLabel ?? provider?.label ?? activeProvider
  ]
    .filter(Boolean)
    .join(" · ");
}

export class Footer implements Component {
  constructor(private readonly source: StatusSource) {}

  invalidate(): void {}

  render(width: number): string[] {
    const view = this.source.view();
    const mode = approvalModeChrome(view.approvalMode).label;
    const model = modelLabel(view);
    const left = [paint.accent(mode), model || paint.warning("no model · /connect")];
    const { contextTokens, maxContextTokens } = view.stream.scalars;
    if (!this.source.sidebarShown() && Number(maxContextTokens) > 0) {
      left.push(`${Math.round((Number(contextTokens ?? 0) / Number(maxContextTokens)) * 100)}%`);
    }
    const busy = view.stream.scalars.generating === true;
    const keys = paint.muted(busy ? "esc stop · ^p commands" : "shift+tab mode · ^p commands");
    const state = this.source.notice() ?? runState(this.source);
    const first = spread(left.join(paint.muted(" · ")), keys, width);
    const rows = state ? [fit(state, width), first] : [first];
    if (this.source.shared()) {
      rows.unshift(fit(paint.muted("This chat is shared with the Mokun app"), width));
    }
    return rows;
  }
}
