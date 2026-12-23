/**
 * A slider with the accent up to its handle and a quiet rest. The browser's own
 * paints the rest almost black beside a light accent.
 */

import type { CSSProperties, InputHTMLAttributes, JSX } from "react";
import { paletteFor, type ThemeMode } from "../theme/tokens.js";

export interface SliderProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "type" | "min" | "max" | "value" | "style"
> {
  mode: ThemeMode;
  min: number;
  max: number;
  value: number;
}

export function Slider({ mode, min, max, value, ...input }: SliderProps): JSX.Element {
  const palette = paletteFor(mode);
  const part = max > min ? Math.min(1, Math.max(0, (value - min) / (max - min))) : 0;
  const style = {
    "--slider-part": part,
    "--slider-fill": palette.accentFill,
    "--slider-rest": palette.borderSoft,
    "--slider-handle": palette.chromeRaised
  } as CSSProperties;
  return (
    <input
      {...input}
      type="range"
      className="cx-slider"
      min={min}
      max={max}
      value={value}
      style={style}
    />
  );
}
