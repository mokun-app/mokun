/**
 * The Canvas's Select: the next click in the page becomes a reference chip in
 * the chat's composer. A plain click asks at once; a Shift-, Cmd- or
 * Ctrl-click collects several elements first (the page agent keeps its mode
 * on and owns the selection), and the chip over the page asks for all of them
 * as one reference. The Design preview's select mode (`use-design-select.ts`)
 * collects the same way.
 */

import { useCallback, useEffect, useState } from "react";
import type { DesignViewReader } from "../../app/use-design-view.js";
import type { DesignPickedMessage } from "../../app/use-design-frame.js";
import type { DesignViewState } from "../../domain/design-view-state.js";
import type { DesignCollection } from "../design/DesignCollectionChip.js";

/** Resolves to the refusal reason, or null once the reference is in the composer. */
export type CanvasAsk = (
  ref: string,
  message: DesignPickedMessage,
  view: DesignViewState | undefined
) => Promise<string | null>;

/** Quick edit of the collected selection; resolves to a failure reason, null once done. */
export type CanvasQuickEdit = (
  ref: string,
  message: DesignPickedMessage,
  view: DesignViewState | undefined,
  sentence: string
) => Promise<string | null>;

interface Collected {
  ref: string;
  message: DesignPickedMessage;
  readView: DesignViewReader;
}

export interface CanvasReferencePick {
  picking: boolean;
  /** Why the last ask was refused. */
  error: string | null;
  /** Changes when the page agent's mode and selection are to be set again. */
  epoch: number;
  /** Several elements collected so far; null: none. */
  collection: DesignCollection | null;
  /** The Select button. */
  toggle: () => void;
  /** Leave Select, dropping what was collected. */
  stop: () => void;
  onPicked: (message: DesignPickedMessage, ref: string, readView: DesignViewReader) => void;
  onSelectionEmptied: () => void;
}

export function useCanvasReferencePick(input: {
  ask: CanvasAsk | undefined;
  /** Absent: the chip over the page only asks in chat. */
  quickEdit?: CanvasQuickEdit | undefined;
  /** The pinned file: another one ends Select. */
  pinned: string | null;
}): CanvasReferencePick {
  const { ask, quickEdit, pinned } = input;
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [collected, setCollected] = useState<Collected | null>(null);
  const [epoch, setEpoch] = useState(0);

  const stop = useCallback((): void => {
    setPicking(false);
    setCollected(null);
    setEpoch((value) => value + 1);
  }, []);
  useEffect(() => {
    stop();
    setError(null);
  }, [pinned, stop]);

  const askFor = (found: Collected): Promise<string | null> =>
    ask ? ask(found.ref, found.message, found.readView()) : Promise.resolve(null);

  return {
    picking,
    error,
    epoch,
    collection: collected
      ? {
          count: collected.message.elements?.length ?? 1,
          ask: async () => {
            const reason = await askFor(collected);
            if (reason === null) stop();
            return reason;
          },
          ...(quickEdit
            ? {
                quickEdit: async (sentence: string) => {
                  const reason = await quickEdit(
                    collected.ref,
                    collected.message,
                    collected.readView(),
                    sentence
                  );
                  if (reason === null) stop();
                  return reason;
                }
              }
            : {}),
          cancel: stop
        }
      : null,
    toggle: () => {
      setError(null);
      if (picking) stop();
      else setPicking(true);
    },
    stop,
    onPicked: (message, ref, readView) => {
      const found = { ref, message, readView };
      // Collecting: the page agent keeps its mode on; a plain click replaces the selection and asks.
      if (message.collecting === true) {
        setCollected(found);
        return;
      }
      stop();
      void askFor(found).then(setError);
    },
    onSelectionEmptied: () => setCollected(null)
  };
}
