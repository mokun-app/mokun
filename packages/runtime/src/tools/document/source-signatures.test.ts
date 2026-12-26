import { describe, expect, it } from "vitest";

import { detectDocumentMediaType } from "./source-signatures.js";

describe("document source signatures", () => {
  it("detects common opaque formats from bytes instead of trusting extensions", () => {
    expect(detectDocumentMediaType(Buffer.from([0x50, 0x4b, 0x03, 0x04]))).toBe("application/zip");
    expect(detectDocumentMediaType(Buffer.from("SQLite format 3\0", "binary"))).toBe(
      "application/vnd.sqlite3"
    );
    expect(detectDocumentMediaType(Buffer.from("plain text", "utf8"))).toBe("text/plain");
  });
});
