/**
 * The window's scroll as a share of its scrollable height, so two pages of
 * different length can be scrolled together. A move made to follow another
 * page is not reported back: the two would answer each other for ever.
 */

import type { DesignPreviewAgentMessage, DesignPreviewHostMessage } from "./protocol.js";

// @provenance design scroll events coalesce into one report per interval
const SCROLL_REPORT_MS = 100;

export class ScrollFollow {
  private timer = 0;
  /** Where the last followed move left the window; null once the reader scrolled on. */
  private followed: number | null = null;
  /** The page is one of two that scroll together. */
  private paired = false;

  constructor(private readonly win: Window) {}

  private range(): number {
    const root = this.win.document.scrollingElement ?? this.win.document.documentElement;
    return root ? Math.max(0, root.scrollHeight - root.clientHeight) : 0;
  }

  /** The host's `scrollTo`: to a position, or along with another page. */
  go(msg: Extract<DesignPreviewHostMessage, { type: "scrollTo" }>): void {
    if ("share" in msg) this.follow(msg.share);
    else this.win.scrollTo(msg.x, msg.y);
  }

  private follow(share: number): void {
    this.paired = true;
    // Instant: a page's own smooth scrolling would report every step on the way.
    this.win.scrollTo({ left: this.win.scrollX, top: share * this.range(), behavior: "instant" });
    this.followed = this.win.scrollY;
  }

  /** The window scrolled: report it once the interval is over, or with the next frame while another page follows. */
  schedule(send: (msg: DesignPreviewAgentMessage) => void): void {
    if (this.timer) return;
    const report = (): void => {
      this.timer = 0;
      this.report(send);
    };
    this.timer = this.paired
      ? this.win.requestAnimationFrame(report)
      : this.win.setTimeout(report, SCROLL_REPORT_MS);
  }

  /** Report the scroll, unless the window stands where it was put. */
  private report(send: (msg: DesignPreviewAgentMessage) => void): void {
    const { scrollX: x, scrollY: y } = this.win;
    if (this.followed !== null && Math.abs(y - this.followed) < 1) return;
    this.followed = null;
    const range = this.range();
    const share = range > 0 ? { share: Math.min(1, Math.max(0, y / range)) } : {};
    send({ type: "scroll", x, y, ...share });
  }
}
