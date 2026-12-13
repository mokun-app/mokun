/**
 * The page area while a navigation stopped at an untrusted certificate —
 * Swift `BrowserCertificateWarning` parity. The runtime owns the refusal
 * (`browserPane.certificate`); this asks the user to go back or to accept that
 * host anyway (`proceedUnsafe`). Events stop here: nothing reaches the page.
 */

import { useEffect, useRef, type JSX } from "react";
import type { BrowserCertificateWarning as CertificateWarning } from "../../domain/browser-pane.js";
import { Button } from "../../ui/primitives/Button.js";
import { IconTile } from "../../ui/primitives/ToolbarButton.js";
import {
  fontStacks,
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  layers,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";

export interface BrowserCertificateWarningProps {
  mode: ThemeMode;
  warning: CertificateWarning;
  onBack: () => void;
  onProceed: () => void;
}

function bodyOf(warning: CertificateWarning): string {
  const { host } = warning;
  if (!warning.canProceed) return uiText("browser.certificate.blocked", { host });
  switch (warning.kind) {
    case "untrusted":
      return uiText("browser.certificate.untrusted", { host });
    case "hostname":
      return uiText("browser.certificate.hostname", { host });
    case "expired":
      return uiText("browser.certificate.expired", { host });
    default:
      return uiText("browser.certificate.other", { host });
  }
}

export function BrowserCertificateWarning({
  mode,
  warning,
  onBack,
  onProceed
}: BrowserCertificateWarningProps): JSX.Element {
  const palette = paletteFor(mode);
  const rootRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    rootRef.current?.querySelector<HTMLButtonElement>("button[data-default]")?.focus();
  }, [warning.host, warning.code]);
  const stop = (event: { stopPropagation: () => void }): void => event.stopPropagation();
  return (
    <div
      ref={rootRef}
      role="alertdialog"
      aria-label={uiText("browser.certificate.title")}
      onMouseDown={stop}
      onMouseMove={stop}
      onWheel={stop}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Escape") onBack();
      }}
      style={{
        position: "absolute",
        inset: 0,
        zIndex: layers.raised,
        display: "flex",
        justifyContent: "center",
        alignItems: "flex-start",
        padding: "32px 16px",
        overflowY: "auto",
        background: palette.panelBackground
      }}
    >
      <div
        style={{
          width: "min(460px, 100%)",
          boxSizing: "border-box",
          padding: 16,
          borderRadius: radii.card,
          border: `1px solid ${withAlpha(palette.borderSoft, 0.9)}`,
          display: "flex",
          flexDirection: "column",
          gap: 12
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <IconTile mode={mode} glyph="warning" />
          <div style={{ minWidth: 0 }}>
            <div style={{ ...sizeStyle("body", "semibold"), color: palette.ink }}>
              {uiText("browser.certificate.title")}
            </div>
            <div style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>{warning.host}</div>
          </div>
        </div>
        <p data-selectable="" style={{ margin: 0, ...sizeStyle("body"), color: palette.ink }}>
          {bodyOf(warning)}
        </p>
        {warning.code ? (
          <code
            data-selectable=""
            style={{
              fontFamily: fontStacks.mono,
              ...sizeStyle("monoCaption"),
              color: palette.inkMuted
            }}
          >
            {warning.code}
          </code>
        ) : null}
        <div style={{ display: "flex", justifyContent: "flex-end", flexWrap: "wrap", gap: 8 }}>
          {warning.canProceed ? (
            <Button mode={mode} variant="danger" onClick={onProceed}>
              {uiText("browser.certificate.proceed")}
            </Button>
          ) : null}
          <Button mode={mode} variant="primary" data-default="" onClick={onBack}>
            {uiText("browser.certificate.back")}
          </Button>
        </div>
      </div>
    </div>
  );
}
