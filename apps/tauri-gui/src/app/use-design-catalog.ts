/**
 * The Design tab's catalog reads, out of `use-design-tab.tsx`: the runtime's
 * pack (`getDesignPack`, re-read per connection and after a library change),
 * the project covers (`getDesignProjectCover`, rendered and
 * cached per page version in the runtime). Opening a design marks it
 * viewed in the runtime (`markChatProjectViewed`) — the project
 * record's `lastViewedAt` is the Projects sort, the same on every client.
 * Covers (the start page's and the sidebar's thumbnails) load a few at a time
 * and only for projects whose record or folder changed since their cover was read.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { ChatStore } from "../application/chat-store.js";
import type { ShellChatView } from "../application/chat-store-view.js";
import { servesRoot } from "../application/design-shell.js";
import type { ChatProjectSummary } from "../application/session-store.js";
import {
  EMPTY_DESIGN_PACK,
  readDesignCover,
  readDesignPack,
  type DesignCoverView,
  type DesignPackView
} from "../domain/design-catalog.js";
import { runBounded, THUMBNAIL_PARALLEL } from "../features/design/thumbnail-limit.js";

export interface DesignCatalog {
  pack: DesignPackView;
  reloadPack: () => Promise<void>;
  /** By project id: a cover, null without one, absent while it loads. */
  covers: Record<string, DesignCoverView | null>;
}

export function useDesignCatalog(input: {
  chatStore: ChatStore;
  view: ShellChatView;
  /** The Design tab is on screen. */
  active: boolean;
  /** The overview shows: its covers follow the open folder's file revision, the sidebar's only the record. */
  showOverview: boolean;
  designProjects: ChatProjectSummary[];
  /** The open design: opening it marks it viewed. */
  openProjectId: string | null;
  /** Re-reads the project list (the marked record carries its new `lastViewedAt`). */
  refreshProjects: () => Promise<void>;
}): DesignCatalog {
  const { chatStore, view, active, showOverview, designProjects, openProjectId } = input;
  // Marking runs once per opened design, whatever identity the refresher has.
  const refreshProjects = useRef(input.refreshProjects);
  refreshProjects.current = input.refreshProjects;
  const [pack, setPack] = useState<DesignPackView>(EMPTY_DESIGN_PACK);
  const [covers, setCovers] = useState<Record<string, DesignCoverView | null>>({});
  const ready = view.connection === "ready";

  // An older runtime without the method keeps its order (last edited); nothing to show.
  useEffect(() => {
    if (!openProjectId || !ready) return;
    void chatStore
      .executeRaw("markChatProjectViewed", { projectId: openProjectId })
      .then((outcome) => (outcome.kind === "ok" ? refreshProjects.current() : undefined))
      .catch(() => undefined);
  }, [chatStore, openProjectId, ready]);

  const reloadPack = useCallback(async (): Promise<void> => {
    const outcome = await chatStore.executeRaw("getDesignPack", undefined);
    if (outcome.kind === "ok") setPack(readDesignPack(outcome.result));
  }, [chatStore]);

  useEffect(() => {
    if (!active || !ready) return;
    let cancelled = false;
    void chatStore.executeRaw("getDesignPack", undefined).then((outcome) => {
      if (!cancelled && outcome.kind === "ok") setPack(readDesignPack(outcome.result));
    });
    return () => {
      cancelled = true;
    };
  }, [chatStore, active, ready, view.stream.connectionId]);

  // What a cover was read for: the project record and the folder's file revision.
  const readFor = useRef<Record<string, string>>({});
  const revision = view.stream.workspaceFilesRevision ?? 0;
  const servedRoot = view.stream.workspaceRoot;
  const projectsKey = designProjects
    .map((entry) => `${entry.id}:${entry.updatedAt ?? 0}`)
    .join("|");
  useEffect(() => {
    if (!active || !ready) return;
    let cancelled = false;
    // The file revision belongs to the folder the runtime serves: only that project's
    // cover can have changed by a write; the others change with their record. While a
    // design is open its pages are being written: its thumbnail waits for the overview.
    const stamp = (entry: ChatProjectSummary): string =>
      showOverview && servesRoot(servedRoot, entry.workspaceRoot)
        ? `${entry.updatedAt ?? 0}#${revision}`
        : `${entry.updatedAt ?? 0}`;
    const stale = designProjects.filter((entry) => readFor.current[entry.id] !== stamp(entry));
    void runBounded(
      stale,
      THUMBNAIL_PARALLEL,
      async (entry) => {
        const outcome = await chatStore.executeRaw("getDesignProjectCover", { id: entry.id });
        if (cancelled) return;
        const cover = outcome.kind === "ok" ? readDesignCover(outcome.result) : null;
        // A failed read is asked again next time; a read cover is kept for its stamp.
        if (outcome.kind === "ok") readFor.current[entry.id] = stamp(entry);
        setCovers((prev) => ({ ...prev, [entry.id]: cover }));
      },
      () => cancelled
    );
    return () => {
      cancelled = true;
    };
    // `designProjects` changes exactly when `projectsKey` does.
  }, [chatStore, active, showOverview, ready, projectsKey, revision, servedRoot]);

  return { pack, reloadPack, covers };
}
