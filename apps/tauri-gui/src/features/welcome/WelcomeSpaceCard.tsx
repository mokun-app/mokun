/**
 * One of the start screen's three spaces (Swift `WelcomeSpaceCard`): a small
 * drawn miniature of the space on a soft apricot wash, then title and one
 * line. The space used last carries the accent rim; hover lifts the card and
 * its miniature.
 */
import { Spinner } from "../../ui/primitives/Spinner.js";
import type { CSSProperties, JSX } from "react";
import { useState } from "react";
import type { ClientSurface } from "../../application/design-shell.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  accentSurface,
  iconSizes,
  motion,
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  type ThemePalette,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";

export function WelcomeSpaceCard({
  mode,
  surface,
  label,
  subtitle,
  lastUsed,
  busy,
  disabled,
  onClick,
  decorative = false
}: {
  mode: ThemeMode;
  surface: ClientSurface;
  label: string;
  subtitle: string;
  lastUsed: boolean;
  busy: boolean;
  disabled: boolean;
  onClick: () => void;
  /** Shown, not pressed (the onboarding welcome): a plain group, not a button. */
  decorative?: boolean;
}): JSX.Element {
  const palette = paletteFor(mode);
  const [hovered, setHovered] = useState(false);
  const rim = lastUsed ? palette.accentFill : hovered ? palette.border : palette.borderSoft;
  const ease = motion.standard;
  const Root = decorative ? "div" : "button";
  return (
    <Root
      {...(decorative ? { role: "group" } : { type: "button" as const, disabled, onClick })}
      aria-label={uiText(lastUsed ? "welcome.card.labelLastUsed" : "welcome.card.label", {
        label,
        subtitle
      })}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "stretch",
        padding: 8,
        textAlign: "start",
        borderRadius: radii.emptyCard,
        border: `${lastUsed ? 1.5 : 1}px solid ${rim}`,
        background: palette.panelBackground,
        color: palette.ink,
        boxShadow: hovered
          ? `0 8px 16px ${withAlpha(palette.shadowInk, 0.1)}`
          : `0 3px 6px ${withAlpha(palette.shadowInk, 0.04)}`,
        transform: hovered ? "translateY(-2px)" : "none",
        transition: `box-shadow ${ease}, border-color ${ease}, transform ${ease}`,
        cursor: "default"
      }}
    >
      <span
        style={{
          height: 112,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          borderRadius: radii.control,
          background: `linear-gradient(135deg, ${withAlpha(palette.accentFill, hovered ? 0.34 : 0.26)}, ${withAlpha(palette.accentFill, 0.06)})`,
          transition: `background ${ease}`
        }}
      >
        <span
          aria-hidden="true"
          style={{
            display: "inline-flex",
            transform: hovered ? "translateY(-2px) scale(1.04)" : "none",
            transition: `transform ${ease}`
          }}
        >
          <WelcomeSpaceArt surface={surface} palette={palette} lifted={hovered} />
        </span>
      </span>
      <span style={{ display: "flex", flexDirection: "column", gap: 4, padding: "14px 8px 8px" }}>
        <span
          style={{
            display: "flex",
            alignItems: "baseline",
            justifyContent: "space-between",
            gap: 8
          }}
        >
          <span style={{ ...sizeStyle("heading", "semibold") }}>
            {busy ? uiText("welcome.card.opening") : label}
          </span>
          {busy ? (
            <Spinner size="small" tone="muted" />
          ) : lastUsed ? (
            <span
              style={{
                ...sizeStyle("badge", "semibold"),
                color: palette.inkSecondary,
                padding: "2px 8px",
                borderRadius: radii.pill,
                background: palette.panelMuted
              }}
            >
              {uiText("welcome.card.lastUsed")}
            </span>
          ) : null}
        </span>
        <span style={{ ...sizeStyle("bodySmall"), color: palette.inkSecondary, lineHeight: 1.4 }}>
          {subtitle}
        </span>
      </span>
    </Root>
  );
}

/** The miniature of a space (Swift `WelcomeSpaceArt`): code lines, a chat exchange, a canvas. */
function WelcomeSpaceArt({
  surface,
  palette,
  lifted
}: {
  surface: ClientSurface;
  palette: ThemePalette;
  lifted: boolean;
}): JSX.Element {
  const line = withAlpha(palette.ink, 0.16);
  const bar = (width: number, color: string): JSX.Element => (
    <span
      style={{ width, height: 6, borderRadius: radii.pill, background: color, display: "block" }}
    />
  );
  const sheet: CSSProperties = {
    background: palette.panelBackground,
    borderRadius: radii.control,
    boxShadow: `0 3px 6px ${withAlpha(palette.shadowInk, 0.06)}`
  };
  if (surface === "code") {
    const row = (indent: number, ...bars: JSX.Element[]): JSX.Element => (
      <span style={{ display: "flex", gap: 6, paddingInlineStart: indent }}>{bars}</span>
    );
    return (
      <span style={{ ...sheet, display: "flex", flexDirection: "column", gap: 8, padding: 14 }}>
        {row(0, bar(28, palette.accentFill), bar(56, line))}
        {row(16, bar(40, line), bar(32, palette.accentFill))}
        {row(16, bar(64, line))}
        {row(0, bar(20, palette.accentFill), bar(44, line))}
      </span>
    );
  }
  if (surface === "chat") {
    const bubble = (width: number, mine: boolean): JSX.Element => (
      <span
        style={{
          width,
          height: 24,
          borderRadius: radii.control,
          alignSelf: mine ? "flex-end" : "flex-start",
          ...(mine
            ? accentSurface(palette)
            : {
                background: palette.panelBackground,
                boxShadow: `inset 0 0 0 1px ${palette.borderSoft}`
              })
        }}
      />
    );
    return (
      <span style={{ width: 140, display: "flex", flexDirection: "column", gap: 6 }}>
        {bubble(96, false)}
        {bubble(72, true)}
        {bubble(56, false)}
      </span>
    );
  }
  return (
    <span style={{ ...sheet, position: "relative", width: 136, height: 80, display: "block" }}>
      <span
        style={{
          position: "absolute",
          left: 16,
          top: 14,
          width: 32,
          height: 32,
          borderRadius: "50%",
          background: palette.accentFill
        }}
      />
      <span
        style={{
          position: "absolute",
          left: 60,
          top: 34,
          width: 44,
          height: 28,
          borderRadius: radii.row,
          background: withAlpha(palette.accentFill, 0.55),
          transform: lifted ? "rotate(-8deg)" : "none",
          transition: `transform ${motion.standard}`
        }}
      />
      <span style={{ position: "absolute", left: 16, top: 58 }}>{bar(40, line)}</span>
      <span
        style={{
          position: "absolute",
          left: lifted ? 104 : 100,
          top: lifted ? 50 : 54,
          color: palette.ink,
          display: "inline-flex",
          transition: `left ${motion.standard}, top ${motion.standard}`
        }}
      >
        <PhosphorGlyph id="pencil" size={iconSizes.toolbar} />
      </span>
    </span>
  );
}
