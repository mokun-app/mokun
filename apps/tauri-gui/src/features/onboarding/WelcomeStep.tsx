/** Step 1: the greeting beside the riso cup, the three spaces, and the privacy promise. */

import type { JSX } from "react";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import {
  iconSizes,
  paletteFor,
  radii,
  sizeStyle,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { RisoPanel } from "./RisoPanel.js";
import { StepHeading } from "./StepHeading.js";

/** @provenance design — the cup panel's width at the 1000 pt window. */
const PANEL_WIDTH = 420;

const SPACES = [
  { id: "code", glyph: "code" },
  { id: "chat", glyph: "chats" },
  { id: "design", glyph: "palette" }
] as const;

export function WelcomeStep({
  mode,
  onStart,
  onSkip
}: {
  mode: ThemeMode;
  onStart: () => void;
  onSkip: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div style={{ position: "relative", flex: 1, minHeight: 0 }}>
      <RisoPanel mode={mode} width={PANEL_WIDTH} />
      <main
        style={{
          position: "absolute",
          inset: 0,
          marginInlineStart: PANEL_WIDTH,
          boxSizing: "border-box",
          padding: "20px 64px 48px",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          gap: 24
        }}
      >
        <StepHeading
          mode={mode}
          title={uiText("onboarding.welcome.title")}
          subtitle={uiText("onboarding.welcome.subtitle")}
        />
        <ul
          style={{
            listStyle: "none",
            margin: 0,
            padding: 0,
            display: "flex",
            flexDirection: "column",
            gap: 14
          }}
        >
          {SPACES.map((space) => (
            <li key={space.id} style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
              <span
                aria-hidden="true"
                style={{
                  width: 32,
                  height: 32,
                  flexShrink: 0,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  borderRadius: radii.tile,
                  background: withAlpha(palette.accent, 0.12),
                  color: palette.accent
                }}
              >
                <PhosphorGlyph id={space.glyph} size={iconSizes.large} />
              </span>
              <span style={{ display: "flex", flexDirection: "column", gap: 2, paddingTop: 1 }}>
                <span style={{ ...sizeStyle("body", "semibold"), color: palette.ink }}>
                  {uiText(`welcome.spaces.${space.id}.label`)}
                </span>
                <span style={{ ...sizeStyle("bodySmall"), color: palette.inkSecondary }}>
                  {uiText(`welcome.spaces.${space.id}.subtitle`)}
                </span>
              </span>
            </li>
          ))}
        </ul>
        <div style={{ display: "flex", alignItems: "center", gap: 14, marginTop: 6 }}>
          <Button mode={mode} variant="primary" size="hero" autoFocus onClick={onStart}>
            {uiText("onboarding.welcome.getStarted")}
          </Button>
          <Button mode={mode} variant="ghost" onClick={onSkip}>
            {uiText("onboarding.skipSetup")}
          </Button>
        </div>
        <span
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            ...sizeStyle("bodySmall"),
            color: palette.inkMuted
          }}
        >
          <PhosphorGlyph id="lock" size={iconSizes.control} />
          {uiText("onboarding.welcome.privacy")}
        </span>
      </main>
    </div>
  );
}
