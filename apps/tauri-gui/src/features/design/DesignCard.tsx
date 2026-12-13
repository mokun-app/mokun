/**
 * A design project's card on the Design tab overview: the cover the runtime
 * renders of its newest page (a spinner while it renders, the palette glyph
 * when the design has no page yet), name, output type and its actions menu.
 * Swift `DesignProjectCard` in `DesignOverviewComponents.swift`.
 */

import { Spinner } from "../../ui/primitives/Spinner.js";
import { useState, type JSX } from "react";
import type { ChatProjectSummary } from "../../application/session-store.js";
import type { DesignCoverView } from "../../domain/design-catalog.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import {
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  motion,
  iconSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";

export function DesignCard(props: {
  mode: ThemeMode;
  project: ChatProjectSummary;
  /** Undefined while the runtime renders it; null when the design has no page yet. */
  cover: DesignCoverView | null | undefined;
  typeTitle: string;
  onOpen: () => void;
  /** Opens the design's actions menu at viewport coordinates. */
  onMenu?: (x: number, y: number) => void;
}): JSX.Element {
  const palette = paletteFor(props.mode);
  const [hovered, setHovered] = useState(false);
  return (
    <div
      style={{ position: "relative", display: "grid" }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onContextMenu={(event) => {
        if (!props.onMenu) return;
        event.preventDefault();
        props.onMenu(event.clientX, event.clientY);
      }}
    >
      <button
        type="button"
        className="cx-press"
        onClick={props.onOpen}
        aria-label={uiText("design.common.openItem", { name: props.project.name })}
        style={{
          display: "grid",
          gridTemplateRows: "auto auto",
          padding: 0,
          textAlign: "start",
          overflow: "hidden",
          borderRadius: radii.card,
          border: `1px solid ${withAlpha(palette.borderSoft, 0.8)}`,
          background: palette.panelBackground,
          color: palette.ink
        }}
      >
        <div
          style={{
            aspectRatio: "16 / 10",
            background: withAlpha(palette.panelMuted, 0.6),
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: palette.inkMuted
          }}
        >
          {props.cover ? (
            <img
              src={props.cover.imageUrl}
              alt=""
              style={{ width: "100%", height: "100%", objectFit: "cover", objectPosition: "top" }}
            />
          ) : props.cover === undefined ? (
            <Spinner size="small" label={uiText("design.card.loadingCover")} tone="inherit" />
          ) : (
            <PhosphorGlyph id="palette" size={iconSizes.display} />
          )}
        </div>
        <div style={{ padding: "10px 12px", display: "grid", gap: 2 }}>
          <span style={{ ...sizeStyle("body", "semibold") }}>{props.project.name}</span>
          <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
            {props.typeTitle}
          </span>
        </div>
      </button>
      {props.onMenu ? (
        <span
          style={{
            position: "absolute",
            top: 6,
            insetInlineEnd: 6,
            borderRadius: radii.toolbarButton,
            background: withAlpha(palette.panelBackground, 0.92),
            opacity: hovered ? 1 : 0,
            transition: `opacity ${motion.quick}`
          }}
        >
          <ToolbarButton
            mode={props.mode}
            label={uiText("design.common.itemActions", { name: props.project.name })}
            glyph="dots-three"
            onClick={(event) => {
              const box = event.currentTarget.getBoundingClientRect();
              props.onMenu?.(box.left, box.bottom + 4);
            }}
          />
        </span>
      ) : null}
    </div>
  );
}
