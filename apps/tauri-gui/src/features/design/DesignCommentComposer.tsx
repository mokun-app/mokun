/**
 * The comment form of the select card ("element clicked"): a large field, a few quick requests, then
 * "Ask Mokun to change" (Return), which saves the pin and sends it as a request, or "Save as note",
 * which only saves it. A saved note changes nothing, so the form then says that and still offers to
 * ask. Shift+Return breaks the line.
 */

import { useState, type JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import { Chip } from "../../ui/primitives/Chip.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { fontStacks, paletteFor, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";

/** What the form asks of the comments: save a pin, then send the saved one. */
export interface DesignCommentActions {
  add: (text: string) => Promise<boolean>;
  /** Sends the pin `add` saved; true once it went out. */
  askFiled: () => Promise<boolean>;
  error: string | null;
}

export interface NoteFiling {
  text: string;
  setText: (text: string) => void;
  busy: boolean;
  /** A note was saved and has not gone to Mokun. */
  filed: boolean;
  /** `asking`: the saved note goes to Mokun at once. */
  submit: (asking: boolean) => void;
  askFiled: () => void;
  close: () => void;
}

export function useNoteFiling(comment: DesignCommentActions, onClose: () => void): NoteFiling {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [filed, setFiled] = useState(false);
  const close = (): void => {
    setFiled(false);
    onClose();
  };
  const ask = async (): Promise<void> => {
    if (await comment.askFiled()) close();
  };
  const run = (work: () => Promise<void>): void => {
    setBusy(true);
    void work().finally(() => setBusy(false));
  };
  return {
    text,
    setText,
    busy,
    filed,
    submit: (asking) => {
      if (!text.trim() || busy) return;
      run(async () => {
        if (!(await comment.add(text))) return;
        setText("");
        setFiled(true);
        if (asking) await ask();
      });
    },
    askFiled: () => {
      if (!busy) run(ask);
    },
    close
  };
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

function FiledNote(props: { mode: ThemeMode; filing: NoteFiling; error: string | null }) {
  const { mode, filing } = props;
  return (
    <div role="status" style={{ display: "grid", gap: 8 }}>
      <span style={{ ...sizeStyle("body"), color: paletteFor(mode).ink }}>
        {uiText("design.select.noteSaved")}
      </span>
      {props.error ? <InlineError mode={mode}>{props.error}</InlineError> : null}
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 6 }}>
        <Button mode={mode} variant="secondary" size="compact" onClick={filing.close}>
          {uiText("design.select.noteClose")}
        </Button>
        <Button
          mode={mode}
          variant="primary"
          size="compact"
          disabled={filing.busy}
          onClick={filing.askFiled}
        >
          {uiText("design.select.askToChange")}
        </Button>
      </div>
    </div>
  );
}

function CommentField(props: { mode: ThemeMode; filing: NoteFiling }): JSX.Element {
  const { filing } = props;
  return (
    <textarea
      aria-label={uiText("design.select.commentText")}
      autoFocus
      rows={2}
      value={filing.text}
      placeholder={uiText("design.select.placeholder")}
      onChange={(event) => filing.setText(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
          event.preventDefault();
          filing.submit(true);
        }
      }}
      style={{
        resize: "none",
        border: 0,
        background: "transparent",
        color: paletteFor(props.mode).ink,
        fontFamily: fontStacks.chrome,
        ...sizeStyle("panelTitle"),
        lineHeight: 1.3,
        padding: 0
      }}
    />
  );
}

export function DesignCommentComposer(props: {
  mode: ThemeMode;
  filing: NoteFiling;
  error: string | null;
}): JSX.Element {
  const { mode, filing } = props;
  const { text } = filing;
  const empty = !text.trim();
  if (filing.filed) return <FiledNote mode={mode} filing={filing} error={props.error} />;
  return (
    <form
      style={{ display: "grid", gap: 8 }}
      onSubmit={(event) => {
        event.preventDefault();
        filing.submit(true);
      }}
    >
      <CommentField mode={mode} filing={filing} />
      {props.error ? <InlineError mode={mode}>{props.error}</InlineError> : null}
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {suggestions().map((suggestion) => (
          <Chip
            key={suggestion.label}
            mode={mode}
            onClick={() =>
              filing.setText(empty ? suggestion.text : `${text.trim()} ${suggestion.text}`)
            }
          >
            {suggestion.label}
          </Chip>
        ))}
      </div>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 6, flexWrap: "wrap" }}>
        <Button
          mode={mode}
          variant="secondary"
          size="compact"
          type="button"
          title={uiText("design.select.addToPageTitle")}
          disabled={empty || filing.busy}
          onClick={() => filing.submit(false)}
        >
          {uiText("design.select.note")}
        </Button>
        <Button
          mode={mode}
          variant="primary"
          size="compact"
          type="submit"
          title={uiText("design.select.askTitle")}
          disabled={empty || filing.busy}
        >
          {uiText("design.select.askToChange")}
        </Button>
      </div>
    </form>
  );
}
