/**
 * The chosen design system at a glance under the picker (Swift
 * `DesignSystemPreviewPanel`): the runtime's specimen of it (round 3, C4),
 * its colors and summary; the `DESIGN.md` the agent will read stays one
 * click away instead of printing raw Markdown (P3).
 */

import type { JSX } from "react";
import type { DesignCatalogPreviewLoader } from "../../app/use-design-catalog-previews.js";
import type { DesignSystemPreviewView } from "../../domain/design-catalog.js";
import { DesignCatalogPicture } from "./DesignTemplateCard.js";
import { paletteFor, radii, withAlpha, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";

export function DesignSystemPreviewPanel(props: {
  mode: ThemeMode;
  preview: DesignSystemPreviewView;
  loader?: DesignCatalogPreviewLoader | undefined;
}): JSX.Element {
  const palette = paletteFor(props.mode);
  const { system, markdown } = props.preview;
  return (
    <section
      aria-label={uiText("design.systemPreview.previewOf", { name: system.title })}
      style={{
        display: "grid",
        gap: 8,
        padding: 10,
        borderRadius: radii.card,
        background: withAlpha(palette.panelMuted, 0.45)
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span aria-hidden="true" style={{ display: "inline-flex", gap: 4 }}>
          {system.swatches.map((color) => (
            <span
              key={color}
              title={color}
              style={{
                width: 24,
                height: 24,
                borderRadius: radii.toolbarButton,
                background: color,
                boxShadow: `inset 0 0 0 0.5px ${withAlpha(palette.ink, 0.18)}`
              }}
            />
          ))}
        </span>
        <span style={{ ...sizeStyle("label", "semibold"), color: palette.ink }}>
          {system.title}
        </span>
      </div>
      {system.summary ? (
        <span style={{ ...sizeStyle("caption"), color: palette.inkSecondary }}>
          {system.summary}
        </span>
      ) : null}
      {props.loader ? (
        <div style={{ maxWidth: 360 }}>
          <DesignCatalogPicture
            mode={props.mode}
            loader={props.loader}
            kind="system"
            id={system.id}
            glyph="palette"
          />
        </div>
      ) : null}
      {markdown ? (
        <details>
          <summary
            style={{ ...sizeStyle("caption"), color: palette.inkSecondary, cursor: "default" }}
          >
            DESIGN.md
          </summary>
          <pre
            aria-label={uiText("design.systemPreview.designMdOf", { name: system.title })}
            style={{
              margin: "6px 0 0",
              maxHeight: 160,
              overflow: "auto",
              whiteSpace: "pre-wrap",
              overflowWrap: "anywhere",
              font: "inherit",
              ...sizeStyle("caption"),
              color: palette.inkSecondary
            }}
          >
            {markdown}
          </pre>
        </details>
      ) : null}
    </section>
  );
}
