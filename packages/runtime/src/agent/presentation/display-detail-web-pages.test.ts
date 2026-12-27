import { describe, expect, it } from "vitest";

import { deriveStepDetail } from "./display-detail.js";
import { migrateTurnPresentations } from "./turn-presentation-migrate.js";
import type { StoreMessage } from "../../contracts/store-message.js";

const derive = (toolName: string, output: string, args: Record<string, unknown>) =>
  deriveStepDetail({ toolName, output, args, failed: false });

describe("web tool rows list their pages", () => {
  it("shows a fetched page's text directly, with no list in front of it", () => {
    const detail = derive("web_fetch", "# Compost basics\n\nA heap needs layers.", {
      url: "https://garden.example/compost"
    });
    expect(detail?.list).toBeUndefined();
    expect(detail?.output?.preview).toContain("A heap needs layers.");
    expect(detail?.output?.rawLabel).toBeUndefined();
  });

  it("lists a collection's pages and says why one failed", () => {
    const detail = derive(
      "web_collect",
      JSON.stringify({
        record_count: 3,
        pages: [
          { url: "https://garden.example/beds", title: "Raised beds" },
          { url: "https://garden.example/soil", error: "HTTP 503" }
        ]
      }),
      {}
    );
    expect(detail?.list?.records).toEqual([
      {
        title: "Raised beds",
        url: "https://garden.example/beds",
        site: "garden.example",
        fields: [expect.objectContaining({ value: "https://garden.example/beds" })]
      },
      expect.objectContaining({
        title: "https://garden.example/soil",
        fields: [
          expect.objectContaining({ value: "https://garden.example/soil" }),
          expect.objectContaining({ value: "HTTP 503" })
        ]
      })
    ]);
    expect(detail?.facts?.map((fact) => fact.value)).toEqual(["3"]);
  });

  it("names a download by the saved file and keeps the address as a fact", () => {
    const url = "https://garden.example/files/seed-guide.pdf";
    const detail = derive(
      "download_file",
      JSON.stringify({ success: true, path: "uploads/seed-guide.pdf", url, http_status: 200 }),
      { url }
    );
    expect(detail?.list?.records).toEqual([
      { title: "seed-guide.pdf", url, site: "garden.example" }
    ]);
    expect(detail?.facts?.map((fact) => fact.value)).toContain(url);
  });

  it("still says which pages failed when a whole collection did", () => {
    const detail = deriveStepDetail({
      toolName: "web_collect",
      output: JSON.stringify({
        success: false,
        error: "none of the URLs could be fetched",
        pages: [{ url: "https://garden.example/soil", error: "HTTP 503" }]
      }),
      args: {},
      failed: true
    });
    expect(detail?.list?.records[0]?.fields?.map((field) => field.value)).toContain("HTTP 503");
    expect(detail?.failure).toBeTruthy();
  });

  it("lists a research run's sources and findings", () => {
    const detail = derive(
      "deep_research",
      [
        "Deep research complete: 2 round(s), 2 sources read.",
        "Sources:",
        "[S1] Composting basics — https://garden.example/compost",
        "[S2] Raised bed layouts — https://garden.example/beds",
        "",
        "Key findings per source (trimmed to a fair share each):",
        "### S1 · garden.example",
        "A heap needs green and brown layers.",
        "### S2 · garden.example",
        "Cedar lasts longer than pine."
      ].join("\n"),
      { topic: "Compost" }
    );
    expect(detail?.list?.records.map((record) => record.url)).toEqual([
      "https://garden.example/compost",
      "https://garden.example/beds"
    ]);
    expect(detail?.findings).toEqual([
      "A heap needs green and brown layers.",
      "Cedar lasts longer than pine."
    ]);
  });
});

describe("restored web tool rows", () => {
  it("get the page list the live row would have had", () => {
    const url = "https://garden.example/files/guide.pdf";
    const rows = [
      { id: "u1", order: 1, role: "user", text: "Save it", createdAt: 1 },
      {
        id: "a1",
        order: 2,
        role: "assistant",
        text: "",
        createdAt: 2,
        toolCalls: [
          {
            id: "c1",
            type: "function",
            function: { name: "download_file", arguments: JSON.stringify({ url }) }
          }
        ]
      },
      {
        id: "t1",
        order: 3,
        role: "tool",
        toolName: "download_file",
        toolCallId: "c1",
        text: JSON.stringify({ success: true, path: "uploads/guide.pdf", url }),
        createdAt: 3
      }
    ] as StoreMessage[];
    const { messages } = migrateTurnPresentations(rows);
    const row = messages.find((message) => message.id === "t1");
    expect(row?.presentation?.detail?.list?.records[0]).toMatchObject({ title: "guide.pdf", url });
  });
});
