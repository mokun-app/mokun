import { describe, expect, it, vi } from "vitest";

import {
  hubFileUrl,
  hubOpens,
  hubRepository,
  parseHubReference,
  searchHub
} from "./hub-library.js";

const json = (body: unknown, headers: Record<string, string> = {}, status = 200) =>
  new Response(JSON.stringify(body), { status, headers });

describe("parseHubReference", () => {
  it.each([
    ["acme/Finch-4B-GGUF", { repo: "acme/Finch-4B-GGUF" }],
    ["acme/Finch-4B-GGUF:UD-Q4_K_XL", { repo: "acme/Finch-4B-GGUF", version: "UD-Q4_K_XL" }],
    ["https://huggingface.co/acme/Finch-4B-GGUF", { repo: "acme/Finch-4B-GGUF" }],
    ["https://huggingface.co/acme/Finch-4B-GGUF/tree/main?x=1", { repo: "acme/Finch-4B-GGUF" }],
    ["hf.co/acme/Finch-4B-GGUF:Q8_0", { repo: "acme/Finch-4B-GGUF", version: "Q8_0" }]
  ])("reads %s", (text, reference) => {
    expect(parseHubReference(text)).toEqual(reference);
  });

  it.each(["finch 4b", "finch", "https://example.com/acme/finch", "../../etc/passwd", "a/b/c"])(
    "takes %s for words",
    (text) => {
      expect(parseHubReference(text)).toBeNull();
    }
  );
});

describe("searchHub", () => {
  it("shows what a repository is a version of and whether it sees images", async () => {
    const fetch = vi.fn((_url: string) =>
      Promise.resolve(
        json([
          {
            id: "acme/Finch-4B-GGUF",
            baseModels: { relation: "quantized", models: [{ id: "finch-ai/Finch-4B" }] },
            downloads: 1200,
            likes: 30,
            gated: "manual",
            tags: ["gguf", "license:apache-2.0"],
            pipeline_tag: "image-text-to-text"
          },
          { id: "not a repository" }
        ])
      )
    );
    expect(await searchHub("finch", { fetch })).toEqual([
      {
        repo: "acme/Finch-4B-GGUF",
        baseModel: "finch-ai/Finch-4B",
        downloads: 1200,
        likes: 30,
        gated: true,
        images: true,
        license: "apache-2.0"
      }
    ]);
    const query = new URL(fetch.mock.calls[0]![0]).searchParams;
    expect([query.get("search"), query.get("filter"), query.get("sort")]).toEqual([
      "finch",
      "gguf",
      "downloads"
    ]);
  });

  it("tells a busy hub from one that cannot be reached", async () => {
    const busy = () => Promise.resolve(json({}, {}, 429));
    await expect(searchHub("finch", { fetch: busy })).rejects.toMatchObject({ code: "busy" });
    const down = () => Promise.reject(new TypeError("fetch failed"));
    await expect(searchHub("finch", { fetch: down })).rejects.toMatchObject({
      code: "unreachable"
    });
  });
});

describe("hubOpens", () => {
  it.each([
    [200, true],
    [401, false],
    [403, false]
  ])("takes the answer %i for %s", async (status, opens) => {
    const fetch = vi.fn(async (_url: string) => json({}, {}, status));
    await expect(hubOpens("acme/Finch-4B-GGUF", { fetch })).resolves.toBe(opens);
    expect(fetch.mock.calls[0]![0]).toBe(
      "https://huggingface.co/api/models/acme/Finch-4B-GGUF/auth-check"
    );
  });

  it("does not take a busy hub for a no", async () => {
    const fetch = async () => json({}, {}, 429);
    await expect(hubOpens("acme/Finch-4B-GGUF", { fetch })).rejects.toMatchObject({
      code: "busy"
    });
  });
});

describe("hubRepository", () => {
  it("reads every page of the files at one commit", async () => {
    const tree = "https://huggingface.co/api/models/acme/Finch-4B-GGUF/tree/c0ffee";
    const file = (path: string) => ({ type: "file", path, size: 7, lfs: { oid: "ab12" } });
    const answers: Record<string, () => Response> = {
      [`${tree}?recursive=true`]: () =>
        json([file("Q4/Finch-Q4_K_M.gguf"), { type: "directory", path: "Q4", size: 0 }], {
          link: `<${tree}?cursor=2>; rel="next"`
        }),
      [`${tree}?cursor=2`]: () =>
        json([file("Finch-Q8_0.gguf"), { type: "file", path: "README.md", size: 3 }])
    };
    const fetch = (url: string) =>
      Promise.resolve(answers[url]?.() ?? json({ sha: "c0ffee", gated: false }));
    expect(await hubRepository("acme/Finch-4B-GGUF", { fetch })).toEqual({
      repo: "acme/Finch-4B-GGUF",
      commit: "c0ffee",
      gated: false,
      files: [
        { path: "Q4/Finch-Q4_K_M.gguf", size: 7, sha256: "ab12" },
        { path: "Finch-Q8_0.gguf", size: 7, sha256: "ab12" }
      ]
    });
  });

  it("addresses a file at its commit", () => {
    expect(hubFileUrl("acme/Finch-4B-GGUF", "c0ffee", "Q4 new/Finch#1.gguf")).toBe(
      "https://huggingface.co/acme/Finch-4B-GGUF/resolve/c0ffee/Q4%20new/Finch%231.gguf"
    );
  });
});
