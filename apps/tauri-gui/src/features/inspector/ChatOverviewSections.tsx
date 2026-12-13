/**
 * The Overview's flat sections (a hairline above every one but the first, a header with title,
 * count and chevron over the body) and the Plan and Sources bodies.
 */

import type { JSX, ReactNode } from "react";
import { useState } from "react";
import { uiText } from "../../i18n/ui-text.js";
import {
  cleanTodoContent,
  effectiveTodoStatus,
  type TodoItemView,
  type TodoStatus
} from "../../domain/todo.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { PanelSection, PanelSectionHeader } from "../../ui/primitives/PanelList.js";
import { panelListMetrics, tierStyle } from "../../ui/theme/hierarchy.js";
import { paletteFor, type ThemeMode, iconSizes, sizeStyle } from "../../ui/theme/tokens.js";
import { OverviewSourceRow, OverviewTodoRow } from "./ChatOverviewParts.js";
import { OVERVIEW_COLLAPSED_SOURCES, type OverviewSource } from "./chat-overview-model.js";

export function OverviewSection({
  mode,
  title,
  count,
  open,
  onToggle,
  children
}: {
  mode: ThemeMode;
  title: string;
  count: string | undefined;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}): JSX.Element {
  return (
    <PanelSection label={title}>
      <PanelSectionHeader mode={mode} title={title} count={count} open={open} onToggle={onToggle} />
      {open ? children : null}
    </PanelSection>
  );
}

const listStyle = { listStyle: "none", margin: 0, padding: 0 } as const;

/** Finished steps fold into one "Done · N" row; the running and waiting steps follow. */
export function PlanBody({
  mode,
  todos,
  generating
}: {
  mode: ThemeMode;
  todos: TodoItemView[];
  generating: boolean;
}): JSX.Element {
  const [showsDone, setShowsDone] = useState(false);
  const palette = paletteFor(mode);
  const steps = todos.map((todo) => ({
    id: todo.id,
    text: cleanTodoContent(todo.content),
    status: effectiveTodoStatus(todo, todos, generating)
  }));
  const settled = (status: TodoStatus): boolean => status === "completed" || status === "cancelled";
  const done = steps.filter((step) => settled(step.status));
  const row = (step: (typeof steps)[number]): JSX.Element => (
    <OverviewTodoRow key={step.id} mode={mode} text={step.text} status={step.status} />
  );
  return (
    <ul style={listStyle}>
      {done.length > 0 ? (
        <li>
          <button
            type="button"
            aria-expanded={showsDone}
            onClick={() => setShowsDone((value) => !value)}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              width: "100%",
              padding: "6px 0",
              textAlign: "start",
              ...tierStyle(mode, "row", { weight: "regular", ink: "inkMuted" })
            }}
          >
            <span
              aria-hidden="true"
              style={{ display: "inline-flex", width: 16, color: palette.success }}
            >
              <PhosphorGlyph id="check-circle" size={iconSizes.control} />
            </span>
            {uiText("inspector.overview.done", { count: done.length })}
            <span
              aria-hidden="true"
              style={{
                display: "inline-flex",
                marginInlineStart: "auto",
                color: palette.inkMuted,
                transform: showsDone ? "rotate(90deg)" : undefined
              }}
            >
              <PhosphorGlyph id="caret-right" size={iconSizes.tiny} />
            </span>
          </button>
        </li>
      ) : null}
      {showsDone ? done.map(row) : null}
      {steps.filter((step) => !settled(step.status)).map(row)}
    </ul>
  );
}

export function SourcesBody({
  mode,
  sources,
  showAll,
  onToggle
}: {
  mode: ThemeMode;
  sources: OverviewSource[];
  showAll: boolean;
  onToggle: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const visible = showAll ? sources : sources.slice(0, OVERVIEW_COLLAPSED_SOURCES);
  return (
    <>
      <ul style={listStyle}>
        {visible.map((source) => (
          <li key={source.url} style={{ display: "flex", minWidth: 0 }}>
            <OverviewSourceRow mode={mode} source={source} />
          </li>
        ))}
      </ul>
      {sources.length > OVERVIEW_COLLAPSED_SOURCES ? (
        <button
          type="button"
          aria-expanded={showAll}
          onClick={onToggle}
          style={{
            alignSelf: "flex-start",
            minHeight: panelListMetrics.headerHeight,
            padding: 0,
            ...sizeStyle("caption", "medium"),
            color: palette.accent
          }}
        >
          {showAll
            ? uiText("inspector.overview.showFewer")
            : uiText("inspector.overview.showAll", { count: sources.length })}
        </button>
      ) : null}
    </>
  );
}
