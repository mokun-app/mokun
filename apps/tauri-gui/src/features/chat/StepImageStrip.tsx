/**
 * The pictures of an expanded rail step: a wrapping row of thumbnails, each
 * opening the lightbox. A picture that cannot be loaded or placed says so in
 * the UI language instead of showing tool text.
 */

import type { JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { fontStacks, paletteFor, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";
import { StepImagePreview } from "./StepImagePreview.js";
import { stepImageRef, type StepImageHost } from "./step-image-host.js";

export function StepImageStrip({
  mode,
  host,
  paths
}: {
  mode: ThemeMode;
  host: StepImageHost | null;
  paths: string[];
}): JSX.Element {
  const unavailable = (
    <span
      style={{
        fontFamily: fontStacks.chrome,
        ...sizeStyle("caption"),
        color: paletteFor(mode).railInk
      }}
    >
      {uiText("chat.stepImage.unavailable")}
    </span>
  );
  return (
    <div
      data-role="step-images"
      style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "flex-start" }}
    >
      {paths.map((path, index) => {
        const imageRef = host ? stepImageRef(path, host.workspaceRoot) : null;
        return imageRef && host ? (
          <StepImagePreview
            key={`${imageRef}-${index}`}
            mode={mode}
            host={host}
            imageRef={imageRef}
            fallback={unavailable}
          />
        ) : (
          <span key={`${path}-${index}`}>{unavailable}</span>
        );
      })}
    </div>
  );
}
