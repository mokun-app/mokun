/**
 * The ⌘F search bar: type to find, ↵ / ⇧↵ (or the arrows) walk the hits,
 * each hit is outlined and the focused one is zoomed to. Esc closes.
 */

import type { EditorContext } from "./context.js";
import { clear, h } from "./dom.js";
import { selectionRect } from "./hit-test.js";
import type { OverlayView } from "./overlay.js";
import { findMatches } from "./search.js";
import { iconButton } from "./ui-kit.js";

export class SearchBar {
  private readonly bar = h("div", { class: "wb-surface wb-search" });
  private readonly input = h("input", {
    class: "wb-input",
    attrs: { type: "search", placeholder: "Search the board", "aria-label": "Search the board" }
  });
  private readonly count = h("span", { class: "wb-search-count" });
  private hits: string[] = [];
  private index = 0;

  constructor(
    private readonly context: EditorContext,
    private readonly overlay: OverlayView
  ) {
    this.bar.style.display = "none";
    this.bar.append(
      this.input,
      this.count,
      iconButton("chevronLeft", "Previous (⇧↵)", () => this.step(-1), { small: true }),
      iconButton("chevronRight", "Next (↵)", () => this.step(1), { small: true }),
      iconButton("close", "Close (Esc)", () => this.close(), { small: true })
    );
    this.input.addEventListener("input", () => this.find());
    this.input.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.key === "Escape") this.close();
      else if (event.key === "Enter") this.step(event.shiftKey ? -1 : 1);
      else return;
      event.preventDefault();
    });
    context.layers.chrome.append(this.bar);
  }

  open(): void {
    this.bar.style.display = "flex";
    this.input.focus({ preventScroll: true });
    this.input.select();
    this.find();
  }

  close(): void {
    this.bar.style.display = "none";
    delete this.overlay.transient.search;
    this.overlay.draw();
    this.context.layers.root.focus({ preventScroll: true });
  }

  /** Re-run after the board changes (hits may appear or go). */
  refresh(): void {
    if (this.bar.style.display !== "none") this.find(false);
  }

  private find(focus = true): void {
    this.hits = findMatches(this.context.store.state.spec, this.input.value);
    this.index = Math.min(this.index, Math.max(0, this.hits.length - 1));
    if (focus) this.index = 0;
    this.show(focus);
  }

  private step(delta: 1 | -1): void {
    if (this.hits.length === 0) return;
    this.index = (this.index + delta + this.hits.length) % this.hits.length;
    this.show(true);
  }

  private show(zoom: boolean): void {
    const current = this.hits[this.index];
    clear(this.count);
    this.count.textContent = this.input.value.trim()
      ? this.hits.length > 0
        ? `${this.index + 1} / ${this.hits.length}`
        : "No results"
      : "";
    this.overlay.transient.search = { ids: this.hits, ...(current ? { current } : {}) };
    this.overlay.draw();
    const rect = current ? selectionRect(this.context.store.state.spec, current) : undefined;
    if (zoom && rect) this.context.fit(rect, Math.max(1, this.context.store.state.camera.zoom));
  }
}
