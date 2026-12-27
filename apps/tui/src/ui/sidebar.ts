/** What the desktop keeps beside the chat: context, plan, subagents, git, MCP, queue. */

import type { Component } from "@earendil-works/pi-tui";

import type { ChatStoreView } from "../../../tauri-gui/src/application/chat-store.js";
import { readActiveSubAgents } from "../../../tauri-gui/src/domain/sub-agents.js";
import { readContextBreakdown } from "../../../tauri-gui/src/domain/context-breakdown.js";
import { effectiveTodoStatus, cleanTodoContent } from "../../../tauri-gui/src/domain/todo.js";

import { compactNumber, fit, spread } from "./lines.js";
import { paint } from "./theme.js";

/** @provenance design */
export const SIDEBAR_WIDTH = 34;

/** Cells of the context meter. @provenance design */
const METER = 20;

export interface SidebarSource {
  view(): ChatStoreView;
  title(): string;
}

function contextRows(view: ChatStoreView, width: number): string[] {
  const { scalars } = view.stream;
  const used = Number(scalars.contextTokens ?? 0);
  const max = Number(scalars.maxContextTokens ?? 0);
  if (!max) return [];
  const share = Math.min(1, used / max);
  const filled = Math.round(share * METER);
  const tone = scalars.contextUsageLevel === "normal" ? paint.accent : paint.warning;
  const meter = tone("█".repeat(filled)) + paint.faint("░".repeat(METER - filled));
  const rows = [
    paint.bold("Context"),
    `${meter} ${Math.round(share * 100)}%`,
    paint.muted(`${compactNumber(used)} of ${compactNumber(max)}`)
  ];
  if (typeof scalars.tokensPerSecond === "number" && scalars.tokensPerSecond > 0) {
    rows.push(paint.muted(`${Math.round(scalars.tokensPerSecond)} tok/s`));
  }
  const parts = readContextBreakdown(scalars.contextBreakdown)?.parts ?? [];
  for (const part of parts.filter((entry) => entry.tokens > 0).slice(0, 4)) {
    rows.push(
      spread(paint.muted(`  ${part.kind}`), paint.muted(compactNumber(part.tokens)), width)
    );
  }
  return rows;
}

function planRows(view: ChatStoreView, width: number): string[] {
  const todos = view.stream.todos.filter((todo) => todo.current !== false);
  if (!todos.length) return [];
  const done = todos.filter((todo) => effectiveTodoStatus(todo) === "completed").length;
  const rows = [spread(paint.bold("Plan"), paint.muted(`${done}/${todos.length}`), width)];
  for (const todo of todos) {
    const status = effectiveTodoStatus(todo);
    const mark =
      status === "completed"
        ? paint.success("✓")
        : status === "in_progress"
          ? paint.warning("●")
          : paint.muted("○");
    rows.push(fit(`${mark} ${cleanTodoContent(todo.content)}`, width));
  }
  return rows;
}

function subAgentRows(view: ChatStoreView, width: number): string[] {
  const agents = readActiveSubAgents(view.stream.scalars.activeSubAgents);
  if (!agents.length) return [];
  const rows = [spread(paint.bold("Subagents"), paint.muted("/subagents"), width)];
  for (const agent of agents) {
    rows.push(fit(`${paint.accent("◆")} ${agent.name}`, width));
  }
  return rows;
}

function gitRows(view: ChatStoreView, width: number): string[] {
  const git = view.stream.scalars.gitStrip as Record<string, unknown> | undefined;
  if (!git || typeof git.branch !== "string") return [];
  const added = Number(git.additions ?? 0);
  const removed = Number(git.deletions ?? 0);
  const changes =
    added || removed ? `${paint.success(`+${added}`)} ${paint.danger(`−${removed}`)}` : "";
  return [paint.bold("Git"), spread(fit(git.branch, width - 12), changes, width)];
}

function queueRows(view: ChatStoreView, width: number): string[] {
  if (!view.composerQueue.length) return [];
  const rows = [spread(paint.bold("Queued"), paint.muted("/queue"), width)];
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
    const inner = width - 2;
    const { mcpConnected, mcpTotal } = view.stream.scalars;
    const sections = [
      [paint.accentBold(fit(this.source.title(), inner))],
      contextRows(view, inner),
      planRows(view, inner),
      subAgentRows(view, inner),
      queueRows(view, inner),
      gitRows(view, inner),
      Number(mcpTotal) > 0 ? [spread(paint.bold("MCP"), `${mcpConnected}/${mcpTotal}`, inner)] : []
    ];
    return sections
      .filter((section) => section.length > 0)
      .flatMap((section) => [...section, ""])
      .map((row) => `${paint.faint("│")} ${fit(row, inner)}`);
  }
}
