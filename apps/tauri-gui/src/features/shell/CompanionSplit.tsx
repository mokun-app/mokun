/**
 * Chat ↔ companion (Canvas / workspace editor) inside the chat detail, sized
 * by the shell resolver (`layout.companion`, contract
 * `contracts/shell-layout.json`). Split: fixed chat and companion widths with
 * a resize handle on the companion's leading edge. Exclusive: exactly one
 * pane shows; the other stays MOUNTED but hidden (live stream, scroll and
 * editor buffers survive), like utility views over the chat.
 *
 * The companion slot always renders its children so the editor keeps one
 * tree position whether or not it is the active companion.
 *
 * The companion's width is the variable `--cx-companion-w` (what a drag
 * rewrites); the chat takes the rest, so the sidebar and inspector drags
 * resize the split without a React render either.
 */

import type { CSSProperties, JSX, ReactNode } from "react";
import {
  SHELL_METRICS,
  type ShellCompanionLayout
} from "../../application/derived/shell-layout.js";
import { ResizeHandle } from "./ResizeHandle.js";
import { PromptSurface } from "../interactions/inline-prompt-chrome.js";
import { COMPANION_WIDTH_VAR, RESIZE_SCOPE_ATTRIBUTE, pxValue } from "./column-vars.js";
import type { ColumnResize } from "./MainShell.js";

export interface CompanionSplitProps {
  companion: ShellCompanionLayout;
  /** Accessible name of the handle ("Resize canvas" / "Resize editor"). */
  resizeLabel: string;
  resize?: ColumnResize | undefined;
  chat: ReactNode;
  /** Companion slot content; rendered even while hidden (kept mounted). */
  children: ReactNode;
}

export function CompanionSplit({
  companion,
  resizeLabel,
  resize,
  chat,
  children
}: CompanionSplitProps): JSX.Element {
  const none = companion.presentation === "none";
  const split = companion.presentation === "split";
  const chatStyle: CSSProperties = none
    ? { flex: 1 }
    : companion.showsChat
      ? { flex: 1, minWidth: split ? SHELL_METRICS.companionChatMinWidth : 0 }
      : { display: "none" };
  const companionStyle: CSSProperties =
    !none && companion.showsCompanion
      ? split
        ? { flex: "0 1 auto", width: `var(${COMPANION_WIDTH_VAR})` }
        : { flex: 1 }
      : { display: "none" };
  return (
    <div
      {...{ [RESIZE_SCOPE_ATTRIBUTE]: "" }}
      style={{
        [COMPANION_WIDTH_VAR as string]: pxValue(companion.companionWidth),
        flex: 1,
        minHeight: 0,
        minWidth: 0,
        display: "flex",
        flexDirection: "row"
      }}
    >
      <div
        aria-hidden={!none && !companion.showsChat ? true : undefined}
        style={{
          minWidth: 0,
          minHeight: 0,
          display: "flex",
          flexDirection: "column",
          position: "relative",
          ...chatStyle
        }}
      >
        <PromptSurface hidden={!none && !companion.showsChat}>{chat}</PromptSurface>
      </div>
      <div
        aria-hidden={none || !companion.showsCompanion ? true : undefined}
        style={{
          position: "relative",
          minWidth: 0,
          minHeight: 0,
          display: "flex",
          flexDirection: "column",
          ...companionStyle
        }}
      >
        {split && resize ? (
          <ResizeHandle
            label={resizeLabel}
            grow={-1}
            previewVar={COMPANION_WIDTH_VAR}
            {...resize}
            style={{ left: -SHELL_METRICS.resizeHandleHitWidth / 2 }}
          />
        ) : null}
        {children}
      </div>
    </div>
  );
}
