/** The header (what the card is, where the run is) and the actions of a browser step card. */

import type { JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { Chip } from "../../ui/primitives/Chip.js";
import { usePhaseLockedAnimation } from "../../ui/primitives/use-phase-locked-animation.js";
import {
  iconSizes,
  paletteFor,
  proseMatchedSize,
  weights,
  type ThemeMode
} from "../../ui/theme/tokens.js";

export const ellipsis = {
  minWidth: 0,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap"
} as const;

type Outcome = "running" | "finished" | "failed" | "ended";

/** The run's state from the card's phase: working, done, failed or cut short. */
export function browserOutcome(phase: string): Outcome {
  if (phase === "running" || phase === "pending") return "running";
  if (phase === "failed") return "failed";
  return phase === "cancelled" ? "ended" : "finished";
}

const OUTCOME_WORD: Record<Outcome, () => string> = {
  running: () => uiText("chat.turn.workingLabel"),
  finished: () => uiText("chat.turn.done"),
  failed: () => uiText("chat.turn.failed"),
  ended: () => uiText("browser.stepCard.ended")
};

function LiveDot(): JSX.Element {
  const ref = usePhaseLockedAnimation<HTMLSpanElement>(true);
  return (
    <span
      ref={ref}
      className="cx-pulse-dot"
      data-pulsing="true"
      data-calm="true"
      aria-hidden="true"
      style={{ width: iconSizes.statusDot, height: iconSizes.statusDot, color: "currentColor" }}
    />
  );
}

/** "Browser", or the user's own one by name, on the left; "Working · 5 steps" (the one place the count is said) on the right. */
export function BrowserCardHeader(props: {
  mode: ThemeMode;
  title: string;
  phase: string;
  stepCount: string;
  chatFontSize: number;
}): JSX.Element {
  const palette = paletteFor(props.mode);
  const outcome = browserOutcome(props.phase);
  const tone = outcome === "running" ? "accent" : outcome === "failed" ? "danger" : "neutral";
  return (
    <div
      style={{ display: "flex", alignItems: "center", gap: 8, padding: "14px 16px 12px" }}
      data-role="browser-card-header"
    >
      <span style={{ display: "inline-flex", color: palette.accent }}>
        <PhosphorGlyph id="globe" size={iconSizes.inline} />
      </span>
      <span
        style={{
          fontSize: proseMatchedSize(props.chatFontSize),
          fontWeight: weights.semibold,
          color: palette.ink
        }}
      >
        {props.title}
      </span>
      <span style={{ flex: 1 }} />
      <span data-role="browser-card-status" data-outcome={outcome} role="status">
        <Chip
          mode={props.mode}
          tone={tone}
          size="regular"
          {...(outcome === "running"
            ? {}
            : {
                glyph:
                  outcome === "failed" ? "warning" : outcome === "ended" ? "minus-circle" : "check"
              })}
        >
          {outcome === "running" ? <LiveDot /> : null}
          <span data-role="browser-card-status-text">
            {OUTCOME_WORD[outcome]()} · {props.stepCount}
          </span>
        </Chip>
      </span>
    </div>
  );
}

export function BrowserStepActions(props: {
  mode: ThemeMode;
  title: string;
  canOpen: boolean;
  canSave: boolean;
  onOpen: () => void;
  onSave: () => void;
}): JSX.Element | null {
  if (!props.canOpen && !props.canSave) return null;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
      {props.canOpen ? (
        <Button
          mode={props.mode}
          variant="primary"
          size="compact"
          data-role="browser-card-show"
          aria-label={`${uiText("browser.stepCard.show")}: ${props.title}`}
          onClick={props.onOpen}
        >
          {uiText("browser.stepCard.show")}
        </Button>
      ) : null}
      {props.canSave ? (
        <Button
          mode={props.mode}
          variant="secondary"
          size="compact"
          data-role="browser-card-save"
          onClick={props.onSave}
        >
          {uiText("browser.stepCard.save")}
        </Button>
      ) : null}
    </div>
  );
}
