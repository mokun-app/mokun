/**
 * The picture under an expanded rail step: a bounded thumbnail in the rail's
 * preview styling (panel-muted card, soft border, `radii.row`) that opens the
 * lightbox on click. While the bytes load it says so; when the image cannot be
 * shown (no bridge, refused, gone) it falls back to the step's own text.
 */

import { useState, type JSX, type ReactNode } from "react";
import { uiText } from "../../i18n/ui-text.js";
import {
  fontStacks,
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { StepImageLightbox } from "./StepImageLightbox.js";
import { stepImageName, type StepImageHost } from "./step-image-host.js";
import { useStepImage } from "./use-step-image.js";

/** @provenance design */
const THUMBNAIL_MAX_HEIGHT = 220;

export function StepImagePreview({
  mode,
  host,
  imageRef,
  fallback
}: {
  mode: ThemeMode;
  host: StepImageHost;
  imageRef: string;
  /** What the step shows when the picture cannot be loaded. */
  fallback: ReactNode;
}): JSX.Element {
  const palette = paletteFor(mode);
  const image = useStepImage(host, imageRef);
  const [open, setOpen] = useState(false);
  const name = stepImageName(imageRef);

  if (image.status === "failed") return <>{fallback}</>;
  if (image.status === "loading") {
    return (
      <span
        role="status"
        style={{ ...sizeStyle("caption"), color: palette.railInk, fontFamily: fontStacks.chrome }}
      >
        {uiText("chat.common.loading")}
      </span>
    );
  }
  return (
    <>
      <button
        type="button"
        data-role="step-image"
        aria-label={uiText("chat.stepImage.open", { name })}
        title={name}
        onClick={() => setOpen(true)}
        style={{
          display: "block",
          maxWidth: "100%",
          padding: 4,
          cursor: "zoom-in",
          borderRadius: radii.row,
          border: `1px solid ${withAlpha(palette.borderSoft, 0.9)}`,
          background: palette.panelMuted
        }}
      >
        <img
          src={image.url}
          alt={name}
          style={{
            display: "block",
            maxWidth: "100%",
            maxHeight: THUMBNAIL_MAX_HEIGHT,
            objectFit: "contain",
            borderRadius: radii.segment
          }}
        />
      </button>
      {open ? (
        <StepImageLightbox mode={mode} url={image.url} name={name} onClose={() => setOpen(false)} />
      ) : null}
    </>
  );
}
