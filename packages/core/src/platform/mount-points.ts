import { existsSync, readdirSync } from "node:fs";
import path from "node:path";

/**
 * Where an OS mounts removable and network volumes. OS conventions, not settings; `*` stands
 * for the one folder per user that udisks puts between the parent and the volume. Windows has
 * none: a volume there is a drive or a share, the root of the path itself.
 */
const MOUNT_PARENTS: Partial<Record<NodeJS.Platform, readonly string[]>> = {
  darwin: ["/Volumes", "/net"],
  linux: ["/mnt", "/media", "/media/*", "/run/media", "/run/media/*", "/net"]
};

export interface VolumeProbe {
  exists(folder: string): boolean;
  /** A folder that is there and holds nothing; false when it cannot be read. */
  isEmpty(folder: string): boolean;
}

const fileSystem: VolumeProbe = {
  exists: existsSync,
  isEmpty: (folder) => {
    try {
      return readdirSync(folder).length === 0;
    } catch {
      return false;
    }
  }
};

/**
 * Whether `folder` is absent because its volume is not mounted, as opposed to deleted or
 * moved on a volume that is there. Told from the path and the file system alone: the nearest
 * existing ancestor is a mount parent, or an empty mount point directly under one (Windows:
 * the drive or share itself is missing).
 */
export function isOnUnmountedVolume(
  folder: string,
  platform: NodeJS.Platform = process.platform,
  probe: VolumeProbe = fileSystem
): boolean {
  const paths = platform === "win32" ? path.win32 : path.posix;
  if (!paths.isAbsolute(folder) || probe.exists(folder)) return false;
  if (platform === "win32") return !probe.exists(paths.parse(folder).root);

  let nearest = paths.dirname(folder);
  while (!probe.exists(nearest) && nearest !== paths.dirname(nearest)) {
    nearest = paths.dirname(nearest);
  }
  const parents = MOUNT_PARENTS[platform] ?? [];
  const isMountParent = (candidate: string): boolean =>
    parents.some((pattern) =>
      pattern.endsWith("/*")
        ? paths.dirname(candidate) === pattern.slice(0, -2)
        : candidate === pattern
    );
  return (
    isMountParent(nearest) || (isMountParent(paths.dirname(nearest)) && probe.isEmpty(nearest))
  );
}
