/**
 * CDP screencast for the browser pane: frames are stored (latest only) and
 * pulled by clients through `nextFrame` — a long poll that answers as soon as
 * a newer frame exists. Chromium sends the next frame only after the last one
 * is acknowledged, and a frame is acknowledged when a client READS it: the
 * page renders at the rate someone watches, never faster (an animation at
 * 60 fps would push ~27 MB/s of base64 through the runtime's event loop
 * with nobody looking). Frames never touch the pane state: the long poll
 * carries them.
 *
 * Motion streams as JPEG; once the page is still for `BROWSER_PANE_STILL_MS`
 * the screencast restarts as PNG for exactly one lossless frame (a start
 * always paints one). Only a change that follows the previous PNG frame within
 * the still window is motion and switches back to JPEG — a caret blink or a
 * ticking clock stays a lone PNG frame instead of restarting the screencast
 * twice per change. Remote desktops call this progressive refinement: cheap
 * while moving, exact at rest. Frames carry raw bytes; clients receive them
 * unencoded.
 */

import type { CDPSession } from "playwright";
import type { BrowserPaneFrame, BrowserPaneFrameMime } from "./browser-pane-types.js";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";

/**
 * Chromium composites screencast frames at device pixels only when the scale
 * is forced at launch (`--force-device-scale-factor`); the context scale alone
 * yields CSS-pixel frames that a Retina client has to upscale. Clients cap
 * their backing scale at the same value.
 */
export const BROWSER_PANE_RENDER_SCALE = 2;
export const BROWSER_PANE_MOTION_JPEG_QUALITY = 80;
/** Quiet time after the last motion frame before the lossless still frame. */
export const BROWSER_PANE_STILL_MS = 150;
/** Upper bound of one frame long poll (clients re-ask right away). */
export const BROWSER_PANE_FRAME_WAIT_MAX_MS = 5_000; // @provenance cap

/** One captured frame: raw image bytes, sized in CSS px (the input space). */
export interface BrowserPaneCapturedFrame {
  image: Buffer;
  mime: BrowserPaneFrameMime;
  width: number;
  height: number;
}

/** JPEG or PNG by magic bytes; null for anything else. */
export function sniffFrameMime(bytes: Buffer): BrowserPaneFrameMime | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
    return "image/jpeg";
  if (bytes.length >= 8 && bytes.readUInt32BE(0) === 0x89504e47) return "image/png";
  return null;
}

/** Pixel size of a JPEG (first SOFn marker); null when unreadable. */
export function jpegDimensions(bytes: Buffer): { width: number; height: number } | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) return null;
    const marker = bytes[offset + 1] ?? 0;
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      offset += 2;
      continue;
    }
    const length = bytes.readUInt16BE(offset + 2);
    const isSof =
      marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isSof) {
      return { height: bytes.readUInt16BE(offset + 5), width: bytes.readUInt16BE(offset + 7) };
    }
    offset += 2 + length;
  }
  return null;
}

/** Pixel size of a PNG buffer (IHDR); null when unreadable. */
export function pngDimensions(bytes: Buffer): { width: number; height: number } | null {
  if (bytes.length < 24 || bytes.readUInt32BE(0) !== 0x89504e47) return null;
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

/** Latest-frame store with a monotonic sequence (survives page swaps and closes). */
export class BrowserPaneFrameStore {
  private seq = 0;
  private latest: BrowserPaneFrame | null = null;
  private readonly waiters = new Set<() => void>();

  get currentSeq(): number {
    return this.seq;
  }

  push(frame: Omit<BrowserPaneFrame, "seq">): BrowserPaneFrame {
    this.seq += 1;
    this.latest = { ...frame, seq: this.seq };
    this.wake();
    return this.latest;
  }

  read(afterSeq: number): BrowserPaneFrame | null {
    if (!this.latest) return null;
    return this.latest.seq > afterSeq ? this.latest : null;
  }

  /**
   * The next frame newer than `afterSeq`: at once when one exists, else when
   * one arrives within `waitMs`. Null on timeout, abort, or `clear()`. A
   * cursor ahead of this store's sequence belongs to an earlier store (a
   * restarted runtime, a re-opened chat) and reads from the start — it would
   * otherwise wait until the new sequence overtook it, with the pane frozen.
   */
  async next(
    requestedAfterSeq: number,
    waitMs: number,
    signal?: AbortSignal
  ): Promise<BrowserPaneFrame | null> {
    const afterSeq = requestedAfterSeq > this.seq ? 0 : requestedAfterSeq;
    const ready = this.read(afterSeq);
    const wait = Math.min(Math.max(0, waitMs), BROWSER_PANE_FRAME_WAIT_MAX_MS);
    if (ready || wait === 0 || signal?.aborted) return ready;
    await new Promise<void>((resolve) => {
      const done = (): void => {
        clearTimeout(timer);
        this.waiters.delete(done);
        signal?.removeEventListener("abort", done);
        resolve();
      };
      const timer = setTimeout(done, wait);
      timer.unref?.();
      this.waiters.add(done);
      signal?.addEventListener("abort", done, { once: true });
    });
    return this.read(afterSeq);
  }

  /** Drop the image (page closed) but keep the sequence monotonic. */
  clear(): void {
    this.latest = null;
    this.wake();
  }

  private wake(): void {
    for (const waiter of [...this.waiters]) waiter();
  }
}

/** Leading + trailing throttle: at most one call per `intervalMs`. */
export function createThrottledNotifier(
  notify: () => void,
  intervalMs: number
): { (): void; cancel(): void } {
  let lastAt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const fire = (): void => {
    lastAt = Date.now();
    timer = undefined;
    try {
      notify();
    } catch (error) {
      console.warn(`[browser-pane] state listener failed: ${unknownErrorMessage(error)}`);
    }
  };
  const throttled = (): void => {
    if (timer) return;
    const wait = lastAt + intervalMs - Date.now();
    if (wait <= 0) {
      fire();
      return;
    }
    timer = setTimeout(fire, wait);
    timer.unref?.();
  };
  throttled.cancel = (): void => {
    if (timer) clearTimeout(timer);
    timer = undefined;
  };
  return throttled;
}

interface ScreencastFrameEvent {
  data: string;
  sessionId: number;
  metadata?: { deviceWidth?: number; deviceHeight?: number };
}

type ScreencastFormat = "jpeg" | "png";

/**
 * One CDP screencast bound to one page session; restartable after resize.
 * Start, stop and the JPEG ↔ PNG switches run strictly one after another.
 */
export class BrowserPaneScreencast {
  private running = false;
  private format: ScreencastFormat = "jpeg";
  private maxSize = { width: 1, height: 1 };
  /** When the last PNG frame arrived; a next one within the still window is motion. */
  private lastPngAt: number | undefined;
  private stillTimer: ReturnType<typeof setTimeout> | undefined;
  private ops: Promise<void> = Promise.resolve();
  /** Delivered frames no client has read yet (`ack` releases them all). */
  private unacked: number[] = [];
  /** The page went still while its last frame was unread: refine once it is read. */
  private refineOnAck = false;

  private readonly onFrameEvent = (event: ScreencastFrameEvent): void => {
    if (!this.running) {
      this.sendAck(event.sessionId);
      return;
    }
    this.unacked.push(event.sessionId);
    const image = Buffer.from(event.data, "base64");
    const mime = sniffFrameMime(image);
    if (!mime) return;
    const pixels = mime === "image/jpeg" ? jpegDimensions(image) : pngDimensions(image);
    const cssWidth = event.metadata?.deviceWidth;
    const cssHeight = event.metadata?.deviceHeight;
    const size =
      cssWidth && cssHeight
        ? { width: Math.round(cssWidth), height: Math.round(cssHeight) }
        : (pixels ?? { width: 0, height: 0 });
    this.onFrame({ image, mime, width: size.width, height: size.height });
    if (this.format === "jpeg") {
      this.armStillTimer();
    } else if (mime === "image/png") {
      const now = Date.now();
      const moving = this.lastPngAt !== undefined && now - this.lastPngAt < BROWSER_PANE_STILL_MS;
      this.lastPngAt = now;
      if (moving) this.switchFormat("jpeg");
    }
  };

  constructor(
    private readonly session: CDPSession,
    private readonly onFrame: (frame: BrowserPaneCapturedFrame) => void
  ) {
    session.on("Page.screencastFrame", this.onFrameEvent);
  }

  get isRunning(): boolean {
    return this.running;
  }

  /** A client read the latest frame: Chromium may paint the next one. */
  ack(): void {
    const pending = this.unacked;
    this.unacked = [];
    for (const sessionId of pending) this.sendAck(sessionId);
    if (this.refineOnAck) {
      this.refineOnAck = false;
      this.switchFormat("png");
    }
  }

  /**
   * `maxSize` in device pixels (the largest viewport × the client's scale). A
   * running screencast with the same bound keeps running — frames follow a
   * viewport change on their own.
   */
  start(maxSize: { width: number; height: number }): Promise<void> {
    return this.enqueue(async () => {
      const bound = {
        width: Math.max(1, Math.round(maxSize.width)),
        height: Math.max(1, Math.round(maxSize.height))
      };
      if (
        this.running &&
        bound.width === this.maxSize.width &&
        bound.height === this.maxSize.height
      ) {
        return;
      }
      if (this.running) await this.sendStop();
      this.maxSize = bound;
      this.running = true;
      this.format = "jpeg";
      try {
        await this.sendStart();
      } catch (error) {
        this.running = false;
        console.warn(`[browser-pane] screencast start failed: ${unknownErrorMessage(error)}`);
      }
    });
  }

  stop(): Promise<void> {
    return this.enqueue(async () => {
      this.clearStillTimer();
      if (!this.running) return;
      this.running = false;
      await this.sendStop();
    });
  }

  async detach(): Promise<void> {
    await this.stop();
    this.session.off("Page.screencastFrame", this.onFrameEvent);
    await this.session.detach().catch((error: unknown) => {
      noteSuppressedError("browser-pane-screencast.detach", error, "probe");
      return undefined;
    });
  }

  /** The target is dead or going: drop the listener and the session without waiting on either. */
  abandon(): void {
    this.running = false;
    this.clearStillTimer();
    this.session.off("Page.screencastFrame", this.onFrameEvent);
    void this.session.detach().catch((error: unknown) => {
      noteSuppressedError("browser-pane-screencast.abandon", error, "probe");
    });
  }

  private armStillTimer(): void {
    this.clearStillTimer();
    this.stillTimer = setTimeout(() => {
      this.stillTimer = undefined;
      // A restart paints frames however many are unread: refine for a reader only.
      if (this.unacked.length > 0) this.refineOnAck = true;
      else this.switchFormat("png");
    }, BROWSER_PANE_STILL_MS);
    this.stillTimer.unref?.();
  }

  private clearStillTimer(): void {
    if (this.stillTimer) clearTimeout(this.stillTimer);
    this.stillTimer = undefined;
    this.refineOnAck = false;
  }

  private switchFormat(format: ScreencastFormat): void {
    void this.enqueue(async () => {
      if (!this.running || this.format === format) return;
      this.clearStillTimer();
      this.format = format;
      this.lastPngAt = undefined;
      await this.sendStop();
      if (!this.running) return;
      await this.sendStart().catch((error: unknown) => {
        console.warn(
          `[browser-pane] screencast ${format} restart failed: ${unknownErrorMessage(error)}`
        );
      });
    });
  }

  private enqueue(op: () => Promise<void>): Promise<void> {
    const next = this.ops.then(op);
    this.ops = next.catch((error: unknown) => {
      console.warn(`[browser-pane] screencast step failed: ${unknownErrorMessage(error)}`);
    });
    return next;
  }

  private sendAck(sessionId: number): void {
    void this.session.send("Page.screencastFrameAck", { sessionId }).catch((error: unknown) => {
      noteSuppressedError("browser-pane-screencast.ack", error, "best-effort");
    });
  }

  private async sendStart(): Promise<void> {
    // A start resets Chromium's frames in flight: earlier acks no longer count.
    this.unacked = [];
    await this.session.send("Page.startScreencast", {
      format: this.format,
      ...(this.format === "jpeg" ? { quality: BROWSER_PANE_MOTION_JPEG_QUALITY } : {}),
      maxWidth: this.maxSize.width,
      maxHeight: this.maxSize.height,
      everyNthFrame: 1
    });
  }

  private async sendStop(): Promise<void> {
    await this.session.send("Page.stopScreencast").catch((error: unknown) => {
      console.debug(`[browser-pane] screencast stop skipped: ${unknownErrorMessage(error)}`);
    });
  }
}
