/**
 * The one-sentence quick edit of a selection: a compact field, Enter sends it (the same request the
 * `design.applyEdit` action names), Escape clears it, a spinner shows while it is on its way. The
 * sentence goes to the runtime's fast lane through `run`, which resolves to a failure reason or
 * null once it is done (`app/use-design-select.ts`).
 */

import { useState, type CSSProperties, type JSX, type KeyboardEvent } from "react";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { Spinner } from "../../ui/primitives/Spinner.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { TextField } from "../../ui/primitives/TextField.js";
import { iconSizes, paletteFor, type ThemeMode } from "../../ui/theme/tokens.js";

/**
 * Room the accent field leaves for its sparkle.
 * @provenance design
 */
const SPARKLE_INSET = 28;

/** Resolves to a failure reason, or null once the quick edit is done. */
export type QuickEditRun = (sentence: string) => Promise<string | null>;

/** The sentence being typed, whether it is on its way, and why the last try failed. */
function useQuickEditDraft(run: QuickEditRun) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = (): void => {
    if (!text.trim() || busy) return;
    setBusy(true);
    setError(null);
    void run(text)
      .then(setError)
      .catch((cause: unknown) => setError(unknownErrorMessage(cause)))
      .finally(() => setBusy(false));
  };
  return { text, setText, busy, error, submit, clear: () => setText("") };
}

export function DesignQuickEditField(props: {
  mode: ThemeMode;
  run: QuickEditRun;
  /** The field of the selection bar: Mokun's accent border and tint with its sparkle, and the placeholder that names Mokun. */
  accent?: boolean | undefined;
  style?: CSSProperties | undefined;
}): JSX.Element {
  const { mode } = props;
  const palette = paletteFor(mode);
  const label = props.accent
    ? uiText("design.select.askMokun")
    : uiText("design.common.whatShouldChange");
  const quick = useQuickEditDraft(props.run);
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter") {
      event.preventDefault();
      quick.submit();
    } else if (event.key === "Escape" && quick.text !== "") {
      // The first Escape clears the sentence; only an empty field leaves the key to the layers behind it.
      event.stopPropagation();
      quick.clear();
    }
  };
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6, ...props.style }}>
      <span
        style={{ position: "relative", display: "inline-flex", flex: "1 1 160px", minWidth: 120 }}
      >
        {props.accent ? (
          <span
            aria-hidden="true"
            style={{
              position: "absolute",
              insetInlineStart: 9,
              top: 0,
              bottom: 0,
              display: "inline-flex",
              alignItems: "center",
              color: palette.accent,
              pointerEvents: "none"
            }}
          >
            <PhosphorGlyph id="sparkle" size={iconSizes.caption} />
          </span>
        ) : null}
        <TextField
          mode={mode}
          size="compact"
          aria-label={label}
          value={quick.text}
          placeholder={label}
          onChange={(event) => quick.setText(event.target.value)}
          onKeyDown={onKeyDown}
          style={{
            flex: 1,
            minWidth: 0,
            ...(props.accent
              ? {
                  paddingInlineStart: SPARKLE_INSET,
                  border: `1px solid ${palette.accentFill}`,
                  background: palette.accentSoft
                }
              : null)
          }}
        />
      </span>
      {quick.busy ? (
        <Spinner size="mini" label={uiText("designRefine.quickEdit.applying")} />
      ) : null}
      {quick.error ? <InlineError mode={mode}>{quick.error}</InlineError> : null}
    </span>
  );
}
