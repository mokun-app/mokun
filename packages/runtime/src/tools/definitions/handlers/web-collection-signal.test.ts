import { describe, expect, it } from "vitest";

import {
  applySchemaMetricAliases,
  capturedCollectFields,
  dedupeWebCollectRecords,
  lowSignalShare,
  declaredCollectFields,
  recordIsLowSignal,
  type WebCollectRecord
} from "./web-tool-handlers.js";

function rec(partial: Partial<WebCollectRecord>): WebCollectRecord {
  return {
    id: "1",
    source_url: "https://example.com",
    kind: "paragraph",
    text: "",
    ...partial
  };
}

describe("web_collect low-signal detection", () => {
  it("treats navigation chrome links as low signal", () => {
    expect(recordIsLowSignal(rec({ kind: "link", text: "Login" }))).toBe(true);
    expect(recordIsLowSignal(rec({ kind: "link", text: "POSTS" }))).toBe(true);
    expect(recordIsLowSignal(rec({ kind: "link", text: "Collections" }))).toBe(true);
    expect(recordIsLowSignal(rec({ kind: "list_item", text: "87 Posts 81 Followers" }))).toBe(
      false
    );
  });

  it("keeps substantive content as high signal", () => {
    const real = rec({
      kind: "paragraph",
      text: "Sonnenuntergang über den Dächern der Altstadt, aufgenommen mit 35mm."
    });
    expect(recordIsLowSignal(real)).toBe(false);
  });

  it("flags a collection dominated by site chrome", () => {
    const chrome = [
      rec({ kind: "link", text: "Login" }),
      rec({ kind: "link", text: "POSTS" }),
      rec({ kind: "link", text: "COLLECTIONS" }),
      rec({ kind: "link", text: "Sign up" }),
      rec({ kind: "paragraph", text: "A genuine caption that survived the scrape." })
    ];
    expect(lowSignalShare(chrome)).toBeGreaterThanOrEqual(0.6);
  });

  it("does not flag a healthy dataset", () => {
    const healthy = Array.from({ length: 10 }, (_, i) =>
      rec({ kind: "paragraph", text: `Detailed post caption number ${i + 1} with real content.` })
    );
    expect(lowSignalShare(healthy)).toBeLessThan(0.6);
  });

  it("never flags structured post records as low signal", () => {
    expect(
      recordIsLowSignal(
        rec({ kind: "post", text: "", url: "https://x/p/1", metrics: { likes: 24 } })
      )
    ).toBe(false);
    expect(recordIsLowSignal(rec({ metrics: { likes: 0, comments: 0, shares: 0 } }))).toBe(false);
  });
});

describe("declared field completeness", () => {
  it("splits declared fields into content properties and metrics, in any language", () => {
    const { fields, metricFields } = declaredCollectFields(["Likes", "Preis", "image_url"], {
      metric_order: ["Likes", "Kommentare"]
    });
    expect(fields).toEqual(["Likes", "Preis", "image_url", "Kommentare"]);
    expect(metricFields).toEqual(["Likes", "Preis", "Kommentare"]);
    expect(declaredCollectFields([], undefined)).toEqual({ fields: [], metricFields: [] });
  });

  it("reports which declared fields at least one record carries", () => {
    const records: WebCollectRecord[] = [
      rec({
        kind: "post",
        url: "https://x/p/1",
        image_url: "https://x/a.jpg",
        metrics: { likes: 4 }
      })
    ];
    const captured = capturedCollectFields(["likes", "comments", "image_url", "title"], records);
    expect(captured).toEqual(["likes", "image_url"]);
  });
});

describe("cross-page dedupe", () => {
  it("removes records that share a permalink across pages", () => {
    const records: WebCollectRecord[] = [
      rec({ kind: "post", url: "https://x/p/1", metrics: { likes: 1 } }),
      rec({ kind: "post", url: "https://x/p/2", metrics: { likes: 2 } }),
      rec({ kind: "post", url: "https://x/p/1", metrics: { likes: 1 } })
    ];
    const deduped = dedupeWebCollectRecords(records);
    expect(deduped).toHaveLength(2);
    expect(deduped.map((r) => r.url)).toEqual(["https://x/p/1", "https://x/p/2"]);
  });

  it("falls back to a text signature when no url/image is present", () => {
    const records: WebCollectRecord[] = [
      rec({ kind: "paragraph", text: "A unique caption." }),
      rec({ kind: "paragraph", text: "A unique caption." }),
      rec({ kind: "paragraph", text: "A different caption." })
    ];
    expect(dedupeWebCollectRecords(records)).toHaveLength(2);
  });
});

describe("schema-driven metric aliasing", () => {
  it("renames positional engagement keys per schema.metric_order", () => {
    const records: WebCollectRecord[] = [
      rec({ kind: "post", url: "https://x/p/1", metrics: { likes: 5, comments: 2, shares: 1 } })
    ];
    const aliased = applySchemaMetricAliases(records, {
      metric_order: ["likes", "comments", "reposts"]
    });
    expect(aliased[0]?.metrics).toEqual({ likes: 5, comments: 2, reposts: 1 });
  });

  it("is a no-op without a usable schema", () => {
    const records: WebCollectRecord[] = [rec({ metrics: { likes: 5 } })];
    expect(applySchemaMetricAliases(records, undefined)).toBe(records);
    expect(applySchemaMetricAliases(records, { foo: "bar" })).toBe(records);
  });
});
