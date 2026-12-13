/**
 * Pictures of the pack's templates and design systems: the
 * runtime renders a template's example page or a system's specimen card
 * (`getDesignCatalogPreview`, catalog-wide, cached there). Tiles ask for
 * their own picture when they show; a few render at once. Null — no
 * Chromium, unknown id, an older runtime — keeps the tile's icon. A template
 * tile can ask for its picture in a design system (`system`): it shows the plain
 * picture until the one in the system arrives.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { ChatStore } from "../application/chat-store.js";
import type { ShellChatView } from "../application/chat-store-view.js";
import { readDesignCatalogPreview } from "../domain/design-catalog.js";
import { localeParam } from "../domain/ui-locale.js";
import { THUMBNAIL_PARALLEL } from "../features/design/thumbnail-limit.js";

export type DesignCatalogPreviewKind = "template" | "system";

export interface DesignCatalogPreviewLoader {
  /** The picture as a `data:` URL; null without one; undefined while unknown. */
  get: (
    kind: DesignCatalogPreviewKind,
    id: string,
    system?: string | null
  ) => string | null | undefined;
  /** Ask for it (idempotent); tiles call this when they show. */
  load: (kind: DesignCatalogPreviewKind, id: string, system?: string | null) => void;
  /** A system's pictures (its specimen, templates drawn in it) are stale: draw them again. */
  forgetSystem?: (id: string) => void;
}

interface PreviewRequest {
  kind: DesignCatalogPreviewKind;
  id: string;
  /** Template tiles only. */
  system?: string;
}

/** The system a picture is drawn for: a system tile's own id, a template tile's `system`. */
const owningSystem = (request: PreviewRequest): string | undefined =>
  request.kind === "system" ? request.id : request.system;

const previewKey = (kind: DesignCatalogPreviewKind, id: string, system?: string | null): string =>
  kind === "template" && system ? `${kind}:${id}@${system}` : `${kind}:${id}`;

export function useDesignCatalogPreviews(input: {
  chatStore: ChatStore;
  view: ShellChatView;
  /** The start page shows: only then are pictures fetched. */
  active: boolean;
}): { preview: DesignCatalogPreviewLoader } {
  const { chatStore, view, active } = input;
  const [pictures, setPictures] = useState<Record<string, string | null>>({});
  const queue = useRef<Array<PreviewRequest & { key: string }>>([]);
  const asked = useRef(new Set<string>());
  const running = useRef(0);
  // Per system id: bumped by `forgetSystem`, so a request drawn before it is dropped on arrival.
  const generations = useRef(new Map<string, number>());
  const ready = view.connection === "ready" && active;
  const connectionId = view.stream.connectionId;

  // A new runtime may render what an older one could not.
  useEffect(() => {
    asked.current = new Set();
    setPictures((prev) =>
      Object.fromEntries(Object.entries(prev).filter((entry) => entry[1] !== null))
    );
  }, [connectionId]);

  const pump = useCallback((): void => {
    if (!ready) return;
    while (running.current < THUMBNAIL_PARALLEL && queue.current.length > 0) {
      const request = queue.current.shift()!;
      const { key, kind, id, system } = request;
      const owner = owningSystem(request);
      const generation = owner === undefined ? 0 : (generations.current.get(owner) ?? 0);
      const current = (): boolean =>
        owner === undefined || (generations.current.get(owner) ?? 0) === generation;
      running.current += 1;
      void chatStore
        .executeRaw("getDesignCatalogPreview", {
          kind,
          id,
          ...(system ? { system } : {}),
          ...localeParam()
        })
        .then((outcome) => {
          const url = outcome.kind === "ok" ? readDesignCatalogPreview(outcome.result) : null;
          if (current()) setPictures((prev) => ({ ...prev, [key]: url }));
        })
        .catch(() => {
          if (current()) setPictures((prev) => ({ ...prev, [key]: null }));
        })
        .finally(() => {
          running.current -= 1;
          pump();
        });
    }
  }, [chatStore, ready]);
  useEffect(pump, [pump]);

  const get = useCallback(
    (kind: DesignCatalogPreviewKind, id: string, system?: string | null) =>
      pictures[previewKey(kind, id, system)] ?? pictures[previewKey(kind, id)],
    [pictures]
  );
  const load = useCallback(
    (kind: DesignCatalogPreviewKind, id: string, system?: string | null): void => {
      const key = previewKey(kind, id, system);
      if (asked.current.has(key)) return;
      asked.current.add(key);
      queue.current.push({ key, kind, id, ...(kind === "template" && system ? { system } : {}) });
      pump();
    },
    [pump]
  );
  const forgetSystem = useCallback((id: string): void => {
    const stale = (key: string): boolean => key === `system:${id}` || key.endsWith(`@${id}`);
    generations.current.set(id, (generations.current.get(id) ?? 0) + 1);
    queue.current = queue.current.filter((request) => !stale(request.key));
    for (const key of [...asked.current]) if (stale(key)) asked.current.delete(key);
    setPictures((prev) => Object.fromEntries(Object.entries(prev).filter(([key]) => !stale(key))));
  }, []);
  return { preview: { get, load, forgetSystem } };
}
