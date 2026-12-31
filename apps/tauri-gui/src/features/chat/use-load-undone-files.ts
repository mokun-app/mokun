/** Asks the runtime which files of a run are no longer changed: when shown, and after each discard. */

import { useEffect } from "react";
import {
  undoneFilesLoaded,
  useDiscardCount,
  type UndoneRunFiles
} from "../../application/changes-review.js";

export function useLoadUndoneFiles(
  runId: string | null,
  load: ((runId: string) => Promise<UndoneRunFiles | null>) | undefined
): void {
  const discards = useDiscardCount();
  useEffect(() => {
    if (!runId || !load) return;
    let current = true;
    void load(runId).then((files) => {
      if (current && files) undoneFilesLoaded(runId, files);
    });
    return () => {
      current = false;
    };
    // `load` is a new function on every render of the shell and always asks the same runtime.
  }, [runId, discards]);
}
