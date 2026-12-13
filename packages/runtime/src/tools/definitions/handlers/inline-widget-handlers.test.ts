import { describe, expect, it } from "vitest";

import { handleInlineWidgetTool } from "./inline-widget-handlers.js";

function run(args: Record<string, unknown>) {
  const raw = handleInlineWidgetTool("create_inline_widget", args);
  expect(raw).not.toBeNull();
  return JSON.parse(raw as string) as {
    success: boolean;
    message?: string;
    error?: string;
    inlineWidget?: {
      kind: string;
      items?: Array<{ title: string; imageUrl?: string; linkUrl?: string }>;
    };
  };
}

describe("inline widget image gallery", () => {
  it("keeps valid https image URLs and link URLs", () => {
    const result = run({
      kind: "image-gallery",
      title: "Toucans",
      items: [
        {
          title: "Toco toucan",
          imageUrl: "https://images.unsplash.com/photo-123?w=800",
          linkUrl: "https://unsplash.com/photos/photo-123"
        }
      ]
    });
    expect(result.success).toBe(true);
    expect(result.inlineWidget?.kind).toBe("image-gallery");
    expect(result.inlineWidget?.items?.[0]?.imageUrl).toBe(
      "https://images.unsplash.com/photo-123?w=800"
    );
    expect(result.inlineWidget?.items?.[0]?.linkUrl).toBe("https://unsplash.com/photos/photo-123");
  });

  it("preserves long signed image URLs", () => {
    const token = ["a".repeat(1_200), "b".repeat(1_200), "c".repeat(1_200)].join(".");
    const imageUrl = `https://images-wixmp-ed30a86b8c4ca887773594c2.wixmp.com/f/example/photo.jpg?token=${token}`;
    const result = run({
      kind: "image-gallery",
      title: "Signed URLs",
      items: [{ title: "Patagotitan", imageUrl }]
    });

    expect(result.success).toBe(true);
    expect(result.inlineWidget?.items?.[0]?.imageUrl).toBe(imageUrl);
  });

  it("coerces stringified items JSON (local models)", () => {
    const result = run({
      kind: "image-gallery",
      title: "Cats",
      items: JSON.stringify([
        {
          title: "Cat",
          imageUrl: "https://cdn.example.com/cat.jpg"
        }
      ])
    });
    expect(result.success).toBe(true);
    expect(result.inlineWidget?.items?.[0]?.imageUrl).toBe("https://cdn.example.com/cat.jpg");
  });

  it("promotes https image-extension urls into imageUrl for galleries", () => {
    const result = run({
      kind: "image-gallery",
      title: "Fox",
      items: [{ title: "Fox", url: "https://cdn.example.com/fox.png" }]
    });
    expect(result.success).toBe(true);
    expect(result.inlineWidget?.items?.[0]?.imageUrl).toBe("https://cdn.example.com/fox.png");
  });

  it("rejects absurdly long image URLs instead of truncating them", () => {
    const imageUrl = `https://example.com/${"a".repeat(9_000)}.jpg`;
    const result = run({
      kind: "image-gallery",
      title: "Too long",
      items: [
        { title: "Huge URL", imageUrl },
        { title: "Fallback", imageUrl: "https://example.com/fallback.jpg" }
      ]
    });

    expect(result.success).toBe(true);
    expect(result.inlineWidget?.items?.[0]?.imageUrl).toBeUndefined();
    expect(result.inlineWidget?.items?.[1]?.imageUrl).toBe("https://example.com/fallback.jpg");
  });

  it("drops truncated signed image URLs", () => {
    const result = run({
      kind: "image-gallery",
      title: "Broken signed URL",
      items: [
        {
          title: "Patagotitan",
          imageUrl:
            "https://images-wixmp-ed30a86b8c4ca887773594c2.wixmp.com/f/example/photo.jpg?token=eyJ0eXAiOiJKV1QiLCJhbGciOiJIUzI1NiJ9",
          linkUrl: "https://www.deviantart.com/example/art/patagotitan"
        },
        { title: "Argentinosaurus", imageUrl: "https://example.com/argentinosaurus.jpg" }
      ]
    });

    expect(result.success).toBe(true);
    expect(result.inlineWidget?.items?.[0]?.imageUrl).toBeUndefined();
    expect(result.inlineWidget?.items?.[1]?.imageUrl).toBe(
      "https://example.com/argentinosaurus.jpg"
    );
  });

  it("drops non-https, credentialed, raw-IP, and localhost image URLs", () => {
    const result = run({
      kind: "cards",
      title: "Mixed",
      items: [
        { title: "http", imageUrl: "http://example.com/a.jpg" },
        { title: "data", imageUrl: "data:image/png;base64,AAAA" },
        { title: "file", imageUrl: "file:///etc/passwd" },
        { title: "creds", imageUrl: "https://user:pw@example.com/a.jpg" },
        { title: "ip", imageUrl: "https://192.168.1.1/a.jpg" },
        { title: "local", imageUrl: "https://localhost/a.jpg" },
        { title: "ok", imageUrl: "https://example.com/a.jpg" }
      ]
    });
    expect(result.success).toBe(true);
    const items = result.inlineWidget?.items ?? [];
    expect(items.filter((item) => item.imageUrl).map((item) => item.title)).toEqual(["ok"]);
  });

  it("rejects an image gallery without a single valid image", () => {
    const result = run({
      kind: "image-gallery",
      title: "Broken",
      items: [{ title: "page only", linkUrl: "https://unsplash.com/s/photos/toucan" }]
    });
    expect(result.success).toBe(false);
    expect(result.error).toContain("imageUrl");
  });
});

describe("inline widget replies", () => {
  it("keeps follow-up replies and item replies, trimmed and capped", () => {
    const raw = handleInlineWidgetTool("create_inline_widget", {
      kind: "cards",
      title: "Optionen",
      items: [
        { title: "A", reply: "  Nimm Option A  " },
        { title: "B" },
        { title: "C", reply: "x".repeat(400) }
      ],
      replies: JSON.stringify([
        "Mehr Details",
        "Mehr Details",
        "",
        "Vergleich als Tabelle",
        "4",
        "5",
        "6"
      ])
    });
    const parsed = JSON.parse(raw as string) as {
      success: boolean;
      inlineWidget: { items: Array<{ reply?: string }>; replies?: string[] };
    };
    expect(parsed.success).toBe(true);
    expect(parsed.inlineWidget.items[0]?.reply).toBe("Nimm Option A");
    expect(parsed.inlineWidget.items[1]?.reply).toBeUndefined();
    expect(parsed.inlineWidget.items[2]?.reply).toHaveLength(200);
    // Deduplicated, empties dropped, at most four buttons.
    expect(parsed.inlineWidget.replies).toEqual([
      "Mehr Details",
      "Vergleich als Tabelle",
      "4",
      "5"
    ]);
  });

  it("omits replies when none are given", () => {
    const result = run({ kind: "checklist", title: "Todo", items: [{ title: "a" }] });
    expect(result.inlineWidget).not.toHaveProperty("replies");
  });
});

describe("inline widget chart", () => {
  it("normalizes the chart spec from local-model shapes", () => {
    const raw = handleInlineWidgetTool("create_inline_widget", {
      kind: "chart",
      title: "Umsatz",
      chart: JSON.stringify({
        kind: "column",
        labels: ["Q1", "Q2"],
        series: [{ name: "2026", values: ["12", 15] }],
        unit: "€"
      })
    });
    const parsed = JSON.parse(raw as string) as {
      success: boolean;
      inlineWidget: { kind: string; chart: { type: string; categories: string[]; unit?: string } };
    };
    expect(parsed.success).toBe(true);
    expect(parsed.inlineWidget.chart).toMatchObject({
      type: "bar",
      categories: ["Q1", "Q2"],
      unit: "€"
    });
    // The model reads the spec, never drawing markup.
    expect(raw).not.toContain("<svg");
  });

  it("refuses a chart without usable numbers or with a file reference", () => {
    const bad = run({ kind: "chart", title: "Leer", chart: { type: "radar" } });
    expect(bad.success).toBe(false);
    expect(bad.error).toMatch(/^chart rejected:/);
    const fromFile = run({
      kind: "chart",
      title: "Datei",
      chart: { type: "bar", from: "data.csv" }
    });
    expect(fromFile.success).toBe(false);
    expect(fromFile.error).toMatch(/inline numbers/);
  });
});

describe("inline widget without content", () => {
  it.each([
    ["table", { columns: [{ key: "a", label: "A" }], rows: [] }, "rows[]"],
    ["metric-strip", { metrics: [] }, "metrics[]"],
    ["cards", { items: [] }, "items[]"],
    ["checklist", {}, "items[]"],
    ["timeline", { items: "[]" }, "items[]"]
  ])("rejects an empty %s and names the missing field", (kind, extra, field) => {
    const result = run({ kind, title: "T", ...extra });
    expect(result.success).toBe(false);
    expect(result.error).toContain(`${kind} rejected`);
    expect(result.error).toContain(field);
    expect((result as { retryable?: boolean }).retryable).toBe(true);
  });

  it("accepts a table that carries rows", () => {
    const result = run({
      kind: "table",
      title: "T",
      columns: [{ key: "a", label: "A" }],
      rows: [{ a: "1" }]
    });
    expect(result.success).toBe(true);
  });
});
