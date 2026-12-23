/**
 * Names and logos of the people and companies behind local models. Rows show
 * at once with the account's name; what the runtime knows or finds out about
 * it follows. Swift twin: `ModelMakers.swift`.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { HubMaker } from "@mokun/runtime/ipc/browser";
import type { LocalModelActions } from "./local-model-actions.js";

export interface ModelMakers {
  known: ReadonlyMap<string, HubMaker>;
  /** Asks for those that are not known yet; one that did not answer is asked for again next time. */
  learn: (ids: readonly string[]) => void;
}

export const makerName = (makers: ModelMakers, id: string): string =>
  makers.known.get(id)?.name ?? id;

export function useModelMakers(ask: LocalModelActions["makers"]): ModelMakers {
  const [known, setKnown] = useState<ReadonlyMap<string, HubMaker>>(new Map());
  const settled = useRef(new Set<string>());

  const learn = useCallback(
    (ids: readonly string[]): void => {
      const wanted = [...new Set(ids)].filter((id) => id && !settled.current.has(id));
      if (wanted.length === 0) return;
      for (const id of wanted) settled.current.add(id);
      void ask(wanted)
        .catch((): HubMaker[] => [])
        .then((makers) => {
          for (const id of wanted) {
            if (!makers.some((maker) => maker.id === id)) settled.current.delete(id);
          }
          if (makers.length === 0) return;
          setKnown(
            (old) => new Map([...old, ...makers.map((maker) => [maker.id, maker] as const)])
          );
        });
    },
    [ask]
  );
  return { known, learn };
}

/** Learns the makers of these rows once they show. */
export function useMakersOf(makers: ModelMakers, rows: ReadonlyArray<{ maker: string }>): void {
  const { learn } = makers;
  const ids = rows.map((row) => row.maker).join(" ");
  useEffect(() => learn(ids.split(" ")), [ids, learn]);
}
