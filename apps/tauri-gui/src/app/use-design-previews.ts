/**
 * The open design's pages (out of `use-design-tab.tsx`): the runtime's preview
 * list (`listChatArtifactPreviews`, every chat of the project, re-read when
 * files change), which page the preview shows, and whether a newer one arrived
 * while the user looks at an earlier pick ("New version ready — View").
 * Picking a page shows it — it never swaps the conversation. A page the user
 * asked for (a pick, or the first listing of a project they opened) takes the
 * keyboard; a page that arrives on its own, in a design that opened empty,
 * leaves it with the composer.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { ChatStore } from "../application/chat-store.js";
import type { ShellChatView } from "../application/chat-store-view.js";
import {
  designPageId,
  nextDesignSelection,
  readDesignPreviews,
  type DesignPreviewPage,
  type DesignPreviewUnit
} from "../domain/design-catalog.js";
import { designOpenView, type DesignOpenView } from "../domain/design-open-view.js";

export interface DesignPreviews {
  units: DesignPreviewUnit[];
  selected: DesignPreviewPage | null;
  selectedPageId: string | null;
  /** Show a page (the user's pick): the preview stays on it until "View" or a new design. */
  selectPage: (pageId: string) => void;
  /** Follow the newest page again (the "New version ready — View" chip). */
  followNewest: () => void;
  /** A page newer than the user's pick was written meanwhile. */
  newerAvailable: boolean;
  pageById: (pageId: string) => DesignPreviewPage | undefined;
  /** The user asked for the shown page: it takes the keyboard once it is up. */
  focus: { wish: boolean; onTaken: () => void };
  /** The view the design's content asks to open in, until `onTaken` (`designOpenView`); null: none pending. */
  opening: { view: DesignOpenView | null; onTaken: () => void };
}

const newestOf = (pages: readonly DesignPreviewPage[]): number =>
  pages.reduce((max, page) => Math.max(max, page.modifiedAt), 0);

export function useDesignPreviews(input: {
  chatStore: ChatStore;
  view: ShellChatView;
  /** The open project, while the connected runtime serves its folder; null otherwise. */
  active: boolean;
  /** Open project id: a switch follows the newest page again. */
  projectId: string | null;
}): DesignPreviews {
  const { chatStore, view, active, projectId } = input;
  const [units, setUnits] = useState<DesignPreviewUnit[]>([]);
  const [selectedPageId, setSelectedPageId] = useState<string | null>(null);
  // Newest write the user had seen when they picked; null while following.
  const [pickedAt, setPickedAt] = useState<number | null>(null);
  const [wantsFocus, setWantsFocus] = useState(false);
  const [opening, setOpening] = useState<DesignOpenView | null>(null);
  // The project was just opened: its first listing decides whether the page takes the keyboard.
  const firstListing = useRef(projectId !== null);
  const onTaken = useCallback(() => setWantsFocus(false), []);
  const openingTaken = useCallback(() => setOpening(null), []);
  const following = pickedAt === null;
  const sessionId = view.focusedSessionId;
  const ready = view.connection === "ready";

  useEffect(() => {
    setPickedAt(null);
    setWantsFocus(false);
    setOpening(null);
    firstListing.current = projectId !== null;
  }, [projectId]);

  useEffect(() => {
    if (!active || !ready || !sessionId) {
      setUnits([]);
      return;
    }
    let cancelled = false;
    void chatStore
      .executeRaw("listChatArtifactPreviews", { sessionId, scope: "project" })
      .then((outcome) => {
        if (cancelled || outcome.kind !== "ok") return;
        const next = readDesignPreviews(outcome.result);
        setUnits(next);
        setSelectedPageId((current) => nextDesignSelection(next, current, following, sessionId));
        // Only the first listing: a project that opens empty never takes the keyboard for a later page.
        if (firstListing.current) {
          firstListing.current = false;
          if (next.some((unit) => unit.pages.length > 0)) setWantsFocus(true);
          setOpening(designOpenView(next));
        }
      });
    return () => {
      cancelled = true;
    };
    // A project switch reads the list again: an answer for the project left is dropped (`cancelled`).
  }, [
    chatStore,
    active,
    ready,
    sessionId,
    projectId,
    following,
    view.stream.workspaceFilesRevision
  ]);

  const pages = units.flatMap((unit) => unit.pages);
  const selected = pages.find((page) => designPageId(page) === selectedPageId) ?? null;

  const pageById = useCallback(
    (pageId: string) => pages.find((page) => designPageId(page) === pageId),
    [pages]
  );

  return {
    units,
    selected,
    selectedPageId,
    selectPage: (pageId) => {
      setPickedAt(newestOf(pages));
      setSelectedPageId(pageId);
      setWantsFocus(true);
    },
    followNewest: () => {
      setPickedAt(null);
      setSelectedPageId(nextDesignSelection(units, null, true, sessionId));
    },
    newerAvailable: pickedAt !== null && newestOf(pages) > pickedAt,
    pageById,
    focus: { wish: wantsFocus, onTaken },
    opening: { view: opening, onTaken: openingTaken }
  };
}
