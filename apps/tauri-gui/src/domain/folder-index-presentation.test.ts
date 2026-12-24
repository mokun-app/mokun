import { describe, expect, it } from "vitest";

import { INDEXING_WIRE } from "../test/fixtures/folder-index.js";
import {
  formatDataSize,
  formatEta,
  presentFolderIndex,
  readFolderIndexProgress
} from "./folder-index-presentation.js";

describe("folder index presentation (mirrors Swift FolderIndexPresentation)", () => {
  it("presents the indexing scalar without re-deriving state", () => {
    const p = presentFolderIndex(readFolderIndexProgress(INDEXING_WIRE)!, "/Users/me/Projekt");
    expect(p.badge).toEqual({ kind: "percent", value: 25 });
    expect(p.title).toBe("Preparing Projekt");
    expect(p.subtitle).toBe("290 of 1,200 files are already searchable.");
    expect(p.etaText).toBe("about 21 min left");
    expect(p.stages.map((s) => [s.title, s.state])).toEqual([
      ["Finding files", "done"],
      ["Reading contents", "active"],
      ["Reading scans", "done"],
      // Understanding runs alongside reading once it has made progress.
      ["Understanding contents", "active"]
    ]);
    expect(p.stages[1]!.durationText).toBe("1 min 1 s");
    expect(p.whyText).toMatch(/^37 PDFs are scanned images \(180 pages so far\)/);
    expect(p.errors).toEqual([{ file: "archiv/alt.xls", message: "legacy format" }]);
  });

  it("lists partly read files and shows the model start apart", () => {
    const p = presentFolderIndex(
      readFolderIndexProgress({
        ...INDEXING_WIRE,
        partial: {
          count: 1,
          first: [
            "Deck.pptx: 1 embedded object or macro part was not opened (oleObject1.bin); the document's own text was read."
          ]
        },
        durationsMs: { ...INDEXING_WIRE.durationsMs, modelLoad: 12_000 }
      })!,
      "/x/P"
    );
    expect(p.partialCount).toBe(1);
    expect(p.partials[0]!.file).toBe("Deck.pptx");
    expect(p.stages.at(-1)!.durationText).toBe("31 s + 12 s start");
    expect(presentFolderIndex(readFolderIndexProgress(INDEXING_WIRE)!, "/x/P").partials).toEqual(
      []
    );
  });

  it("handles ready, paused, unmeasured ETA and garbage", () => {
    const ready = presentFolderIndex(
      readFolderIndexProgress({
        ...INDEXING_WIRE,
        stage: "ready",
        errors: { count: 0, first: [] }
      })!,
      "/x/P"
    );
    expect(ready.badge).toEqual({ kind: "ready" });
    expect(ready.etaText).toBeNull();
    const paused = presentFolderIndex(
      readFolderIndexProgress({ ...INDEXING_WIRE, stage: "paused" })!,
      "/x/P"
    );
    expect(paused.badge).toEqual({ kind: "paused" });
    expect(paused.isPaused).toBe(true);
    const { durationsMs: _d, ...older } = INDEXING_WIRE;
    const early = presentFolderIndex(
      readFolderIndexProgress({ ...older, etaSeconds: null })!,
      "/x/P"
    );
    expect(early.etaText).toBeNull();
    expect(early.stages[1]!.durationText).toBeNull();
    expect(readFolderIndexProgress({ stage: 3 })).toBeNull();
    expect(formatEta(7)).toBe("about 10 s left");
    expect(formatEta(3 * 3600 + 7 * 60)).toBe("about 3 h 10 min left");
  });

  it("reads the skipped counters and defaults them to zeros for an older runtime", () => {
    const wire = readFolderIndexProgress({
      ...INDEXING_WIRE,
      skipped: {
        cloudOnlyFiles: 212,
        cloudOnlyBytes: 4_200_000_000,
        limitReached: true,
        maxFiles: 5000
      }
    })!;
    expect(wire.skipped).toEqual({
      cloudOnlyFiles: 212,
      cloudOnlyBytes: 4_200_000_000,
      limitReached: true,
      maxFiles: 5000
    });
    const { skipped: _skipped, ...older } = INDEXING_WIRE;
    expect(readFolderIndexProgress(older)!.skipped).toEqual({
      cloudOnlyFiles: 0,
      cloudOnlyBytes: 0,
      limitReached: false,
      maxFiles: 0
    });
  });

  it("derives the status label and the skip notices from the scalar", () => {
    const skipped = { cloudOnlyFiles: 1, cloudOnlyBytes: 9, limitReached: true, maxFiles: 900 };
    const running = presentFolderIndex(readFolderIndexProgress(INDEXING_WIRE)!, "/x/P");
    expect(running.statusLabel).toBeNull();
    expect(running.notices).toEqual([]);

    const ready = presentFolderIndex(
      readFolderIndexProgress({ ...INDEXING_WIRE, stage: "ready", skipped })!,
      "/x/P"
    );
    expect(ready.statusLabel).toBe("Index ready");
    expect(ready.notices).toEqual([
      "1 file is only in the cloud and is not downloaded.",
      "Only the first 900 files are indexed."
    ]);

    const paused = presentFolderIndex(
      readFolderIndexProgress({ ...INDEXING_WIRE, stage: "paused" })!,
      "/x/P"
    );
    expect(paused.statusLabel).toBe("Paused");

    const idle = presentFolderIndex(
      readFolderIndexProgress({ ...INDEXING_WIRE, stage: "idle", skipped })!,
      "/x/P"
    );
    expect(idle.notices).toEqual([]);
  });

  it("formats data sizes in decimal units", () => {
    expect(formatDataSize(512)).toBe("512 B");
    expect(formatDataSize(4_200)).toBe("4.2 KB");
    expect(formatDataSize(412_000_000)).toBe("412 MB");
    expect(formatDataSize(2_400_000_000)).toBe("2.4 GB");
    expect(formatDataSize(2_400_000_000, "de-DE")).toBe("2,4 GB");
  });
});
