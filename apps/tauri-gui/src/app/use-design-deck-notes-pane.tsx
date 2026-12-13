/**
 * The speaker-notes pane of a deck page and its Show / Hide Notes toggle:
 * whether it shows persists (`domain/design-deck-notes-pane.ts`, shown by
 * default), the text and its saving come from `use-design-deck-notes-edit.ts`.
 */

import { useState, type ReactNode } from "react";
import type { ChatStore } from "../application/chat-store.js";
import { readNotesShown, writeNotesShown } from "../domain/design-deck-notes-pane.js";
import type { DesignDeckSlide } from "../domain/design-presenter.js";
import { DesignDeckNotesPane } from "../features/design/DesignDeckNotesPane.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import { useDesignDeckNotesEdit } from "./use-design-deck-notes-edit.js";

export interface DeckNotesPane {
  notes: ReactNode;
  notesToggle: { shown: boolean; onToggle: () => void } | null;
  notesError: { text: string | null; dismiss: () => void };
}

export function useDeckNotesPane(input: {
  chatStore: ChatStore;
  theme: ThemeMode;
  page: { sessionId: string; ref: string; modifiedAt?: number } | null;
  slides: readonly DesignDeckSlide[];
  /** The slide the page agent reports. */
  current: number | null;
  /** The page is a deck on show in the preview (not presented). */
  visible: boolean;
  readOnly: boolean;
}): DeckNotesPane {
  const [shown, setShown] = useState(readNotesShown);
  const onScreen = input.visible && shown;
  const edit = useDesignDeckNotesEdit({
    chatStore: input.chatStore,
    page: input.page,
    slides: input.slides,
    current: input.current,
    active: onScreen,
    readOnly: input.readOnly
  });
  const toggle = (): void => {
    edit.flush();
    setShown(!shown);
    writeNotesShown(!shown);
  };
  return {
    notes:
      onScreen && edit.slide !== null ? (
        <DesignDeckNotesPane
          mode={input.theme}
          number={edit.slide + 1}
          text={edit.text}
          onChange={edit.onChange}
          onBlur={edit.flush}
          readOnly={input.readOnly}
        />
      ) : null,
    notesToggle: input.visible ? { shown, onToggle: toggle } : null,
    notesError: { text: edit.error, dismiss: edit.dismissError }
  };
}
