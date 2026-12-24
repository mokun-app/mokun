import { describe, expect, it } from "vitest";
import {
  formatErrorEnvelope,
  formatListingEnvelope,
  formatToolResultEnvelope,
  listingPayloadFromEnvelope,
  parseToolResultEnvelope,
  summarizeToolResultEnvelope
} from "./tool-result-envelope.js";
import { renderBasePhrase } from "../../agent/presentation/display-catalog/render-phrase.js";

describe("tool-result-envelope", () => {
  it("round-trips listing envelopes", () => {
    const raw = formatListingEnvelope("src", ["index.ts", "lib"], {
      totalEntries: 2,
      truncated: false
    });
    const parsed = parseToolResultEnvelope(raw);
    expect(parsed?.ok).toBe(true);
    expect(parsed?.kind).toBe("listing");
    expect(parsed?.path).toBe("src");
    const listing = listingPayloadFromEnvelope(parsed!);
    expect(listing?.entries.map((e) => e.path)).toEqual(["src/index.ts", "src/lib"]);
    expect(renderBasePhrase(summarizeToolResultEnvelope(parsed!))).toBe("Listed src (2 entries)");
  });

  it("formats error envelopes", () => {
    const raw = formatErrorEnvelope("not_found", "missing.ts", "File does not exist");
    const parsed = parseToolResultEnvelope(raw);
    expect(parsed?.ok).toBe(false);
    expect(parsed?.kind).toBe("not_found");
    expect(renderBasePhrase(summarizeToolResultEnvelope(parsed!))).toBe(
      "Failed: Not found missing.ts: File does not exist"
    );
  });

  it("rejects non-envelope JSON", () => {
    expect(parseToolResultEnvelope('{"success":true}')).toBeNull();
    expect(parseToolResultEnvelope("plain text")).toBeNull();
  });

  it("supports generic envelopes", () => {
    const raw = formatToolResultEnvelope({ ok: true, kind: "text", result: "hello" });
    expect(parseToolResultEnvelope(raw)?.result).toBe("hello");
  });
});
