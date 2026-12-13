/**
 * What the select mode holds of a pick (`use-design-select.ts`): whether it is picking, the tool that
 * started it, the picked element or collection, why the last pick was refused and the line a quick
 * edit left. The mode's own decisions and what the jobs of Mokun add are the owner's.
 */

import { useCallback, useRef, useState } from "react";
import type {
  DesignPicked,
  DesignPickRefusal,
  DesignSelection,
  DesignSelectIntent
} from "./use-design-select.js";

export function usePickState() {
  const [picking, setPicking] = useState(false);
  const [intent, setIntent] = useState<DesignSelectIntent | null>(null);
  const [selection, setSelection] = useState<DesignSelection | null>(null);
  const [collected, setCollected] = useState<(DesignPicked & { id: number }) | null>(null);
  const [syncEpoch, setSyncEpoch] = useState(0);
  const [refusal, setRefusal] = useState<DesignPickRefusal | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const picks = useRef(0);
  /** The agent's mode and selection are to be set again as the host holds them. */
  const resync = useCallback((): void => setSyncEpoch((epoch) => epoch + 1), []);

  /** The selection, the collection and the refusal end; the mode is the caller's. */
  const clearPick = useCallback((): void => {
    setSelection(null);
    setCollected(null);
    setRefusal(null);
  }, []);
  /** Picking ends with the pick and the notice; `keepCard`: a comment card stays until it is closed. */
  const leave = useCallback(
    (keepCard: boolean): void => {
      setPicking(false);
      setIntent(null);
      setCollected(null);
      setRefusal(null);
      setSelection((prev) => (keepCard && prev?.intent === "comment" ? prev : null));
      setNotice(null);
      resync();
    },
    [resync]
  );
  /** The pick `id` ends (a job took its element over); a newer pick is the user's and stays. */
  const clearChosen = useCallback(
    (id: number): void => {
      setSelection((prev) => (prev?.id === id ? null : prev));
      setCollected((prev) => (prev?.id === id ? null : prev));
      resync();
    },
    [resync]
  );
  return {
    picking,
    setPicking,
    intent,
    setIntent,
    selection,
    setSelection,
    collected,
    setCollected,
    syncEpoch,
    resync,
    refusal,
    setRefusal,
    notice,
    setNotice,
    picks,
    clearPick,
    leave,
    clearChosen
  };
}
