import { afterEach, describe, expect, it, vi } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";
import { searchDuckDuckGo } from "./web-search-backends.js";
import { searchExa } from "./web-search-exa.js";
import { WebSearch } from "./web-search.js";

const CHALLENGE_PAGE =
  '<html><body><div class="anomaly-modal">Select all squares</div></body></html>';
const EMPTY_PAGE = '<html><body><div class="no-results">No results.</div></body></html>';
const HIT_PAGE =
  '<div class="result"><a rel="nofollow" class="result__a" href="https://example.com/a">Alpha</a>' +
  '<a class="result__snippet">About alpha</a></div>';

function exaBody(result: unknown): string {
  return `event: message\ndata: ${JSON.stringify({ result })}\n\n`;
}

const EXA_RATE_LIMITED = exaBody({
  _meta: { "ai.exa/rateLimited": true },
  content: [{ type: "text", text: "Quota used up for this endpoint." }],
  isError: true
});
const EXA_EMPTY = exaBody({ content: [{ type: "text", text: '{"results": []}' }] });

function stubEngines(duck: () => Response, exa: () => Response): void {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockImplementation(async (url: string) => (url.includes("exa.ai") ? exa() : duck()))
  );
}

function newSearch(): WebSearch {
  return new WebSearch({
    workspaceRoot: makeTempDirSync("mokun-engine-outcome-"),
    backend: "duckduckgo"
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("engine answers versus engine failures", () => {
  it("treats DuckDuckGo's 202 challenge as no answer", async () => {
    stubEngines(
      () => new Response(CHALLENGE_PAGE, { status: 202 }),
      () => new Response("", { status: 500 })
    );
    expect(await searchDuckDuckGo("alpha", 5)).toBeNull();
  });

  it("treats a 200 page without a result list or an empty-page marker as no answer", async () => {
    stubEngines(
      () => new Response(CHALLENGE_PAGE, { status: 200 }),
      () => new Response("", { status: 500 })
    );
    expect(await searchDuckDuckGo("alpha", 5)).toBeNull();
  });

  it("treats DuckDuckGo's own empty page as an answer with no hits", async () => {
    stubEngines(
      () => new Response(EMPTY_PAGE, { status: 200 }),
      () => new Response("", { status: 500 })
    );
    expect(await searchDuckDuckGo("alpha", 5)).toEqual([]);
  });

  it("treats Exa's rate-limit payload as no answer, not as zero hits", async () => {
    stubEngines(
      () => new Response("", { status: 500 }),
      () => new Response(EXA_RATE_LIMITED, { status: 200 })
    );
    expect(await searchExa("alpha", 5)).toBeNull();
  });

  it("treats an Exa text payload with no result blocks as no answer", async () => {
    stubEngines(
      () => new Response("", { status: 500 }),
      () => new Response(exaBody({ content: [{ type: "text", text: "Try again later." }] }))
    );
    expect(await searchExa("alpha", 5)).toBeNull();
  });

  it("keeps an Exa JSON answer with an empty list as zero hits", async () => {
    stubEngines(
      () => new Response("", { status: 500 }),
      () => new Response(EXA_EMPTY, { status: 200 })
    );
    expect(await searchExa("alpha", 5)).toEqual([]);
  });
});

describe("WebSearch with failing engines", () => {
  it("fails over from a challenged first engine to the next one", async () => {
    stubEngines(
      () => new Response(CHALLENGE_PAGE, { status: 202 }),
      () =>
        new Response(
          exaBody({
            content: [
              {
                type: "text",
                text: "Title: Beta\nURL: https://example.org/b\nHighlights:\nAbout beta"
              }
            ]
          })
        )
    );
    const result = await newSearch().search("beta release");
    expect(result.success).toBe(true);
    expect(result.results?.map((r) => r.url)).toEqual(["https://example.org/b"]);
  });

  it("reports unreachable engines as a failure, not as an empty list", async () => {
    stubEngines(
      () => new Response(CHALLENGE_PAGE, { status: 202 }),
      () => new Response(EXA_RATE_LIMITED, { status: 200 })
    );
    const result = await newSearch().search("gamma release");
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/no search backend answered/);
  });

  it("says in the empty answer that one engine did not answer", async () => {
    stubEngines(
      () => new Response(EMPTY_PAGE, { status: 200 }),
      () => new Response(EXA_RATE_LIMITED, { status: 200 })
    );
    const result = await newSearch().search("delta release");
    expect(result.success).toBe(true);
    expect(result.results).toEqual([]);
    expect(result.emptyNote).toContain("1 of 2 search engines did not answer");
  });

  it("says plainly that nothing was found when every engine answered", async () => {
    stubEngines(
      () => new Response(EMPTY_PAGE, { status: 200 }),
      () => new Response(EXA_EMPTY, { status: 200 })
    );
    const result = await newSearch().search("epsilon release");
    expect(result.results).toEqual([]);
    expect(result.emptyNote).toMatch(/^No engine found a result/);
  });

  it("returns hits from a healthy engine without an empty note", async () => {
    stubEngines(
      () => new Response(HIT_PAGE, { status: 200 }),
      () => new Response(EXA_RATE_LIMITED, { status: 200 })
    );
    const result = await newSearch().search("zeta release");
    expect(result.results).toHaveLength(1);
    expect(result.emptyNote).toBeUndefined();
  });
});
