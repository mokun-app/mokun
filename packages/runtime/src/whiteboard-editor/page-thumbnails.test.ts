import { describe, expect, it, vi } from "vitest";

import { normalizeWhiteboardSpec } from "../whiteboard/whiteboard-spec.js";
import type { WhiteboardHost } from "./host.js";
import { PageThumbnails } from "./page-thumbnails.js";

const HOME = "chat-1/artifacts/shop/home.html";
const CART = "chat-1/artifacts/shop/cart.html";

const spec = normalizeWhiteboardSpec({
  elements: [
    { id: "home", kind: "page", page: HOME, x: 0, y: 0 },
    { id: "cart", kind: "page", page: CART, device: "phone", x: 400, y: 0 },
    { id: "old", kind: "page", page: "chat-1/artifacts/shop/old.html", missing: true, x: 0, y: 300 }
  ]
}).spec;

function hostWith(pageThumbnail: WhiteboardHost["pageThumbnail"] | undefined): WhiteboardHost {
  return { pageThumbnail } as unknown as WhiteboardHost;
}

describe("PageThumbnails", () => {
  it("asks the host once per page and device, never for a missing page", async () => {
    const ask = vi.fn(async (page: string, device: string | undefined) => `data:${page}|${device}`);
    const thumbs = new PageThumbnails(hostWith(ask));
    await Promise.all([thumbs.load(spec), thumbs.load(spec)]);
    await thumbs.load(spec);
    expect(ask.mock.calls).toEqual([
      [HOME, undefined],
      [CART, "phone"]
    ]);
    expect(thumbs.urlOf(HOME, undefined)).toBe(`data:${HOME}|undefined`);
    expect(thumbs.urlOf(CART, undefined)).toBeUndefined();
  });

  it("keeps a page the host could not render without a picture, and asks again after forget", async () => {
    const ask = vi
      .fn<NonNullable<WhiteboardHost["pageThumbnail"]>>()
      .mockRejectedValueOnce(new Error("no browser"))
      .mockResolvedValue("data:img");
    const thumbs = new PageThumbnails(hostWith(ask));
    await thumbs.load(spec);
    expect(thumbs.urlOf(HOME, undefined)).toBeUndefined();
    expect(thumbs.urlOf(CART, "phone")).toBe("data:img");
    thumbs.forget();
    await thumbs.load(spec);
    expect(ask).toHaveBeenCalledTimes(4);
    expect(thumbs.urlOf(HOME, undefined)).toBe("data:img");
  });

  it("does nothing on a host that cannot render pages", async () => {
    const thumbs = new PageThumbnails(hostWith(undefined));
    await thumbs.load(spec);
    expect(thumbs.urlOf(HOME, undefined)).toBeUndefined();
  });

  it("paints the known pictures into the page nodes as a CSS variable, stripping quotes", async () => {
    const styles = new Map<string, Map<string, string>>();
    const node = (id: string) => ({
      dataset: { mokunId: id },
      style: {
        setProperty(name: string, value: string) {
          styles.set(id, (styles.get(id) ?? new Map()).set(name, value));
        }
      }
    });
    const nodes = [node("home"), node("cart")];
    const board = { querySelectorAll: () => nodes } as unknown as HTMLElement;
    const thumbs = new PageThumbnails(hostWith(async () => 'data:image/jpeg;base64,AA"B'));
    thumbs.paint(board, spec);
    await thumbs.load(spec);
    await Promise.resolve();
    await Promise.resolve();
    expect(styles.get("home")?.get("--page-pic")).toBe('url("data:image/jpeg;base64,AAB")');
    expect(styles.get("cart")?.has("--page-pic")).toBe(true);
  });

  it("fetches and paints again when the host reports the pages changed, until the editor ends", async () => {
    let changed: (() => void) | undefined;
    let version = 0;
    const stop = vi.fn();
    const host = {
      pageThumbnail: async () => `data:v${++version}`,
      onPagesChanged: (listener: () => void) => {
        changed = listener;
        return stop;
      }
    } as unknown as WhiteboardHost;
    const painted: string[] = [];
    const node = {
      dataset: { mokunId: "home" },
      style: { setProperty: (_name: string, value: string) => painted.push(value) }
    };
    const board = { querySelectorAll: () => [node] } as unknown as HTMLElement;
    const lifetime = new AbortController();
    const thumbs = new PageThumbnails(host, lifetime.signal);
    thumbs.paint(board, spec);
    await thumbs.load(spec);
    await Promise.resolve();
    expect(painted.at(-1)).toBe('url("data:v1")');
    changed?.();
    await thumbs.load(spec);
    await Promise.resolve();
    await Promise.resolve();
    expect(painted.at(-1)).toMatch(/^url\("data:v[3-9]"\)$/);
    lifetime.abort();
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it("asks again for a page that changed while its picture was still rendering", async () => {
    const answers: Array<(url: string) => void> = [];
    const ask = vi.fn<NonNullable<WhiteboardHost["pageThumbnail"]>>(
      () => new Promise<string>((resolve) => answers.push(resolve))
    );
    const thumbs = new PageThumbnails(hostWith(ask));
    const first = thumbs.load(spec);
    const asked = answers.length;
    thumbs.forget();
    const second = thumbs.load(spec);
    expect(ask).toHaveBeenCalledTimes(asked * 2);
    answers.slice(asked).forEach((resolve) => resolve("data:new"));
    answers.slice(0, asked).forEach((resolve) => resolve("data:old"));
    await Promise.all([first, second]);
    expect(thumbs.urlOf(HOME, undefined)).toBe("data:new");
  });
});
