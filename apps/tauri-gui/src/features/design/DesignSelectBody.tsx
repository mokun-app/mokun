/**
 * What the chat Canvas's select card holds, without its card: the picked element's label with "add to
 * message", then the comment form, which only notes. The Design tab edits and comments through the
 * selection bar instead (`DesignSelectBar`).
 */

import { plainElementLabel } from "../../domain/design-element-name.js";
import { useState, type JSX } from "react";
import type { DesignSelection } from "../../app/use-design-select.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import {
  paletteFor,
  radii,
  tintColor,
  type ThemeMode,
  sizeStyle,
  tileSizes
} from "../../ui/theme/tokens.js";
import { DesignCommentComposer } from "./DesignCommentComposer.js";
import { uiText } from "../../i18n/ui-text.js";

export interface DesignSelectBodyProps {
  mode: ThemeMode;
  selection: DesignSelection;
  comment: { add: (text: string) => Promise<boolean>; error: string | null };
  /** Resolves to a reason when the element could not become a reference; absent: no "Add to message". */
  askInChat?: (() => Promise<string | null>) | undefined;
  onClose: () => void;
}

/** "Add to message": the element becomes a reference in the chat composer; `error` says why it did not. */
function useAskInChat(askInChat: (() => Promise<string | null>) | undefined): {
  busy: boolean;
  error: string | null;
  run: () => void;
} {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return {
    busy,
    error,
    run: () => {
      if (!askInChat) return;
      setBusy(true);
      setError(null);
      void askInChat()
        .then(setError)
        .finally(() => setBusy(false));
    }
  };
}

/** The header row: the anchor label, and "Add to message" where the surface has a composer. */
function SelectHeader(props: {
  mode: ThemeMode;
  label: string;
  onAsk: { run: () => void; busy: boolean } | undefined;
}): JSX.Element {
  const { mode } = props;
  const palette = paletteFor(mode);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
      <span
        title={props.label}
        style={{
          display: "flex",
          alignItems: "center",
          gap: 6,
          flex: 1,
          ...sizeStyle("caption"),
          color: palette.inkMuted,
          minWidth: 0
        }}
      >
        <span
          aria-hidden="true"
          style={{
            flexShrink: 0,
            width: 8,
            height: 8,
            borderRadius: radii.pill,
            background: tintColor(mode, "blue")
          }}
        />
        <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          {props.label}
        </span>
      </span>
      {props.onAsk ? (
        <ToolbarButton
          mode={mode}
          size={tileSizes.sm}
          glyph="chat-circle"
          label={uiText("design.select.addToMessage")}
          disabled={props.onAsk.busy}
          onClick={props.onAsk.run}
        />
      ) : null}
    </div>
  );
}

export function DesignSelectBody(props: DesignSelectBodyProps): JSX.Element {
  const { mode, selection, askInChat } = props;
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const ask = useAskInChat(askInChat);

  const submit = (): void => {
    if (!text.trim() || busy) return;
    setBusy(true);
    void props.comment
      .add(text)
      .then((saved) => {
        if (saved) props.onClose();
      })
      .finally(() => setBusy(false));
  };

  return (
    <div style={{ display: "grid", gap: 10 }}>
      <SelectHeader
        mode={mode}
        label={plainElementLabel(selection.target.anchor.label)}
        onAsk={askInChat ? ask : undefined}
      />
      <DesignCommentComposer
        mode={mode}
        text={text}
        onText={setText}
        onNote={submit}
        busy={busy}
        error={props.comment.error}
      />
      {ask.error ? <InlineError mode={mode}>{ask.error}</InlineError> : null}
    </div>
  );
}
