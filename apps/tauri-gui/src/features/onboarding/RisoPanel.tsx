/**
 * The riso print of onboarding's welcome and ready screens: the website's cup
 * on a paper panel with a faint grain and a print-brown edge (palette roles
 * `printPaper` / `printEdge`).
 */

import type { JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import cupUrl from "./riso-cup.svg";
import cupDarkUrl from "./riso-cup-dark.svg";
import { paletteFor, type ThemeMode } from "../../ui/theme/tokens.js";

/** The cup as the website draws it, at a square `size`; in dark mode its steam is light so it shows on print brown. */
export function RisoCup({
  mode,
  size,
  alt = ""
}: {
  mode: ThemeMode;
  size: number;
  alt?: string;
}): JSX.Element {
  const src = mode === "dark" ? cupDarkUrl : cupUrl;
  return <img src={src} alt={alt} width={size} height={size} style={{ display: "block" }} />;
}

/** A left panel of `width`, full height: paper, grain, the cup centred, a 2 px edge on the right. */
export function RisoPanel({ mode, width }: { mode: ThemeMode; width: number }): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div
      style={{
        position: "absolute",
        left: 0,
        top: 0,
        bottom: 0,
        width,
        boxSizing: "border-box",
        background: palette.printPaper,
        borderRight: `2px solid ${palette.printEdge}`,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden"
      }}
    >
      <svg
        aria-hidden="true"
        style={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          pointerEvents: "none"
        }}
      >
        <filter id="onboarding-paper-grain">
          <feTurbulence
            type="fractalNoise"
            baseFrequency=".85"
            numOctaves="2"
            stitchTiles="stitch"
          />
          <feColorMatrix values="0 0 0 0 0.29  0 0 0 0 0.16  0 0 0 0 0.11  0 0 0 0.10 0" />
        </filter>
        <rect width="100%" height="100%" filter="url(#onboarding-paper-grain)" />
      </svg>
      <div style={{ position: "relative", marginTop: 20 }}>
        <RisoCup mode={mode} size={290} alt={uiText("onboarding.welcome.cup")} />
      </div>
    </div>
  );
}
