/**
 * Document chips above the user bubble — Swift `UserRow` attachment HStack
 * (spacing 8, `Spacer(minLength: 80)`, 20 pt gutter) of
 * `AttachedDocumentChip`s: 38 pt muted tile with an accent glyph, 12 pt
 * semibold filename over a 10 pt "chars read" subtitle in a 160 pt column,
 * 9×7 padding on a 10 pt-radius panel capsule. Image attachments
 * (`attachmentPaths`, durable runtime copies) share the row as image chips
 * that open through the native managed-path opener; no thumbnail is read
 * into the webview.
 */

import type { JSX } from "react";
import type { ChatDocumentAttachment } from "../../domain/presentation.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  desktopBridgeAvailable,
  openManagedPath
} from "../../infrastructure/tauri/desktop-bridge.js";
import {
  fontStacks,
  paletteFor,
  withAlpha,
  type ThemeMode,
  type ThemePalette,
  radii,
  iconSizes,
  lineHeights,
  sizeStyle,
  roleStyle
} from "../../ui/theme/tokens.js";
import { chatGutter } from "./chat-gutter.js";
import { documentChipIcon, documentChipSubtitle, middleTruncate } from "./document-chip.js";
import { ReferenceChip } from "./ReferenceChip.js";
import { uiText } from "../../i18n/ui-text.js";

function basename(path: string): string {
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] || path;
}

function ChipBody({
  palette,
  glyph,
  title,
  subtitle
}: {
  palette: ThemePalette;
  glyph: string;
  title: string;
  subtitle: string;
}): JSX.Element {
  return (
    <>
      <span
        aria-hidden="true"
        style={{
          width: 38,
          height: 38,
          flexShrink: 0,
          borderRadius: radii.toolbarButton,
          background: palette.panelMuted,
          color: palette.accent,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center"
        }}
      >
        <PhosphorGlyph id={glyph} size={iconSizes.toolbar} />
      </span>
      <span
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 2,
          maxWidth: 160,
          minWidth: 0,
          fontFamily: fontStacks.chrome,
          textAlign: "start"
        }}
      >
        <span
          style={{
            ...roleStyle("bodySmall", "semibold"),
            color: palette.ink,
            whiteSpace: "nowrap",
            overflow: "hidden"
          }}
        >
          {title}
        </span>
        <span
          style={{ ...sizeStyle("badge"), lineHeight: lineHeights.micro, color: palette.inkMuted }}
        >
          {subtitle}
        </span>
      </span>
    </>
  );
}

export function UserDocumentChips({
  mode,
  documents,
  images = [],
  leadingSpacer
}: {
  mode: ThemeMode;
  documents: ReadonlyArray<ChatDocumentAttachment>;
  images?: ReadonlyArray<string>;
  leadingSpacer: number;
}): JSX.Element | null {
  if (documents.length === 0 && images.length === 0) return null;
  const palette = paletteFor(mode);
  const canOpen = desktopBridgeAvailable();
  const chip = {
    display: "flex",
    alignItems: "center",
    gap: 8,
    padding: "8px 10px",
    borderRadius: radii.control,
    background: palette.panelBackground,
    border: `1px solid ${withAlpha(palette.borderSoft, 0.9)}`
  } as const;
  return (
    <ul
      aria-label={uiText("chat.documents.list")}
      style={{
        listStyle: "none",
        margin: 0,
        display: "flex",
        flexWrap: "wrap",
        justifyContent: "flex-end",
        gap: 8,
        paddingInline: `${chatGutter.rowHorizontal + leadingSpacer}px ${chatGutter.rowHorizontal}px`
      }}
    >
      {images.map((path, index) => {
        const name = basename(path);
        const body = (
          <ChipBody
            palette={palette}
            glyph="image"
            title={middleTruncate(name)}
            subtitle={uiText("chat.documents.attachedImage")}
          />
        );
        return (
          <li key={`${path}-${index}`} title={name} style={canOpen ? { display: "flex" } : chip}>
            {canOpen ? (
              <button
                type="button"
                aria-label={uiText("chat.documents.openImage", { name })}
                onClick={() => void openManagedPath(path).catch(() => undefined)}
                style={chip}
              >
                {body}
              </button>
            ) : (
              body
            )}
          </li>
        );
      })}
      {documents.map((document) =>
        document.reference ? (
          <li key={document.id} style={{ display: "flex", alignItems: "center" }}>
            <ReferenceChip mode={mode} reference={document.reference} />
          </li>
        ) : (
          <li
            key={document.id}
            title={document.originalPath ?? document.filename}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              padding: "8px 10px",
              borderRadius: radii.control,
              background: palette.panelBackground,
              border: `1px solid ${withAlpha(palette.borderSoft, 0.9)}`
            }}
          >
            <ChipBody
              palette={palette}
              glyph={documentChipIcon(document.filename)}
              title={middleTruncate(document.filename)}
              subtitle={documentChipSubtitle(document.chars)}
            />
          </li>
        )
      )}
    </ul>
  );
}
