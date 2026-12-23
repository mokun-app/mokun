/** The logo of a local model's maker, or the first letter of its name until there is one. */

import type { JSX } from "react";
import { paletteFor, radii, sizeStyle, tileSizes, type ThemeMode } from "../../ui/theme/tokens.js";
import { makerName, type ModelMakers } from "./use-model-makers.js";

export function ModelMakerLogo({
  mode,
  maker,
  model,
  makers,
  size = tileSizes.lg
}: {
  mode: ThemeMode;
  maker: string;
  /** Stands in where nothing names a maker. */
  model: string;
  makers: ModelMakers;
  size?: number;
}): JSX.Element {
  const palette = paletteFor(mode);
  const logo = makers.known.get(maker)?.logo;
  return (
    <span
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        flexShrink: 0,
        boxSizing: "border-box",
        borderRadius: radii.tile,
        border: `1px solid ${palette.borderSoft}`,
        background: palette.panelMuted,
        overflow: "hidden",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        ...sizeStyle("body", "semibold"),
        fontSize: Math.round(size * 0.42),
        color: palette.inkSecondary
      }}
    >
      {logo ? (
        <img
          src={logo}
          alt=""
          draggable={false}
          style={{ width: "100%", height: "100%", objectFit: "cover" }}
        />
      ) : (
        ([...(maker ? makerName(makers, maker) : model)][0] ?? "").toUpperCase()
      )}
    </span>
  );
}
