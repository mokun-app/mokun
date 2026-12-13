/**
 * The runtime's one-line harness note under the newest answer (Swift
 * `AssistantMessageRow`): muted, three points under the answer size.
 */

import type { JSX } from "react";
import { fontStacks, paletteFor, proseMatchedSize, type ThemeMode } from "../../ui/theme/tokens.js";

/** The notice text, or null when the scalar is absent, not text, or blank. */
export function readHarnessInlineNotice(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text.length > 0 ? text : null;
}

export function HarnessInlineNotice({
  mode,
  text,
  chatFontSize
}: {
  mode: ThemeMode;
  text: string;
  chatFontSize: number;
}): JSX.Element {
  return (
    <div
      data-role="harness-inline-notice"
      style={{
        paddingTop: 4,
        fontFamily: fontStacks.chrome,
        fontSize: proseMatchedSize(Math.max(10, chatFontSize - 3)),
        color: paletteFor(mode).inkMuted,
        overflowWrap: "anywhere"
      }}
    >
      {text}
    </div>
  );
}
