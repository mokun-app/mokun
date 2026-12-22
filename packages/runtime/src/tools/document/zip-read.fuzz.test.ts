import { strToU8, zipSync, type Zippable } from "fflate";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { fuzzParams } from "../../fuzz-config.js";

import { openZip, ZipLimitError } from "./zip-read.js";
import {
  MAX_DOCUMENT_ARCHIVE_ENTRIES,
  MAX_DOCUMENT_ARCHIVE_ENTRY_BYTES,
  MAX_DOCUMENT_ARCHIVE_EXPANDED_BYTES
} from "./source-admission.js";

const entryName = fc
  .array(fc.constantFrom("word", "ppt", "xl", "media", "_rels", "docProps", "a", "b"), {
    minLength: 1,
    maxLength: 3
  })
  .chain((dirs) =>
    fc.constantFrom("document.xml", "x.rels", "img.png", "t.txt").map((f) => [...dirs, f].join("/"))
  );

const archiveEntries = fc.uniqueArray(fc.tuple(entryName, fc.string({ maxLength: 200 })), {
  selector: ([name]) => name,
  maxLength: 12
});

const zipOf = (entries: ReadonlyArray<readonly [string, string]>, level: 0 | 6 = 6): Uint8Array => {
  const files: Zippable = {};
  for (const [name, text] of entries) files[name] = [strToU8(text), { level }];
  return zipSync(files);
};

/** Outcome of opening bytes: the parts, or the Error that refused them. */
async function open(bytes: Uint8Array) {
  const start = performance.now();
  const outcome = await openZip(bytes, () => true).then(
    (parts) => parts,
    (error: unknown) => error
  );
  expect(performance.now() - start).toBeLessThan(MAX_OPEN_MS);
  if (outcome instanceof Error) return outcome;
  return outcome as Awaited<ReturnType<typeof openZip>>;
}

/** @provenance design only a runaway loop or an unbounded inflate reaches this on a loaded machine */
const MAX_OPEN_MS = 10_000;

describe("openZip properties", () => {
  it("reads back what zipSync wrote", async () => {
    await fc.assert(
      fc.asyncProperty(archiveEntries, fc.constantFrom<0 | 6>(0, 6), async (entries, level) => {
        const parts = await open(zipOf(entries, level));
        expect(parts).not.toBeInstanceOf(Error);
        if (parts instanceof Error) return;
        expect([...parts.names].sort()).toEqual(entries.map(([name]) => name).sort());
        for (const [name, text] of entries) expect(parts.text(name)).toBe(text);
        expect(parts.text("missing/entry")).toBeNull();
      }),
      fuzzParams(150)
    );
  });

  it("random bytes resolve or are refused with an Error", async () => {
    await fc.assert(
      fc.asyncProperty(fc.uint8Array({ maxLength: 400 }), async (bytes) => {
        const outcome = await open(bytes);
        if (!(outcome instanceof Error))
          expect(outcome.names.length).toBeLessThanOrEqual(MAX_DOCUMENT_ARCHIVE_ENTRIES);
      }),
      fuzzParams(300)
    );
  });

  it("a valid archive with damaged bytes resolves or is refused with an Error", async () => {
    const damage = fc.array(fc.tuple(fc.nat(), fc.nat({ max: 255 })), {
      minLength: 1,
      maxLength: 12
    });
    await fc.assert(
      fc.asyncProperty(archiveEntries, damage, fc.nat({ max: 80 }), async (entries, flips, cut) => {
        const bytes = zipOf(entries);
        for (const [at, value] of flips) bytes[at % bytes.length] = value;
        const outcome = await open(
          cut > 60 ? bytes.subarray(0, Math.max(0, bytes.length - cut)) : bytes
        );
        if (!(outcome instanceof Error))
          expect(outcome.names.length).toBeLessThanOrEqual(MAX_DOCUMENT_ARCHIVE_ENTRIES);
      }),
      fuzzParams(400)
    );
  });

  it("refuses an archive with more entries than the limit", async () => {
    const files: Zippable = {};
    for (let i = 0; i <= MAX_DOCUMENT_ARCHIVE_ENTRIES; i += 1)
      files[`p/${i}.txt`] = [new Uint8Array(0), { level: 0 }];
    await expect(openZip(zipSync(files), () => true)).rejects.toBeInstanceOf(ZipLimitError);
  });

  it("refuses an entry or a total that claims more than the expansion limits", async () => {
    /** Writes a claimed original size into every central-directory row of `bytes`. */
    const claim = (bytes: Uint8Array, size: number): void => {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      let eocd = bytes.length - 22;
      while (view.getUint32(eocd, true) !== 0x06054b50) eocd -= 1;
      let at = view.getUint32(eocd + 16, true);
      for (let i = 0; i < view.getUint16(eocd + 8, true); i += 1) {
        view.setUint32(at + 24, size, true);
        at +=
          46 +
          view.getUint16(at + 28, true) +
          view.getUint16(at + 30, true) +
          view.getUint16(at + 32, true);
      }
    };
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 6 }),
        fc.integer({ min: MAX_DOCUMENT_ARCHIVE_ENTRY_BYTES + 1, max: 0xfffffffe }),
        async (count, size) => {
          const bytes = zipOf(
            Array.from({ length: count }, (_, i) => [`p/${i}.txt`, "hello"] as const)
          );
          claim(bytes, size);
          await expect(openZip(bytes, () => true)).rejects.toBeInstanceOf(ZipLimitError);
        }
      ),
      fuzzParams(40)
    );
    const each = Math.floor(MAX_DOCUMENT_ARCHIVE_EXPANDED_BYTES / 3) + 1;
    const bytes = zipOf([
      ["a.txt", "x"],
      ["b.txt", "x"],
      ["c.txt", "x"]
    ]);
    claim(bytes, each);
    await expect(openZip(bytes, () => true)).rejects.toBeInstanceOf(ZipLimitError);
  });

  it("does not inflate an entry the caller did not ask for", async () => {
    await fc.assert(
      fc.asyncProperty(archiveEntries, async (entries) => {
        const parts = await open(zipOf(entries));
        if (parts instanceof Error) return;
        const wanted = await openZip(zipOf(entries), (name) => name.endsWith(".xml"));
        for (const [name] of entries)
          if (!name.endsWith(".xml")) expect(wanted.bytes(name)).toBeNull();
        expect(wanted.names.length).toBe(entries.length);
      }),
      fuzzParams(80)
    );
  });
});
