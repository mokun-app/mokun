import { existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

/**
 * Where an OS mounts removable and network volumes. OS conventions, not settings. Windows has
 * none: a volume there is a drive or a share, the root of the path itself.
 */
const MOUNT_PARENTS: Partial<Record<NodeJS.Platform, readonly string[]>> = {
  darwin: ["/Volumes", "/net"],
  linux: ["/mnt", "/media", "/run/media", "/net"]
};

/**
 * Mount parents under which udisks puts one folder per user between the parent and the
 * volume. The same level may hold a volume itself (a disk mounted there by hand or by fstab).
 */
const PER_USER_PARENTS: ReadonlySet<string> = new Set(["/media", "/run/media"]);

export interface VolumeProbe {
  exists(folder: string): boolean;
  /** What a folder holds; null when it cannot be read. */
  entries(folder: string): string[] | null;
  /** Whether another volume starts at this folder. */
  isMountPoint(folder: string): boolean;
}

/** The real file system; `root` stands in for `/`, so a test can lay out a tree of its own. */
export function fileSystemProbe(root = ""): VolumeProbe {
  const at = (folder: string): string => (root ? path.join(root, folder) : folder);
  return {
    exists: (folder) => existsSync(at(folder)),
    entries: (folder) => {
      try {
        return readdirSync(at(folder));
      } catch {
        return null;
      }
    },
    isMountPoint: (folder) => {
      try {
        return statSync(at(folder)).dev !== statSync(at(path.dirname(folder))).dev;
      } catch {
        return false;
      }
    }
  };
}

/**
 * Whether `folder` is absent because its volume is not mounted, as opposed to deleted or
 * moved on a volume that is there. Told from the path and the file system alone (Windows:
 * the drive or share itself is missing).
 */
export function isOnUnmountedVolume(
  folder: string,
  platform: NodeJS.Platform = process.platform,
  probe: VolumeProbe = fileSystemProbe()
): boolean {
  const paths = platform === "win32" ? path.win32 : path.posix;
  if (!paths.isAbsolute(folder) || probe.exists(folder)) return false;
  if (platform === "win32") return !probe.exists(paths.parse(folder).root);

  let nearest = paths.dirname(folder);
  while (!probe.exists(nearest) && nearest !== paths.dirname(nearest)) {
    nearest = paths.dirname(nearest);
  }
  return isWhereAVolumeIsMissing(nearest, MOUNT_PARENTS[platform] ?? [], probe);
}

/**
 * Whether the nearest folder that is there is one a volume would appear in or on: a mount
 * parent or an empty mount point. A folder with content under a mount parent is a volume (or
 * a plain folder), and what is missing inside it was deleted.
 */
function isWhereAVolumeIsMissing(
  nearest: string,
  parents: readonly string[],
  probe: VolumeProbe
): boolean {
  if (parents.includes(nearest)) return true;
  const above = path.posix.dirname(nearest);
  const isEmpty = probe.entries(nearest)?.length === 0;
  if (parents.includes(above)) {
    if (isEmpty) return true;
    // A user's folder that still holds another volume: the missing one is just not there.
    return (
      PER_USER_PARENTS.has(above) &&
      !probe.isMountPoint(nearest) &&
      (probe.entries(nearest) ?? []).some((name) =>
        probe.isMountPoint(path.posix.join(nearest, name))
      )
    );
  }
  // An empty mount point inside a user's folder.
  const top = path.posix.dirname(above);
  return (
    isEmpty && PER_USER_PARENTS.has(top) && parents.includes(top) && !probe.isMountPoint(above)
  );
}
