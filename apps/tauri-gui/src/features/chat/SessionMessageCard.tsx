/**
 * A message another chat sent — Swift `SessionMessageCard`: a quiet card
 * (panel fill, soft border) naming the sending chat as a link, the body as
 * Markdown and the timestamp. It is not a user bubble: the user did not write it.
 */

import type { JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import type { SessionSender } from "../../domain/session-sender.js";
import {
  fontStacks,
  iconSizes,
  paletteFor,
  radii,
  sizeStyle,
  withAlpha,
  type ThemeMode,
  typeScale
} from "../../ui/theme/tokens.js";
import { chatGutter } from "./chat-gutter.js";
import { MarkdownRenderer } from "./MarkdownRenderer.js";
import { FooterTimestamp } from "./message-row-chrome.js";
import type { ChatMessage } from "../../domain/presentation.js";

export function SessionMessageCard({
  mode,
  message,
  sender,
  onOpenSession,
  chatFontSize
}: {
  mode: ThemeMode;
  message: ChatMessage;
  sender: SessionSender;
  onOpenSession?: ((sessionId: string) => void) | undefined;
  chatFontSize?: number | undefined;
}): JSX.Element {
  const palette = paletteFor(mode);
  const fontSize = chatFontSize ?? typeScale.chatBase;
  const body = (sender.body ?? message.text).trim();
  const headline = sender.title
    ? uiText("chat.user.fromChat", { title: sender.title })
    : uiText("chat.user.fromOtherChat");
  const headlineStyle = {
    display: "flex",
    alignItems: "center",
    gap: 8,
    minWidth: 0,
    fontFamily: fontStacks.chrome,
    ...sizeStyle("caption", "medium"),
    color: palette.inkMuted
  } as const;
  const headlineContent = (
    <>
      <span aria-hidden="true" style={{ display: "inline-flex", color: palette.accent }}>
        <PhosphorGlyph id="chats" size={iconSizes.toolbar} />
      </span>
      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
        {headline}
      </span>
    </>
  );
  return (
    <div
      data-role="session-message"
      style={{
        padding: `14px ${chatGutter.rowHorizontal}px 16px`
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 8,
          padding: "14px 16px",
          borderRadius: radii.card,
          background: palette.panelBackground,
          border: `1px solid ${withAlpha(palette.borderSoft, 0.95)}`
        }}
      >
        {onOpenSession ? (
          <button
            type="button"
            onClick={() => onOpenSession(sender.sessionId)}
            style={{ ...headlineStyle, textAlign: "start" }}
          >
            {headlineContent}
          </button>
        ) : (
          <div style={headlineStyle}>{headlineContent}</div>
        )}
        <MarkdownRenderer mode={mode} text={body} fontSize={fontSize} />
        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <FooterTimestamp mode={mode} message={message} chatFontSize={fontSize} />
        </div>
      </div>
    </div>
  );
}
