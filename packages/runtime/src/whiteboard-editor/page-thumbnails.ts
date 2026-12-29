/**
 * Pictures of the board's page elements. A page element holds only a
 * reference, so the host supplies each picture as a URL (`pageThumbnail`);
 * they are fetched once per page and device, painted into the rendered nodes,
 * and reused by the PNG / PDF export. Without a host that can render pages
 * the element keeps its title strip and a neutral picture.
 */

import { ownedElements } from "../whiteboard/whiteboard-owners.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import type { WhiteboardSpec } from "../whiteboard/whiteboard-spec-types.js";
import type { WhiteboardHost } from "./host.js";

type PageElement = { id: string; page: string; device: string | undefined };

function pagesOf(spec: WhiteboardSpec): PageElement[] {
  return ownedElements(spec).flatMap(({ element }) =>
    element.kind === "page" && !element.missing
      ? [{ id: element.id, page: element.page, device: element.device }]
      : []
  );
}

const keyOf = (page: string, device: string | undefined): string => `${page}\n${device ?? ""}`;

export class PageThumbnails {
  private readonly urls = new Map<string, string | null>();
  private readonly pending = new Map<string, Promise<void>>();
  /** Counts `forget`s: a render asked before one shows a page as it no longer is. */
  private generation = 0;
  /** What was painted last: where and for which board, so a change of the pages can paint again. */
  private shown: { board: HTMLElement; spec: WhiteboardSpec } | undefined;

  /** `lifetime`: the editor's — the host's change feed ends with it. */
  constructor(
    private readonly host: WhiteboardHost,
    lifetime?: AbortSignal
  ) {
    const stop = host.onPagesChanged?.(() => this.refresh());
    if (stop) lifetime?.addEventListener("abort", stop, { once: true });
  }

  /** The URL already fetched for a page, if the host had one. */
  urlOf(page: string, device: string | undefined): string | undefined {
    return this.urls.get(keyOf(page, device)) ?? undefined;
  }

  /** Fetch what is not known yet (each page once); resolves when all asked are settled. */
  async load(spec: WhiteboardSpec): Promise<void> {
    const ask = this.host.pageThumbnail?.bind(this.host);
    if (!ask) return;
    const jobs = pagesOf(spec).map(({ page, device }) => {
      const key = keyOf(page, device);
      if (this.urls.has(key)) return Promise.resolve();
      const asked = this.generation;
      const running =
        this.pending.get(key) ??
        ask(page, device)
          .catch((error: unknown) => {
            noteSuppressedError("page-thumbnails.load", error, "best-effort");
            return null;
          })
          .then((url) => {
            if (asked !== this.generation) return;
            this.urls.set(key, url);
            this.pending.delete(key);
          });
      this.pending.set(key, running);
      return running;
    });
    await Promise.all(jobs);
  }

  /** Paint the known pictures into the rendered page nodes; fetch the rest and paint them when they arrive. */
  paint(board: HTMLElement, spec: WhiteboardSpec): void {
    this.shown = { board, spec };
    const apply = () => {
      for (const { id, page, device } of pagesOf(spec)) {
        const url = this.urlOf(page, device);
        if (!url) continue;
        for (const node of board.querySelectorAll<HTMLElement>("[data-mokun-kind='page']")) {
          if (node.dataset.mokunId !== id) continue;
          node.style.setProperty("--page-pic", `url("${url.replace(/["\\\n]/g, "")}")`);
        }
      }
    };
    apply();
    void this.load(spec).then(apply);
  }

  /** Forget the pictures (the pages changed on disk); the next paint fetches again. */
  forget(): void {
    this.generation += 1;
    this.pending.clear();
    this.urls.clear();
  }

  /** The pages changed: fetch every picture again and paint the ones the board shows now. */
  refresh(): void {
    this.forget();
    if (this.shown) this.paint(this.shown.board, this.shown.spec);
  }
}
