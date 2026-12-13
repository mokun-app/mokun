/**
 * Word / Excel / PowerPoint preview in the artifact detail: the first pages
 * the runtime rendered (the same pages the model's vision reads see).
 */

import { useEffect, useState, type JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { officePreviewCaption, type OfficePreviewView } from "../../domain/office-preview.js";
import { paletteFor, radii, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";

export function OfficePagePreview({
  mode,
  path,
  render
}: {
  mode: ThemeMode;
  path: string;
  render: (path: string) => Promise<OfficePreviewView>;
}): JSX.Element {
  const palette = paletteFor(mode);
  const [view, setView] = useState<OfficePreviewView | null>(null);

  useEffect(() => {
    let cancelled = false;
    setView(null);
    void render(path)
      .catch((error: unknown) => ({ kind: "error" as const, message: String(error) }))
      .then((next) => {
        if (!cancelled) setView(next);
      });
    return () => {
      cancelled = true;
    };
  }, [path, render]);

  const note = (text: string): JSX.Element => (
    <span
      data-testid="office-preview-note"
      style={{ ...sizeStyle("caption"), color: palette.inkSecondary }}
    >
      {text}
    </span>
  );
  if (!view) return note(uiText("inspector.office.rendering"));
  if (view.kind === "error") return note(view.message);
  return (
    <div data-testid="office-preview" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      {view.images.map((image) => (
        <img
          key={image.page}
          src={image.src}
          alt={uiText("inspector.office.page", { page: image.page })}
          style={{
            width: "100%",
            borderRadius: radii.row,
            border: `1px solid ${palette.borderSoft}`,
            background: "#fff"
          }}
        />
      ))}
      {note(
        view.pages > view.images.length
          ? uiText("inspector.office.firstShown", {
              caption: officePreviewCaption(view),
              count: view.images.length
            })
          : officePreviewCaption(view)
      )}
    </div>
  );
}
