/** What the desktop keeps beside the chat: changes, plan, subagents, queue, context and the place. */

import type { Component, TuiMouseEvent, TuiMouseEventResult } from "@earendil-works/pi-tui";

import type { ChatStoreView } from "../../../tauri-gui/src/application/chat-store.js";
import type { SubAgentRun } from "../../../tauri-gui/src/domain/sub-agent-runs.js";
import { effectiveTodoStatus, cleanTodoContent } from "../../../tauri-gui/src/domain/todo.js";

import { contextRows } from "./context.js";
import { INSET, inset } from "./grid.js";
import { fit, padTo, spread, wrap } from "./lines.js";
import { Pointer } from "./pointer.js";
import { plainRows, stacked, type Row } from "./rows.js";
import { gitStrip, placeOf } from "./status.js";
import { workingAgents, type OpenAgent } from "./sub-agent.js";
import { drawsGrounds, paint } from "./theme.js";

/** @provenance design */
export const SIDEBAR_WIDTH = 32;

export interface SidebarSource {
  view(): ChatStoreView;
  title(): string;
  folder(): string;
  /** What is out of the ordinary about the connection or the chat; empty when nothing is. */
  unusual(): string;
  rows(): number;
  agents(): readonly SubAgentRun[];
  openAgent: OpenAgent;
  redraw(): void;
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
  private readonly pointer: Pointer;

  constructor(private readonly source: SidebarSource) {
    this.pointer = new Pointer(() => source.redraw());
  }

  invalidate(): void {}

  handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
    return this.pointer.handle(event);
  }

  private framed(row: Row, width: number): Row {
    if (drawsGrounds()) return { ...row, text: paint.side(padTo(inset(row.text), width)) };
    return { ...row, text: `${paint.faint("│")} ${fit(row.text, width - 2 * INSET)}` };
  }

  render(width: number): string[] {
    const { source } = this;
    const view = source.view();
    const inner = width - 2 * INSET;
    const unusual = source.unusual();
    const place = [paint.muted(fit(placeOf(view, source.folder()), inner)), ""];
    const above = stacked([
      plainRows([...wrap(source.title(), inner).map(paint.bold), ...(unusual ? [unusual] : [])]),
      plainRows(changeRows(view, inner)),
      plainRows(planRows(view, inner)),
      workingAgents(source.agents(), inner, Date.now(), source.openAgent),
      plainRows(queueRows(view, inner))
    ]);
    // One blank row over the whole column, one over the context and one under it.
    const room = source.rows() - above.length - place.length - 3;
    const context = plainRows(contextRows(view.stream.scalars, inner, room));
    const rows = [{ text: "" }, ...stacked([above, context]), { text: "" }];
    const free = Math.max(0, source.rows() - rows.length - place.length);
    const all = [...rows, ...plainRows([...Array<string>(free).fill(""), ...place])];
    return this.pointer.draw(
      all.map((row) => this.framed(row, width)),
      width
    );
  }
}
