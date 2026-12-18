/** The chooser's drop zone: files dropped on the window land here, or "Choose a file…" opens the picker. */

import type { JSX } from "react";
import { useEffect, useRef, useState } from "react";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import {
  iconSizes,
  paletteFor,
  radii,
  sizeStyle,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import type { ImportDropPort } from "./import-deps.js";

export function ImportDropZone({
  mode,
  busy,
  canPick,
  drop,
  onDrop,
  onPick
}: {
  mode: ThemeMode;
  busy: boolean;
  /** The native picker exists (desktop app). */
  canPick: boolean;
  drop: ImportDropPort | null;
  onDrop: () => void;
  onPick: (kind: "files" | "folder") => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const zone = useRef<HTMLDivElement | null>(null);
  const [over, setOver] = useState(false);
  const onDropRef = useRef(onDrop);
  onDropRef.current = onDrop;
  const idle = !busy;
  useEffect(() => {
    if (!drop || !idle) return;
    return drop.watch(() => zone.current?.getBoundingClientRect() ?? null, {
      over: setOver,
      dropped: () => onDropRef.current()
    });
  }, [drop, idle]);
  return (
    <div
      ref={zone}
      style={{
        boxSizing: "border-box",
        minHeight: 90,
        padding: "10px 12px",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
        borderRadius: radii.cluster,
        border: `1.5px dashed ${over ? palette.accent : palette.border}`,
        background: over ? withAlpha(palette.accent, 0.08) : palette.windowBackground
      }}
    >
      <span
        style={{
          display: "flex",
          alignItems: "center",
          gap: 6,
          ...sizeStyle("bodySmall"),
          color: palette.inkSecondary
        }}
      >
        <span aria-hidden="true" style={{ display: "inline-flex", color: palette.accent }}>
          <PhosphorGlyph id="download-simple" size={iconSizes.toolbar} />
        </span>
        {uiText("importAssistants.chooser.chats.drop")}
      </span>
      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <Button
          mode={mode}
          variant="secondary"
          size="compact"
          disabled={busy || !canPick}
          onClick={() => onPick("files")}
        >
          {uiText("importAssistants.chooser.chats.action")}
        </Button>
        <Button
          mode={mode}
          variant="ghost"
          size="compact"
          disabled={busy || !canPick}
          onClick={() => onPick("folder")}
        >
          {uiText("importAssistants.chooser.chats.folder")}
        </Button>
      </div>
    </div>
  );
}
