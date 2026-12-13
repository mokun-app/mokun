import { useRef } from "react";

interface ArrivalState {
  known: ReadonlySet<string>;
  arrived: Set<string>;
  seen: boolean;
}

/**
 * Which rows of an ordered list arrived while it was on screen, for the shared appear motion
 * (`cx-row-in`). A row arrives when its key is new and sits after a row that was already there:
 * the first population, an older page prepended above, and a list swapped for another one are
 * not arrivals. `fromEmpty` also counts the first row of a list that was mounted empty (a queue,
 * where an empty list is a state of its own and not a list still loading). The set only grows, so
 * a row keeps its class and never replays its entrance.
 */
export function useArrivals(
  keys: readonly string[],
  { fromEmpty = false }: { fromEmpty?: boolean } = {}
): ReadonlySet<string> {
  const state = useRef<ArrivalState>({ known: new Set(), arrived: new Set(), seen: false });
  const current = state.current;
  const settled = current.known.size > 0 || (fromEmpty && current.seen);
  let lastKnown = -1;
  keys.forEach((key, index) => {
    if (current.known.has(key)) lastKnown = index;
  });
  if (current.known.size > 0 && lastKnown < 0) current.arrived.clear();
  else if (settled) {
    keys.forEach((key, index) => {
      if (index > lastKnown && !current.known.has(key)) current.arrived.add(key);
    });
  }
  current.known = new Set(keys);
  current.seen = true;
  return current.arrived;
}
