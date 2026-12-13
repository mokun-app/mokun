/**
 * "Format" under the start page's composer: one tile per output
 * type the runtime catalog serves (icon + title, the type's description as
 * tooltip), and the "Starting point" — from scratch or one of the chosen type's
 * pack templates, each as a card with the runtime's picture of it (C4). Which
 * types exist is the runtime's call — a new type is a new tile, no client
 * change.
 */

import { useState, type JSX } from "react";
import type { DesignCatalogPreviewLoader } from "../../app/use-design-catalog-previews.js";
import type { DesignOutputTypeView, DesignTemplateView } from "../../domain/design-catalog.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  opacity,
  iconSizes,
  sizeStyle,
  weights
} from "../../ui/theme/tokens.js";
import { DesignTemplateCard } from "./DesignTemplateCard.js";
import { persistDesignFormatExpanded, readDesignFormatExpanded } from "./design-format-prefs.js";
import { useRadioRoving } from "./use-radio-roving.js";
import { uiText } from "../../i18n/ui-text.js";

function TypeTile(props: {
  mode: ThemeMode;
  type: DesignOutputTypeView;
  active: boolean;
  onSelect: () => void;
}): JSX.Element {
  const { mode, type, active } = props;
  const palette = paletteFor(mode);
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      aria-label={type.title}
      title={type.description ?? type.title}
      className={active ? "cx-press" : "cx-press cx-hover-row"}
      onClick={props.onSelect}
      style={{
        display: "grid",
        justifyItems: "center",
        alignContent: "center",
        gap: 10,
        minHeight: 118,
        padding: "12px 6px",
        borderRadius: radii.card,
        border: `1.5px solid ${active ? withAlpha(palette.accentFill, opacity.dimmed) : "transparent"}`,
        // Unselected cells take the shared row hover; an inline fill would mask it.
        ...(active ? { background: palette.panelBackground } : {}),
        color: palette.ink
      }}
    >
      <span
        aria-hidden="true"
        style={{
          width: 58,
          height: 66,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          borderRadius: radii.tile,
          background: palette.panelBackground,
          border: `1px solid ${withAlpha(palette.borderSoft, opacity.nearSolid)}`,
          boxShadow: `0 2px 3px ${withAlpha(palette.shadowInk, opacity.subtleFill)}`,
          color: active ? palette.accent : palette.inkSecondary
        }}
      >
        <PhosphorGlyph id={type.icon} size={iconSizes.display} />
      </span>
      <span
        style={{
          ...sizeStyle("caption"),
          fontWeight: active ? weights.semibold : weights.medium,
          color: active ? palette.ink : palette.inkSecondary,
          textAlign: "center",
          lineHeight: 1.25
        }}
      >
        {type.title}
      </span>
    </button>
  );
}

export function DesignTemplateGallery(props: {
  mode: ThemeMode;
  outputTypes: DesignOutputTypeView[];
  selectedType: string | null;
  onSelectType: (id: string) => void;
  /** Pack templates of the selected type. */
  templates: DesignTemplateView[];
  /** Null: from scratch (no template). */
  template: string | null;
  onSelectTemplate: (id: string | null) => void;
  /** Template pictures (runtime); absent shows the type's icon. */
  loader?: DesignCatalogPreviewLoader | undefined;
  /** The page's chosen design system: the tiles show each template in it. */
  system?: string | null | undefined;
}): JSX.Element | null {
  const { mode } = props;
  const palette = paletteFor(mode);
  const typeRoving = useRadioRoving<HTMLDivElement>(true);
  const templateRoving = useRadioRoving<HTMLDivElement>(true);
  const [expanded, setExpanded] = useState(readDesignFormatExpanded);
  if (props.outputTypes.length === 0) return null;
  const selected = props.outputTypes.find((type) => type.id === props.selectedType);
  const toggle = (): void => {
    persistDesignFormatExpanded(!expanded);
    setExpanded(!expanded);
  };
  return (
    <section
      aria-label={uiText("design.templates.choose")}
      style={{
        display: "grid",
        gap: 12,
        padding: 16,
        borderRadius: radii.emptyCard,
        background: withAlpha(palette.panelMuted, opacity.faint),
        border: `1px solid ${withAlpha(palette.borderSoft, opacity.dimmed)}`
      }}
    >
      <button
        type="button"
        aria-expanded={expanded}
        title={
          expanded ? uiText("design.templates.hideFormats") : uiText("design.templates.showFormats")
        }
        onClick={toggle}
        style={{
          justifySelf: "start",
          display: "inline-flex",
          alignItems: "center",
          gap: 6,
          padding: 0,
          background: "transparent",
          border: 0,
          color: palette.inkSecondary,
          ...sizeStyle("caption", "semibold")
        }}
      >
        {uiText("design.templates.output")}
        <PhosphorGlyph id={expanded ? "caret-up" : "caret-down"} size={iconSizes.chevron} />
        {!expanded && selected ? (
          <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
            {`· ${selected.title}`}
          </span>
        ) : null}
      </button>
      {expanded ? (
        <>
          <div
            role="radiogroup"
            aria-label={uiText("design.templates.output")}
            ref={typeRoving.ref}
            onKeyDown={typeRoving.onKeyDown}
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(116px, 1fr))",
              gap: 10
            }}
          >
            {props.outputTypes.map((type) => (
              <TypeTile
                key={type.id}
                mode={mode}
                type={type}
                active={type.id === props.selectedType}
                onSelect={() => props.onSelectType(type.id)}
              />
            ))}
          </div>
          {selected?.description ? (
            <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
              {selected.description}
            </span>
          ) : null}
          {selected && props.templates.length > 0 ? (
            <div style={{ display: "grid", gap: 8 }}>
              <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
                {uiText("design.templates.startFrom")}
              </span>
              <div
                role="radiogroup"
                aria-label={uiText("design.templates.template")}
                ref={templateRoving.ref}
                onKeyDown={templateRoving.onKeyDown}
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))",
                  gap: 8
                }}
              >
                <DesignTemplateCard
                  mode={mode}
                  loader={props.loader}
                  template={null}
                  glyph={selected.icon}
                  selected={props.template === null}
                  onSelect={() => props.onSelectTemplate(null)}
                />
                {props.templates.map((entry) => (
                  <DesignTemplateCard
                    key={entry.id}
                    mode={mode}
                    loader={props.loader}
                    template={entry}
                    glyph={selected.icon}
                    system={props.system}
                    selected={entry.id === props.template}
                    onSelect={() => props.onSelectTemplate(entry.id)}
                  />
                ))}
              </div>
            </div>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
