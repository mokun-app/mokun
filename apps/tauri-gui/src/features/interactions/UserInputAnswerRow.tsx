/**
 * The own-answer field of the composer ask-user card (hidden on a pick-one
 * step that offers none); Send lives in the card's action row.
 */

import type { JSX } from "react";
import { paletteFor, radii, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";

export interface UserInputAnswerRowProps {
  mode: ThemeMode;
  draft: string;
  placeholder: string;
  busy: boolean;
  submittable: boolean;
  onDraft: (value: string) => void;
  onSend: () => void;
}

/** The own-answer field (Swift `TextField` in `ComposerUserInputBar`): Enter sends. */
export function UserInputAnswerRow({
  mode,
  draft,
  placeholder,
  busy,
  submittable,
  onDraft,
  onSend
}: UserInputAnswerRowProps): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <input
      aria-label={uiText("interactions.userInput.answer")}
      value={draft}
      placeholder={placeholder}
      disabled={busy}
      onChange={(event) => onDraft(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === "Enter" && !event.nativeEvent.isComposing && submittable) {
          event.preventDefault();
          onSend();
        }
      }}
      style={{
        boxSizing: "border-box",
        width: "100%",
        padding: "8px 10px",
        borderRadius: radii.textField,
        background: palette.panelBackground,
        border: `1px solid ${palette.borderSoft}`,
        color: palette.ink,
        ...sizeStyle("body"),
        fontFamily: "inherit"
      }}
    />
  );
}
