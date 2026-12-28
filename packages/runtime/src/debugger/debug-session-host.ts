/**
 * The debugger of one chat: at most one program at a time, ended when another is
 * started, when the chat closes, when it was left alone for long, and when the
 * runtime exits.
 */

import { DebugSession, type DebugReport, type DebugSessionStart } from "./debug-session.js";

/**
 * A program nobody stepped through for this long is ended.
 * @provenance design
 */
const DEBUG_IDLE_MS = 15 * 60_000;

const live = new Set<DebugSession>();

/** Every debugged program of the process; the host's exit calls it. */
export function killAllDebugSessions(): void {
  for (const session of live) session.kill();
  live.clear();
}

export class DebugSessionHost {
  private session: DebugSession | undefined;
  private idleTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly idleMs = DEBUG_IDLE_MS) {}

  /** Starts a program; one that was still being debugged ends first. */
  async start(
    options: DebugSessionStart
  ): Promise<{ session: DebugSession; breakpoints: string[] }> {
    await this.stop();
    const started = await DebugSession.start(options);
    this.session = started.session;
    live.add(started.session);
    this.armIdle();
    return started;
  }

  /** The program being debugged, for a call that acts on it. */
  current(): DebugSession {
    if (!this.session) throw new Error("no program is being debugged; start one with launch");
    this.armIdle();
    return this.session;
  }

  /** Hands a report on; the debugger of a program that ended goes with it. */
  async settle(report: DebugReport): Promise<DebugReport> {
    if (report.state === "ended") await this.stop();
    return report;
  }

  /** Whether a program was ended by this call. */
  async stop(): Promise<boolean> {
    const session = this.release();
    await session?.stop();
    return session !== undefined;
  }

  dispose(): void {
    this.release()?.kill();
  }

  private release(): DebugSession | undefined {
    clearTimeout(this.idleTimer);
    const session = this.session;
    this.session = undefined;
    if (session) live.delete(session);
    return session;
  }

  private armIdle(): void {
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => void this.stop(), this.idleMs);
    this.idleTimer.unref?.();
  }
}
