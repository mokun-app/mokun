import {
  chmodSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  symlinkSync,
  writeFileSync
} from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";
import {
  updateFileAtomic,
  writeFileAtomic,
  writeFileAtomicAsync,
  type AtomicWriteOptions
} from "./atomic-write.js";

type Writer = (file: string, data: string, options?: AtomicWriteOptions) => Promise<void>;

const writers: Array<[string, Writer]> = [
  [
    "writeFileAtomic",
    async (file, data, options) => {
      writeFileAtomic(file, data, options);
    }
  ],
  ["writeFileAtomicAsync", (file, data, options) => writeFileAtomicAsync(file, data, options)]
];

describe.each(writers)("%s", (_name, write) => {
  let dir: string;

  beforeEach(() => {
    dir = makeTempDirSync("mokun-atomic-");
  });

  it("keeps the permission bits of the file it replaces", async () => {
    const file = path.join(dir, "run.sh");
    writeFileSync(file, "old", { mode: 0o755 });
    chmodSync(file, 0o755);
    const secret = path.join(dir, "secret.json");
    writeFileSync(secret, "old", { mode: 0o600 });
    chmodSync(secret, 0o600);

    await write(file, "new");
    await write(secret, "new");

    expect(statSync(file).mode & 0o777).toBe(0o755);
    expect(statSync(secret).mode & 0o777).toBe(0o600);
    expect(readFileSync(file, "utf8")).toBe("new");
  });

  it("applies an explicit mode and mtime over the existing ones", async () => {
    const file = path.join(dir, "cache.bin");
    writeFileSync(file, "old");
    chmodSync(file, 0o644);
    const mtime = new Date("2020-01-02T03:04:05Z");

    await write(file, "new", { mode: 0o600, mtime });

    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(statSync(file).mtimeMs).toBe(mtime.getTime());
  });

  it("replaces a symlink by default, never writing through it", async () => {
    const outside = path.join(dir, "elsewhere.txt");
    const link = path.join(dir, "store.json");
    writeFileSync(outside, "untouched");
    symlinkSync("elsewhere.txt", link);

    await write(link, "{}");

    expect(lstatSync(link).isFile()).toBe(true);
    expect(readFileSync(link, "utf8")).toBe("{}");
    expect(readFileSync(outside, "utf8")).toBe("untouched");
  });

  it("writes through a symlink when asked, so the link survives and its target changes", async () => {
    const real = path.join(dir, "real.txt");
    const link = path.join(dir, "link.txt");
    writeFileSync(real, "old");
    chmodSync(real, 0o640);
    symlinkSync("real.txt", link);

    await write(link, "new", { followSymlinks: true });

    expect(lstatSync(link).isSymbolicLink()).toBe(true);
    expect(readFileSync(real, "utf8")).toBe("new");
    expect(statSync(real).mode & 0o777).toBe(0o640);
  });

  it("creates the target of a dangling symlink", async () => {
    const link = path.join(dir, "link.txt");
    symlinkSync("made/real.txt", link);

    await write(link, "new", { followSymlinks: true });

    expect(lstatSync(link).isSymbolicLink()).toBe(true);
    expect(readFileSync(path.join(dir, "made", "real.txt"), "utf8")).toBe("new");
  });

  it("leaves the original and no temp file behind when the write fails", async () => {
    const file = path.join(dir, "kept.txt");
    writeFileSync(file, "original");
    // A directory cannot be replaced by a file: the rename step fails.
    const blocked = path.join(dir, "blocked");
    mkdirSync(blocked);

    await expect(write(blocked, "new")).rejects.toThrow();

    expect(readFileSync(file, "utf8")).toBe("original");
    expect(readdirSync(dir).filter((name) => name.endsWith(".tmp"))).toEqual([]);
  });
});

describe("updateFileAtomic", () => {
  it("computes the new content from what is on disk and skips an unchanged one", () => {
    const dir = makeTempDirSync("mokun-update-");
    const file = path.join(dir, "state.json");
    updateFileAtomic(file, (current) => (current === undefined ? "1" : `${current}1`));
    updateFileAtomic(file, (current) => `${current}1`);
    updateFileAtomic(file, (current) => current);
    expect(readFileSync(file, "utf8")).toBe("11");
  });

  it("reads again when another writer replaced the file in between", () => {
    const dir = makeTempDirSync("mokun-update-");
    const file = path.join(dir, "state.json");
    writeFileAtomic(file, "a");
    let rival = true;
    updateFileAtomic(file, (current) => {
      if (rival) {
        rival = false;
        writeFileAtomic(file, "a+rival");
      }
      return `${current}+mine`;
    });
    expect(readFileSync(file, "utf8")).toBe("a+rival+mine");
  });

  it("gives up on a file that never settles", () => {
    const dir = makeTempDirSync("mokun-update-");
    const file = path.join(dir, "state.json");
    let tick = 0;
    expect(() =>
      updateFileAtomic(file, () => {
        writeFileAtomic(file, `rival${(tick += 1)}`);
        return "mine";
      })
    ).toThrow(/keeps changing/);
  });
});
