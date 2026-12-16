/**
 * The open tabs of a pane session: their order, ids and openers, and which of
 * them Mokun opened itself — the rest, in a browser it only borrows, are the
 * user's.
 */

import type { Page } from "playwright";
import { noteSuppressedError } from "../../utils/unknown-error.js";

export class BrowserPaneTabBook {
  /** Tabs in opening order (closed ones removed). */
  readonly order: Page[] = [];
  private readonly openers = new WeakMap<Page, Page | null>();
  private readonly ids = new WeakMap<Page, string>();
  private readonly own = new WeakSet<Page>();
  private nextId = 1;

  /** Mokun opened `page` (also the blank tab a fresh connection starts with). */
  markOwn(page: Page): Page {
    this.own.add(page);
    return page;
  }

  /** A tab Mokun did not open, and no page of its own did either. */
  isForeign(page: Page): boolean {
    return !this.own.has(page) && !this.openers.get(page);
  }

  /** Reads the tab's opener, once; false when the tab is known already. */
  async meet(page: Page): Promise<boolean> {
    if (this.openers.has(page)) return false;
    const opener = await page.opener().catch((error: unknown) => {
      noteSuppressedError("browser-pane-tab-book.opener", error, "probe");
      return null;
    });
    this.openers.set(page, opener);
    return true;
  }

  openerOf(page: Page): Page | undefined {
    return this.openers.get(page) ?? undefined;
  }

  /** Gives the tab its id and its place in the order, once. */
  enter(page: Page): void {
    this.idOf(page);
    if (!this.order.includes(page)) this.order.push(page);
  }

  /** Takes a closed tab out; where it stood, -1 when it was not in the order. */
  leave(page: Page): number {
    const index = this.order.indexOf(page);
    if (index >= 0) this.order.splice(index, 1);
    return index;
  }

  idOf(page: Page): string {
    let id = this.ids.get(page);
    if (!id) {
      id = `tab-${this.nextId}`;
      this.nextId += 1;
      this.ids.set(page, id);
    }
    return id;
  }

  byId(id: string): Page | undefined {
    return this.order.find((page) => this.ids.get(page) === id && !page.isClosed());
  }
}
