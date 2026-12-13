/**
 * Which list entry the pane shows, and on a narrow pane which of its two
 * levels (list, detail). The start is the provider chats run on; a provider
 * that goes away hands the selection to its neighbour; a request from another
 * part of the app (chat menu, model pill, settings search) is applied once.
 */

import { useCallback, useEffect, useState } from "react";
import type { ConnectedProviderRow } from "../../domain/connected-providers.js";
import type { PaneSelection } from "./ProviderList.js";
import { clearProviderPaneRequest, useProviderPaneRequest } from "./provider-pane-intent.js";
import { selectionAfterRemoval } from "./provider-pane-rows.js";

export type PaneLevel = "list" | "detail";

export interface ProviderSelection {
  selection: PaneSelection;
  select: (next: PaneSelection) => void;
  level: PaneLevel;
  setLevel: (level: PaneLevel) => void;
  /** Counter the list watches: each bump moves keyboard focus onto the selected row. */
  focusList: number;
  requestListFocus: () => void;
  /** The selection once `providerId` is removed. */
  afterRemoval: (providerId: string) => PaneSelection;
}

function defaultSelection(rows: ReadonlyArray<ConnectedProviderRow>): PaneSelection {
  const first = rows.find((row) => row.isLive) ?? rows[0];
  return first ? { kind: "provider", providerId: first.provider } : { kind: "allModels" };
}

export function useProviderSelection(
  rows: ReadonlyArray<ConnectedProviderRow>,
  loaded: boolean,
  onAdd: () => void
): ProviderSelection {
  const [chosen, setChosen] = useState<PaneSelection | null>(null);
  const [level, setLevel] = useState<PaneLevel>("list");
  const [focusList, setFocusList] = useState(0);
  const request = useProviderPaneRequest();

  const listed = (selection: PaneSelection | null): selection is PaneSelection =>
    selection !== null &&
    (selection.kind === "allModels" || rows.some((row) => row.provider === selection.providerId));
  const selection = listed(chosen) ? chosen : defaultSelection(rows);

  const select = useCallback((next: PaneSelection) => {
    setChosen(next);
    setLevel("detail");
  }, []);

  useEffect(() => {
    if (!request || !loaded) return;
    if (request.kind === "add") {
      onAdd();
    } else if (request.kind === "allModels") {
      select({ kind: "allModels" });
    } else if (rows.some((row) => row.provider === request.providerId)) {
      select({ kind: "provider", providerId: request.providerId });
    }
    clearProviderPaneRequest();
  }, [request, loaded, rows, select, onAdd]);

  return {
    selection,
    select,
    level,
    setLevel,
    focusList,
    requestListFocus: () => setFocusList((count) => count + 1),
    afterRemoval: (providerId) => {
      const next = selectionAfterRemoval(rows, providerId);
      return next ? { kind: "provider", providerId: next } : { kind: "allModels" };
    }
  };
}
