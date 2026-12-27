// ── How long a runtime lives ───────────────────────────────────────────────
// `owned` ends with its starter. `clients` ignores it and ends once nothing needs it: no
// socket, no request being answered or answered within the grace, no work (`runtimeWork`),
// no question waiting.
// Agent schedules and folder triggers do not keep a runtime: they fire while one runs, as
// with a closed app, and a run that has started is work until it ends.
import type { RuntimeLifetime, RuntimeWork } from "@mokun/runtime";

/**
 * How long a shared runtime stays with nothing to do: long enough for a client to restart
 * or a second one to attach.
 * @provenance design
 */
export const RUNTIME_IDLE_GRACE_MS = 120_000;
/**
 * How long a shared runtime with no client keeps a question waiting for an answer before it
 * saves its chats and ends: an evening and a night, so a question asked late is still there
 * in the morning.
 * @provenance design
 */
export const UNATTENDED_ASK_LIMIT_MS = 12 * 60 * 60_000;
/**
 * Longest pause between two checks.
 * @provenance design
 */
const LIFETIME_TICK_MS = 5_000;

export type { RuntimeWork };

export interface LifetimeHost {
  /** Open sockets of local clients and phones. */
  clients(): number;
  work(): RuntimeWork;
  /** It has just become `clients`. */
  shared(): void;
  end(reason: "idle" | "unattended"): void;
}

export interface LifetimeOptions {
  initial?: RuntimeLifetime;
  graceMs?: number;
  /** Test seam: production keeps `UNATTENDED_ASK_LIMIT_MS`. */
  askLimitMs?: number;
}

export interface RuntimeLifetimeControl {
  lifetime(): RuntimeLifetime;
  /**
   * The starter lets go (release, or it died). True: the runtime stays, because others are
   * connected or it already belongs to them.
   */
  handOver(): boolean;
  /** A request is being answered; call the returned function once it is done. */
  request(kind?: "action"): () => void;
  /**
   * What would be lost by ending now, clients and grace aside: the one answer for the tick
   * and for `/api/activity`.
   */
  work(): RuntimeWork;
  stop(): void;
}

export function createRuntimeLifetime(
  host: LifetimeHost,
  options: LifetimeOptions = {}
): RuntimeLifetimeControl {
  const graceMs = options.graceMs ?? RUNTIME_IDLE_GRACE_MS;
  const askLimitMs = options.askLimitMs ?? UNATTENDED_ASK_LIMIT_MS;
  const tickMs = Math.max(20, Math.min(LIFETIME_TICK_MS, graceMs / 4));
  let lifetime: RuntimeLifetime = "owned";
  let timer: ReturnType<typeof setInterval> | null = null;
  let idleMs = 0;
  let askingMs = 0;
  let before: RuntimeWork = "working";
  let last = Date.now();
  let answering = 0;
  let acting = 0;
  let requested = false;

  const stop = (): void => {
    if (timer) clearInterval(timer);
    timer = null;
  };
  const ownWork = (): RuntimeWork => (acting > 0 ? "working" : host.work());
  const tick = (): void => {
    // Counted per tick and capped, so time the machine slept does not end a runtime.
    const step = Math.min(Date.now() - last, 2 * tickMs);
    last = Date.now();
    const busy = host.clients() > 0 || answering > 0 || requested;
    const work = busy ? "working" : ownWork();
    requested = false;
    // A stretch counts from the first check that saw it, so nothing ends early.
    idleMs = work === "idle" && before === "idle" ? idleMs + step : 0;
    askingMs = work === "waiting" && before === "waiting" ? askingMs + step : 0;
    before = work;
    if (idleMs < graceMs && askingMs < askLimitMs) return;
    stop();
    host.end(idleMs >= graceMs ? "idle" : "unattended");
  };
  const share = (): void => {
    lifetime = "clients";
    last = Date.now();
    timer = setInterval(tick, tickMs);
    timer.unref?.();
  };
  if (options.initial === "clients") share();

  return {
    lifetime: () => lifetime,
    handOver() {
      if (lifetime === "clients") return true;
      if (host.clients() === 0) return false;
      share();
      host.shared();
      return true;
    },
    work: ownWork,
    request(kind) {
      answering += 1;
      if (kind === "action") acting += 1;
      requested = true;
      let done = false;
      return () => {
        if (done) return;
        done = true;
        answering -= 1;
        if (kind === "action") acting -= 1;
        requested = true;
      };
    },
    stop
  };
}
