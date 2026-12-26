import { chmod, open, readdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  readVersionedStoreOutcome,
  writeVersionedStore,
  writeVersionedStoreSync,
  type VersionedReadOptions
} from "./storage-kit.js";
import { makeTempDir } from "@mokun/core/test-support";

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return { ...actual, open: vi.fn(actual.open), rename: vi.fn(actual.rename) };
});

afterEach(() => {
  vi.restoreAllMocks();
});

interface Board {
  cards: string[];
  schemaVersion?: number;
}

const isBoard = (value: unknown): value is Board =>
  !!value && typeof value === "object" && Array.isArray((value as Board).cards);

const options: VersionedReadOptions<Board> = {
  schemaVersion: 1,
  validate: isBoard,
  legacy: isBoard,
  dataSchemaVersion: 2
};

/** A name that is itself legal but leaves no room for the temporary file's suffix. */
const NEARLY_TOO_LONG = `${"n".repeat(230)}.json`;

async function tempFile(name = "board.json"): Promise<string> {
  return path.join(await makeTempDir("mokun-storage-kit-failures-"), name);
}

describe("pre-envelope and domain-versioned stores", () => {
  it("reads bare data only when the legacy validator accepts it", async () => {
    const file = await tempFile();
    await writeFile(file, JSON.stringify({ cards: ["a"] }));
    expect(await readVersionedStoreOutcome(file, options)).toEqual({
      state: "ok",
      data: { cards: ["a"] }
    });
    await writeFile(file, JSON.stringify({ notes: ["a"] }));
    expect(await readVersionedStoreOutcome(file, options)).toEqual({ state: "corrupt" });
  });

  it.each([
    [3, { state: "incompatible", reason: "newer-schema" }, /newer-schema/],
    ["3", { state: "corrupt" }, /corrupt/]
  ])(
    "neither reads nor overwrites a payload with data schema %j",
    async (schemaVersion, outcome, refusal) => {
      const file = await tempFile();
      const stored = JSON.stringify({ schemaVersion: 1, data: { cards: [], schemaVersion } });
      await writeFile(file, stored);
      expect(await readVersionedStoreOutcome(file, options)).toEqual(outcome);
      await expect(writeVersionedStore(file, 1, { cards: [] }, options)).rejects.toThrow(refusal);
      expect(() => writeVersionedStoreSync(file, 1, { cards: [] }, options)).toThrow(refusal);
      expect(await readFile(file, "utf8")).toBe(stored);
    }
  );
});

describe("writes that cannot complete", () => {
  it("refuses an invalid schema version before touching the disk", async () => {
    const file = await tempFile();
    await expect(writeVersionedStore(file, -1, {})).rejects.toThrow(/invalid schemaVersion/);
    expect(() => writeVersionedStoreSync(file, 1.5, {})).toThrow(/invalid schemaVersion/);
    expect(await readdir(path.dirname(file))).toEqual([]);
  });

  it("runs the queued write after the one ahead of it failed", async () => {
    const file = await tempFile();
    const failing = writeVersionedStore(file, -1, ["bad"]);
    const next = writeVersionedStore(file, 1, ["good"]);
    await expect(failing).rejects.toThrow(/invalid schemaVersion/);
    await next;
    expect(JSON.parse(await readFile(file, "utf8")).data).toEqual(["good"]);
  });

  it.each(["open", "rename"] as const)(
    "keeps the original and leaves no temporary file when %s fails",
    async (step) => {
      const file = await tempFile();
      await writeVersionedStore(file, 1, ["original"]);
      const original = await readFile(file, "utf8");
      vi.spyOn(console, "warn").mockImplementation(() => undefined);
      vi.mocked(step === "open" ? open : rename).mockRejectedValueOnce(new Error("no space"));
      await expect(writeVersionedStore(file, 1, ["replacement"])).rejects.toThrow("no space");
      expect(await readFile(file, "utf8")).toBe(original);
      expect(await readdir(path.dirname(file))).toEqual([path.basename(file)]);
    }
  );

  it("reports the failure itself when the sync temporary was never created", async () => {
    const file = await tempFile();
    await chmod(path.dirname(file), 0o500);
    try {
      expect(() => writeVersionedStoreSync(file, 1, [])).toThrow(/EACCES/);
    } finally {
      await chmod(path.dirname(file), 0o700);
    }
  });

  it("reports both failures when the sync cleanup fails too", async () => {
    const file = await tempFile(NEARLY_TOO_LONG);
    let thrown: unknown;
    try {
      writeVersionedStoreSync(file, 1, []);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(AggregateError);
    expect((thrown as AggregateError).errors.map((error) => error.code)).toEqual([
      "ENAMETOOLONG",
      "ENAMETOOLONG"
    ]);
  });

  it("surfaces the write failure, not the cleanup failure, from the async writer", async () => {
    const file = await tempFile(NEARLY_TOO_LONG);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await expect(writeVersionedStore(file, 1, [])).rejects.toMatchObject({ syscall: "open" });
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("storage-kit.writeVersionedStore-3 (best-effort)")
    );
  });

  it("does not replace the file for a content-identical sync write", async () => {
    const file = await tempFile();
    writeVersionedStoreSync(file, 1, ["a"]);
    const first = await stat(file);
    writeVersionedStoreSync(file, 1, ["a"]);
    expect((await stat(file)).ino).toBe(first.ino);
  });
});
