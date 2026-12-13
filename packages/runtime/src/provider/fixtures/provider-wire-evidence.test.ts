import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

type EvidenceFixture = {
  schemaVersion: number;
  redaction: Record<string, string>;
  replays: Array<{
    id: string;
    roles: string[];
    messageCount: number;
    toolCount: number;
    payloadBytes: Record<string, number>;
    validation: { result: string };
    image?: { count: number; encodedBytesObserved: number; bytes: string };
  }>;
  baseline: {
    providerRejectionCounts: { status: string; knownLayoutRejections: number };
    streamRetries: { status: string; value: number | null };
    promptBytes: { status: string; observedPayloadBytes: number[] };
    cacheReuse: { status: string; value: number | null };
  };
};

function loadFixture(): EvidenceFixture {
  const text = readFileSync(new URL("./provider-wire-evidence.json", import.meta.url), "utf8");
  return JSON.parse(text) as EvidenceFixture;
}

describe("provider wire evidence fixture", () => {
  it("contains only redacted structural evidence", () => {
    const fixture = loadFixture();

    expect(fixture.schemaVersion).toBe(1);
    expect(fixture.redaction.content).toBe("omitted");
    expect(fixture.redaction.secrets).toBe("omitted");
    expect(fixture.redaction.imageBytes).toBe("omitted");
    expect(JSON.stringify(fixture)).not.toMatch(/sk-[A-Za-z0-9]{12,}|AIza[A-Za-z0-9_-]{20,}/);
    expect(JSON.stringify(fixture)).not.toContain("data:image/");
  });

  it("covers the strict layout, payload pressure, and image transport replays", () => {
    const fixture = loadFixture();
    const ids = fixture.replays.map((replay) => replay.id);

    expect(ids).toEqual([
      "strict-local-mid-history-system",
      "payload-pressure-97-messages",
      "payload-pressure-99-messages",
      "image-transport-pressure"
    ]);
    expect(fixture.replays[0]?.roles).toContain("system");
    expect(fixture.replays[0]?.validation.result).toBe("rejected-by-provider");
    expect(fixture.replays[3]?.image?.bytes).toBe("omitted");
    expect(fixture.replays[3]?.image?.encodedBytesObserved).toBe(823000);
  });

  it("does not claim unavailable retry or cache measurements", () => {
    const { baseline } = loadFixture();

    expect(baseline.providerRejectionCounts.knownLayoutRejections).toBe(1);
    expect(baseline.streamRetries).toMatchObject({ status: "blocked", value: null });
    expect(baseline.cacheReuse).toMatchObject({ status: "blocked", value: null });
    expect(baseline.promptBytes.observedPayloadBytes).toContain(823000);
  });
});
