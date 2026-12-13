/** Step 1: the greeting, the three spaces, and the privacy promise. */

import type { JSX } from "react";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { paletteFor, type ThemeMode, iconSizes, sizeStyle } from "../../ui/theme/tokens.js";
import { WelcomeSpaceCard } from "../welcome/WelcomeSpaceCard.js";
import { StepHeading } from "./StepHeading.js";
import { uiText } from "../../i18n/ui-text.js";

const SPACES = [
  { id: "code", label: "welcome.spaces.code.label", subtitle: "welcome.spaces.code.subtitle" },
  { id: "chat", label: "welcome.spaces.chat.label", subtitle: "welcome.spaces.chat.subtitle" },
  { id: "design", label: "welcome.spaces.design.label", subtitle: "welcome.spaces.design.subtitle" }
] as const;

const noop = (): void => undefined;

export function WelcomeStep({
  mode,
  onStart
}: {
  mode: ThemeMode;
  onStart: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div
      style={{
        flex: 1,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 32,
        minHeight: 0
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 20 }}>
        <img src="/mokun-logo.png" alt="" width={72} height={72} />
        <StepHeading
          mode={mode}
          centered
          title={uiText("onboarding.welcome.title")}
          subtitle={uiText("onboarding.welcome.subtitle")}
        />
      </div>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
          gap: 12,
          width: "100%",
          maxWidth: 880
        }}
      >
        {SPACES.map((space) => (
          <WelcomeSpaceCard
            key={space.id}
            mode={mode}
            surface={space.id}
            label={uiText(space.label)}
            subtitle={uiText(space.subtitle)}
            lastUsed={false}
            busy={false}
            disabled={false}
            decorative
            onClick={noop}
          />
        ))}
      </div>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12 }}>
        <Button mode={mode} variant="primary" size="hero" autoFocus onClick={onStart}>
          {uiText("onboarding.welcome.getStarted")}
        </Button>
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
      </div>
    </div>
  );
}
