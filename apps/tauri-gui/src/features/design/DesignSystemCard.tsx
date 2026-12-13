/**
 * One design system as a card: its colors as a swatch strip, its name and the
 * runtime's one-line summary. Used by the composer's design-system popover
 * and the Design systems tab, so a system looks the same wherever it is
 * picked. "None" is the same card without colors. The large card leads with
 * the runtime's specimen (name in its heading font, palette, type, a button)
 * when the runtime can render one.
 */

import { useState, type JSX } from "react";
import type { DesignCatalogPreviewLoader } from "../../app/use-design-catalog-previews.js";
import type { DesignSystemView } from "../../domain/design-catalog.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  paletteFor,
  radii,
  typeScale,
  withAlpha,
  type ThemeMode,
  weights,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { TextField } from "../../ui/primitives/TextField.js";
import { RemoveBadge } from "./DesignChoiceChip.js";
import { DesignCatalogPicture } from "./DesignTemplateCard.js";
import { uiText } from "../../i18n/ui-text.js";

export function DesignSystemCard(props: {
  mode: ThemeMode;
  /** Null: the "None" card (the template's own look). */
  system: DesignSystemView | null;
  selected: boolean;
  onSelect: () => void;
  /** Imported systems only: remove from the library. */
  onRemove?: () => void;
  /** Imported systems only: store a new title; false when the runtime refused it. */
  onRename?: (title: string) => Promise<boolean>;
  /** Name the pack category on the card (Style and Brand lists group by it). */
  showCategory?: boolean;
  /** Roomier card for the Design systems tab. */
  large?: boolean;
  /** Specimen pictures (large cards only); absent keeps the swatch strip alone. */
  loader?: DesignCatalogPreviewLoader | undefined;
}): JSX.Element {
  const palette = paletteFor(props.mode);
  const [hovered, setHovered] = useState(false);
  const { system } = props;
  const [editing, setEditing] = useState(false);
  // The new title stands on the card at once; the runtime's answer (or its refusal) settles it.
  const [renamedTo, setRenamedTo] = useState<string | null>(null);
  const title = renamedTo ?? system?.title ?? uiText("design.common.none");
  const rename = (next: string): void => {
    setEditing(false);
    const trimmed = next.trim();
    if (!props.onRename || trimmed.length === 0 || trimmed === title) return;
    setRenamedTo(trimmed);
    void props
      .onRename(trimmed)
      .catch(() => false)
      .finally(() => setRenamedTo(null));
  };
  const caption = system
    ? [props.showCategory ? system.category : "", system.summary].filter(Boolean).join(" · ") ||
      system.category ||
      (system.imported ? uiText("design.systemCard.imported") : "")
    : uiText("design.systemCard.noneCaption");
  const swatchHeight = props.large ? 34 : 18;
  return (
    <span
      style={{ position: "relative", display: "grid" }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setHovered(true)}
      onBlur={() => setHovered(false)}
    >
      <button
        type="button"
        role="radio"
        aria-checked={props.selected}
        aria-label={title}
        title={caption || undefined}
        data-popover-item=""
        className="cx-press"
        onClick={props.onSelect}
        style={{
          display: "grid",
          gap: 6,
          padding: props.large ? 10 : 8,
          textAlign: "start",
          borderRadius: radii.control,
          border: `1px solid ${props.selected ? withAlpha(palette.accentFill, 0.6) : withAlpha(palette.borderSoft, 0.8)}`,
          background: props.selected ? withAlpha(palette.accent, 0.08) : palette.panelBackground,
          color: palette.ink,
          minWidth: 0
        }}
      >
        {props.large && props.loader && system ? (
          <DesignCatalogPicture
            mode={props.mode}
            loader={props.loader}
            kind="system"
            id={system.id}
            glyph="palette"
          />
        ) : null}
        <SwatchStrip
          mode={props.mode}
          system={system}
          height={props.large && props.loader ? 8 : swatchHeight}
          glyphSize={props.large ? 14 : 10}
        />
        <span style={{ display: "grid", gap: 1, minWidth: 0 }}>
          <span
            style={{
              fontSize: props.large ? typeScale.body : typeScale.label,
              fontWeight: weights.semibold,
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis"
            }}
          >
            {title}
          </span>
          {caption ? (
            <span
              style={{
                ...sizeStyle("caption"),
                color: palette.inkMuted,
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis"
              }}
            >
              {caption}
            </span>
          ) : null}
        </span>
      </button>
      {props.onRemove ? (
        <RemoveBadge
          mode={props.mode}
          label={uiText("design.common.removeItem", { name: title })}
          visible={hovered && !editing}
          onRemove={props.onRemove}
        />
      ) : null}
      {props.onRename ? (
        <RemoveBadge
          mode={props.mode}
          label={uiText("design.systemCard.renameItem", { name: title })}
          visible={hovered && !editing}
          onRemove={() => setEditing(true)}
          glyph="pencil-simple"
          offset={props.onRemove ? 28 : 0}
        />
      ) : null}
      {editing ? (
        <RenameField
          mode={props.mode}
          title={title}
          onSubmit={rename}
          onCancel={() => setEditing(false)}
        />
      ) : null}
    </span>
  );
}

/** Covers the card while its title is edited; Enter stores, Escape or leaving cancels. */
function RenameField(props: {
  mode: ThemeMode;
  title: string;
  onSubmit: (title: string) => void;
  onCancel: () => void;
}): JSX.Element {
  const palette = paletteFor(props.mode);
  return (
    <span
      style={{
        position: "absolute",
        inset: 0,
        display: "grid",
        alignContent: "center",
        padding: 10,
        borderRadius: radii.control,
        background: withAlpha(palette.panelBackground, 0.97)
      }}
    >
      <TextField
        mode={props.mode}
        size="compact"
        fluid
        autoFocus
        defaultValue={props.title}
        aria-label={uiText("design.systemCard.renameField")}
        onKeyDown={(event) => {
          if (event.key === "Enter") props.onSubmit(event.currentTarget.value);
          if (event.key === "Escape") props.onCancel();
        }}
        onBlur={props.onCancel}
      />
    </span>
  );
}

function SwatchStrip(props: {
  mode: ThemeMode;
  system: DesignSystemView | null;
  height: number;
  glyphSize: number;
}): JSX.Element {
  const palette = paletteFor(props.mode);
  const { system } = props;
  return (
    <span
      aria-hidden="true"
      style={{
        display: "flex",
        height: props.height,
        borderRadius: radii.segment,
        overflow: "hidden",
        background: withAlpha(palette.panelMuted, 0.7),
        boxShadow: `inset 0 0 0 0.5px ${withAlpha(palette.ink, 0.14)}`,
        alignItems: "center",
        justifyContent: "center",
        color: palette.inkMuted
      }}
    >
      {system && system.swatches.length > 0 ? (
        system.swatches
          .slice(0, 8)
          .map((color) => (
            <span key={color} style={{ flex: 1, alignSelf: "stretch", background: color }} />
          ))
      ) : (
        <PhosphorGlyph id={system ? "palette" : "x"} size={props.glyphSize} />
      )}
    </span>
  );
}
