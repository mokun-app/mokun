/** The frame around every step: progress dots and skip on top, Back and Continue below. */

import type { JSX, ReactNode } from "react";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { Spinner } from "../../ui/primitives/Spinner.js";
import {
  iconSizes,
  motion,
  paletteFor,
  radii,
  sizeStyle,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { ONBOARDING_STEPS, stepNumber, type OnboardingStep } from "./onboarding-steps.js";
import { uiText } from "../../i18n/ui-text.js";

/** Whether the runtime behind the steps that need it answers yet. */
export type OnboardingLink = "connecting" | "ready" | "failed";

/** The line above a runtime-bound step while its runtime starts, or when it could not. */
export function OnboardingRuntimeNotice({
  mode,
  link,
  onRetry
}: {
  mode: ThemeMode;
  link: OnboardingLink;
  onRetry: () => void;
}): JSX.Element | null {
  if (link === "ready") return null;
  const palette = paletteFor(mode);
  return (
    <div
      role={link === "failed" ? "alert" : "status"}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        padding: 12,
        borderRadius: radii.control,
        background: palette.panelMuted,
        color: palette.inkSecondary,
        ...sizeStyle("bodySmall")
      }}
    >
      {link === "connecting" ? (
        <Spinner size="small" />
      ) : (
        <span aria-hidden="true" style={{ display: "inline-flex", color: palette.warning }}>
          <PhosphorGlyph id="warning" size={iconSizes.control} />
        </span>
      )}
      <span style={{ flex: 1 }}>
        {uiText(link === "connecting" ? "onboarding.starting" : "onboarding.startFailed")}
      </span>
      {link === "failed" ? (
        <Button mode={mode} variant="secondary" size="compact" onClick={onRetry}>
          {uiText("onboarding.retry")}
        </Button>
      ) : null}
    </div>
  );
}

function ProgressDots({ mode, step }: { mode: ThemeMode; step: OnboardingStep }): JSX.Element {
  const palette = paletteFor(mode);
  const current = stepNumber(step);
  return (
    <div
      role="img"
      aria-label={uiText("onboarding.progress", { step: current, total: ONBOARDING_STEPS.length })}
      style={{ display: "flex", gap: 6 }}
    >
      {ONBOARDING_STEPS.map((id, index) => (
        <span
          key={id}
          style={{
            width: id === step ? 24 : 6,
            height: 6,
            borderRadius: radii.pill,
            background: index < current ? palette.accent : withAlpha(palette.border, 0.6),
            transition: `width ${motion.standard}, background ${motion.standard}`
          }}
        />
      ))}
    </div>
  );
}

export function OnboardingHeader({
  mode,
  step,
  onSkip
}: {
  mode: ThemeMode;
  step: OnboardingStep;
  onSkip: () => void;
}): JSX.Element {
  return (
    <header
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "20px 32px",
        flexShrink: 0
      }}
    >
      <ProgressDots mode={mode} step={step} />
      {step === "ready" ? (
        <span />
      ) : (
        <Button mode={mode} variant="ghost" size="compact" onClick={onSkip}>
          {uiText(step === "welcome" ? "onboarding.skipSetup" : "onboarding.skipStep")}
        </Button>
      )}
    </header>
  );
}

export function OnboardingFooter({
  mode,
  step,
  onBack,
  onContinue
}: {
  mode: ThemeMode;
  step: OnboardingStep;
  onBack: () => void;
  onContinue: () => void;
}): ReactNode {
  if (step === "welcome" || step === "ready") return null;
  return (
    <footer
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "16px 32px 24px",
        flexShrink: 0
      }}
    >
      <Button mode={mode} variant="secondary" onClick={onBack}>
        {uiText("onboarding.back")}
      </Button>
      <Button mode={mode} variant="primary" onClick={onContinue}>
        {uiText("onboarding.continue")}
      </Button>
    </footer>
  );
}
