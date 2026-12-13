import { describe, expect, it } from "vitest";

import { readDesignPageHistory } from "./design-page-history.js";
import { readDesignPreviews } from "./design-catalog.js";
import { lineageField, readArtifactLineage, sameLineage } from "./artifact-lineage.js";
import { readChatFilesListing } from "../application/artifact-catalog.js";

const wire = {
  source: {
    kind: "chat",
    projectId: "chat-1",
    sessionId: "sess-a",
    ref: "artifacts/x",
    title: "X"
  },
  base: { hash: "a".repeat(64), modifiedAt: 12 },
  target: { kind: "design", projectId: "design-1", sessionId: "sess-d", ref: "artifacts/x" },
  at: "2026-03-04T05:06:07.000Z",
  extra: "ignored"
};

describe("readArtifactLineage", () => {
  it("reads the runtime's record and drops unknown fields", () => {
    expect(readArtifactLineage(wire)).toEqual({
      source: wire.source,
      base: wire.base,
      target: wire.target,
      at: Date.parse(wire.at)
    });
  });

  it("is tolerant: no base, no time, or no usable source or target", () => {
    expect(readArtifactLineage({ ...wire, base: undefined, at: "nope" })).toMatchObject({
      at: 0
    });
    expect(readArtifactLineage({ ...wire, base: { hash: 1 } })?.base).toBeUndefined();
    expect(readArtifactLineage({ ...wire, source: { kind: "ftp" } })).toBeNull();
    expect(readArtifactLineage({ ...wire, target: { kind: "design" } })).toBeNull();
    expect(readArtifactLineage("x")).toBeNull();
    expect(lineageField(null)).toEqual({});
  });

  it("compares by content", () => {
    expect(sameLineage(readArtifactLineage(wire)!, readArtifactLineage({ ...wire })!)).toBe(true);
    expect(sameLineage(readArtifactLineage(wire)!, undefined)).toBe(false);
  });
});

describe("lineage on the wire answers", () => {
  it("is read from listChatFiles entries", () => {
    const listing = readChatFilesListing("sess-d", {
      success: true,
      sessionRoot: "/tmp/s",
      libraryRoot: "/tmp/l",
      entries: [
        { path: "artifacts/x/index.html", area: "session", size: 1, modifiedAt: 2, lineage: wire }
      ]
    });
    expect(listing?.entries[0]?.lineage?.source.kind).toBe("chat");
  });

  it("is read from preview pages and from the start of a page's history", () => {
    const units = readDesignPreviews({
      units: [
        {
          sessionId: "sess-d",
          unit: "artifacts/x",
          modifiedAt: 1,
          pages: [
            { ref: "artifacts/x/index.html", absolutePath: "/tmp/x/index.html", lineage: wire }
          ]
        }
      ]
    });
    expect(units[0]?.pages[0]?.lineage?.target.kind).toBe("design");

    const history = readDesignPageHistory({
      success: true,
      changes: [],
      redo: [],
      start: { id: "lineage", source: "user", kind: "copy", label: "", startedAt: 5, lineage: wire }
    });
    expect(history?.start).toMatchObject({ kind: "copy", lineage: { base: { modifiedAt: 12 } } });
    expect(history?.changes).toEqual([]);
  });
});
