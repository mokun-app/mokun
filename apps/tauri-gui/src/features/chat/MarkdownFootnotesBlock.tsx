/**
 * Trailing footnotes block — Swift `FootnotesBlock` (`MarkdownRichBlocks.swift`):
 * divider, "FOOTNOTES" caps label (11 bold, 1.1 tracking, inkMuted), then one
 * row per note: an 18 px accent disc with the white number beside the note's
 * inline Markdown in 13 pt prose. Notes come from `extractFootnotes`.
 */

import { Divider } from "../../ui/primitives/Divider.js";
import type { JSX, ReactNode } from "react";
import type { MarkdownFootnote } from "../../ui/markdown/markdown-parser.js";
import {
  fontStacks,
  paletteFor,
  type ThemeMode,
  radii,
  sizeStyle,
  textRoles
} from "../../ui/theme/tokens.js";
import { Eyebrow } from "../../ui/primitives/Eyebrow.js";
import { uiText } from "../../i18n/ui-text.js";
import { faceSize, type ProseFace } from "./prose-face.js";

export function MarkdownFootnotesBlock({
  mode,
  face,
  footnotes,
  renderText
}: {
  mode: ThemeMode;
  face: ProseFace;
  footnotes: readonly MarkdownFootnote[];
  /** Inline Markdown for one note (the renderer's own component map). */
  renderText: (text: string) => ReactNode;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <section
      aria-label={uiText("chat.markdown.footnotes")}
      style={{ display: "flex", flexDirection: "column", gap: 8, paddingTop: 6 }}
    >
      <Divider mode={mode} strength="section" style={{ marginBottom: 2 }} />
      <Eyebrow mode={mode}>{uiText("chat.markdown.footnotes")}</Eyebrow>
      {footnotes.map((note) => (
        <div
          key={note.id}
          id={`footnote-${note.number}`}
          style={{ display: "flex", alignItems: "baseline", gap: 8, minWidth: 0 }}
        >
          <span
            aria-hidden="true"
            style={{
              width: 18,
              height: 18,
              flexShrink: 0,
              borderRadius: radii.pill,
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              alignSelf: "flex-start",
              background: palette.accentFill,
              color: palette.onAccent,
              fontFamily: fontStacks.chrome,
              ...sizeStyle("badge", "bold")
            }}
          >
            {note.number}
          </span>
          <div
            style={{
              flex: 1,
              minWidth: 0,
              fontSize: faceSize(face, textRoles.body.size),
              lineHeight: 1.4
            }}
          >
            {renderText(note.text)}
          </div>
        </div>
      ))}
    </section>
  );
}
