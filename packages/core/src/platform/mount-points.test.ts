import { describe, expect, it } from "vitest";

import { isOnUnmountedVolume, type VolumeProbe } from "./mount-points.js";

/** A file system holding `folders`; those in `empty` have nothing in them. */
function probe(folders: string[], empty: string[] = []): VolumeProbe {
  return {
    exists: (folder) => folders.includes(folder),
    isEmpty: (folder) => empty.includes(folder)
  };
}

describe("isOnUnmountedVolume", () => {
  it.each([
    ["darwin", "/Volumes/Invented/repo", ["/", "/Volumes"], []],
    ["linux", "/mnt/invented/repo", ["/", "/mnt"], []],
    ["linux", "/media/demo/stick/repo", ["/", "/media", "/media/demo"], []],
    ["linux", "/run/media/demo/stick/repo", ["/", "/run", "/run/media"], []],
    ["linux", "/mnt/data/repo", ["/", "/mnt", "/mnt/data"], ["/mnt/data"]],
    ["win32", "E:\\work\\repo", ["C:\\"], []],
    ["win32", "\\\\server\\share\\repo", ["C:\\"], []]
  ] as const)("is so on %s for %s", (platform, folder, folders, empty) => {
    expect(isOnUnmountedVolume(folder, platform, probe([...folders], [...empty]))).toBe(true);
  });

  it.each([
    ["a repo deleted from a home folder", "darwin", "/Users/demo/repo", ["/", "/Users/demo"]],
    ["another account's path", "darwin", "/Users/demo/repo", ["/", "/Users"]],
    ["a repo deleted on a mounted volume", "darwin", "/Volumes/In/a", ["/Volumes", "/Volumes/In"]],
    ["a folder that is there", "darwin", "/Volumes/In/a", ["/Volumes/In/a"]],
    ["a mount parent of another OS", "linux", "/Volumes/In/a", ["/", "/Volumes"]],
    ["a repo deleted from a drive", "win32", "C:\\work\\repo", ["C:\\"]]
  ] as const)("is not so for %s", (_name, platform, folder, folders) => {
    expect(isOnUnmountedVolume(folder, platform, probe([...folders]))).toBe(false);
  });
});
