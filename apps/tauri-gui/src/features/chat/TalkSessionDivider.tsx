/**
 * "Conversation · N min." above the first message of a talk session: a label between two
 * hairlines, the transcript's divider voice. Swift `TalkConversationDivider`.
 */

import type { JSX } from "react";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Divider } from "../../ui/primitives/Divider.js";
import { iconSizes, paletteFor, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";

export function TalkSessionDivider({
  mode,
  minutes
}: {
  mode: ThemeMode;
  minutes: number;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div data-talk-divider="" role="separator" style={{ padding: "6px 0" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <span style={{ flex: 1 }}>
          <Divider mode={mode} />
        </span>
        <span
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            padding: "4px 0",
            ...sizeStyle("sectionLabel", "medium"),
            color: palette.railInk
          }}
        >
          <PhosphorGlyph id="waveform" size={iconSizes.chevron} />
          <span>{uiText("talk.divider.title", { minutes })}</span>
        </span>
        <span style={{ flex: 1 }}>
          <Divider mode={mode} />
        </span>
      </div>
    </div>
  );
}
