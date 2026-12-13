/**
 * The newest steps of a browser step card, one line each with its state; the step in progress (else the last)
 * in ink. Older steps fold behind "N earlier steps".
 */

import type { JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import type { BrowserStepCardView } from "../../domain/presentation-browser-step.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Spinner } from "../../ui/primitives/Spinner.js";
import {
  iconSizes,
  paletteFor,
  sizeStyle,
  weights,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { currentBrowserStep, sentenceCase } from "./browser-step-card-model.js";

/** How many of the newest steps stay in view. @provenance design */
export const VISIBLE_STEPS = 3;

export function hiddenSteps(count: number, expanded: boolean): number {
  return expanded ? 0 : Math.max(0, count - VISIBLE_STEPS);
}

export function BrowserStepList(props: {
  mode: ThemeMode;
  card: BrowserStepCardView;
  expanded: boolean;
  onToggle: () => void;
}): JSX.Element {
  const palette = paletteFor(props.mode);
  const { steps } = props.card;
  const hidden = hiddenSteps(steps.length, props.expanded);
  const live = currentBrowserStep(props.card);
  const foldable = steps.length > VISIBLE_STEPS;
  return (
    <div style={{ display: "grid", gap: 6 }}>
      {foldable ? (
        <button
          type="button"
          data-role="browser-card-steps-toggle"
          aria-expanded={props.expanded}
          onClick={props.onToggle}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 4,
            justifySelf: "start",
            padding: 0,
            border: "none",
            background: "none",
            cursor: "default",
            font: "inherit",
            ...sizeStyle("caption"),
            color: palette.inkMuted
          }}
        >
          {hidden > 0
            ? uiText("chat.turn.earlierSteps", { count: hidden })
            : uiText("browser.stepCard.collapse")}
          <PhosphorGlyph id={props.expanded ? "caret-up" : "caret-down"} size={iconSizes.chevron} />
        </button>
      ) : null}
      <ol
        data-role="browser-card-steps"
        style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 6 }}
      >
        {steps.slice(hidden).map((step, offset) => (
          <li
            key={step.stepId}
            data-phase={step.phase}
            data-current={hidden + offset === live}
            style={{
              display: "flex",
              alignItems: "baseline",
              gap: 8,
              ...sizeStyle("caption"),
              fontWeight: hidden + offset === live ? weights.medium : weights.regular,
              color:
                step.phase === "failed"
                  ? palette.danger
                  : hidden + offset === live
                    ? palette.ink
                    : palette.inkSecondary
            }}
          >
            <span style={{ width: iconSizes.inline, display: "inline-flex", flexShrink: 0 }}>
              {step.phase === "running" || step.phase === "pending" ? (
                <Spinner size="mini" />
              ) : (
                <PhosphorGlyph
                  id={
                    step.phase === "failed"
                      ? "warning"
                      : step.phase === "cancelled"
                        ? "minus-circle"
                        : "check"
                  }
                  size={iconSizes.inline}
                />
              )}
            </span>
            <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>
              {sentenceCase(step.label)}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
