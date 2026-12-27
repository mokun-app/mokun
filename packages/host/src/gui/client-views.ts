// ── A client's own view of the runtime ─────────────────────────────────────
// The IPC deps of a view that shows a conversation of its own: the phone listener's
// (`phone-listener.ts`) and every local client that names a view (`x-mokun-view`,
// runtime `ipc/ipc-views.ts`). The window's are built in `gui-server.ts`.
import type { IpcServerDeps, IpcViewHandle } from "@mokun/runtime";

import { buildIpcServerDeps, type BuildIpcServerDepsExtras } from "./build-ipc-server-deps.js";
import { localViewFocusCell, type FocusCell } from "./focus-cell.js";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { createSettingsUpdater } from "./settings-apply.js";

type ViewExtras = Pick<BuildIpcServerDepsExtras, "startProviderProbes">;

/**
 * The context as a view's settings updates see it: `store` is the chat the view shows,
 * so a model or thinking pick made there retargets that chat and never the Mac window's.
 * Every other field, and every write, is the runtime's own.
 */
export function viewContext(ctx: GuiRuntimeContext, focus: FocusCell): GuiRuntimeContext {
  return new Proxy(ctx, {
    get: (target, property) =>
      property === "store" ? focus.store() : (Reflect.get(target, property, target) as unknown)
  });
}

export function createView(
  ctx: GuiRuntimeContext,
  focus: FocusCell,
  extras: ViewExtras,
  companionSurface?: IpcServerDeps["companionSurface"]
): IpcServerDeps {
  return buildIpcServerDeps(
    ctx,
    { ...extras, settingsUpdater: createSettingsUpdater(viewContext(ctx, focus)) },
    { focus, ...(companionSurface ? { companionSurface } : {}) }
  );
}

/** The window server's `openView`: one view per name a local client gives itself. */
export function localViews(ctx: GuiRuntimeContext, extras: ViewExtras): () => IpcViewHandle {
  return () => {
    const focus = localViewFocusCell(ctx);
    return {
      deps: createView(ctx, focus, extras),
      onFocusChange: (listener) => focus.onChange(listener),
      setConnected: (connected) => focus.setReading(connected),
      dispose: () => focus.dispose()
    };
  };
}
