/**
 * Selector subscriptions to the chat store. The app root and shell hooks read
 * slices through these so a stream patch re-renders only the components whose
 * slice changed; the transcript keeps the full view (`useChatStoreView`).
 */

import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import type { ChatStore } from "./chat-store.js";
import {
  selectShellView,
  sameShellView,
  type ChatStoreView,
  type ShellChatView
} from "./chat-store-view.js";

/**
 * Subscribes to a slice of the view: the component re-renders only when
 * `selector`'s result changes under `isEqual` (default `Object.is`), not on
 * every stream patch. Same contract as React's `useSyncExternalStoreWithSelector`,
 * which this project does not depend on.
 */
export function useChatSelector<T>(
  store: ChatStore,
  selector: (view: ChatStoreView) => T,
  isEqual: (a: T, b: T) => boolean = Object.is
): T {
  const subscribe = useCallback((onChange: () => void) => store.subscribe(onChange), [store]);
  const last = useRef<{ has: boolean; value: T }>({ has: false, value: undefined as T });
  const getSelection = useMemo(() => {
    let memoView: ChatStoreView | null = null;
    let memoValue = undefined as T;
    return (): T => {
      const view = store.getSnapshot();
      if (memoView === view) return memoValue;
      const next = selector(view);
      const previous = memoView === null ? last.current : { has: true, value: memoValue };
      memoView = view;
      memoValue = previous.has && isEqual(previous.value, next) ? previous.value : next;
      return memoValue;
    };
  }, [store, selector, isEqual]);
  const value = useSyncExternalStore(subscribe, getSelection);
  useEffect(() => {
    last.current = { has: true, value };
  }, [value]);
  return value;
}

/** The app root's subscription: everything but the per-token stream fields. */
export function useShellView(store: ChatStore): ShellChatView {
  return useChatSelector(store, selectShellView, sameShellView);
}
