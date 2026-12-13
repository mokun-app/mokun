/**
 * The board's page hooks for the shared whiteboard editor: a `page` element
 * is a reference (`<chatId>/artifacts/<folder>/<page>.html`), so the Design
 * tab supplies its picture (`getDesignPageThumbnail`, a `data:` URL), tells
 * the board when the pages changed, and shows the page the user went into. The
 * pictures are kept per page, device and file version — the runtime
 * rasterizes in one Chromium, so an unchanged page is never asked twice and
 * a few renders run at once. A failed render is not remembered.
 */

import { isRecord } from "../../domain/is-record.js";
import type { BoardPages, WhiteboardHostDeps } from "../chat/whiteboard/tauri-whiteboard-host.js";
import type { TileRect } from "./design-board-zoom.js";
import { THUMBNAIL_PARALLEL } from "./thumbnail-limit.js";

/** The chat id and the page path inside it (`element.page` splits at the first slash). */
export function splitBoardPage(page: string): { sessionId: string; path: string } | null {
  const cut = page.indexOf("/");
  return cut > 0 && cut < page.length - 1
    ? { sessionId: page.slice(0, cut), path: page.slice(cut + 1) }
    : null;
}

/** At most `limit` tasks at once; the rest wait their turn. */
export function boundedRunner(limit: number): <T>(task: () => Promise<T>) => Promise<T> {
  let running = 0;
  const waiting: Array<() => void> = [];
  const release = (): void => {
    running -= 1;
    waiting.shift()?.();
  };
  return async <T>(task: () => Promise<T>): Promise<T> => {
    if (running >= limit) await new Promise<void>((resolve) => waiting.push(resolve));
    running += 1;
    try {
      return await task();
    } finally {
      release();
    }
  };
}

export interface DesignBoardPagesInput {
  execute: WhiteboardHostDeps["execute"];
  /** The page's file version (`modifiedAt` of the preview list); unknown pages are not cached. */
  versionOf: (page: string) => number | undefined;
  /** The user went into a page element (double-click); `rect` is its tile on screen. */
  onFocus: (page: string, device: string | undefined, rect: TileRect) => void;
  /** The user keeps a page element's page off the board. */
  onHide: (page: string) => void;
}

export interface DesignBoardPages extends BoardPages {
  /** The design's pages changed on disk: every subscribed board asks for its pictures again. */
  changed(): void;
}

export function createDesignBoardPages(input: DesignBoardPagesInput): DesignBoardPages {
  const listeners = new Set<() => void>();
  const pictures = new Map<string, { version: number; url: string }>();
  const run = boundedRunner(THUMBNAIL_PARALLEL);

  async function render(
    path: { sessionId: string; path: string },
    device: string | undefined
  ): Promise<string | null> {
    const outcome = await input.execute("getDesignPageThumbnail", {
      sessionId: path.sessionId,
      path: path.path,
      ...(device ? { device } : {})
    });
    const result = outcome.kind === "ok" && isRecord(outcome.result) ? outcome.result : null;
    return typeof result?.jpegBase64 === "string" && result.jpegBase64
      ? `data:image/jpeg;base64,${result.jpegBase64}`
      : null;
  }

  return {
    thumbnail: async (page, device) => {
      const path = splitBoardPage(page);
      if (!path) return null;
      const key = `${page}\n${device ?? ""}`;
      const version = input.versionOf(page);
      const known = pictures.get(key);
      if (known && known.version === version) return known.url;
      const url = await run(() => render(path, device));
      if (url && version !== undefined) pictures.set(key, { version, url });
      return url;
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    focus: input.onFocus,
    hide: input.onHide,
    changed: () => {
      for (const listener of [...listeners]) listener();
    }
  };
}
