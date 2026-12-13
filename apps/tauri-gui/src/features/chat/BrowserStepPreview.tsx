/**
 * The picture of a browser step card as a small browser window: the pane's newest frame at a fixed 16:10
 * ratio, top-aligned like the page it shows, under an address strip. A newer frame replaces the old one only once it is loaded, so a running card
 * updates in place; until the first frame (or when there is none) the page's icon and host stand in.
 */

import type { JSX } from "react";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  controlSizes,
  elevation,
  iconSizes,
  opacity,
  paletteFor,
  radii,
  sizeStyle,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import type { StepImageHost } from "./step-image-host.js";
import { useStepImage } from "./use-step-image.js";

function Placeholder(props: {
  mode: ThemeMode;
  host: string;
  favicon: string | undefined;
}): JSX.Element {
  const palette = paletteFor(props.mode);
  return (
    <div
      data-role="browser-card-placeholder"
      style={{
        position: "absolute",
        inset: 0,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
        color: palette.inkMuted
      }}
    >
      {props.favicon ? (
        <img src={props.favicon} alt="" width={iconSizes.large} height={iconSizes.large} />
      ) : (
        <PhosphorGlyph id="globe" size={iconSizes.large} />
      )}
      {props.host ? <span style={sizeStyle("caption")}>{props.host}</span> : null}
    </div>
  );
}

function Frame(props: { host: StepImageHost; imageRef: string; alt: string }): JSX.Element | null {
  const image = useStepImage(props.host, props.imageRef, { keepPrevious: true });
  return image.status === "ready" ? (
    <img
      data-role="browser-card-frame"
      src={image.url}
      alt={props.alt}
      style={{
        position: "absolute",
        inset: 0,
        width: "100%",
        height: "100%",
        objectFit: "cover",
        objectPosition: "top"
      }}
    />
  ) : null;
}

/** The address strip of the window: the page's icon and address; while the run works a quiet apricot band sweeps its hairline. */
function Strip(props: {
  mode: ThemeMode;
  address: string;
  favicon: string | undefined;
  live: boolean;
}): JSX.Element {
  const palette = paletteFor(props.mode);
  return (
    <div
      style={{
        position: "relative",
        display: "flex",
        alignItems: "center",
        gap: 8,
        height: controlSizes.compactIcon,
        padding: "0 12px",
        background: palette.panelBackground,
        color: palette.inkSecondary,
        ...sizeStyle("caption")
      }}
    >
      <span style={{ display: "inline-flex", color: palette.inkMuted, flexShrink: 0 }}>
        {props.favicon ? (
          <img src={props.favicon} alt="" width={iconSizes.caption} height={iconSizes.caption} />
        ) : (
          <PhosphorGlyph id="globe" size={iconSizes.caption} />
        )}
      </span>
      <span
        data-role="browser-card-address"
        style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
      >
        {props.address}
      </span>
      <span
        data-role="browser-card-progress"
        data-live={props.live}
        className="cx-browser-progress"
        aria-hidden="true"
        style={{ background: palette.borderSoft, color: palette.accent }}
      />
    </div>
  );
}

/** The page as a small browser window: an address strip over the 16:10 picture, with a frame that tints apricot while it works. */
export function BrowserStepPreview(props: {
  mode: ThemeMode;
  imageHost: StepImageHost | null;
  imageRef: string | undefined;
  host: string;
  address: string;
  favicon: string | undefined;
  alt: string;
  live: boolean;
  onOpen: (() => void) | null;
}): JSX.Element {
  const palette = paletteFor(props.mode);
  const window = (
    <div
      data-role="browser-card-window"
      style={{
        overflow: "hidden",
        borderRadius: radii.panel,
        background: palette.panelMuted,
        boxShadow: `inset 0 0 0 1px ${props.live ? withAlpha(palette.accentFill, opacity.faint) : withAlpha(palette.borderSoft, opacity.nearSolid)}, ${elevation("raised")}`
      }}
    >
      <Strip mode={props.mode} address={props.address} favicon={props.favicon} live={props.live} />
      <div style={{ position: "relative", width: "100%", aspectRatio: "16 / 10" }}>
        <Placeholder mode={props.mode} host={props.host} favicon={props.favicon} />
        {props.imageHost && props.imageRef ? (
          <Frame host={props.imageHost} imageRef={props.imageRef} alt={props.alt} />
        ) : null}
      </div>
    </div>
  );
  if (!props.onOpen) return window;
  return (
    <button
      type="button"
      data-role="browser-card-window-open"
      aria-hidden="true"
      tabIndex={-1}
      onClick={props.onOpen}
      style={{
        display: "block",
        width: "100%",
        padding: 0,
        border: "none",
        background: "none",
        cursor: "default",
        textAlign: "start",
        font: "inherit",
        color: "inherit"
      }}
    >
      {window}
    </button>
  );
}
