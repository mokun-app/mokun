import { describe, expect, it } from "vitest";
import { createSegmentFeed } from "./talk-segment-feed.js";

describe("segment feed", () => {
  it("turns a growing answer into chunks as sentences complete", () => {
    const feed = createSegmentFeed();
    expect(feed.update("The parcel arrives")).toEqual([]);
    const first = feed.update("The parcel arrives on Friday. It ships");
    expect(first.map((fed) => fed.chunk.text)).toEqual(["The parcel arrives on Friday."]);
    expect(first[0]).toMatchObject({ segment: 0, ordinal: 0 });
    const rest = feed.finish();
    expect(rest.map((fed) => fed.chunk.text)).toEqual(["It ships."]);
    expect(rest[0]).toMatchObject({ segment: 0, ordinal: 1 });
  });

  it("starts a new segment when the stream resets between model calls", () => {
    const feed = createSegmentFeed();
    feed.update("Let me look that up. ");
    const closed = feed.update(null);
    expect(closed.map((fed) => fed.chunk.text)).toEqual([]);
    const next = feed.update("Found it. The shelf is empty.");
    expect(next.every((fed) => fed.segment === 1)).toBe(true);
    expect(feed.segments().map((segment) => segment.index)).toEqual([0, 1]);
    expect(feed.segments()[1]?.text).toBe("Found it. The shelf is empty.");
  });

  it("keeps one segment and never re-speaks spoken text when the tail is rewritten", () => {
    const feed = createSegmentFeed();
    const first = feed.update("The ferry leaves at nine. Bring a coat, it gets windy on deck");
    expect(first.map((fed) => fed.chunk.text)).toEqual(["The ferry leaves at nine."]);
    const spokenEnd = first[0]?.chunk.end as number;
    const rewritten = feed.update("The ferry leaves at nine. Bring a warm coat for the deck. ");
    expect(rewritten.map((fed) => fed.chunk.text)).toEqual(["Bring a warm coat for the deck."]);
    expect(rewritten[0]?.chunk.start).toBeGreaterThanOrEqual(spokenEnd);
    expect(rewritten.every((fed) => fed.segment === 0)).toBe(true);
    expect(feed.segments()).toHaveLength(1);
    expect(feed.segments()[0]?.text).toBe(
      "The ferry leaves at nine. Bring a warm coat for the deck. "
    );
  });

  it("indexes the stored text when a rewrite changes what was already spoken", () => {
    const feed = createSegmentFeed();
    feed.update("The ferry leaves at nine. ");
    const text = "The ferry departs at nine sharp! Tickets are on board. ";
    const fed = feed.update(text);
    expect(fed.length).toBeGreaterThan(0);
    for (const { chunk } of fed) {
      expect(text.slice(chunk.start, chunk.end).trim().length).toBeGreaterThan(0);
      expect(chunk.start).toBeGreaterThanOrEqual(25);
    }
    expect(feed.finish().every((entry) => entry.segment === 0)).toBe(true);
  });

  it("forgets everything on reset", () => {
    const feed = createSegmentFeed();
    feed.update("Anything at all.");
    feed.reset();
    expect(feed.segments()).toEqual([]);
  });
});
