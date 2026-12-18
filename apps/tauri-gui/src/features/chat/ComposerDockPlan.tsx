/**
 * The plan's dock section: one line (checklist glyph, counter, a segment per
 * step, the step in progress) that opens into the step list. It is the lowest
 * kind in the dock, so any question or notice takes the top and the plan
 * waits as a header tab ("2/5") until it is answered.
 */

import type { JSX } from "react";
import { useState } from "react";
import type { TodoItemView, TodoStatus } from "../../domain/todo.js";
import { cleanTodoContent } from "../../domain/todo.js";
import { planLineStep, summarizeTodoPlan } from "../../domain/todo-plan.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  chatSize,
  fontStacks,
  iconSizes,
  motion,
  opacity,
  paletteFor,
  radii,
  typeScale,
  weights,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { useDockSection } from "../interactions/dock-section.js";
import type { DockSection } from "./ComposerDock.js";
import { TodoStatusGlyph } from "./TodoStatusGlyph.js";
import { CrossFade } from "./CrossFade.js";
import { Reveal } from "./Reveal.js";
import { useChatAppearancePrefs } from "./use-chat-appearance-prefs.js";

/**
 * Width of one progress segment.
 * @provenance design
 */
const SEGMENT_WIDTH = 14;
/**
 * Cap of the whole bar.
 * @provenance design
 */
const BAR_MAX_WIDTH = 96;

function statusColor(status: TodoStatus, mode: ThemeMode): string {
  const palette = paletteFor(mode);
  switch (status) {
    case "completed":
      return palette.success;
    case "in_progress":
      return palette.accentFill;
    case "pending":
      return withAlpha(palette.inkMuted, opacity.dimmed);
    default:
      return palette.inkMuted;
  }
}

function SegmentBar({
  mode,
  statuses
}: {
  mode: ThemeMode;
  statuses: readonly TodoStatus[];
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <span
      aria-hidden="true"
      style={{
        display: "inline-flex",
        gap: 2,
        flexShrink: 0,
        width: Math.min(statuses.length * SEGMENT_WIDTH, BAR_MAX_WIDTH)
      }}
    >
      {statuses.map((status, index) => (
        <span
          key={index}
          style={{
            flex: 1,
            height: 4,
            borderRadius: radii.tick,
            background:
              status === "completed"
                ? palette.success
                : status === "in_progress"
                  ? palette.accent
                  : palette.borderSoft,
            transition: `background ${motion.standard}`
          }}
        />
      ))}
    </span>
  );
}

function PlanRows({
  mode,
  todos,
  statuses,
  glyph
}: {
  mode: ThemeMode;
  todos: readonly TodoItemView[];
  statuses: readonly TodoStatus[];
  glyph: number;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <ul style={{ listStyle: "none", margin: 0, padding: "2px 0 0" }}>
      {todos.map((todo, index) => {
        const status = statuses[index] ?? todo.status;
        const current = status === "in_progress";
        return (
          <li
            key={todo.id}
            data-status={status}
            style={{ display: "flex", alignItems: "flex-start", gap: 10, padding: "4px 4px" }}
          >
            <span
              style={{
                display: "inline-flex",
                flexShrink: 0,
                marginTop: 1,
                color: statusColor(status, mode)
              }}
            >
              <TodoStatusGlyph status={status} size={glyph} />
            </span>
            <span
              style={{
                color: current ? palette.ink : palette.inkMuted,
                fontWeight: current ? weights.semibold : weights.regular,
                display: "-webkit-box",
                WebkitLineClamp: 3,
                WebkitBoxOrient: "vertical",
                overflow: "hidden"
              }}
            >
              {cleanTodoContent(todo.content)}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function ComposerDockPlan({
  mode,
  todos,
  generating,
  railPlanItemId
}: {
  mode: ThemeMode;
  todos: readonly TodoItemView[];
  generating: boolean;
  railPlanItemId: string | null;
}): JSX.Element {
  const palette = paletteFor(mode);
  const { tabs } = useDockSection();
  const { chatFontSize } = useChatAppearancePrefs();
  const [expanded, setExpanded] = useState(false);
  const plan = summarizeTodoPlan(todos, generating);
  const counter = `${plan.completed}/${plan.total}`;
  const step = planLineStep(plan, railPlanItemId);
  const lead = plan.finished ? palette.success : palette.accentFill;
  const counterColor = plan.finished ? palette.success : palette.inkSecondary;
  const glyph = chatSize(chatFontSize, -1, 13, 16);
  const nextLine = expanded ? null : step.text;
  return (
    // The dock is a polite live region for questions and notices; a plan
    // ticking forward is not news to read out on every step.
    <div
      aria-live="off"
      style={{
        fontFamily: fontStacks.chrome,
        fontSize: chatSize(chatFontSize, -3, typeScale.caption, typeScale.body)
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 28 }}>
        <button
          type="button"
          aria-expanded={expanded}
          aria-label={uiText("chat.todos.progress", { done: plan.completed, total: plan.total })}
          onClick={() => setExpanded((value) => !value)}
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            flex: 1,
            minWidth: 0,
            minHeight: 28,
            textAlign: "start",
            color: palette.inkSecondary
          }}
        >
          <span aria-hidden="true" style={{ display: "inline-flex", color: lead }}>
            <PhosphorGlyph id={plan.finished ? "check-circle" : "list-checks"} size={glyph} />
          </span>
          <span
            style={{
              flexShrink: 0,
              color: counterColor,
              fontWeight: weights.semibold,
              fontVariantNumeric: "tabular-nums"
            }}
          >
            {counter}
          </span>
          <SegmentBar mode={mode} statuses={plan.statuses} />
          <span
            style={{
              position: "relative",
              minWidth: 0,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap"
            }}
          >
            <CrossFade
              id={nextLine ?? ""}
              duration="standard"
              ghostStyle={{ overflow: "hidden", textOverflow: "ellipsis" }}
            >
              {nextLine === null ? null : step.isNext ? (
                <>
                  <span style={{ color: palette.railInk }}>{uiText("chat.todos.next")} </span>
                  {nextLine}
                </>
              ) : (
                nextLine
              )}
            </CrossFade>
          </span>
          <span style={{ flex: 1 }} />
          <span aria-hidden="true" style={{ display: "inline-flex", color: palette.inkMuted }}>
            <span
              style={{
                display: "inline-flex",
                transform: expanded ? "rotate(180deg)" : "none",
                transition: `transform ${motion.standard}`
              }}
            >
              <PhosphorGlyph id="caret-up" size={iconSizes.chevron} />
            </span>
          </span>
        </button>
        {tabs ? <span style={{ display: "inline-flex", gap: 6 }}>{tabs}</span> : null}
      </div>
      <Reveal open={expanded}>
        <PlanRows mode={mode} todos={todos} statuses={plan.statuses} glyph={glyph} />
      </Reveal>
    </div>
  );
}

/** The dock section for a plan; the tab shows the counter beside the checklist glyph. */
export function planDockSection(
  mode: ThemeMode,
  todos: readonly TodoItemView[],
  generating: boolean,
  railPlanItemId: string | null = null
): DockSection {
  const { completed, total } = summarizeTodoPlan(todos, generating);
  return {
    tab: {
      glyph: "list-checks",
      label: uiText("chat.todos.title"),
      count: `${completed}/${total}`,
      compact: true
    },
    dense: true,
    body: (
      <ComposerDockPlan
        mode={mode}
        todos={todos}
        generating={generating}
        railPlanItemId={railPlanItemId}
      />
    )
  };
}
