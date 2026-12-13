/**
 * Inset notice card — the one look for in-surface banners (runtime error,
 * reconnect, editor disk/save notices): a rounded card with the tone at 0.1
 * fill / 0.28 stroke, a tone glyph, the message, optional trailing actions
 * and an optional × dismiss (`ToolbarButton`). Never a full-width strip with
 * a hard border.
 */

import type { JSX, ReactNode } from "react";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import {
  noticeMetrics,
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  weights,
  tileSizes,
  roleStyle
} from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";

export type NoticeTone = "danger" | "warning" | "info" | "success";

export interface NoticeCardProps {
  mode: ThemeMode;
  tone: NoticeTone;
  /** `alert` for failures; `status` for progress (reconnect). */
  role: "alert" | "status";
  /** A bold first line above the message. */
  title?: ReactNode;
  children: ReactNode;
  /** Defaults to the tone's glyph. */
  glyph?: string;
  /** Trailing controls (compact buttons) before the dismiss ×. */
  actions?: ReactNode;
  onDismiss?: (() => void) | undefined;
  dismissLabel?: string;
  /** Outer margin; the card sits inset from its surface's edges. */
  margin?: string;
}

const TONE_GLYPH: Record<NoticeTone, string> = {
  danger: "warning",
  warning: "warning",
  info: "info",
  success: "check-circle"
};

export function noticeToneColor(mode: ThemeMode, tone: NoticeTone): string {
  const palette = paletteFor(mode);
  return tone === "danger"
    ? palette.danger
    : tone === "warning"
      ? palette.warning
      : tone === "success"
        ? palette.success
        : palette.inkSecondary;
}

export function NoticeCard({
  mode,
  tone,
  role,
  title,
  children,
  glyph,
  actions,
  onDismiss,
  dismissLabel = uiText("interactions.dismiss"),
  margin = "8px 12px 0"
}: NoticeCardProps): JSX.Element {
  const palette = paletteFor(mode);
  const color = noticeToneColor(mode, tone);
  return (
    <div
      role={role}
      className="cx-pop-in"
      style={{
        display: "flex",
        alignItems: "center",
        gap: noticeMetrics.gap,
        flexShrink: 0,
        margin,
        padding:
          onDismiss || actions
            ? `5px 6px 5px ${noticeMetrics.paddingH}px`
            : `${noticeMetrics.paddingV}px ${noticeMetrics.paddingH}px`,
        borderRadius: radii.control,
        background: withAlpha(color, noticeMetrics.fillAlpha),
        border: `1px solid ${withAlpha(color, noticeMetrics.strokeAlpha)}`,
        color: palette.ink,
        ...roleStyle("caption", "medium")
      }}
    >
      <span aria-hidden="true" style={{ color, display: "inline-flex", flexShrink: 0 }}>
        <PhosphorGlyph id={glyph ?? TONE_GLYPH[tone]} size={noticeMetrics.glyph} />
      </span>
      <span data-selectable="" style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>
        {title ? (
          <strong style={{ display: "block", fontWeight: weights.semibold }}>{title}</strong>
        ) : null}
        {children}
      </span>
      {actions}
      {onDismiss ? (
        <ToolbarButton
          mode={mode}
          label={dismissLabel}
          glyph="x"
          size={tileSizes.sm}
          onClick={onDismiss}
        />
      ) : null}
    </div>
  );
}
