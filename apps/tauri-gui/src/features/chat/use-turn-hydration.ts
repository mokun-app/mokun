/**
 * Full bodies of a turn whose light projection cut them (`bodiesDeferred`).
 * Hydration is asked for once (a group opened) and then kept current: a turn
 * keeps growing while it runs, so a snapshot only counts for the rail it was
 * fetched against — a changed rail fetches again instead of freezing on the
 * partial text the first fetch saw. While that refetch runs, steps the old
 * snapshot still describes keep their full bodies, so nothing on screen falls
 * back to the cut text or blinks a loading line.
 */

import { useEffect, useRef, useState } from "react";
import type { TurnPresentationView } from "../../domain/presentation.js";
import { railSignature } from "./turn-timeline-segments.js";

export interface TurnHydration {
  /** The full turn, merged onto the rail on screen while a newer fetch runs. */
  hydrated: TurnPresentationView | null;
  loading: boolean;
  failed: boolean;
  request: () => void;
}

export function useTurnHydration(
  presentation: TurnPresentationView | null,
  fetchTurnDetails: ((turnId: string) => Promise<TurnPresentationView | null>) | undefined
): TurnHydration {
  const [wanted, setWanted] = useState(false);
  const [loaded, setLoaded] = useState<{ turn: TurnPresentationView; key: string } | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const inFlight = useRef<string | null>(null);
  const turnId = presentation?.turnId ?? "";
  const deferred = presentation?.bodiesDeferred === true;
  const key = presentation ? `${turnId}|${railSignature(presentation.steps)}` : "";
  const hydrated =
    loaded?.key === key
      ? loaded.turn
      : loaded && presentation && loaded.turn.turnId === turnId
        ? overlayHydratedSteps(presentation, loaded.turn)
        : null;
  const current = loaded?.key === key;

  useEffect(() => {
    if (!wanted || !deferred || !fetchTurnDetails || current || failedKey === key) return;
    if (inFlight.current === key) return;
    inFlight.current = key;
    setLoading(true);
    void fetchTurnDetails(turnId)
      .then((details) => {
        if (inFlight.current !== key) return;
        if (details?.turnId === turnId) setLoaded({ turn: details, key });
        else setFailedKey(key);
      })
      .catch(() => {
        if (inFlight.current === key) setFailedKey(key);
      })
      .finally(() => {
        if (inFlight.current === key) {
          inFlight.current = null;
          setLoading(false);
        }
      });
  }, [wanted, deferred, fetchTurnDetails, current, failedKey, key, turnId]);

  return {
    hydrated,
    loading: loading && hydrated === null,
    failed: failedKey === key,
    request: () => {
      setFailedKey(null);
      setWanted(true);
    }
  };
}

/** The rail on screen with each step the snapshot fetched in the same phase taken from it. */
export function overlayHydratedSteps(
  presentation: TurnPresentationView,
  snapshot: TurnPresentationView
): TurnPresentationView {
  const fetched = new Map(snapshot.steps.map((step) => [step.id, step]));
  return {
    ...presentation,
    steps: presentation.steps.map((step) => {
      const full = fetched.get(step.id);
      return full && full.phase === step.phase ? full : step;
    })
  };
}
