/**
 * A rail image at full size — the picture alone (`ShellModalHost` with the
 * `image` variant: dimmed and blurred backdrop, focus trap, ✕ / Escape / a
 * click beside the picture), like Swift `ShellImageLightbox`. Portaled to
 * `<body>` so no transformed timeline ancestor clips it.
 */

import type { JSX } from "react";
import { createPortal } from "react-dom";
import { uiText } from "../../i18n/ui-text.js";
import { paletteFor, radii, withAlpha, type ThemeMode } from "../../ui/theme/tokens.js";
import { ShellModalCloseButton, ShellModalHost } from "../shell/ShellModal.js";

export function StepImageLightbox({
  mode,
  url,
  name,
  onClose
}: {
  mode: ThemeMode;
  url: string;
  name: string;
  onClose: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return createPortal(
    <ShellModalHost
      mode={mode}
      variant="image"
      label={uiText("chat.stepImage.lightbox", { name })}
      onDismiss={onClose}
    >
      <ShellModalCloseButton mode={mode} onClose={onClose} overMedia />
      {/* Transparent to the pointer: a click beside the picture reaches the host. */}
      <div
        data-role="step-image-lightbox"
        style={{
          flex: 1,
          minHeight: 0,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: 24,
          pointerEvents: "none"
        }}
      >
        <img
          src={url}
          alt={name}
          style={{
            display: "block",
            maxWidth: "100%",
            maxHeight: "100%",
            objectFit: "contain",
            pointerEvents: "auto",
            borderRadius: radii.card,
            boxShadow: `0 0 0 1px ${withAlpha(palette.borderSoft, 0.7)}, 0 16px 36px ${withAlpha(palette.shadowInk, 0.26)}`
          }}
        />
      </div>
    </ShellModalHost>,
    document.body
  );
}
