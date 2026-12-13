import { chmod, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import {
  readVersionedStore,
  readVersionedStoreOutcome,
  writeVersionedStore,
  readVersionedStoreSync,
  writeVersionedStoreSync
} from "./storage-kit.js";
import { makeTempDir } from "@mokun/core/test-support";

let root: string | undefined;

afterEach(async () => {
  if (root) await rm(root, { recursive: true, force: true });
  root = undefined;
});

async function tempFile(name = "store.json"): Promise<string> {
  root = await makeTempDir("mokun-storage-kit-");
  return path.join(root, name);
}

const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

describe("storage kit (§7.6)", () => {
  it("round-trips atomically with the schemaVersion envelope", async () => {
    const file = await tempFile();
    await writeVersionedStore(file, 3, ["a", "b"]);
    const parsed = JSON.parse(await readFile(file, "utf8")) as { schemaVersion: number };
    expect(parsed.schemaVersion).toBe(3);
    expect(await readVersionedStore(file, { schemaVersion: 3, validate: isStringArray })).toEqual([
      "a",
      "b"
    ]);
  });

  it("skips a content-identical rewrite so filesystem watchers stay quiet", async () => {
    // A no-op save still renames a temp file over the target, which fires a
    // watch event. Where a watcher triggers a refresh that saves again (the
    // session list), that closes into a self-sustaining write loop.
    const file = await tempFile();
    await writeVersionedStore(file, 1, ["a"]);
    const first = await stat(file);

    await writeVersionedStore(file, 1, ["a"]);
    expect((await stat(file)).mtimeMs).toBe(first.mtimeMs);

    await writeVersionedStore(file, 1, ["a", "b"]);
    expect(await readVersionedStore(file, { schemaVersion: 1, validate: isStringArray })).toEqual([
      "a",
      "b"
    ]);
  });

  it("rejects unvalidated legacy data instead of silently replacing it", async () => {
    const file = await tempFile();
    await writeFile(file, JSON.stringify(["a"]), "utf8");
    await expect(writeVersionedStore(file, 1, ["a"])).rejects.toThrow(/refusing/);
    expect(await readFile(file, "utf8")).toBe(JSON.stringify(["a"]));
  });

  it("quarantines a corrupt file instead of crash-looping, then reads fresh", async () => {
    const file = await tempFile();
    await writeFile(file, "{not json", "utf8");
    expect(
      await readVersionedStore(file, { schemaVersion: 1, validate: isStringArray })
    ).toBeNull();
    const entries = await readdir(path.dirname(file));
    expect(entries.some((entry) => entry.includes(".corrupt-"))).toBe(true);
    expect(entries.includes(path.basename(file))).toBe(false);
  });

  it("refuses newer schema versions cleanly (read-only forward compatibility)", async () => {
    const file = await tempFile();
    await writeVersionedStore(file, 9, ["future"]);
    await expect(
      readVersionedStore(file, { schemaVersion: 2, validate: isStringArray })
    ).rejects.toThrow(/newer-schema/);
    // The newer file is untouched — no quarantine, no overwrite.
    const entries = await readdir(path.dirname(file));
    expect(entries).toEqual([path.basename(file)]);
  });

  it("up-migrates legacy inlined formats through the migrate hook", async () => {
    const file = await tempFile();
    await writeFile(
      file,
      JSON.stringify({ schemaVersion: 1, records: ["legacy-a", "legacy-b"] }),
      "utf8"
    );
    const migrated = await readVersionedStore<string[]>(file, {
      schemaVersion: 2,
      validate: isStringArray,
      migrate: (payload) => (Array.isArray(payload.records) ? (payload.records as string[]) : null)
    });
    expect(migrated).toEqual(["legacy-a", "legacy-b"]);
  });

  it("quarantines shape-invalid current-version payloads", async () => {
    const file = await tempFile();
    await writeFile(file, JSON.stringify({ schemaVersion: 2, data: 42 }), "utf8");
    expect(
      await readVersionedStore(file, { schemaVersion: 2, validate: isStringArray })
    ).toBeNull();
    const entries = await readdir(path.dirname(file));
    expect(entries.some((entry) => entry.includes(".corrupt-"))).toBe(true);
  });

  it("serializes same-path writes and keeps the last accepted snapshot", async () => {
    const file = await tempFile();
    const originalNow = Date.now;
    try {
      Date.now = () => 1_800_000_000_000;
      await expect(
        Promise.all([
          writeVersionedStore(file, 1, { value: 1 }),
          writeVersionedStore(file, 1, { value: 2 })
        ])
      ).resolves.toEqual([undefined, undefined]);
    } finally {
      Date.now = originalNow;
    }
    expect(JSON.parse(await readFile(file, "utf8"))).toEqual({
      schemaVersion: 1,
      data: { value: 2 }
    });
    expect((await readdir(path.dirname(file))).filter((entry) => entry.endsWith(".tmp"))).toEqual(
      []
    );
  });

  it("does not globally serialize writes for different paths", async () => {
    root = await makeTempDir("mokun-storage-kit-");
    const first = path.join(root, "first.json");
    const second = path.join(root, "second.json");
    await Promise.all([
      writeVersionedStore(first, 1, { value: "first" }),
      writeVersionedStore(second, 1, { value: "second" })
    ]);
    expect(
      await readVersionedStore(first, {
        schemaVersion: 1,
        validate: (_data): _data is { value: string } => true
      })
    ).toEqual({
      value: "first"
    });
    expect(
      await readVersionedStore(second, {
        schemaVersion: 1,
        validate: (_data): _data is { value: string } => true
      })
    ).toEqual({
      value: "second"
    });
  });

  // --- CQR-01: distinguishing read/write contract -------------------------

  it("distinguishes missing from incompatible from io in the outcome reader", async () => {
    root = await makeTempDir("mokun-storage-kit-");
    const options = { schemaVersion: 2, validate: isStringArray };

    // missing: no file at all
    expect(await readVersionedStoreOutcome(path.join(root, "absent.json"), options)).toEqual({
      state: "missing"
    });

    // incompatible: newer schema, original bytes stay untouched
    const future = path.join(root, "future.json");
    await writeVersionedStore(future, 9, ["future"]);
    const futureOutcome = await readVersionedStoreOutcome(future, options);
    expect(futureOutcome).toEqual({ state: "incompatible", reason: "newer-schema" });
    expect(await readFile(future, "utf8")).toContain('"schemaVersion": 9');

    // corrupt: malformed JSON reported without quarantine side effects
    const corrupt = path.join(root, "corrupt.json");
    await writeFile(corrupt, "{not json", "utf8");
    expect(await readVersionedStoreOutcome(corrupt, options)).toEqual({ state: "corrupt" });
    expect((await readdir(root)).includes("corrupt.json")).toBe(true);

    // io: directory-as-file produces a read error, not "missing"
    const dir = path.join(root, "dir.json");
    await mkdir(dir);
    const ioOutcome = await readVersionedStoreOutcome(dir, options);
    expect(ioOutcome.state).toBe("io");
  });

  it("refuses a guarded write that would replace a future schema payload", async () => {
    const file = await tempFile();
    await writeVersionedStore(file, 9, ["future"]);
    const original = await readFile(file, "utf8");
    await expect(writeVersionedStore(file, 2, ["ours"])).rejects.toThrow(/newer-schema/);
    // Original stays byte-identical — no partial rename, no tmp leftovers.
    expect(await readFile(file, "utf8")).toBe(original);
    expect((await readdir(path.dirname(file))).filter((entry) => entry.endsWith(".tmp"))).toEqual(
      []
    );
  });

  it("lets the guarded write proceed when the file is missing, current, or legacy", async () => {
    const file = await tempFile();
    // missing → fresh init allowed
    await expect(writeVersionedStore(file, 2, ["a"])).resolves.toBeUndefined();
    // current version → normal overwrite allowed
    await expect(writeVersionedStore(file, 2, ["b"])).resolves.toBeUndefined();
    expect(await readVersionedStore(file, { schemaVersion: 2, validate: isStringArray })).toEqual([
      "b"
    ]);
    // legacy version → migration is the reader's job; write may still replace
    await writeFile(file, JSON.stringify({ schemaVersion: 1, data: ["legacy-bare"] }));
    await expect(
      writeVersionedStore(file, 2, ["c"], {
        validate: isStringArray,
        migrate: (p) => (isStringArray(p.data) ? p.data : null)
      })
    ).resolves.toBeUndefined();
    expect(await readVersionedStore(file, { schemaVersion: 2, validate: isStringArray })).toEqual([
      "c"
    ]);
  });

  // --- CQR-02: canonical write identity ------------------------------------

  it("serializes alias writes (relative vs absolute) onto one deterministic order", async () => {
    root = await makeTempDir("mokun-storage-kit-alias-");
    const file = path.join(root, "store.json");
    const originalCwd = process.cwd();
    try {
      process.chdir(root);
      await Promise.all([
        writeVersionedStore("store.json", 1, { value: "relative" }),
        writeVersionedStore(file, 1, { value: "absolute" }),
        writeVersionedStore(path.join(root, ".", "store.json"), 1, { value: "dot-alias" })
      ]);
    } finally {
      process.chdir(originalCwd);
    }
    // All three landed on the same file; the LAST enqueued alias wins
    // deterministically instead of racing across three queues.
    expect(
      await readVersionedStore(file, {
        schemaVersion: 1,
        validate: (_d): _d is { value: string } => true
      })
    ).toEqual({ value: "dot-alias" });
    expect((await readdir(root)).filter((entry) => entry.endsWith(".tmp"))).toEqual([]);
  });

  it("continues the queue after a failed write — the second caller still succeeds", async () => {
    root = await makeTempDir("mokun-storage-kit-fail-");
    const file = path.join(root, "store.json");
    // A directory in place of the target makes rename fail for the first write.
    await mkdir(file);
    await expect(writeVersionedStore(file, 1, { value: "first" })).rejects.toThrow();
    // The enqueued-but-not-yet-started second write must not be poisoned.
    await rm(file, { recursive: true, force: true });
    await expect(writeVersionedStore(file, 1, { value: "second" })).resolves.toBeUndefined();
    expect(
      await readVersionedStore(file, {
        schemaVersion: 1,
        validate: (_d): _d is { value: string } => true
      })
    ).toEqual({ value: "second" });
  });

  it("removes the queue entry only when it still is the tail operation", async () => {
    const file = await tempFile();
    // Three overlapping writes on one path: all complete, queue drains clean.
    await expect(
      Promise.all([
        writeVersionedStore(file, 1, { value: 1 }),
        writeVersionedStore(file, 1, { value: 2 }),
        writeVersionedStore(file, 1, { value: 3 })
      ])
    ).resolves.toEqual([undefined, undefined, undefined]);
    expect(JSON.parse(await readFile(file, "utf8"))).toEqual({
      schemaVersion: 1,
      data: { value: 3 }
    });
  });
});

describe("storage protection for every entry point", () => {
  it("protects future stores through both readers and both writers", async () => {
    const file = await tempFile();
    await writeVersionedStore(file, 9, ["future"]);
    const original = await readFile(file, "utf8");
    const options = { schemaVersion: 1, validate: isStringArray };
    await expect(readVersionedStore(file, options)).rejects.toThrow(/newer-schema/);
    expect(() => readVersionedStoreSync(file, options)).toThrow(/newer-schema/);
    expect(() => writeVersionedStoreSync(file, 1, [])).toThrow(/newer-schema/);
    await expect(writeVersionedStore(file, 1, [])).rejects.toThrow(/newer-schema/);
    expect(await readFile(file, "utf8")).toBe(original);
  });

  it.each([-1, 1.5, 1e100])(
    "rejects invalid version %s without migrating",
    async (schemaVersion) => {
      const file = await tempFile();
      await writeFile(file, JSON.stringify({ schemaVersion, data: [] }));
      expect(
        await readVersionedStoreOutcome(file, { schemaVersion: 2, validate: isStringArray })
      ).toEqual({ state: "corrupt" });
      await expect(writeVersionedStore(file, 2, [])).rejects.toThrow(/corrupt/);
    }
  );

  it("freezes the I/O target before yielding even when cwd changes", async () => {
    const file = await tempFile();
    const cwd = process.cwd();
    let write: Promise<void>;
    try {
      process.chdir(path.dirname(file));
      write = writeVersionedStore("store.json", 1, ["original cwd"]);
    } finally {
      process.chdir(cwd);
    }
    await write;
    expect(JSON.parse(await readFile(file, "utf8")).data).toEqual(["original cwd"]);
  });

  it("rejects a sync write racing an enqueued async write", async () => {
    const file = await tempFile();
    const pending = writeVersionedStore(file, 1, ["async"]);
    expect(() => writeVersionedStoreSync(file, 1, ["sync"])).toThrow(/pending/);
    await pending;
    writeVersionedStoreSync(file, 1, ["after"]);
    expect(readVersionedStoreSync(file, { schemaVersion: 1, validate: isStringArray })).toEqual([
      "after"
    ]);
  });

  it("checks a future version installed by the preceding queued writer", async () => {
    const file = await tempFile();
    const future = writeVersionedStore(file, 9, ["future"]);
    const stale = writeVersionedStore(file, 1, ["old"]);
    await expect(stale).rejects.toThrow(/newer-schema/);
    await future;
    expect(JSON.parse(await readFile(file, "utf8")).data).toEqual(["future"]);
  });
});

describe("storage I/O failures preserve original bytes", () => {
  it("cannot replace an unreadable file even when its directory allows rename", async () => {
    const file = await tempFile();
    await writeVersionedStore(file, 1, ["protected"]);
    const original = await readFile(file, "utf8");
    await chmod(file, 0o000);
    try {
      await expect(writeVersionedStore(file, 1, [])).rejects.toMatchObject({ code: "EACCES" });
      expect(() => writeVersionedStoreSync(file, 1, [])).toThrow();
      await expect(
        readVersionedStore(file, { schemaVersion: 1, validate: isStringArray })
      ).rejects.toThrow();
      expect(() =>
        readVersionedStoreSync(file, { schemaVersion: 1, validate: isStringArray })
      ).toThrow();
    } finally {
      await chmod(file, 0o600);
    }
    expect(await readFile(file, "utf8")).toBe(original);
  });

  it("does not return fresh-init permission when quarantine fails", async () => {
    const file = await tempFile();
    await writeFile(file, "{broken");
    const directory = path.dirname(file);
    await chmod(directory, 0o500);
    try {
      const options = { schemaVersion: 1, validate: isStringArray };
      await expect(readVersionedStore(file, options)).rejects.toThrow();
      expect(() => readVersionedStoreSync(file, options)).toThrow();
    } finally {
      await chmod(directory, 0o700);
    }
    await expect(writeVersionedStore(file, 1, [])).rejects.toThrow(/corrupt/);
    expect(await readFile(file, "utf8")).toBe("{broken");
  });
});
