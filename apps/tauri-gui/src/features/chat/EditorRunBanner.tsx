/**
 * Fixed strip above a run chat that was started from the Agents editor: says
 * what kind of run it is and takes the user back to that editor.
 */

import type { JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import { paletteFor, radii, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";

export interface EditorRunBannerPort {
  kind: "dry" | "test";
  title: string;
  onBack: () => void;
}

export function EditorRunBanner({
  mode,
  banner
}: {
  mode: ThemeMode;
  banner: EditorRunBannerPort;
}): JSX.Element {
  const palette = paletteFor(mode);
  const text =
    banner.kind === "dry"
      ? uiText("agents.dryRun.banner", { agent: banner.title })
      : uiText("agents.dryRun.testBanner", { agent: banner.title });
  return (
    <div
      role="note"
      data-role="editor-run-banner"
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
        margin: "8px 16px 0",
        padding: "8px 12px",
        borderRadius: radii.card,
        background: palette.panelMuted,
        ...sizeStyle("bodySmall"),
        color: palette.inkSecondary
      }}
    >
      <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>{text}</span>
      <Button mode={mode} size="compact" onClick={banner.onBack}>
        {uiText("agents.dryRun.backToEditor")}
      </Button>
    </div>
  );
}
