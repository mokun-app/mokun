/**
 * "Type instead": a line under the round buttons that sends a typed turn into the running
 * conversation (the runtime speaks the answer as it does for words). Escape closes it and
 * leaves the conversation running.
 */

import type { JSX } from "react";
import { useEffect, useRef, useState } from "react";
import { TextField } from "../../ui/primitives/TextField.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import type { TalkSubmitResult } from "../../application/speech/talk-types.js";
import { uiText } from "../../i18n/ui-text.js";

/** The field's width. @provenance design */
const FIELD_WIDTH = 420;

export interface TalkTypeFieldProps {
  mode: ThemeMode;
  onSubmit: (text: string) => Promise<TalkSubmitResult>;
  onClose: () => void;
}

export function TalkTypeField({ mode, onSubmit, onClose }: TalkTypeFieldProps): JSX.Element {
  const input = useRef<HTMLInputElement | null>(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  useEffect(() => input.current?.focus(), []);

  const send = async (): Promise<void> => {
    if (sending || text.trim() === "") return;
    setSending(true);
    const result = await onSubmit(text);
    setSending(false);
    if (result.ok) setText("");
    input.current?.focus();
  };

  return (
    <form
      className="cx-pop-in"
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        width: "100%",
        maxWidth: FIELD_WIDTH
      }}
    >
      <TextField
        ref={input}
        mode={mode}
        fluid
        aria-label={uiText("talk.dock.typeInstead")}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          event.preventDefault();
          onClose();
        }}
      />
      <ToolbarButton
        mode={mode}
        label={uiText("chat.send.send")}
        glyph="arrow-up"
        onClick={() => void send()}
        disabled={sending || text.trim() === ""}
      />
    </form>
  );
}
