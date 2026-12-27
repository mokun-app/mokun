// ── A runtime's door for the phone ─────────────────────────────────────────
// The Mac's chat runtime is the only writer of the chats, a code runtime of its repo's
// conversations. To let the phone follow them live, each opens a second, loopback-only
// IPC listener at the companion tier (`companionMethodsFor(<its mode>)`), with a focus of
// its own, so what the phone shows never moves the Mac window. The listener's port and a
// per-start token go into this runtime's lease; the phone runtime proxies the phone's
// calls to it (`companion-proxy.ts`) and the phone never learns either.
import { IpcServer, unknownErrorMessage } from "@mokun/runtime";

import type { BuildIpcServerDepsExtras } from "./build-ipc-server-deps.js";
import { createView } from "./client-views.js";
import { phoneFocusCell } from "./focus-cell.js";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";

export interface PhoneListener {
  readonly server: IpcServer;
  readonly port: number;
  readonly token: string;
  stop(): void;
}

/** The chat runtime and every code runtime serve a phone; a test host does not. */
export function servesPhone(): boolean {
  return process.env.MOKUN_INERT !== "1";
}

export { viewContext as phoneView } from "./client-views.js";

export async function startPhoneListener(
  ctx: GuiRuntimeContext,
  extras: Pick<BuildIpcServerDepsExtras, "startProviderProbes">
): Promise<PhoneListener> {
  const focus = phoneFocusCell(ctx);
  const deps = createView(ctx, focus, extras, ctx.guiMode);
  const server = new IpcServer(deps, 0, { clientAuthTier: "companion" });
  focus.onChange(() => server.refocusSession());
  const port = await server.start();
  return {
    server,
    port,
    token: server.getAuthToken(),
    stop: () => {
      server.stop();
      focus.dispose();
    }
  };
}

/** Methods of the window's server that must also reach the listener's clients. */
const FANNED_OUT: ReadonlySet<string> = new Set([
  "broadcastState",
  "broadcastSessionListUpdated",
  "scheduleStateBroadcast",
  "broadcastError"
]);

/**
 * `ctx.ipcServer` as the rest of the runtime uses it, with every broadcast also sent to
 * the phone listener — the one place that knows there are two servers.
 */
export function withPhoneListener(window: IpcServer, listener: IpcServer): IpcServer {
  return new Proxy(window, {
    get(target, property) {
      const value: unknown = Reflect.get(target, property, target);
      if (typeof value !== "function") return value;
      if (typeof property === "string" && FANNED_OUT.has(property)) {
        return (...args: unknown[]): void => {
          (value as (...a: unknown[]) => void).apply(target, args);
          (Reflect.get(listener, property, listener) as (...a: unknown[]) => void).apply(
            listener,
            args
          );
        };
      }
      return (value as (...a: unknown[]) => unknown).bind(target);
    }
  });
}

/**
 * Opens this runtime's phone listener and routes the window server's broadcasts to it too;
 * null for a runtime that serves no phone, and when it cannot start (the window works
 * without it).
 */
export async function openPhoneListener(
  ctx: GuiRuntimeContext,
  window: IpcServer,
  startProviderProbes: () => void
): Promise<PhoneListener | null> {
  if (!servesPhone()) return null;
  try {
    const listener = await startPhoneListener(ctx, { startProviderProbes });
    ctx.ipcServer = withPhoneListener(window, listener.server);
    return listener;
  } catch (error) {
    console.error(`[gui-server] phone listener not started: ${unknownErrorMessage(error)}`);
    return null;
  }
}
