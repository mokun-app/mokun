/** The Design sidebar's open folders as React state, persisted per viewer (`application/design-folder-view.ts`). */

import { useCallback, useEffect, useState } from "react";
import {
  persistExpandedDesignFolders,
  readExpandedDesignFolders,
  withFolderExpanded
} from "../application/design-folder-view.js";

export interface DesignFolderViewState {
  expanded: ReadonlySet<string>;
  /** Forces open or closed; absent toggles. */
  setExpanded: (folderId: string, open?: boolean) => void;
}

export function useDesignFolderViewState(): DesignFolderViewState {
  const [expanded, setExpandedState] = useState(readExpandedDesignFolders);
  useEffect(() => persistExpandedDesignFolders(expanded), [expanded]);
  const setExpanded = useCallback(
    (folderId: string, open?: boolean): void =>
      setExpandedState((prev) => withFolderExpanded(prev, folderId, open)),
    []
  );
  return { expanded, setExpanded };
}
