/**
 * The message row's context menu (Swift `AssistantMessageRow` / `UserRow`
 * `.mokunContextMenu`): Copy, Copy as Markdown and Read aloud on an answer,
 * then regenerate (latest answer) or fork; Copy and fork on a user message.
 * Which of regenerate / fork a row may offer is the runtime's call (`message.actions`) —
 * the same rule the footer paints — and every item runs the footer's handler
 * (`runMessageAction`). Opens on right-click and on the context-menu key /
 * Shift+F10 over the focused row. With text highlighted in the row, the first entry copies that text.
 */

import type { JSX, KeyboardEvent, MouseEvent } from "react";
import { useRef, useState, useSyncExternalStore } from "react";
import { availableActionsFor } from "../../application/message-actions.js";
import type { ChatMessage } from "../../domain/presentation.js";
import { uiText } from "../../i18n/ui-text.js";
import { uiAction } from "../../ui/actions/ui-actions.js";
import { ContextMenu, type MenuEntry } from "../../ui/primitives/Menu.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { runMessageAction, toggleMessageReadAloud } from "./message-action-run.js";
import type { MessageActionHandlers } from "./message-row-chrome.js";
import { getSpeakingMessageId, subscribeSpeakingMessageId } from "./read-aloud.js";
import type { RowScope } from "./row-scope.js";

/** What an answer row can hand the menu beyond the footer's own actions. */
export interface AnswerMenuSources {
  /** The whole answer as markdown (citations inline), or null when it could not be loaded. */
  resolveMarkdown: () => Promise<string | null>;
  /** Present where the footer offers read-aloud. */
  readAloud: { text: string; resolveText?: (() => Promise<string | null>) | undefined } | null;
}

interface MenuInput {
  message: ChatMessage;
  scope: Pick<RowScope, "precedingUser">;
  actions: MessageActionHandlers;
  answer?: AnswerMenuSources | undefined;
  speaking: boolean;
  /** A user row with nothing to fork from (attachment-only) offers copy alone. */
  hasText: boolean;
  /** Text highlighted inside the row when the menu opened: Copy then copies that, as in any text view. */
  selection?: string | undefined;
}

export function messageMenuEntries({
  message,
  scope,
  actions,
  answer,
  speaking,
  hasText,
  selection = ""
}: MenuInput): MenuEntry[] {
  const kinds = availableActionsFor(message, { generating: actions.generating === true });
  const copyFace =
    message.role === "assistant"
      ? uiAction("message.copy")
      : { label: uiText("chat.actions.copy"), glyph: uiAction("message.copy").glyph };
  const entries: MenuEntry[] = [];
  if (selection !== "") {
    entries.push({
      kind: "item",
      id: "copy-selection",
      label: uiText("chat.actions.copy"),
      icon: copyFace.glyph,
      onSelect: () => actions.onCopy(selection)
    });
  }
  entries.push({
    kind: "item",
    id: "copy",
    label: selection !== "" ? uiText("chat.actions.copyMessage") : copyFace.label,
    icon: copyFace.glyph,
    onSelect: () => runMessageAction("copy", message, scope, actions)
  });
  if (answer) {
    entries.push({
      kind: "item",
      id: "copy-markdown",
      label: uiText("chat.actions.copyAsMarkdown"),
      icon: "file-text",
      onSelect: () => {
        void answer.resolveMarkdown().then((markdown) => {
          if (markdown !== null) actions.onCopy(markdown);
        });
      }
    });
    const { readAloud } = answer;
    if (readAloud) {
      entries.push({
        kind: "item",
        id: "read-aloud",
        label: speaking ? uiText("chat.actions.stopReading") : uiText("chat.actions.readAloud"),
        icon: "speaker-high",
        onSelect: () => toggleMessageReadAloud(message.id, readAloud, speaking)
      });
    }
  }
  const follow = kinds.includes("regenerate")
    ? "regenerate"
    : kinds.includes("fork") && hasText
      ? "fork"
      : null;
  if (follow) {
    const face = uiAction(follow === "regenerate" ? "message.regenerate" : "message.fork");
    entries.push(
      { kind: "separator", id: "sep" },
      {
        kind: "item",
        id: follow,
        label: face.label,
        icon: face.glyph,
        onSelect: () => runMessageAction(follow, message, scope, actions)
      }
    );
  }
  return entries;
}

/**
 * Native text fields keep the system menu, and events of the portalled menu
 * (React bubbles them through the row) are not the row's own.
 */
function leavesToOthers(row: HTMLElement | null, target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (row && !row.contains(target)) return true;
  return target.closest("textarea, input, [contenteditable]") !== null;
}

/** The text highlighted inside the row, "" when none is. */
function selectedTextWithin(row: HTMLElement | null): string {
  const selection = typeof window === "undefined" ? null : window.getSelection();
  if (!row || !selection || selection.isCollapsed || !row.contains(selection.anchorNode)) return "";
  return selection.toString();
}

export interface MessageContextMenu {
  rowProps: {
    ref: (el: HTMLElement | null) => void;
    tabIndex?: 0;
    onContextMenu?: (event: MouseEvent<HTMLElement>) => void;
    onKeyDown?: (event: KeyboardEvent<HTMLElement>) => void;
  };
  menu: JSX.Element | null;
}

export function useMessageContextMenu({
  mode,
  actions,
  disabled = false,
  ...input
}: Omit<MenuInput, "speaking" | "actions"> & {
  mode: ThemeMode;
  actions: MessageActionHandlers | undefined;
  disabled?: boolean;
}): MessageContextMenu {
  const rowRef = useRef<HTMLElement | null>(null);
  const [at, setAt] = useState<{ x: number; y: number; selection: string } | null>(null);
  const speakingId = useSyncExternalStore(
    subscribeSpeakingMessageId,
    getSpeakingMessageId,
    getSpeakingMessageId
  );
  const setRef = (el: HTMLElement | null): void => {
    rowRef.current = el;
  };
  if (!actions || disabled) return { rowProps: { ref: setRef }, menu: null };

  const entries = messageMenuEntries({
    ...input,
    actions,
    speaking: speakingId === input.message.id,
    selection: at?.selection
  });
  const onContextMenu = (event: MouseEvent<HTMLElement>): void => {
    if (leavesToOthers(rowRef.current, event.target)) return;
    event.preventDefault();
    setAt({ x: event.clientX, y: event.clientY, selection: selectedTextWithin(rowRef.current) });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    if (event.key !== "ContextMenu" && !(event.key === "F10" && event.shiftKey)) return;
    if (leavesToOthers(rowRef.current, event.target)) return;
    event.preventDefault();
    const rect = (
      event.target instanceof Element ? event.target : event.currentTarget
    ).getBoundingClientRect();
    setAt({
      x: rect.left + 12,
      y: rect.top + Math.min(rect.height, 24),
      selection: selectedTextWithin(rowRef.current)
    });
  };
  return {
    rowProps: { ref: setRef, tabIndex: 0, onContextMenu, onKeyDown },
    menu: at ? (
      <ContextMenu
        mode={mode}
        label={uiText("chat.messages.menu")}
        x={at.x}
        y={at.y}
        entries={entries}
        initialFocus="first"
        onClose={() => {
          setAt(null);
          rowRef.current?.focus({ preventScroll: true });
        }}
      />
    ) : null
  };
}
