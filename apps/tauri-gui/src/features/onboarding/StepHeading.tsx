/** Title and one line of copy that open every onboarding step. */

import type { JSX } from "react";
import { paletteFor, type ThemeMode, roleStyle, sizeStyle } from "../../ui/theme/tokens.js";

export function StepHeading({
  mode,
  title,
  subtitle,
  centered = false
}: {
  mode: ThemeMode;
  title: string;
  subtitle?: string;
  centered?: boolean;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 8,
        flexShrink: 0,
        textAlign: centered ? "center" : "start",
        alignItems: centered ? "center" : "stretch"
      }}
    >
      <h1 style={{ margin: 0, ...roleStyle("displayTitle"), color: palette.ink }}>{title}</h1>
      {subtitle ? (
        <p
          style={{
            margin: 0,
            maxWidth: 640,
            ...sizeStyle("sectionTitle"),
            lineHeight: 1.5,
            color: palette.inkSecondary
          }}
        >
          {subtitle}
        </p>
      ) : null}
    </div>
  );
}
