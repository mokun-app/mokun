import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "../test-support/temp-dir.js";
import { fileSystemProbe, isOnUnmountedVolume, type VolumeProbe } from "./mount-points.js";

/** A file system holding `folders`; those in `empty` have nothing in them. */
function probe(folders: string[], empty: string[] = []): VolumeProbe {
  return {
    exists: (folder) => folders.includes(folder),
    entries: (folder) => (empty.includes(folder) ? [] : ["invented"]),
    isMountPoint: () => false
  };
}

describe("isOnUnmountedVolume", () => {
  it.each([
    ["darwin", "/Volumes/Invented/repo", ["/", "/Volumes"], []],
    ["linux", "/mnt/invented/repo", ["/", "/mnt"], []],
    ["linux", "/media/demo/stick/repo", ["/", "/media", "/media/demo"], ["/media/demo"]],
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

/**
 * A real tree standing in for `/`: folders, and files (`name.txt`). A test cannot mount, so
 * `mounted` names the folders another volume starts at.
 */
function tree(entries: string[], mounted: string[] = []): VolumeProbe {
  const root = makeTempDirSync("mokun-mounts-");
  for (const entry of entries) {
    const target = path.join(root, entry);
    if (!entry.endsWith(".txt")) {
      mkdirSync(target, { recursive: true });
      continue;
    }
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, "invented");
  }
  return { ...fileSystemProbe(root), isMountPoint: (folder) => mounted.includes(folder) };
}

describe("isOnUnmountedVolume on a Linux tree", () => {
  const missing = (folder: string, probe: VolumeProbe): boolean =>
    isOnUnmountedVolume(folder, "linux", probe);

  it.each(["/media/disk", "/mnt/disk"])("reads a folder deleted on %s as deleted", (disk) => {
    expect(missing(`${disk}/proj`, tree([`${disk}/other/a.txt`]))).toBe(false);
    expect(missing(`${disk}/other/proj`, tree([`${disk}/other`], [disk]))).toBe(false);
  });

  it.each(["/media/disk", "/mnt/disk"])("reads a missing or empty %s as unmounted", (disk) => {
    expect(missing(`${disk}/proj`, tree([path.dirname(disk)]))).toBe(true);
    expect(missing(`${disk}/proj`, tree([disk]))).toBe(true);
  });

  it.each(["/media/demo", "/run/media/demo"])("looks past the user level %s", (user) => {
    const repo = `${user}/stick/proj`;
    expect(missing(repo, tree([path.dirname(user)]))).toBe(true);
    expect(missing(repo, tree([user]))).toBe(true);
    expect(missing(repo, tree([`${user}/stick`]))).toBe(true);
    expect(missing(repo, tree([`${user}/other/a.txt`], [`${user}/other`]))).toBe(true);
    expect(missing(repo, tree([`${user}/stick/a.txt`], [`${user}/stick`]))).toBe(false);
  });
});
