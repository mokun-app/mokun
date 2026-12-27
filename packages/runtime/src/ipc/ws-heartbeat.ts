/**
 * Server-side liveness for accepted WebSocket clients. A half-open socket (a
 * phone that left Wi-Fi, a sleeping laptop) raises no `close`, so it would
 * stay in the broadcaster's client set and keep receiving frames; a ping that
 * is not answered before the next sweep terminates it.
 */
import type { WebSocket } from "ws";

/**
 * Time between pings; a dead peer is dropped within two intervals.
 * @provenance design
 */
export const WS_HEARTBEAT_INTERVAL_MS = 30_000;

export class WsHeartbeat {
  private readonly tracked = new Set<WebSocket>();
  private readonly awaitingPong = new Set<WebSocket>();
  private timer: ReturnType<typeof setInterval> | null = null;

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.sweep(), WS_HEARTBEAT_INTERVAL_MS);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.awaitingPong.clear();
  }

  /** Track an accepted socket until it closes. */
  attach(ws: WebSocket): void {
    this.tracked.add(ws);
    ws.on("pong", () => this.awaitingPong.delete(ws));
    ws.on("close", () => {
      this.awaitingPong.delete(ws);
      this.tracked.delete(ws);
    });
  }

  /** Sockets still open: one a client has begun to close no longer counts. */
  openCount(): number {
    return [...this.tracked].filter((ws) => ws.readyState === ws.OPEN).length;
  }

  sweep(): void {
    for (const ws of [...this.tracked]) {
      if (this.awaitingPong.has(ws)) {
        this.awaitingPong.delete(ws);
        this.tracked.delete(ws);
        ws.terminate();
        continue;
      }
      this.awaitingPong.add(ws);
      ws.ping();
    }
  }
}
