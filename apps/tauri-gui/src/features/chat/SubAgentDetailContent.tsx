/**
 * One sub-agent's details — the single layout the shell dialog (`SubAgentDetailDialog`)
 * and the inspector's Agents tab both render: icon, name and a facts line, the
 * task brief (clamped, expandable), the agent's final report and the steps it
 * took (a rail). The owner re-renders it, so a running agent keeps streaming
 * into whichever surface shows it.
 */

import type { CSSProperties, JSX, ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import {
  SUB_AGENT_OUTCOME_LABEL,
  SUB_AGENT_TYPE_PRESENTATION,
  subAgentElapsedLabel,
  subAgentStepCountLabel,
  subAgentTokensLabel,
  type SubAgentRowModel,
  type SubAgentView
} from "../../domain/sub-agents.js";
import { Icon } from "../../ui/icons/Icon.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  paletteFor,
  withAlpha,
  type ThemeMode,
  radii,
  iconSizes,
  lineHeights,
  roleStyle,
  sizeStyle
} from "../../ui/theme/tokens.js";
import type { PresentationIcon } from "../../domain/presentation.js";
import { SubAgentIcon } from "./SubAgentIcon.js";
import { SubAgentStatusGlyph, subAgentStatusTint } from "./SubAgentStatusGlyph.js";
import { uiText } from "../../i18n/ui-text.js";

/** Step node diameter on the rail. @provenance design */
const NODE = 22;
/** A brief longer than this is clamped behind "Show more". @provenance design */
const BRIEF_CLAMP_CHARS = 280;
/** Lines the clamped brief shows. @provenance design */
const BRIEF_CLAMP_LINES = 4;

export interface SubAgentDetailContentProps {
  mode: ThemeMode;
  name: string;
  model: SubAgentRowModel;
  roster: SubAgentView | undefined;
  now: number;
  /** Horizontal padding of every section. */
  inset: number;
  /** Extra trailing room in the header (the dialog's close button). */
  headerEndInset?: number;
  /** The step list starts open (the dialog) or folded (the inspector). */
  stepsOpen: boolean;
}

export function SubAgentDetailContent(props: SubAgentDetailContentProps): JSX.Element {
  const { mode, name, model, roster, now, inset, headerEndInset = 0, stepsOpen } = props;
  const [stepsShown, setStepsShown] = useState(stepsOpen);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const stepCount = model.rail.length;
  const running = model.status === "running";

  useEffect(() => {
    const scroller = scrollRef.current;
    if (running && stepsShown && scroller) scroller.scrollTop = scroller.scrollHeight;
  }, [running, stepsShown, stepCount]);

  return (
    <div
      ref={scrollRef}
      data-role="sub-agent-detail"
      style={{ flex: 1, minHeight: 0, overflowY: "auto", display: "flex", flexDirection: "column" }}
    >
      <DetailHeader
        mode={mode}
        name={name}
        model={model}
        roster={roster}
        now={now}
        inset={inset}
        endInset={headerEndInset}
      />
      <TaskSection mode={mode} brief={model.brief.trim()} inset={inset} />
      <ReportSection mode={mode} model={model} inset={inset} />
      <StepsSection
        mode={mode}
        name={name}
        model={model}
        inset={inset}
        open={stepsShown}
        onToggle={() => setStepsShown((open) => !open)}
      />
    </div>
  );
}

function sectionTitleStyle(mode: ThemeMode): CSSProperties {
  return { ...sizeStyle("body", "medium"), color: paletteFor(mode).inkMuted };
}

function DetailHeader({
  mode,
  name,
  model,
  roster,
  now,
  inset,
  endInset
}: {
  mode: ThemeMode;
  name: string;
  model: SubAgentRowModel;
  roster: SubAgentView | undefined;
  now: number;
  inset: number;
  endInset: number;
}): JSX.Element {
  const palette = paletteFor(mode);
  const agentType = model.agentType ?? roster?.type ?? null;
  const typeChrome = agentType ? SUB_AGENT_TYPE_PRESENTATION[agentType] : null;
  const tokens = subAgentTokensLabel(model.tokens);
  const facts = [
    SUB_AGENT_OUTCOME_LABEL[model.status],
    subAgentStepCountLabel(model.rail.length + model.omittedSteps),
    subAgentElapsedLabel(model.startedAt, model.endedAt ?? now),
    ...(tokens ? [tokens] : [])
  ];
  return (
    <header
      style={{
        display: "flex",
        alignItems: "center",
        gap: 14,
        padding: `22px ${inset}px 16px`,
        paddingInlineEnd: inset + endInset,
        boxShadow: `inset 0 -1px 0 ${withAlpha(palette.borderSoft, 0.6)}`
      }}
    >
      <SubAgentIcon icon={model.icon} size={48} muted={model.status === "interrupted"} />
      <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
        <h2
          style={{
            margin: 0,
            ...roleStyle("panelTitle"),
            color: palette.ink,
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis"
          }}
        >
          {name}
        </h2>
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            columnGap: 6,
            ...sizeStyle("body"),
            color: palette.inkMuted,
            fontVariantNumeric: "tabular-nums"
          }}
        >
          {typeChrome ? (
            <>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                <PhosphorGlyph id={typeChrome.glyph} size={iconSizes.inline} />
                {agentType === "explore"
                  ? uiText("chat.subAgent.explore")
                  : uiText("chat.subAgent.general")}
              </span>
              <span aria-hidden="true">·</span>
            </>
          ) : null}
          {facts.map((fact, index) => (
            <span key={index} style={{ display: "inline-flex", gap: 6, whiteSpace: "nowrap" }}>
              {index > 0 ? <span aria-hidden="true">·</span> : null}
              <span
                style={
                  index === 0
                    ? { color: withAlpha(subAgentStatusTint(model.status, mode), 0.9) }
                    : undefined
                }
              >
                {fact}
              </span>
            </span>
          ))}
        </div>
      </div>
    </header>
  );
}

function TaskSection({
  mode,
  brief,
  inset
}: {
  mode: ThemeMode;
  brief: string;
  inset: number;
}): JSX.Element | null {
  const palette = paletteFor(mode);
  const [open, setOpen] = useState(false);
  if (!brief) return null;
  const long = brief.length > BRIEF_CLAMP_CHARS || brief.split("\n").length > BRIEF_CLAMP_LINES;
  const clamp: CSSProperties =
    long && !open
      ? {
          display: "-webkit-box",
          WebkitBoxOrient: "vertical",
          WebkitLineClamp: BRIEF_CLAMP_LINES,
          overflow: "hidden"
        }
      : {};
  return (
    <Section title={uiText("subAgents.task")} mode={mode} inset={inset}>
      <p
        data-selectable=""
        style={{
          margin: 0,
          padding: 12,
          borderRadius: radii.control,
          ...sizeStyle("body"),
          lineHeight: lineHeights.heading,
          color: palette.inkSecondary,
          background: withAlpha(palette.panelMuted, 0.4),
          whiteSpace: "pre-wrap",
          overflowWrap: "anywhere",
          ...clamp
        }}
      >
        {brief}
      </p>
      {long ? (
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          style={{
            padding: 0,
            border: 0,
            background: "transparent",
            cursor: "default",
            ...sizeStyle("bodySmall", "medium"),
            color: palette.accent
          }}
        >
          {open ? uiText("subAgents.showLess") : uiText("subAgents.showMore")}
        </button>
      ) : null}
    </Section>
  );
}

function ReportSection({
  mode,
  model,
  inset
}: {
  mode: ThemeMode;
  model: SubAgentRowModel;
  inset: number;
}): JSX.Element | null {
  const palette = paletteFor(mode);
  if (model.status === "running") return null;
  if (!model.report && model.status !== "completed") return null;
  return (
    <Section title={uiText("subAgents.report")} mode={mode} inset={inset}>
      {model.report ? (
        <p
          data-role="sub-agent-report"
          data-selectable=""
          style={{
            margin: 0,
            ...sizeStyle("body"),
            lineHeight: lineHeights.heading,
            color: palette.inkSecondary,
            whiteSpace: "pre-wrap",
            overflowWrap: "anywhere"
          }}
        >
          {model.report}
        </p>
      ) : (
        <span style={{ ...sizeStyle("body"), color: palette.inkMuted }}>
          {uiText("subAgents.noReport")}
        </span>
      )}
    </Section>
  );
}

function StepsSection({
  mode,
  name,
  model,
  inset,
  open,
  onToggle
}: {
  mode: ThemeMode;
  name: string;
  model: SubAgentRowModel;
  inset: number;
  open: boolean;
  onToggle: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const stepCount = model.rail.length;
  return (
    <section style={{ padding: `14px ${inset}px 18px` }}>
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 6,
          padding: 0,
          border: 0,
          background: "transparent",
          cursor: "default",
          ...sectionTitleStyle(mode),
          marginBottom: open ? 10 : 0
        }}
      >
        <PhosphorGlyph id={open ? "caret-down" : "caret-right"} size={iconSizes.tiny} />
        {uiText("chat.subAgent.steps")}
        <span style={{ fontVariantNumeric: "tabular-nums" }}>{stepCount + model.omittedSteps}</span>
      </button>
      {open ? (
        <>
          {model.omittedSteps > 0 ? (
            <p style={{ margin: "0 0 8px", ...sizeStyle("bodySmall"), color: palette.inkMuted }}>
              {uiText("chat.subAgent.omittedSteps", { count: model.omittedSteps })}
            </p>
          ) : null}
          {stepCount === 0 && !model.pendingLabel ? (
            <p style={{ margin: 0, ...sizeStyle("body"), color: palette.inkMuted }}>
              {uiText("chat.subAgent.noSteps")}
            </p>
          ) : null}
          <StepList mode={mode} name={name} model={model} />
        </>
      ) : null}
    </section>
  );
}

function StepList({
  mode,
  name,
  model
}: {
  mode: ThemeMode;
  name: string;
  model: SubAgentRowModel;
}): JSX.Element {
  const stepCount = model.rail.length;
  return (
    <ol
      aria-label={uiText("chat.subAgent.stepsOf", { name })}
      style={{ listStyle: "none", margin: 0, padding: 0 }}
    >
      {model.rail.map((step, index) => (
        <SubAgentStepRow
          key={step.id}
          mode={mode}
          label={step.label}
          subtitle={step.subtitle}
          icon={step.icon ?? "tool"}
          offset={`+${subAgentElapsedLabel(model.startedAt, step.createdAt)}`}
          pending={step.phase === "running"}
          failed={step.phase === "failed"}
          last={index === stepCount - 1 && !model.pendingLabel}
        />
      ))}
      {model.pendingLabel ? (
        <SubAgentStepRow
          mode={mode}
          label={model.pendingLabel}
          icon="tool"
          offset={null}
          pending
          failed={false}
          last
        />
      ) : null}
    </ol>
  );
}

function Section({
  title,
  mode,
  inset,
  children
}: {
  title: string;
  mode: ThemeMode;
  inset: number;
  children: ReactNode;
}): JSX.Element {
  return (
    <section
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "flex-start",
        gap: 8,
        padding: `14px ${inset}px 4px`
      }}
    >
      <div style={sectionTitleStyle(mode)}>{title}</div>
      {children}
    </section>
  );
}

export function SubAgentStepRow({
  mode,
  label,
  subtitle,
  icon,
  offset,
  pending,
  failed,
  last
}: {
  mode: ThemeMode;
  label: string;
  subtitle?: string | undefined;
  icon: PresentationIcon;
  offset: string | null;
  pending: boolean;
  failed: boolean;
  last: boolean;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <li
      data-pending={pending ? "true" : undefined}
      style={{
        position: "relative",
        display: "flex",
        alignItems: "flex-start",
        gap: 12,
        paddingBottom: last ? 0 : 8
      }}
    >
      {last ? null : (
        <span
          aria-hidden="true"
          style={{
            position: "absolute",
            insetInlineStart: NODE / 2 - 0.5,
            top: NODE,
            bottom: 0,
            width: 1,
            background: withAlpha(palette.borderSoft, 0.8)
          }}
        />
      )}
      <span
        aria-hidden="true"
        style={{
          width: NODE,
          height: NODE,
          flexShrink: 0,
          borderRadius: "50%",
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          color: failed ? withAlpha(palette.danger, 0.85) : palette.inkMuted,
          background: pending ? "transparent" : withAlpha(palette.panelMuted, 0.6)
        }}
      >
        {pending ? (
          <SubAgentStatusGlyph mode={mode} status="running" size={iconSizes.toolbar} />
        ) : (
          <Icon id={icon} size={iconSizes.tiny} />
        )}
      </span>
      <span
        style={{
          flex: 1,
          minWidth: 0,
          minHeight: NODE,
          display: "flex",
          alignItems: "center",
          gap: 8,
          ...sizeStyle("body")
        }}
      >
        <span
          className={pending ? "cx-pulse" : undefined}
          data-selectable=""
          style={{
            flex: 1,
            minWidth: 0,
            color: palette.inkSecondary,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap"
          }}
        >
          {label}
          {subtitle && !label.includes(subtitle) ? (
            <span style={{ marginInlineStart: 6, ...sizeStyle("body"), color: palette.inkMuted }}>
              {subtitle}
            </span>
          ) : null}
        </span>
        {offset ? (
          <span
            style={{
              flexShrink: 0,
              ...sizeStyle("bodySmall"),
              color: palette.inkMuted,
              fontVariantNumeric: "tabular-nums"
            }}
          >
            {offset}
          </span>
        ) : null}
      </span>
    </li>
  );
}
