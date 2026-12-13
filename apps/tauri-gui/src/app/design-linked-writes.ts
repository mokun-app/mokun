/**
 * A linked file has no listed `modifiedAt`, so the frame cannot see its own
 * writes land: History's restore reloads it here (Edit's flushes report through `onWritten`).
 */

import type { DesignVersions } from "./use-design-versions.js";

export function reloadAfterRestore(
  versions: DesignVersions,
  reload: () => void,
  linked: boolean
): DesignVersions {
  if (!linked) return versions;
  return {
    ...versions,
    restore: async (version) => {
      await versions.restore(version);
      reload();
    }
  };
}
