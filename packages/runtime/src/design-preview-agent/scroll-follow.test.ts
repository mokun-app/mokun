import { describe, expect, it } from "vitest";

import { parseDesignPreviewAgentMessage } from "./protocol-agent-message.js";
import { parseDesignPreviewHostMessage } from "./protocol-host-message.js";
import type { DesignPreviewAgentMessage } from "./protocol.js";
import { ScrollFollow } from "./scroll-follow.js";

/** A window over a page `height` tall with a 500 px view. */
function page(height: number) {
  const win = {
    scrollX: 0,
    scrollY: 0,
    document: { scrollingElement: { scrollHeight: height, clientHeight: 500 } },
    waits: [] as string[],
    setTimeout(run: () => void) {
      this.waits.push("interval");
      run();
      return 0;
    },
    requestAnimationFrame(run: () => void) {
      this.waits.push("frame");
      run();
      return 0;
    },
    scrollTo(to: { top: number }) {
      this.scrollY = Math.round(Math.min(height - 500, Math.max(0, to.top)));
    }
  };
  const scroll = new ScrollFollow(win as unknown as Window);
  const follow = {
    follow: (share: number) => scroll.go({ type: "scrollTo", share }),
    report: () => {
      let sent: DesignPreviewAgentMessage | null = null;
      scroll.schedule((msg) => (sent = msg));
      return sent as { x: number; y: number; share?: number } | null;
    }
  };
  return { win, follow };
}

describe("scrolling two pages together", () => {
  it("moves a longer page by the same share and does not report that move back", () => {
    const short = page(1500);
    const long = page(4500);
    short.win.scrollY = 500;
    long.follow.follow(short.follow.report()!.share!);
    expect(long.win.scrollY).toBe(2000);
    expect(long.follow.report()).toBeNull();
  });

  it("reports again as soon as the reader scrolls the followed page", () => {
    const { win, follow } = page(1500);
    follow.follow(0.5);
    win.scrollY = 700;
    expect(follow.report()).toEqual({ type: "scroll", x: 0, y: 700, share: 0.7 });
    win.scrollY = 500;
    expect(follow.report()?.share).toBe(0.5);
  });

  it("reports with every frame once it is one of two pages, so the other one does not stutter", () => {
    const { win, follow } = page(1500);
    follow.report();
    follow.follow(0);
    win.scrollY = 100;
    expect(follow.report()?.share).toBe(0.1);
    expect(win.waits).toEqual(["interval", "frame"]);
  });

  it("names no share on a page that cannot scroll, and stays put when told to follow", () => {
    const { win, follow } = page(500);
    expect(follow.report()).toEqual({ type: "scroll", x: 0, y: 0 });
    follow.follow(0.8);
    expect(win.scrollY).toBe(0);
  });

  it("carries the share across the message channel, clamped", () => {
    expect(parseDesignPreviewHostMessage({ type: "scrollTo", share: 1.4 })).toEqual({
      type: "scrollTo",
      share: 1
    });
    expect(parseDesignPreviewHostMessage({ type: "scrollTo", x: 1, y: 2 })).toEqual({
      type: "scrollTo",
      x: 1,
      y: 2
    });
    expect(parseDesignPreviewAgentMessage({ type: "scroll", x: 0, y: 5, share: 0.25 })).toEqual({
      type: "scroll",
      x: 0,
      y: 5,
      share: 0.25
    });
  });
});
