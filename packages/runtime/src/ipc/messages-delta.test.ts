import { describe, expect, it } from "vitest";
import {
  MAX_MESSAGE_DELTA_UPSERTS,
  applyMessagesDelta,
  diffMessagesDelta,
  diffMessagesDeltaDetailed
} from "./messages-delta.js";
import { applyTranscriptViewport } from "./transcript-viewport.js";

function msg(id: string, order: number, text = id) {
  return { id, order, role: "assistant" as const, text, createdAt: order };
}

describe("messages-delta", () => {
  it("returns empty upsert when arrays are reference-equal", () => {
    const messages = [msg("a", 1)];
    expect(diffMessagesDelta(messages, messages)).toEqual({ upsert: [] });
  });

  it("diffs an append as a single upsert", () => {
    const a = msg("a", 1);
    const b = msg("b", 2);
    const previous = [a];
    const next = [a, b];
    expect(diffMessagesDelta(previous, next)).toEqual({ upsert: [b] });
  });

  it("diffs an in-place replace when the same id gets a new object", () => {
    const a = msg("a", 1, "old");
    const a2 = msg("a", 1, "new");
    const previous = [a];
    const next = [a2];
    expect(diffMessagesDelta(previous, next)).toEqual({ upsert: [a2] });
  });

  it("includes removeIds when messages disappear", () => {
    const a = msg("a", 1);
    const b = msg("b", 2);
    expect(diffMessagesDelta([a, b], [a])).toEqual({
      upsert: [],
      removeIds: ["b"]
    });
  });

  it("returns null when surviving ids are reordered", () => {
    const a = msg("a", 1);
    const b = msg("b", 2);
    expect(diffMessagesDelta([a, b], [b, a])).toBeNull();
    expect(diffMessagesDeltaDetailed([a, b], [b, a]).refuseReason).toBe("reorder");
  });

  it("returns null when the upsert batch is too large", () => {
    const previous: ReturnType<typeof msg>[] = [];
    const next = Array.from({ length: MAX_MESSAGE_DELTA_UPSERTS + 1 }, (_, i) =>
      msg(`m${i}`, i + 1)
    );
    expect(diffMessagesDelta(previous, next)).toBeNull();
    expect(diffMessagesDeltaDetailed(previous, next).refuseReason).toBe("upsert_cap");
  });

  it("applyMessagesDelta merges upserts by id and order", () => {
    const a = msg("a", 1);
    const c = msg("c", 3);
    const b = msg("b", 2);
    const merged = applyMessagesDelta([a, c], { upsert: [b] });
    expect(merged.map((m) => m.id)).toEqual(["a", "b", "c"]);
  });

  it("applyMessagesDelta removes then upserts", () => {
    const a = msg("a", 1);
    const b = msg("b", 2);
    const b2 = msg("b", 2, "updated");
    const merged = applyMessagesDelta([a, b], {
      upsert: [b2],
      removeIds: ["a"]
    });
    expect(merged).toEqual([b2]);
  });

  describe("with a wire window", () => {
    const older = { olderAvailable: true };
    const rows = (from: number, to: number) =>
      Array.from({ length: to - from + 1 }, (_, i) => msg(`m${from + i}`, from + i));

    it("does not remove the row that slid out of a count-limited viewport", () => {
      const all = rows(1, 130);
      const previous = applyTranscriptViewport(all.slice(0, 129) as never, 120);
      const added = msg("m130", 130);
      const next = applyTranscriptViewport([...all.slice(0, 129), added] as never, 120);
      expect(next.olderAvailable).toBe(true);
      expect(previous.messages[0]).toMatchObject({ id: "m10" });
      expect(next.messages[0]).toMatchObject({ id: "m11" });

      const delta = diffMessagesDelta(previous.messages, next.messages, {
        olderAvailable: next.olderAvailable
      });
      expect(delta).toEqual({ upsert: [added] });
    });

    it("does not remove rows a byte-budget shrink dropped", () => {
      const previous = rows(1, 200);
      const next = previous.slice(150);
      const delta = diffMessagesDelta(previous, next, older);
      expect(delta).toEqual({ upsert: [] });
    });

    it("expresses a rewind of many rows as removals, never a full-frame fallback", () => {
      const previous = rows(1, 300);
      const next = previous.slice(0, 20);
      const result = diffMessagesDeltaDetailed(previous, next);
      expect(result.refuseReason).toBeUndefined();
      expect(result.delta?.removeIds).toHaveLength(280);
      expect(result.delta?.upsert).toEqual([]);
    });

    it("still removes a row deleted inside the window", () => {
      const previous = rows(1, 10);
      const next = previous.filter((m) => m.id !== "m6");
      expect(diffMessagesDelta(previous, next, older)).toEqual({
        upsert: [],
        removeIds: ["m6"]
      });
    });

    it("still removes a rewound tail while older rows exist", () => {
      const previous = rows(1, 10);
      const next = previous.slice(3, 7);
      expect(diffMessagesDelta(previous, next, older)).toEqual({
        upsert: [],
        removeIds: ["m8", "m9", "m10"]
      });
    });

    it("removes the first row of a session that has no older rows", () => {
      const previous = rows(1, 5);
      const next = previous.slice(1);
      expect(diffMessagesDelta(previous, next, { olderAvailable: false })).toEqual({
        upsert: [],
        removeIds: ["m1"]
      });
    });

    it("keeps an absent row removed when the window has no row to bound by", () => {
      expect(diffMessagesDelta(rows(1, 2), [], older)).toEqual({
        upsert: [],
        removeIds: ["m1", "m2"]
      });
    });
  });
});

describe("messages delta round trip", () => {
  const row = (id: string, order: number, text = id) => ({ id, order, text });
  const base = [row("a", 1), row("b", 3), row("c", 5)];
  const [a, b, c] = base as [(typeof base)[0], (typeof base)[0], (typeof base)[0]];

  it.each([
    ["append", [a, b, c, row("d", 7)]],
    ["insert between", [a, row("x", 2), b, c]],
    ["insert first", [row("x", 0), a, b, c]],
    ["update in place", [a, row("b", 3, "edited"), c]],
    ["removal", [a, c]],
    ["removal, update and insert", [row("a", 1, "edited"), row("x", 4), c]],
    ["empty", []]
  ])("%s", (_name, next) => {
    const delta = diffMessagesDelta(base, next);
    expect(applyMessagesDelta(base, delta!)).toStrictEqual(next);
  });

  it.each([
    ["moved rows", [b, a, c]],
    ["a new row placed against its order", [a, row("x", 9), b, c]],
    ["a new row before one of the same order", [a, row("x", 3), b, c]]
  ])("refuses %s", (_name, next) => {
    expect(diffMessagesDeltaDetailed(base, next).refuseReason).toBe("reorder");
  });

  it("keeps the rows a paging window slid past, ahead of the new window", () => {
    const next = [b, c, row("d", 7)];
    const delta = diffMessagesDelta(base, next, { olderAvailable: true });
    expect(applyMessagesDelta(base, delta!)).toStrictEqual([a, ...next]);
  });

  it("counts a row without an order as the last", () => {
    const loose = { id: "loose" } as { id: string; order: number };
    const merged = applyMessagesDelta([a, loose], { upsert: [row("x", 7)] });
    expect(merged.map((message) => message.id)).toEqual(["a", "x", "loose"]);
  });
});
