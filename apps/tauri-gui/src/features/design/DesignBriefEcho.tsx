/**
 * A new design's brief, shown at once: the project's runtime
 * sends the brief as the first message once it runs in the new folder; until
 * the store has that user message, this client shows the brief as the same
 * user bubble — so the conversation never starts blank while the first page
 * is on its way (the user's message stays on screen).
 */

import type { JSX } from "react";
import type { ChatMessage } from "../../domain/presentation.js";
import { typeScale, paletteFor, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";
import { standaloneRowScope } from "../chat/row-scope.js";
import { UserRow } from "../chat/UserMessageRow.js";
import { windowAxisColumnStyle } from "../../ui/primitives/window-axis.js";

export function DesignBriefEcho(props: {
  mode: ThemeMode;
  brief: string;
  /** The runtime's current step, once the run has one. */
  step: string | null;
}): JSX.Element {
  const palette = paletteFor(props.mode);
  const message: ChatMessage = {
    id: "design-brief-echo",
    order: 0,
    role: "user",
    text: props.brief,
    createdAt: 0,
    audience: "user"
  };
  return (
    <div
      style={{ flex: 1, minHeight: 0, overflow: "auto", display: "flex", flexDirection: "column" }}
    >
      <div
        style={{
          ...windowAxisColumnStyle(typeScale.contentColumnWidth),
          boxSizing: "border-box"
        }}
      >
        <UserRow
          mode={props.mode}
          message={message}
          scope={standaloneRowScope(message)}
          actions={undefined}
        />
        {props.step ? (
          <span
            role="status"
            style={{
              display: "block",
              padding: "8px 20px",
              ...sizeStyle("caption"),
              color: palette.inkMuted
            }}
          >
            {props.step}
          </span>
        ) : null}
      </div>
    </div>
  );
}
