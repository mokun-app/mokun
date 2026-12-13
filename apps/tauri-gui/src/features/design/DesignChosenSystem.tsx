/**
 * The chosen design system under the picker: its specimen
 * (`DesignSystemPreviewPanel`) and, after an import, what the source could
 * not carry over — the runtime's own sentences in the UI language, dismissed
 * with one click. Nothing here judges a note.
 */

import type { JSX } from "react";
import type { DesignCatalogPreviewLoader } from "../../app/use-design-catalog-previews.js";
import type { DesignSystemPreviewView } from "../../domain/design-catalog.js";
import type { DesignImportNotes } from "../../domain/design-import-notes.js";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import { paletteFor, radii, withAlpha, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";
import { DesignSystemPreviewPanel } from "./DesignSystemPreviewPanel.js";

export function DesignChosenSystem(props: {
  mode: ThemeMode;
  preview: DesignSystemPreviewView | null;
  loader?: DesignCatalogPreviewLoader | undefined;
  notes?: DesignImportNotes | null | undefined;
  onDismissNotes?: (() => void) | undefined;
}): JSX.Element {
  return (
    <>
      {props.preview ? (
        <DesignSystemPreviewPanel mode={props.mode} preview={props.preview} loader={props.loader} />
      ) : null}
      {props.notes ? (
        <DesignImportNotesPanel
          mode={props.mode}
          notes={props.notes}
          onDismiss={props.onDismissNotes}
        />
      ) : null}
    </>
  );
}

function DesignImportNotesPanel(props: {
  mode: ThemeMode;
  notes: DesignImportNotes;
  onDismiss?: (() => void) | undefined;
}): JSX.Element {
  const palette = paletteFor(props.mode);
  const { title, warnings } = props.notes;
  return (
    <section
      role="status"
      aria-label={uiText("design.importNotes.title", { name: title })}
      style={{
        display: "grid",
        gap: 6,
        padding: 10,
        borderRadius: radii.card,
        background: withAlpha(palette.warning, 0.1)
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span style={{ flex: 1, ...sizeStyle("label", "semibold"), color: palette.ink }}>
          {uiText("design.importNotes.title", { name: title })}
        </span>
        {props.onDismiss ? (
          <Button mode={props.mode} variant="ghost" size="compact" onClick={props.onDismiss}>
            {uiText("design.importNotes.dismiss")}
          </Button>
        ) : null}
      </div>
      <ul
        style={{
          margin: 0,
          paddingLeft: 16,
          display: "grid",
          gap: 4,
          ...sizeStyle("caption"),
          color: palette.inkSecondary
        }}
      >
        {warnings.map((warning, index) => (
          <li key={`${warning.code}-${index}`}>{warning.text}</li>
        ))}
      </ul>
    </section>
  );
}
