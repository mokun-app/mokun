/**
 * The toast — Swift `MokunToastBanner`: a floating card at the bottom-trailing
 * corner with a status glyph, up to three lines of text, an optional action
 * and a dismiss ×. State and timings live in `application/toast-store.ts`.
 */

import type { JSX } from "react";
import { useSyncExternalStore } from "react";
import { currentToast, dismissToast, subscribeToast } from "../../application/toast-store.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../icons/PhosphorGlyph.js";
import {
  elevation,
  layers,
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  iconSizes,
  tileSizes,
  sizeStyle
} from "../theme/tokens.js";
import { Button } from "./Button.js";
import { ToolbarButton } from "./ToolbarButton.js";

export function ToastHost({ mode }: { mode: ThemeMode }): JSX.Element | null {
  const toast = useSyncExternalStore(subscribeToast, currentToast, currentToast);
  if (!toast) return null;
  const palette = paletteFor(mode);
  const { action } = toast;
  return (
    <div
      key={toast.id}
      role={toast.isError ? "alert" : "status"}
      className="cx-pop-in"
      style={{
        position: "fixed",
        insetInlineEnd: 20,
        bottom: 20,
        zIndex: layers.toast,
        display: "flex",
        alignItems: "center",
        gap: 10,
        maxWidth: 380,
        padding: "12px 14px",
        borderRadius: radii.popover,
        background: palette.panelBackground,
        border: `1px solid ${withAlpha(palette.borderSoft, 0.9)}`,
        boxShadow: elevation("overlay"),
        color: palette.ink,
        ...sizeStyle("label", "medium")
      }}
    >
      <span
        aria-hidden="true"
        style={{
          display: "inline-flex",
          flexShrink: 0,
          color: toast.isError ? palette.danger : palette.success
        }}
      >
        <PhosphorGlyph id={toast.isError ? "warning" : "check-circle"} size={iconSizes.toolbar} />
      </span>
      <span data-selectable="" style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>
        {toast.text}
      </span>
      {action ? (
        <Button
          mode={mode}
          variant="secondary"
          size="mini"
          onClick={() => {
            action.run();
            dismissToast();
          }}
        >
          {action.title}
        </Button>
      ) : null}
      <ToolbarButton
        mode={mode}
        label={uiText("interactions.dismiss")}
        glyph="x"
        size={tileSizes.sm}
        onClick={dismissToast}
      />
    </div>
  );
}
