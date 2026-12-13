/**
 * Per-client backpressure for the state-patch stream.
 *
 * Every `statePatch` is a diff against the baseline of the client's UI
 * language, so a frame is only meaningful to a client that received all the
 * frames before it. A congested socket (slow phone link, suspended client)
 * would otherwise buffer patches without bound. Instead it skips state frames
 * while its send buffer is above the high-water mark and, once drained, gets
 * one full `state` of the current baseline — after which ordinary patches
 * line up again.
 */
import type { WebSocket } from "ws";

const WS_OPEN = 1;

/** Skip state frames for a client whose send buffer exceeds this. */
export const STATE_FRAME_HIGH_WATER_BYTES = 4 * 1024 * 1024; // @provenance cap
/** Resync a skipped client once its send buffer drains below this. */
export const STATE_FRAME_RESYNC_LOW_WATER_BYTES = 256 * 1024;
export const STATE_FRAME_RESYNC_POLL_MS = 200;
/**
 * A client that stays over the high-water mark this long is not slow, it is
 * gone (half-open link); its socket is terminated instead of re-polled forever.
 * @provenance design
 */
export const STATE_FRAME_STUCK_EVICT_MS = 60_000;

export class StateFrameBackpressure {
  /** Congested clients and when each fell behind. */
  private readonly stale = new Map<WebSocket, number>();
  private resyncTimer: ReturnType<typeof setTimeout> | null = null;

  /**
   * @param baselineFrame serialized full `state` of the diff baseline this
   *   client's frames follow (one per UI language), or null when there is none yet.
   */
  constructor(private readonly baselineFrame: (ws: WebSocket) => string | null) {}

  /** Send a state frame (`state` or `statePatch`) unless the client is congested or awaiting resync. */
  sendStateFrame(ws: WebSocket, frame: string): void {
    if (ws.readyState !== WS_OPEN) return;
    if (this.stale.has(ws)) return;
    if (ws.bufferedAmount > STATE_FRAME_HIGH_WATER_BYTES) {
      this.stale.set(ws, Date.now());
      this.scheduleResync();
      return;
    }
    ws.send(frame);
  }

  forget(ws: WebSocket): void {
    this.stale.delete(ws);
  }

  stop(): void {
    if (this.resyncTimer) {
      clearTimeout(this.resyncTimer);
      this.resyncTimer = null;
    }
    this.stale.clear();
  }

  private scheduleResync(): void {
    if (this.resyncTimer) return;
    this.resyncTimer = setTimeout(() => {
      this.resyncTimer = null;
      this.resyncDrained();
    }, STATE_FRAME_RESYNC_POLL_MS);
  }

  private resyncDrained(): void {
    for (const [ws, since] of this.stale) {
      if (ws.readyState !== WS_OPEN) {
        this.stale.delete(ws);
        continue;
      }
      if (Date.now() - since > STATE_FRAME_STUCK_EVICT_MS) {
        this.stale.delete(ws);
        ws.terminate();
        continue;
      }
      if (ws.bufferedAmount > STATE_FRAME_RESYNC_LOW_WATER_BYTES) continue;
      const frame = this.baselineFrame(ws);
      if (frame === null) continue;
      ws.send(frame);
      this.stale.delete(ws);
    }
    if (this.stale.size > 0) this.scheduleResync();
  }
}
