import { describe, expect, it } from "vitest";

import { readChatFilesListing } from "../application/artifact-catalog.js";
import {
  lineageFactsField,
  readArtifactLineageFacts,
  sameLineageFacts
} from "./artifact-lineage.js";
import { readDesignPreviews } from "./design-catalog.js";

const copyTarget = { kind: "code", ref: ".mokun/design-handoff/shop/pages/home", path: "/app" };

const facts = {
  sourceNewer: { modifiedAt: 99 },
  copiesNewer: [
    { target: copyTarget, modifiedAt: 7 },
    { target: { kind: "ftp" }, modifiedAt: 8 }
  ],
  unknown: true
};

describe("lineage facts", () => {
  it("reads what is usable and drops the rest", () => {
    expect(readArtifactLineageFacts(facts)).toEqual({
      sourceNewer: { modifiedAt: 99 },
      copiesNewer: [{ target: copyTarget, modifiedAt: 7 }]
    });
    expect(readArtifactLineageFacts({ sourceGone: true })).toEqual({ sourceGone: true });
  });

  it("is tolerant: empty, malformed or absent facts are no facts", () => {
    expect(readArtifactLineageFacts({})).toBeNull();
    expect(
      readArtifactLineageFacts({ sourceNewer: { modifiedAt: "x" }, sourceGone: 1 })
    ).toBeNull();
    expect(readArtifactLineageFacts("x")).toBeNull();
    expect(lineageFactsField(undefined)).toEqual({});
    const same = readArtifactLineageFacts(facts);
    expect(sameLineageFacts(same ?? undefined, readArtifactLineageFacts(facts) ?? undefined)).toBe(
      true
    );
  });

  it("is read from listChatFiles entries and preview pages", () => {
    const listing = readChatFilesListing("sess-d", {
      success: true,
      sessionRoot: "/tmp/s",
      libraryRoot: "/tmp/l",
      entries: [
        {
          path: "artifacts/x/index.html",
          area: "session",
          size: 1,
          modifiedAt: 2,
          lineageFacts: facts
        }
      ]
    });
    expect(listing?.entries[0]?.lineageFacts?.sourceNewer).toEqual({ modifiedAt: 99 });
    const units = readDesignPreviews({
      units: [
        {
          sessionId: "s",
          unit: "artifacts/x",
          modifiedAt: 1,
          pages: [
            {
              ref: "artifacts/x/index.html",
              absolutePath: "/tmp/x/index.html",
              lineageFacts: { sourceGone: true }
            }
          ]
        }
      ]
    });
    expect(units[0]?.pages[0]?.lineageFacts).toEqual({ sourceGone: true });
  });
});
