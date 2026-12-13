/**
 * A request to open Settings › Providers on something specific: every entry
 * point (the chat model menu, the model pill's warning, settings search) names
 * the target here, then opens the page; the pane applies it once and clears it.
 */

import { useSyncExternalStore } from "react";

export type ProviderPaneTarget =
  | { kind: "allModels" }
  | { kind: "provider"; providerId: string }
  | { kind: "add" };

let pending: ProviderPaneTarget | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

/** Names what the Providers page should show; the page applies it when it is (or becomes) open. */
export function requestProviderPane(target: ProviderPaneTarget): void {
  pending = target;
  emit();
}

/** Names the target, then opens Settings on the Providers page. */
export function openProviderPane(
  presentSettings: (category: string) => void,
  target: ProviderPaneTarget
): void {
  requestProviderPane(target);
  presentSettings("providers");
}

/** The request nobody applied yet. */
export function useProviderPaneRequest(): ProviderPaneTarget | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => pending
  );
}

/** Marks the request applied. */
export function clearProviderPaneRequest(): void {
  if (pending === null) return;
  pending = null;
  emit();
}
