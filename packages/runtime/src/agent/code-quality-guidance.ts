/**
 * Thresholds for when code-mode verification scans are worth running.
 */

/** True when the changed set looks like a multi-file code edit worth a quality scan. */
export function shouldRunQualityScan(changedCodeFileCount: number): boolean {
  return changedCodeFileCount >= 2;
}

/** True when deterministic project verification should run before declaring done. */
export function shouldRunProjectVerify(
  changedCodeFileCount: number,
  changedWebFileCount = 0,
  changedPackageManifest = false
): boolean {
  return changedCodeFileCount >= 2 || changedWebFileCount > 0 || changedPackageManifest;
}
