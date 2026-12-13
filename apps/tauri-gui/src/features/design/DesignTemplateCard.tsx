/**
 * A template as a card with its picture: the runtime renders
 * the template's example page (`getDesignCatalogPreview`); without one the
 * card shows its type's icon. Used under the composer ("Start from") and in
 * the Templates gallery, so a template looks the same wherever it is picked.
 * `DesignCatalogPicture` is the shared picture slot (templates and systems);
 * it asks for its picture once it scrolls into view, so a long catalog
 * (150+ systems) renders only what the user looks at.
 */

import { useEffect, useRef, useState, type JSX } from "react";
import type {
  DesignCatalogPreviewKind,
  DesignCatalogPreviewLoader
} from "../../app/use-design-catalog-previews.js";
import { IconTile } from "../../ui/primitives/ToolbarButton.js";
import {
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  tileSizes,
  iconSizes,
  sizeStyle,
  weights
} from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";

export function DesignCatalogPicture(props: {
  mode: ThemeMode;
  loader: DesignCatalogPreviewLoader | undefined;
  kind: DesignCatalogPreviewKind;
  /** Null: no picture to ask for (the "From scratch" card). */
  id: string | null;
  glyph: string;
  aspect?: string;
  /** A template tile drawn in this design system (pack or library id). */
  system?: string | null | undefined;
}): JSX.Element {
  const palette = paletteFor(props.mode);
  const { loader, kind, id, system } = props;
  const ref = useRef<HTMLSpanElement | null>(null);
  const seen = useInView(ref);
  useEffect(() => {
    if (id && seen) loader?.load(kind, id, system);
  }, [loader, kind, id, seen, system]);
  const picture = id ? loader?.get(kind, id, system) : null;
  return (
    <span
      ref={ref}
      aria-hidden="true"
      className={picture === undefined && loader ? "cx-skeleton" : undefined}
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        aspectRatio: props.aspect ?? "16 / 10",
        width: "100%",
        overflow: "hidden",
        borderRadius: radii.control,
        background: withAlpha(palette.panelMuted, 0.7),
        boxShadow: `inset 0 0 0 0.5px ${withAlpha(palette.ink, 0.12)}`
      }}
    >
      {picture ? (
        <img
          src={picture}
          alt=""
          draggable={false}
          style={{ width: "100%", height: "100%", objectFit: "cover", objectPosition: "top" }}
        />
      ) : picture === null || !loader ? (
        <IconTile
          mode={props.mode}
          glyph={props.glyph}
          size={tileSizes.lg}
          glyphSize={iconSizes.large}
          tint={palette.inkSecondary}
        />
      ) : null}
    </span>
  );
}

/** True once the element came near the viewport (and stays true); at once without an observer. */
function useInView(ref: { current: Element | null }): boolean {
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === "undefined");
  useEffect(() => {
    const element = ref.current;
    if (seen || !element || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setSeen(true);
      },
      { rootMargin: "200px" }
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, seen]);
  return seen;
}

export function DesignTemplateCard(props: {
  mode: ThemeMode;
  loader: DesignCatalogPreviewLoader | undefined;
  /** Null: the "From scratch" card (no template — the type's own start). */
  template: { id: string; title: string; description: string } | null;
  glyph: string;
  selected: boolean;
  /** `radio` inside a radiogroup; `button` in the gallery (picking sets the composer). */
  role?: "radio" | "button";
  /** Caption under the title (the gallery names the type). */
  caption?: string;
  /** The design system the page has chosen: the tile shows the template in it. */
  system?: string | null | undefined;
  onSelect: () => void;
}): JSX.Element {
  const { mode, template } = props;
  const palette = paletteFor(mode);
  const title = template?.title ?? uiText("design.templates.fromScratch");
  const radio = props.role !== "button";
  return (
    <button
      type="button"
      {...(radio ? { role: "radio", "aria-checked": props.selected } : {})}
      aria-label={title}
      title={template?.description || (template ? title : uiText("design.templates.startWithout"))}
      className="cx-press"
      onClick={props.onSelect}
      style={{
        display: "grid",
        gap: 6,
        padding: 6,
        minWidth: 0,
        textAlign: "start",
        borderRadius: radii.card,
        border: `1px solid ${props.selected ? withAlpha(palette.accentFill, 0.6) : "transparent"}`,
        background: props.selected ? palette.panelBackground : "transparent",
        color: palette.ink
      }}
    >
      <DesignCatalogPicture
        mode={mode}
        loader={template ? props.loader : undefined}
        kind="template"
        id={template?.id ?? null}
        glyph={props.glyph}
        system={props.system}
      />
      <span style={{ display: "grid", gap: 1, minWidth: 0, padding: "0 2px" }}>
        <span
          style={{
            ...sizeStyle("label"),
            fontWeight: props.selected ? weights.semibold : weights.medium,
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis"
          }}
        >
          {title}
        </span>
        {props.caption ? (
          <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>{props.caption}</span>
        ) : null}
      </span>
    </button>
  );
}
