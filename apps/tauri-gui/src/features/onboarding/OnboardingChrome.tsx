/** The frame around every step: the named step strip on top, Back · hint · one button in the footer bar. */

import type { ComponentProps, JSX, ReactNode } from "react";
import { SurfaceTransition } from "../shell/SurfaceTransition.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { Divider } from "../../ui/primitives/Divider.js";
import { ScrollArea } from "../../ui/primitives/ScrollArea.js";
import { Spinner } from "../../ui/primitives/Spinner.js";
import {
  elevation,
  iconSizes,
  opacity,
  paletteFor,
  radii,
  sizeStyle,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { ONBOARDING_STEPS, stepNumber, type OnboardingStep } from "./onboarding-steps.js";
import { uiText } from "../../i18n/ui-text.js";

/** @provenance design — the strip's height: the title bar the window controls sit in. */
export const STRIP_HEIGHT = 52;
/** @provenance design — the footer bar's height. */
export const FOOTER_HEIGHT = 68;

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

/** The seven step names centred in the title bar: done ones checked, the current one raised, later ones muted. */
export function OnboardingStrip({
  mode,
  step
}: {
  mode: ThemeMode;
  step: OnboardingStep;
}): JSX.Element {
  const palette = paletteFor(mode);
  const current = stepNumber(step) - 1;
  return (
    <div
      style={{
        height: STRIP_HEIGHT,
        flexShrink: 0,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: palette.sidebarBackground
      }}
    >
      <ol
        aria-label={uiText("onboarding.steps.label")}
        style={{
          listStyle: "none",
          margin: 0,
          padding: 0,
          display: "flex",
          alignItems: "center",
          gap: 10,
          ...sizeStyle("bodySmall")
        }}
      >
        {ONBOARDING_STEPS.map((id, index) => (
          <li
            key={id}
            aria-current={index === current ? "step" : undefined}
            style={{ display: "flex", alignItems: "center", gap: 10 }}
          >
            {index > 0 ? (
              <span aria-hidden="true" style={{ display: "inline-flex", color: palette.border }}>
                <PhosphorGlyph id="caret-right" size={iconSizes.chevron} />
              </span>
            ) : null}
            <span
              style={
                index === current
                  ? {
                      padding: "4px 10px",
                      borderRadius: radii.toolbarButton,
                      background: palette.panelBackground,
                      color: palette.ink,
                      ...sizeStyle("bodySmall", "semibold"),
                      boxShadow: `inset 0 0 0 1px ${palette.borderSoft}, ${elevation("raised")}`
                    }
                  : {
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 4,
                      color: index < current ? palette.inkSecondary : palette.inkMuted
                    }
              }
            >
              {index < current ? (
                <span aria-hidden="true" style={{ display: "inline-flex", color: palette.accent }}>
                  <PhosphorGlyph id="check" size={iconSizes.caption} />
                </span>
              ) : null}
              {uiText(`onboarding.steps.${id}`)}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** What the footer's one right-hand button says and does. */
export interface FooterAction {
  label: string;
  primary: boolean;
  onClick: () => void;
}

/** Back on the left, one short hint in the middle, the step's one button on the right. */
export function OnboardingFooter({
  mode,
  hint,
  lock,
  action,
  onBack
}: {
  mode: ThemeMode;
  hint: string | null;
  lock: boolean;
  action: FooterAction;
  onBack: () => void;
}): ReactNode {
  const palette = paletteFor(mode);
  return (
    <>
      <Divider mode={mode} strength="section" />
      <footer
        style={{
          height: FOOTER_HEIGHT,
          flexShrink: 0,
          boxSizing: "border-box",
          padding: "0 28px",
          display: "flex",
          alignItems: "center",
          gap: 12,
          background: palette.sidebarBackground
        }}
      >
        <Button mode={mode} variant="secondary" onClick={onBack}>
          {uiText("onboarding.back")}
        </Button>
        <span
          style={{
            flex: 1,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 6,
            ...sizeStyle("bodySmall"),
            color: palette.inkMuted
          }}
        >
          {hint && lock ? <PhosphorGlyph id="lock" size={iconSizes.control} /> : null}
          {hint}
        </span>
        <Button
          mode={mode}
          variant={action.primary ? "primary" : "secondary"}
          onClick={action.onClick}
        >
          {action.label}
        </Button>
      </footer>
    </>
  );
}

/**
 * The frame of every step after the welcome: strip, the step in a scrolling area, footer bar.
 * `link` other than ready holds the step behind the runtime notice.
 */
export function StepFrame({
  mode,
  step,
  link,
  onRetry,
  footer,
  children
}: {
  mode: ThemeMode;
  step: OnboardingStep;
  link: OnboardingLink;
  onRetry: () => void;
  footer: Omit<ComponentProps<typeof OnboardingFooter>, "mode">;
  children: ReactNode;
}): JSX.Element {
  return (
    <>
      <OnboardingStrip mode={mode} step={step} />
      <SurfaceTransition transitionKey={step}>
        <ScrollArea
          as="main"
          style={{
            flex: 1,
            // Every step fits the window; only the import screens and a small screen outgrow
            // it, and scroll here rather than the whole document under the controls.
            boxSizing: "border-box",
            padding: `${STRIP_HEIGHT - 28}px 64px 20px`,
            display: "flex",
            flexDirection: "column",
            gap: 16
          }}
        >
          <OnboardingRuntimeNotice mode={mode} link={link} onRetry={onRetry} />
          {link === "ready" ? (
            children
          ) : (
            <div inert aria-hidden="true" style={{ opacity: opacity.dimmed }}>
              {children}
            </div>
          )}
        </ScrollArea>
      </SurfaceTransition>
      <OnboardingFooter mode={mode} {...footer} />
    </>
  );
}
