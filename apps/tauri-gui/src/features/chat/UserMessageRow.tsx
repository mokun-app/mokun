/**
 * User transcript row — Swift `UserRow` (`UserMessageRow.swift`): trailing
 * VStack (spacing 5) of the serif bubble (flat `panelMuted` fill, 16pt
 * radius, 16×14 padding, `lineSpacing 0.38 × fs`), optional
 * Show more, and the Edit / Fork / Restore checkpoint footer with the
 * timestamp. Row insets: 20pt gutter, 80pt leading spacer, 14/28 vertical.
 * Attached documents and images sit above as a chip row (outer VStack
 * spacing 6).
 */

import type { CSSProperties, JSX } from "react";
import { useState } from "react";
import type { ChatMessage } from "../../domain/presentation.js";
import {
  PROSE_BODY_CLASS,
  fontStacks,
  paletteFor,
  radii,
  typeScale,
  type ThemeMode,
  weights
} from "../../ui/theme/tokens.js";
import { chatGutter } from "./chat-gutter.js";
import {
  PROSE_LINE_BOX_RATIO,
  footerLabelSize,
  proseLineHeight,
  textBlockTrim
} from "./markdown-prose-metrics.js";
import {
  DeferredTextControl,
  FooterTimestamp,
  RowActions,
  type MessageActionHandlers
} from "./message-row-chrome.js";
import { useFullMessageText } from "./full-message-text.js";
import { useElementWidth } from "./use-element-width.js";
import { useLabelFit } from "./use-label-fit.js";
import { useMessageContextMenu } from "./message-context-menu.js";
import type { RowScope } from "./row-scope.js";
import { UserDocumentChips } from "./UserDocumentChips.js";
import { uiText } from "../../i18n/ui-text.js";

/** Swift `maxUserRenderedLength` — long user bubbles truncate with Show more. */
export const MAX_USER_RENDERED_LENGTH = 12_000;

/** Swift `UserRow` bubble `lineSpacing(fontSize * 0.38)`. */
const USER_LINE_SPACING_SCALE = 0.38;
/** `Spacer(minLength: 80)` before the bubble column. */
const USER_LEADING_SPACER = 80;

const BUBBLE_COLUMN_PADDING: CSSProperties = {
  paddingInline: `${chatGutter.rowHorizontal + USER_LEADING_SPACER}px ${chatGutter.rowHorizontal}px`
};

function userBubbleStyle(mode: ThemeMode, fontSize: number, trim: number): CSSProperties {
  const palette = paletteFor(mode);
  return {
    maxWidth: "100%",
    background: palette.panelMuted,
    borderRadius: radii.bubble,
    padding: `${14 - trim}px 16px`,
    fontFamily: fontStacks.proseText,
    fontSize,
    lineHeight: `${proseLineHeight(fontSize, fontSize, USER_LINE_SPACING_SCALE, PROSE_LINE_BOX_RATIO)}px`,
    color: palette.ink,
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere"
  };
}

function UserBubble(props: {
  mode: ThemeMode;
  fontSize: number;
  trim: number;
  text: string;
}): JSX.Element {
  return (
    <div
      className={PROSE_BODY_CLASS}
      dir="auto"
      data-selectable=""
      style={userBubbleStyle(props.mode, props.fontSize, props.trim)}
    >
      {props.text}
    </div>
  );
}

export function UserRow({
  mode,
  message,
  scope,
  actions,
  chatFontSize
}: {
  mode: ThemeMode;
  message: ChatMessage;
  scope: RowScope;
  actions: MessageActionHandlers | undefined;
  chatFontSize?: number | undefined;
}): JSX.Element {
  const palette = paletteFor(mode);
  const [showFullText, setShowFullText] = useState(false);
  const body = useFullMessageText(message, actions?.fetchMessageDetails);
  const [columnRef, columnWidth] = useElementWidth<HTMLDivElement>();
  const footerFit = useLabelFit<HTMLDivElement>(columnWidth);
  const trimmed = body.text.trim();
  const needsTruncation = trimmed.length > MAX_USER_RENDERED_LENGTH;
  const displayText =
    needsTruncation && !showFullText ? `${trimmed.slice(0, MAX_USER_RENDERED_LENGTH)}…` : trimmed;
  const fontSize = chatFontSize ?? typeScale.chatBase;
  const trim = textBlockTrim(fontSize, USER_LINE_SPACING_SCALE);

  const documents = message.documentAttachments ?? [];
  const images = message.attachmentPaths ?? [];
  // Swift renders the bubble column only for non-empty text; an
  // attachment-only send shows just the chip row.
  const showBubbleColumn = trimmed.length > 0 || (documents.length === 0 && images.length === 0);

  const contextMenu = useMessageContextMenu({
    mode,
    message,
    scope,
    actions,
    hasText: trimmed.length > 0
  });

  return (
    <div
      data-role="user"
      {...contextMenu.rowProps}
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "stretch",
        gap: 6,
        padding: "14px 0 28px"
      }}
    >
      <UserDocumentChips
        mode={mode}
        documents={documents}
        images={images}
        leadingSpacer={USER_LEADING_SPACER}
      />
      {showBubbleColumn ? (
        <div
          ref={columnRef}
          style={{
            display: "flex",
            justifyContent: "flex-end",
            ...BUBBLE_COLUMN_PADDING
          }}
        >
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "flex-end",
              gap: 6,
              minWidth: 0,
              maxWidth: "100%"
            }}
          >
            <UserBubble mode={mode} fontSize={fontSize} trim={trim} text={displayText} />
            {body.deferred ? (
              <DeferredTextControl
                mode={mode}
                body={body}
                onLoaded={() => setShowFullText(true)}
                chatFontSize={fontSize}
              />
            ) : needsTruncation ? (
              <button
                type="button"
                onClick={() => setShowFullText((prev) => !prev)}
                style={{
                  marginInlineEnd: 4,
                  fontFamily: fontStacks.chrome,
                  fontSize: Math.max(11, Math.min(13, fontSize - 3)),
                  fontWeight: weights.medium,
                  color: palette.accent
                }}
              >
                {showFullText ? uiText("chat.user.showLess") : uiText("chat.user.showMore")}
              </button>
            ) : null}
            {actions ? (
              <div
                ref={footerFit.ref}
                style={{
                  // Its natural width, so the fit sees the labels overflow instead of the
                  // flex items shrinking onto each other.
                  width: "max-content",
                  maxWidth: "none",
                  alignSelf: "flex-end",
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  paddingTop: 2,
                  paddingInlineEnd: 4,
                  justifyContent: "flex-end",
                  fontSize: footerLabelSize(fontSize)
                }}
              >
                <RowActions
                  mode={mode}
                  message={message}
                  scope={scope}
                  actions={actions}
                  exclude={["copy"]}
                  iconOnly={footerFit.compact}
                  wrap={false}
                  chatFontSize={fontSize}
                />
                <FooterTimestamp mode={mode} message={message} chatFontSize={fontSize} />
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
      {contextMenu.menu}
    </div>
  );
}
