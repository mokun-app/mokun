/** The rows above and under a running chat. What the sidebar shows is repeated only when it is hidden. */

import type { Component } from "@earendil-works/pi-tui";

import type { ChatStoreView } from "../../../tauri-gui/src/application/chat-store.js";
import { isRunning } from "../../../tauri-gui/src/features/chat/rail-beats.js";

import { contextShare, percent } from "./context.js";
import { INSET } from "./grid.js";
import { elapsed, fit, spread, spreadKeepingRight, wrap } from "./lines.js";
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
  /** Whether the prompt has given its place to a question. */
  asking(): boolean;
  /** Whether newer text is below what is in sight. */
  scrolledUp?(): boolean;
}

/** What is out of the ordinary about the connection or the chat. */
export function unusual(source: Pick<StatusSource, "view" | "shared">): string {
  const view = source.view();
  if (view.connection !== "ready") return paint.warning(`${view.connection} to the runtime`);
  if (view.incognito) return paint.warning("incognito");
  return source.shared() ? paint.muted("shared with the Mokun app") : "";
}

export const gitStrip = (view: ChatStoreView): Record<string, unknown> =>
  (view.stream.scalars.gitStrip as Record<string, unknown> | undefined) ?? {};

/** The project and its branch. */
export function placeOf(view: ChatStoreView, folder: string): string {
  const { branch } = gitStrip(view);
  const project = folder.split(/[\\/]/).at(-1) || folder;
  return typeof branch === "string" ? `${project} · ${branch}` : project;
}

/** Stands in for the sidebar's title and place on a window without one. */
export class Header implements Component {
  constructor(private readonly source: StatusSource) {}

  invalidate(): void {}

  render(width: number): string[] {
    const inner = width - 2 * INSET;
    const place = paint.muted(placeOf(this.source.view(), this.source.folder()));
    const right = [unusual(this.source), place].filter(Boolean).join(paint.muted("  ·  "));
    const row = spreadKeepingRight(paint.bold(this.source.title()), right, inner);
    return [" ".repeat(INSET) + row, ""];
  }
}

const activityOf = (view: ChatStoreView) => view.sessionActivity[view.focusedSessionId ?? ""];

/** The focused chat's run rests until its question or permission is answered. */
export function waitsForPerson(view: ChatStoreView): boolean {
  const status = activityOf(view)?.status;
  return status === "waiting_permission" || status === "waiting_input";
}

const waitsForCommand = (view: ChatStoreView): boolean =>
  (view.stream.liveTurn?.steps ?? []).some((step) => isRunning(step.phase) && step.shellTaskId);

/** The runtime's one status word for the focused chat, in this client's words. */
export function runState(source: Pick<StatusSource, "view" | "runningSince">): string {
  const view = source.view();
  const { scalars } = view.stream;
  const activity = activityOf(view);
  if (waitsForPerson(view)) return paint.warning("● waiting for you · /answer");
  if (activity?.status === "running") {
    const since = source.runningSince();
    return paint.muted(
      [
        "esc stop",
        since ? elapsed(Date.now() - since) : "",
        waitsForCommand(view) ? "/tasks stops the command only" : ""
      ]
        .filter(Boolean)
        .join(" · ")
    );
  }
  if (activity?.status === "failed") return paint.danger(activity.error ?? "failed");
  return scalars.canResumeGeneration === true ? paint.warning("paused · /continue") : "";
}

export class Footer implements Component {
  constructor(private readonly source: StatusSource) {}

  invalidate(): void {}

  render(width: number): string[] {
    const { scalars } = this.source.view().stream;
    const share = this.source.sidebarShown() ? null : contextShare(scalars);
    const context = share === null ? [] : [`${percent(share)} context`];
    // Here and not over the text, which it would hide.
    const below = this.source.scrolledUp?.() ? ["↓ ctrl+end"] : [];
    const keys = [
      ...below,
      ...context,
      ...(scalars.generating === true ? [] : ["shift+tab mode"]),
      "ctrl+p commands"
    ].join(" · ");
    // An ask in the prompt's place says itself what is waited for and which keys answer it.
    if (this.source.asking() && !this.source.notice()) return [""];
    const state = this.source.notice() ?? runState(this.source);
    const inner = width - 2 * INSET;
    const row = spreadKeepingRight(state, paint.muted(keys), inner);
    // A long outcome, such as why something failed, gets a row of its own.
    const rows =
      spread(state, keys, inner) === fit(state, inner) && state
        ? [...wrap(state, inner), spreadKeepingRight("", paint.muted(keys), inner)]
        : [row];
    return rows.map((line) => " ".repeat(INSET) + line);
  }
}
