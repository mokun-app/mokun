/**
 * The three steps of making a design (getting ready, building or changing the page, checking it),
 * in two sizes: under the generating stage's sketch and in a slim strip above the page. The step is
 * the runtime's (`LiveTurnPresentation.designStage`); done, running and to come differ by shape.
 */

import { useEffect, useState, type CSSProperties, type JSX } from "react";

import type { DesignStage } from "../../domain/design-progress.js";
import { uiText } from "../../i18n/ui-text.js";
import { CheckBadge } from "../../ui/primitives/CheckBadge.js";
import {
  fontStacks,
  iconSizes,
  opacity,
  paletteFor,
  radii,
  sizeStyle,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";

const ORDER: readonly DesignStage["stage"][] = ["prepare", "write", "check"];

type StepState = "done" | "running" | "next";

function stepName(stage: DesignStage["stage"], change: boolean): string {
  if (stage === "prepare") return uiText("designSteps.prepare");
  if (stage === "check") return uiText("designSteps.check");
  return change ? uiText("designSteps.change") : uiText("designSteps.build");
}

function stepState(index: number, running: number): StepState {
  return index < running ? "done" : index === running ? "running" : "next";
}

/** The name of the step that runs, as announced and as the strip shows it. */
export function runningStepName(progress: DesignStage): string {
  return stepName(progress.stage, progress.change);
}

/** The large size: the steps in a row, the live line and the elapsed time under them. */
export function DesignProgressPanel(props: {
  mode: ThemeMode;
  progress: DesignStage;
  /** What Mokun does right now; null when the runtime names nothing. */
  line: string | null;
  since: number;
}): JSX.Element {
  const { mode, progress } = props;
  const palette = paletteFor(mode);
  const running = ORDER.indexOf(progress.stage);
  return (
    <div
      data-testid="design-progress"
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 8,
        minWidth: 0,
        padding: "10px 16px",
        borderRadius: radii.cluster,
        background: palette.panelBackground,
        boxShadow: `0 4px 12px ${withAlpha(palette.shadowInk, opacity.tint)}`
      }}
    >
      <ol
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "center",
          gap: "4px 16px",
          margin: 0,
          padding: 0,
          listStyle: "none"
        }}
      >
        {ORDER.map((stage, index) => (
          <Step
            key={stage}
            mode={mode}
            name={stepName(stage, progress.change)}
            state={stepState(index, running)}
          />
        ))}
      </ol>
      <div style={{ display: "flex", gap: 8, alignItems: "baseline", maxWidth: "100%" }}>
        {props.line ? <span style={lineStyle(palette.inkSecondary)}>{props.line}</span> : null}
        <Elapsed since={props.since} color={palette.inkMuted} />
      </div>
      {progress.stage === "prepare" ? (
        <span style={{ ...sizeStyle("caption"), color: palette.inkMuted, textAlign: "center" }}>
          {uiText("designSteps.leave")}
        </span>
      ) : null}
    </div>
  );
}

function lineStyle(color: string): CSSProperties {
  return {
    ...sizeStyle("caption"),
    color,
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap"
  };
}

function Step(props: { mode: ThemeMode; name: string; state: StepState }): JSX.Element {
  const palette = paletteFor(props.mode);
  const running = props.state === "running";
  return (
    <li
      data-state={props.state}
      aria-current={running ? "step" : undefined}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 6,
        ...sizeStyle("label", running ? "semibold" : "regular"),
        color: running ? palette.ink : palette.inkMuted
      }}
    >
      {props.state === "done" ? (
        <CheckBadge mode={props.mode} size={MARK} />
      ) : (
        <span
          aria-hidden="true"
          className={running ? "cx-pulse" : undefined}
          style={{
            width: MARK,
            height: MARK,
            flexShrink: 0,
            boxSizing: "border-box",
            borderRadius: radii.pill,
            // Running: a thick ring around a centre; to come: a thin empty one.
            border: running
              ? `4px solid ${palette.accent}`
              : `1px solid ${withAlpha(palette.inkMuted, 0.6)}`
          }}
        />
      )}
      {props.name}
    </li>
  );
}

/** The mark before a step's name, in pixels. @provenance design */
const MARK = 14;

/** The small size: three dots, the running step's name and the elapsed time. */
export function DesignProgressStrip(props: {
  mode: ThemeMode;
  progress: DesignStage;
  startedAt: number | null;
}): JSX.Element {
  const { mode, progress } = props;
  const palette = paletteFor(mode);
  const running = ORDER.indexOf(progress.stage);
  const [appeared] = useState(() => Date.now());
  return (
    <div
      data-testid="design-progress-strip"
      className="cx-fade-in"
      style={{ display: "flex", alignItems: "center", gap: 8, padding: "4px 12px", minWidth: 0 }}
    >
      <span aria-hidden="true" style={{ display: "flex", alignItems: "center", gap: 4 }}>
        {ORDER.map((stage, index) => {
          const state = stepState(index, running);
          return (
            <span
              key={stage}
              data-state={state}
              className={state === "running" ? "cx-pulse" : undefined}
              style={{
                // The running step is a bar, a done one a full dot, one to come an empty ring.
                width: state === "running" ? iconSizes.statusDot * 2.5 : iconSizes.statusDot,
                height: iconSizes.statusDot,
                boxSizing: "border-box",
                borderRadius: radii.pill,
                background:
                  state === "running"
                    ? palette.accent
                    : state === "done"
                      ? palette.inkSecondary
                      : "transparent",
                border: state === "next" ? `1px solid ${palette.inkMuted}` : undefined
              }}
            />
          );
        })}
      </span>
      <span style={lineStyle(palette.inkSecondary)}>{runningStepName(progress)}</span>
      <Elapsed since={props.startedAt ?? appeared} color={palette.inkMuted} />
    </div>
  );
}

/** Time since `since` as m:ss, counted once a second. */
export function Elapsed(props: { since: number; color: string }): JSX.Element {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  return (
    <span
      style={{
        ...sizeStyle("caption"),
        fontFamily: fontStacks.mono,
        fontVariantNumeric: "tabular-nums",
        color: props.color
      }}
    >
      {elapsedLabel((now - props.since) / 1000)}
    </span>
  );
}

export function elapsedLabel(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}
