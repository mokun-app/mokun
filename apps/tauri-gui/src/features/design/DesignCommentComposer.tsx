/**
 * The comment form of the select card ("element clicked"): a large field, a few quick requests and
 * "Note", the one action: it saves the pin with the page's comments. Notes go to Mokun from the
 * comments list. Return notes, Shift+Return breaks the line.
 */

import type { JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import { Chip } from "../../ui/primitives/Chip.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { fontStacks, paletteFor, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";

export interface DesignCommentComposerProps {
  mode: ThemeMode;
  text: string;
  onText: (text: string) => void;
  /** Save the pin (the button, Return). */
  onNote: () => void;
  busy: boolean;
  error: string | null;
}

/** The quick requests: the chip's label and the sentence it puts in the field. */
function suggestions(): Array<{ label: string; text: string }> {
  return [
    {
      label: uiText("design.select.suggestShorter"),
      text: uiText("design.select.suggestShorterText")
    },
    {
      label: uiText("design.select.suggestClearer"),
      text: uiText("design.select.suggestClearerText")
    }
  ];
}

export function DesignCommentComposer(props: DesignCommentComposerProps): JSX.Element {
  const { mode, text } = props;
  const palette = paletteFor(mode);
  const empty = !text.trim();
  return (
    <form
      style={{ display: "grid", gap: 8 }}
      onSubmit={(event) => {
        event.preventDefault();
        props.onNote();
      }}
    >
      <textarea
        aria-label={uiText("design.select.commentText")}
        autoFocus
        rows={2}
        value={text}
        placeholder={uiText("design.select.placeholder")}
        onChange={(event) => props.onText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            props.onNote();
          }
        }}
        style={{
          resize: "none",
          border: 0,
          background: "transparent",
          color: palette.ink,
          fontFamily: fontStacks.chrome,
          ...sizeStyle("panelTitle"),
          lineHeight: 1.3,
          padding: 0
        }}
      />
      {props.error ? <InlineError mode={mode}>{props.error}</InlineError> : null}
      <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
        {suggestions().map((suggestion) => (
          <Chip
            key={suggestion.label}
            mode={mode}
            onClick={() =>
              props.onText(empty ? suggestion.text : `${text.trim()} ${suggestion.text}`)
            }
          >
            {suggestion.label}
          </Chip>
        ))}
        <span style={{ flex: 1 }} />
        <Button
          mode={mode}
          variant="primary"
          size="compact"
          type="submit"
          title={uiText("design.select.addToPageTitle")}
          disabled={empty || props.busy}
        >
          {uiText("design.select.note")}
        </Button>
      </div>
    </form>
  );
}
