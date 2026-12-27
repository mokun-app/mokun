import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { StoreMessage } from "../../contracts/store-message.js";
import { migrateTurnPresentations } from "./turn-presentation-migrate.js";

const fixture = JSON.parse(
  readFileSync(
    new URL("../../../../../contracts/legacy-session-backfill.json", import.meta.url),
    "utf8"
  )
) as { stored: StoreMessage[]; migrated: StoreMessage[] };

describe("restoring a chat stored before rows carried their presentation", () => {
  it("yields what the shared fixture pins for every client", () => {
    expect(migrateTurnPresentations(fixture.stored).messages).toEqual(fixture.migrated);
  });

  it("changes nothing the second time", () => {
    const again = migrateTurnPresentations(fixture.migrated);
    expect(again.changed).toBe(false);
    expect(again.messages).toEqual(fixture.migrated);
  });

  it("leaves every text the model history is built from as stored", () => {
    const texts = (rows: StoreMessage[]) => rows.map((row) => [row.id, row.text, row.modelText]);
    expect(texts(fixture.migrated)).toEqual(texts(fixture.stored));
  });
});

const toolRow = (extra: Partial<StoreMessage>): StoreMessage => ({
  id: "t1",
  order: 1,
  role: "tool",
  text: "",
  createdAt: 1_700_000_000_000,
  toolName: "deep_research",
  toolCallId: "call-1",
  citations: [{ url: "https://garden.example/beds", title: "Raised beds", snippet: "{raw}" }],
  ...extra
});

const restored = (row: StoreMessage) =>
  migrateTurnPresentations([row]).messages[0]?.presentation?.detail;

describe("the pages of a stored web row", () => {
  it("lists the citations beside a research body that names no page", () => {
    const presentation = {
      kind: "tool" as const,
      phase: "completed" as const,
      title: "Did deep research",
      summary: "",
      icon: "web" as const,
      detail: { findings: ["A heap needs layers."] }
    };
    const detail = restored(toolRow({ presentation }));
    expect(detail?.findings).toEqual(["A heap needs layers."]);
    expect(detail?.list?.records.map((record) => record.url)).toEqual([
      "https://garden.example/beds"
    ]);
    // Structured data is not an excerpt a person reads.
    expect(detail?.list?.records[0]).not.toHaveProperty("snippet");
  });

  it("keeps a fetched page's own text and lists nothing over it", () => {
    const presentation = {
      kind: "tool" as const,
      phase: "completed" as const,
      title: "Fetched page",
      summary: "",
      icon: "web" as const,
      detail: { output: { preview: "Layer green and brown.", truncated: false } }
    };
    const detail = restored(toolRow({ toolName: "web_fetch", presentation }));
    expect(detail?.output?.preview).toBe("Layer green and brown.");
    expect(detail?.list).toBeUndefined();
  });

  it("lists nothing for a failed row or a row that is no web row", () => {
    expect(restored(toolRow({ isError: true }))?.list).toBeUndefined();
    expect(restored(toolRow({ toolName: "workspace_read" }))?.list).toBeUndefined();
  });
});
