/**
 * Opening the Providers page re-lists a local server that read as down; a status change never does.
 */

import { useEffect, useRef } from "react";
import type { ProviderCatalogStatusRow } from "../../domain/provider-catalog-status.js";
import type { ProviderActions } from "./provider-actions.js";

export function RevalidateLocalOnOpen({
  actions,
  rows
}: {
  actions: ProviderActions;
  rows: ReadonlyArray<ProviderCatalogStatusRow>;
}): null {
  const rowsAtOpen = useRef(rows);
  useEffect(() => {
    actions.revalidateLocal?.(rowsAtOpen.current);
  }, [actions]);
  return null;
}
