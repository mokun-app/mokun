/**
 * Coordinates of a place card, from the runtime's `resolvePlaces`. One call
 * per message id: answers stay in memory across remounts (a windowed
 * transcript remounts cards on scroll). `disabled` and transient
 * `unavailable` answers are not kept, so turning the lookup on or a retry
 * after a dropped connection asks again.
 */

import { useEffect, useRef, useState } from "react";
import {
  readPlaceCoordinates,
  type PlaceCoordinate,
  type PlacesResolveReply
} from "../../domain/places.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";

export type PlacesResolver = (messageId: string) => Promise<PlacesResolveReply>;

export type PlaceLookup =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; coordinates: Array<PlaceCoordinate | null> }
  | { status: "none"; reason: string };

/** Answers kept for the session. @provenance cap — a few hundred cards' pins, a few kB. */
const MAX_REMEMBERED = 200;

const remembered = new Map<string, PlaceLookup>();
const inFlight = new Map<string, Promise<PlaceLookup>>();

function keepable(lookup: PlaceLookup): boolean {
  return lookup.status === "ready" || (lookup.status === "none" && lookup.reason === "not_found");
}

async function resolveOnce(
  messageId: string,
  count: number,
  resolve: PlacesResolver
): Promise<PlaceLookup> {
  let reply: PlacesResolveReply;
  try {
    reply = await resolve(messageId);
  } catch (error) {
    return { status: "none", reason: unknownErrorMessage(error) };
  }
  const coordinates = reply.success ? readPlaceCoordinates(reply.coordinates, count) : undefined;
  if (coordinates) return { status: "ready", coordinates };
  return { status: "none", reason: reply.success ? "not_found" : (reply.reason ?? "unavailable") };
}

function lookupFor(
  messageId: string,
  count: number,
  resolve: PlacesResolver
): Promise<PlaceLookup> {
  let pending = inFlight.get(messageId);
  if (!pending) {
    pending = resolveOnce(messageId, count, resolve).then((lookup) => {
      inFlight.delete(messageId);
      if (keepable(lookup)) {
        remembered.set(messageId, lookup);
        const oldest = remembered.keys().next().value;
        if (remembered.size > MAX_REMEMBERED && oldest !== undefined) remembered.delete(oldest);
      }
      return lookup;
    });
    inFlight.set(messageId, pending);
  }
  return pending;
}

export function usePlaceCoordinates(input: {
  messageId: string | undefined;
  count: number;
  resolve: PlacesResolver | undefined;
  /** The `mapLookupOnline` setting; off asks nothing and fetches nothing. */
  enabled: boolean;
}): PlaceLookup {
  const { messageId, count, resolve, enabled } = input;
  const active = enabled && messageId !== undefined && resolve !== undefined && count > 0;
  // The port object is rebuilt on every transcript render; a changed identity must not re-ask.
  const resolveRef = useRef(resolve);
  resolveRef.current = resolve;
  const [lookup, setLookup] = useState<PlaceLookup>(() =>
    active ? (remembered.get(messageId) ?? { status: "loading" }) : { status: "idle" }
  );

  useEffect(() => {
    if (!active) {
      setLookup({ status: "idle" });
      return;
    }
    const known = remembered.get(messageId);
    if (known) {
      setLookup(known);
      return;
    }
    let cancelled = false;
    setLookup({ status: "loading" });
    const run = resolveRef.current;
    if (!run) return;
    void lookupFor(messageId, count, run).then((next) => {
      if (!cancelled) setLookup(next);
    });
    return () => {
      cancelled = true;
    };
  }, [active, messageId, count]);

  return active ? lookup : { status: "idle" };
}

/** Test helper — forget remembered answers between cases. */
export function resetPlaceCoordinatesForTests(): void {
  remembered.clear();
  inFlight.clear();
}
