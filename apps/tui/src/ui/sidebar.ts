/** What the desktop keeps beside the chat: changes, plan, subagents, queue, context and the place. */

import type { Component } from "@earendil-works/pi-tui";

import type { ChatStoreView } from "../../../tauri-gui/src/application/chat-store.js";
import { readActiveSubAgents } from "../../../tauri-gui/src/domain/sub-agents.js";
import { effectiveTodoStatus, cleanTodoContent } from "../../../tauri-gui/src/domain/todo.js";

import { INSET, inset } from "./grid.js";
import { fit, padTo, spread, wrap } from "./lines.js";
import { gitStrip, placeOf } from "./status.js";
import { drawsGrounds, paint } from "./theme.js";

/** @provenance design */
export const SIDEBAR_WIDTH = 32;

/** Cells of the context meter. @provenance design */
const METER = 18;

export interface SidebarSource {
  view(): ChatStoreView;
  title(): string;
  folder(): string;
  /** What is out of the ordinary about the connection or the chat; empty when nothing is. */
  unusual(): string;
  rows(): number;
}

function contextRows(view: ChatStoreView, width: number): string[] {
  const { scalars } = view.stream;
  const max = Number(scalars.maxContextTokens ?? 0);
  if (!max) return [];
  const share = Math.min(1, Number(scalars.contextTokens ?? 0) / max);
  // A chat that holds anything shows it.
  const filled = share > 0 ? Math.max(1, Math.round(share * METER)) : 0;
  const tone = scalars.contextUsageLevel === "normal" ? paint.brand : paint.warning;
  const meter = tone("━".repeat(filled)) + paint.faint("━".repeat(METER - filled));
  return [paint.muted("Context"), spread(meter, paint.muted(`${Math.round(share * 100)}%`), width)];
}

function planRows(view: ChatStoreView, width: number): string[] {
  const todos = view.stream.todos.filter((todo) => todo.current !== false);
  if (!todos.length) return [];
  const done = todos.filter((todo) => effectiveTodoStatus(todo) === "completed").length;
  const rows = [spread(paint.muted("Plan"), paint.muted(`${done}/${todos.length}`), width)];
  for (const todo of todos) {
    const status = effectiveTodoStatus(todo);
    const mark =
      status === "completed"
        ? paint.success("✓")
        : status === "in_progress"
          ? paint.brand("●")
          : paint.muted("○");
    const text = fit(cleanTodoContent(todo.content), width - 2);
    rows.push(`${mark} ${status === "completed" ? paint.muted(text) : text}`);
  }
  return rows;
}

function subAgentRows(view: ChatStoreView, width: number): string[] {
  const agents = readActiveSubAgents(view.stream.scalars.activeSubAgents);
  if (!agents.length) return [];
  const rows = [spread(paint.muted("Subagents"), paint.muted("/subagents"), width)];
  for (const agent of agents) {
    rows.push(fit(`${paint.brand("◆")} ${agent.name}`, width));
  }
  return rows;
}

function changeRows(view: ChatStoreView, width: number): string[] {
  const { additions, deletions } = gitStrip(view);
  const [added, removed] = [Number(additions ?? 0), Number(deletions ?? 0)];
  if (!added && !removed) return [];
  const counts = `${paint.success(`+${added}`)} ${paint.danger(`−${removed}`)}`;
  return [spread(paint.muted("Changes"), counts, width)];
}

function queueRows(view: ChatStoreView, width: number): string[] {
  if (!view.composerQueue.length) return [];
  const rows = [spread(paint.muted("Queued"), paint.muted("/queue"), width)];
  for (const item of view.composerQueue) {
    rows.push(fit(`${paint.muted(item.steer ? "↳" : "·")} ${item.text}`, width));
  }
  return rows;
}

export class Sidebar implements Component {
  constructor(private readonly source: SidebarSource) {}

  invalidate(): void {}

  render(width: number): string[] {
    const view = this.source.view();
    const inner = width - 2 * INSET;
    const unusual = this.source.unusual();
    const sections = [
      [...wrap(this.source.title(), inner).map(paint.bold), ...(unusual ? [unusual] : [])],
      changeRows(view, inner),
      planRows(view, inner),
      subAgentRows(view, inner),
      queueRows(view, inner),
      contextRows(view, inner)
    ];
    const rows = ["", ...sections.filter((part) => part.length).flatMap((part) => [...part, ""])];
    const place = [paint.muted(fit(placeOf(view, this.source.folder()), inner)), ""];
    const free = Math.max(0, this.source.rows() - rows.length - place.length);
    const all = [...rows, ...Array<string>(free).fill(""), ...place];
    if (drawsGrounds()) return all.map((row) => paint.side(padTo(inset(row), width)));
    return all.map((row) => `${paint.faint("│")} ${fit(row, inner)}`);
  }
}
