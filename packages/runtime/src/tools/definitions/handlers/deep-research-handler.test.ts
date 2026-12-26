import { readFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { runDeepResearch } from "./deep-research-handler.js";
import { renderSourceFindings } from "./deep-research-report.js";
import { DEEP_RESEARCH_TIME_BUDGET_MS } from "./deep-research-round-control.js";
import { RESEARCH_NOTES_REL } from "../../web/web-research-ledger.js";
import { handleWebTool } from "./web-tool-handlers.js";
import { webFetchPageFromContent } from "../../web/web-fetch-result.js";
import { makeTempDir } from "@mokun/core/test-support";
import {
  runWithToolProgress,
  type ToolProgressUpdate
} from "../../../display-catalog/tool-progress.js";
import {
  runWithToolCallSignal,
  runWithToolContextBudget
} from "../../../utils/tool-call-context.js";
import { formatToon } from "../../../agent/presentation/formatters/toon-formatters.js";
import { resolveToolResultHistoryCharLimit } from "../../tool-result-budget.js";
import { resetPrefetchCacheForTests } from "./web-prefetch-cache.js";
import { DEFAULT_MAX_CONTEXT_TOKENS } from "@mokun/core";
import { latinEquivalentLength } from "../../../utils/text-segmentation.js";

async function tmpRoot(): Promise<string> {
  return await makeTempDir("mokun-deepresearch-");
}

function makeDeps(options?: {
  planner?: (system: string, user: string) => Promise<string | null>;
}) {
  const searchCalls: string[][] = [];
  const fetchCalls: string[] = [];
  const deps = {
    workspaceRoot: "",
    // deep_research is offered in chats only.
    deliverableScope: { sessionId: "chat-1" },
    webSearch: {
      search: async (query: string) => {
        searchCalls.push([query]);
        return JSON.stringify([
          {
            title: `Source for ${query}`,
            url: `https://example.test/${encodeURIComponent(query)}`,
            snippet: "…"
          }
        ]);
      },
      fetchUrl: async (url: string) => {
        fetchCalls.push(url);
        return webFetchPageFromContent(`FACTS FROM ${url}: toucans live up to 20 years.`, url);
      }
    },
    ...(options?.planner ? { runResearchPlanner: options.planner } : {})
  };
  return { deps, searchCalls, fetchCalls };
}

describe("renderSourceFindings", () => {
  it("gives every source a labeled share instead of letting the first one eat the pool", () => {
    // Trace-shaped (2026-10-04): a raw first page far larger than the pool, then
    // fifteen ordinary digests. A prefix slice delivered S1 and half of S2.
    const sources = Array.from({ length: 16 }, (_, index) => ({
      url: `https://site${index + 1}.example/page`
    }));
    const findings = new Map<string, string>(
      sources.map((source, index) => [
        source.url,
        index === 0
          ? `[engine: donsetch tier=ghost-dom quality=0.95]\n${"raw page line\n".repeat(2_000)}`
          : `[digest of page, goal: a long research goal]\n- unique fact ${index + 1}\n${"- detail\n".repeat(200)}`
      ])
    );

    const block = renderSourceFindings(sources, findings, 12_000);

    expect(block.length).toBeLessThanOrEqual(12_000 + 16 * 4);
    for (let index = 1; index <= 16; index++) {
      expect(block).toContain(`### S${index} · site${index}.example`);
      if (index > 1) expect(block).toContain(`unique fact ${index}`);
    }
    expect(block).not.toContain("[digest of page");
    expect(block).not.toContain("[engine:");
  });

  it("keeps short findings whole and labels a source without findings", () => {
    const block = renderSourceFindings(
      [{ url: "https://a.example/x" }, { url: "https://b.example/y" }],
      new Map([["https://a.example/x", "short fact"]]),
      2_000
    );
    expect(block).toBe("### S1 · a.example\nshort fact\n\n### S2 · b.example");
  });
});

describe("runDeepResearch", () => {
  it("plans, searches, fetches, and returns a cited source list", async () => {
    const root = await tmpRoot();
    const plannerCalls: string[] = [];
    const { deps, fetchCalls } = makeDeps({
      planner: async (system) => {
        plannerCalls.push(system.slice(0, 30));
        if (plannerCalls.length === 1) {
          return '["toucan lifespan", "toucan habitat"]';
        }
        return '{"done": true}';
      }
    });
    deps.workspaceRoot = root;

    const result = await runDeepResearch({ topic: "toucans" }, root, deps as never);

    expect(result).toContain("[S1]");
    expect(result).toContain("https://example.test/");
    expect(result).toContain("Next: synthesize");
    expect(fetchCalls.length).toBeGreaterThan(0);
    // Plan, gap analysis (done after round 1), then one cross-check of the claims.
    expect(plannerCalls).toHaveLength(3);
    expect(plannerCalls[0]).toMatch(/^You plan web research/);
    expect(plannerCalls[1]).toMatch(/^You review deep-research/);
    expect(plannerCalls[2]).toMatch(/^You cross-check/);

    // Findings landed in the research ledger.
    const notes = await readFile(path.join(root, RESEARCH_NOTES_REL), "utf8");
    expect(notes).toContain("FACTS FROM");
  });

  it("leaves a source the cross-check calls unusable out of the list and the labels", async () => {
    const root = await tmpRoot();
    const { deps } = makeDeps({
      planner: async (system) => {
        if (system.includes("plan web research")) return '["toucan lifespan", "toucan diet"]';
        if (system.includes("cross-check")) {
          return '{"unusable":["S1"],"claims":[{"claim":"Toucans eat fruit","sources":["S2"]}],"conflicts":[],"gaps":[]}';
        }
        return '{"uncovered":[],"done":true,"queries":[]}';
      }
    });
    deps.workspaceRoot = root;

    const result = await runDeepResearch({ topic: "toucans" }, root, deps as never);

    expect(result).toContain("1 sources read (skipped: 1 not relevant)");
    expect(result).toContain("toucan%20diet");
    expect(result).not.toContain("https://example.test/toucan%20lifespan");
    expect(result).toContain("- Toucans eat fruit [S1] (single source)");
  });

  it("reports a topic word the run searched for and never found, and never confirms its claim", async () => {
    const root = await tmpRoot();
    const deps = {
      workspaceRoot: root,
      deliverableScope: { sessionId: "chat-1" },
      runResearchPlanner: async (system: string) => {
        if (system.includes("plan web research")) return '["toucans Zarvo", "toucan diet"]';
        if (system.includes("cross-check")) {
          return '{"unusable":[],"claims":[{"claim":"Zarvo says toucans live 20 years","sources":["S1","S2"]}],"conflicts":[],"gaps":[]}';
        }
        return '{"uncovered":[],"done":true,"queries":[]}';
      },
      webSearch: {
        search: async (query: string) =>
          JSON.stringify([
            {
              title: "Toucan facts",
              url: `https://${query.includes("diet") ? "b" : "a"}.example.test/toucans`,
              snippet: "Toucans of the rainforest"
            }
          ]),
        fetchUrl: async (url: string) =>
          webFetchPageFromContent("Toucans live up to 20 years and eat fruit.", url)
      }
    };

    const result = await runDeepResearch(
      { topic: "toucans", focus: "lifespan per Zarvo" },
      root,
      deps as never
    );

    expect(result).toContain(
      "Searched for, but no search result and no page read contains: Zarvo."
    );
    expect(result).toContain("(no page read contains “Zarvo”)");
    expect(result).not.toContain("✓ confirmed");
  });

  it("reads the hits of a research source beside the web, and survives a failing one", async () => {
    const root = await tmpRoot();
    const { deps, fetchCalls } = makeDeps({
      planner: async (system) =>
        system.includes("plan web research") ? '["toucan lifespan"]' : '{"done": true}'
    });
    deps.workspaceRoot = root;
    const sourceQueries: string[] = [];
    const sources = [
      {
        id: "encyclopedia",
        search: async (query: string) => {
          sourceQueries.push(query);
          return [
            {
              title: "Toucan",
              url: "https://encyclopedia.example/wiki/Toucan",
              snippet: "Family of birds"
            }
          ];
        }
      },
      {
        id: "broken",
        search: async () => {
          throw new Error("server went away");
        }
      }
    ];

    const result = await runDeepResearch({ topic: "toucans", max_rounds: 1 }, root, {
      ...deps,
      researchSearchSources: () => sources
    } as never);

    expect(sourceQueries).toEqual(["toucan lifespan"]);
    expect(fetchCalls).toContain("https://encyclopedia.example/wiki/Toucan");
    expect(result).toContain("https://encyclopedia.example/wiki/Toucan");
  });

  it("searches a term in the user's own spelling first when the plan declares it", async () => {
    const root = await tmpRoot();
    const { deps, searchCalls } = makeDeps({
      planner: async (system) =>
        system.includes("plan web research")
          ? '{"user_terms":[{"term":"Lindholmm","query":"Lindholmm ferry"}],"queries":["Lindholm ferry timetable","Lindholm ferry prices"]}'
          : '{"uncovered":[],"done":true,"queries":[]}'
    });
    deps.workspaceRoot = root;
    (deps as Record<string, unknown>).getUserRequest = () => "When does the Lindholmm ferry run?";

    await runDeepResearch({ topic: "Lindholm ferry", max_rounds: 1 }, root, deps as never);

    expect(searchCalls.map(([query]) => query)).toEqual([
      "Lindholmm ferry",
      "Lindholm ferry timetable",
      "Lindholm ferry prices"
    ]);
  });

  it("runs follow-up rounds for gap queries without refetching known sources", async () => {
    const root = await tmpRoot();
    let gapRound = 0;
    const { deps, fetchCalls } = makeDeps({
      planner: async (system, user) => {
        if (system.includes("plan web research")) return '["query one"]';
        if (system.includes("cross-check")) return null;
        gapRound++;
        expect(user).toContain("Sources so far");
        return gapRound === 1 ? '{"queries": ["query two"]}' : '{"done": true}';
      }
    });
    deps.workspaceRoot = root;

    const result = await runDeepResearch({ topic: "topic", max_rounds: 3 }, root, deps as never);
    expect(result).toContain("2 round(s)");
    expect(new Set(fetchCalls).size).toBe(fetchCalls.length);
  });

  it("keeps research on an explicit entity and rejects similar names", async () => {
    const root = await tmpRoot();
    const searchCalls: string[] = [];
    let plannerCall = 0;
    const deps = {
      workspaceRoot: root,
      runResearchPlanner: async () =>
        plannerCall++ === 0
          ? '["Sample User professional background"]'
          : '{"queries":["Other User AWS career"]}',
      webSearch: {
        search: async (query: string) => {
          searchCalls.push(query);
          return JSON.stringify([
            {
              title: "Sample User — Software Engineer",
              url: "https://example.test/sample-user",
              snippet: "Sample User works at Example Corp."
            },
            {
              title: "Other User — AWS architect",
              url: "https://example.test/other-user",
              snippet: "Other User founded Example Labs."
            }
          ]);
        },
        fetchUrl: async (url: string) => webFetchPageFromContent(`FACTS FROM ${url}`, url)
      }
    };

    const result = await runDeepResearch(
      { topic: "professional background", entity: "Sample User", max_rounds: 2 },
      root,
      deps as never
    );

    expect(result).toContain("https://example.test/sample-user");
    expect(result).not.toContain("https://example.test/other-user");
    expect(result).toContain("about another entity");
    expect(searchCalls.at(-1)).toContain('"Sample User"');
  });

  it("shows a finding for every source read and points at the ledger instead of refetching", async () => {
    const root = await tmpRoot();
    const urls = Array.from({ length: 6 }, (_, index) => `https://example.test/s${index + 1}`);
    const deps = {
      workspaceRoot: root,
      runResearchPlanner: async (system: string) =>
        system.includes("plan web research") ? '["topic sources"]' : '{"done": true}',
      webSearch: {
        search: async () =>
          JSON.stringify(urls.map((url, index) => ({ title: `T${index + 1}`, url, snippet: "s" }))),
        fetchUrl: async (url: string) =>
          webFetchPageFromContent(
            url.endsWith("/s1") ? "huge raw page ".repeat(3_000) : `FACT-${url.slice(-2)} ok`,
            url
          )
      }
    };

    const result = await runDeepResearch({ topic: "topic", max_rounds: 1 }, root, deps as never);

    for (let index = 2; index <= 6; index++) expect(result).toContain(`FACT-s${index}`);
    expect(result).toMatch(/never web_fetch them again/);
  });

  it("reads every candidate of a round, past one web_fetch's URL cap", async () => {
    const root = await tmpRoot();
    const urls = Array.from({ length: 7 }, (_, index) => `https://example.test/c${index + 1}`);
    const fetchCalls: string[] = [];
    const deps = {
      workspaceRoot: root,
      runResearchPlanner: async (system: string) =>
        system.includes("plan web research") ? '["topic sources"]' : '{"done": true}',
      webSearch: {
        search: async () =>
          JSON.stringify(urls.map((url, index) => ({ title: `T${index + 1}`, url, snippet: "s" }))),
        fetchUrl: async (url: string) => {
          fetchCalls.push(url);
          return webFetchPageFromContent(`facts of ${url}`, url);
        }
      }
    };

    const result = await runDeepResearch({ topic: "topic", max_rounds: 1 }, root, deps as never);

    expect(result).toContain("7 sources read");
    expect(new Set(fetchCalls)).toEqual(new Set(urls));
  });

  it("serves a later web_fetch of a source it already read from the session cache", async () => {
    const root = await tmpRoot();
    const { deps, fetchCalls } = makeDeps({
      planner: async (system) =>
        system.includes("plan web research") ? '["cached source"]' : '{"done": true}'
    });
    deps.workspaceRoot = root;
    await runDeepResearch({ topic: "topic", max_rounds: 1 }, root, deps as never);
    const readBefore = fetchCalls.length;
    const url = fetchCalls[0]!;

    const refetch = await handleWebTool("web_fetch", root, { url, goal: "quotes" }, deps as never);

    expect(refetch).toContain(`FACTS FROM ${url}`);
    expect(fetchCalls).toHaveLength(readBefore);
  });

  it("answers a plain re-read of a source with the section its run report kept", async () => {
    const root = await tmpRoot();
    const { deps, fetchCalls } = makeDeps({
      planner: async (system) =>
        system.includes("plan web research") ? '["harbour ferries"]' : '{"done": true}'
    });
    deps.workspaceRoot = root;
    await runDeepResearch({ topic: "harbour ferries", max_rounds: 1 }, root, deps as never);
    resetPrefetchCacheForTests();
    const readBefore = fetchCalls.length;
    const url = fetchCalls[0]!;

    // Strict-schema shape: every optional field sent, empty.
    const reread = await handleWebTool(
      "web_fetch",
      root,
      { url, goal: "", render_javascript: false, headers: {} },
      deps as never
    );

    expect(reread).toMatch(
      /^\[already read by deep_research: source S1 in \.mokun\/research\/runs\//
    );
    expect(reread).toContain(`FACTS FROM ${url}`);
    expect(fetchCalls).toHaveLength(readBefore);

    const withGoal = await handleWebTool(
      "web_fetch",
      root,
      { url, goal: "ticket prices" },
      deps as never
    );
    expect(withGoal).not.toContain("already read by deep_research");
  });

  it("counts only sources whose fetch produced content", async () => {
    const root = await tmpRoot();
    const deps = {
      workspaceRoot: root,
      runResearchPlanner: async () => '["topic sources"]',
      webSearch: {
        search: async () =>
          JSON.stringify([
            { title: "Good", url: "https://example.test/good", snippet: "facts" },
            { title: "Blocked", url: "https://example.test/blocked", snippet: "facts" }
          ]),
        fetchUrl: async (url: string) => {
          if (url.endsWith("/blocked")) throw new Error("blocked");
          return webFetchPageFromContent("verified facts", url);
        }
      }
    };

    const result = await runDeepResearch({ topic: "topic", max_rounds: 1 }, root, deps as never);

    expect(result).toContain("1 sources read");
    expect(result).toContain("https://example.test/good");
    expect(result).not.toContain("https://example.test/blocked");
  });

  it("degrades to heuristic queries without a planner", async () => {
    const root = await tmpRoot();
    const { deps } = makeDeps();
    deps.workspaceRoot = root;
    const result = await runDeepResearch(
      { topic: "quantum computing", max_rounds: 1 },
      root,
      deps as never
    );
    expect(result).toContain("1 round(s)");
    expect(result).toContain("[S1]");
  });

  it("continues past premature gap done when min_sources floor is pending", async () => {
    let searchRound = 0;
    const root = await tmpRoot();
    const deps = {
      workspaceRoot: root,
      runResearchPlanner: async (system: string) => {
        if (system.includes("plan web research")) return '["topic one"]';
        return '{"done": true}';
      },
      webSearch: {
        search: async () => {
          searchRound++;
          return JSON.stringify([
            {
              title: `T${searchRound}`,
              url: `https://example.test/${searchRound}`,
              snippet: "facts"
            }
          ]);
        },
        fetchUrl: async (url: string) => webFetchPageFromContent(`facts ${url}`, url)
      }
    };

    const result = await runDeepResearch(
      { topic: "topic", min_sources: 3, max_rounds: 5, stop_when: "sources" },
      root,
      deps as never
    );

    expect(result).toMatch(/[2-9] round\(s\)/);
    expect(result).toMatch(/[3-9] sources read/);
  });

  it("reports each phase on the live rail and every source it read", async () => {
    const root = await tmpRoot();
    const { deps } = makeDeps({
      planner: async (system) =>
        system.startsWith("You plan") ? '["toucan lifespan", "toucan habitat"]' : '{"done": true}'
    });
    deps.workspaceRoot = root;
    const updates: ToolProgressUpdate[] = [];

    await runWithToolProgress(
      (update) => updates.push(update),
      () => runDeepResearch({ topic: "toucans" }, root, deps as never)
    );

    const activities = updates.flatMap((update) => (update.activity ? [update.activity] : []));
    expect(activities[0]).toBe("Planning search queries");
    expect(activities).toContain("Round 1 · searching “toucan lifespan” +1 more");
    expect(
      activities.some((line) => line.startsWith("Round 1 · reading 2 pages (example.test"))
    ).toBe(true);
    expect(activities.some((line) => /^Read \d of 2 pages · example\.test$/.test(line))).toBe(true);
    expect(activities).toContain("Round 1 · checking coverage (2 sources read)");
    const sourceLines = updates.flatMap((update) => update.actions ?? []);
    expect(sourceLines).toEqual([
      "Source for toucan lifespan — https://example.test/toucan%20lifespan",
      "Source for toucan habitat — https://example.test/toucan%20habitat"
    ]);
  });

  it("rejects a missing topic", async () => {
    const root = await tmpRoot();
    const { deps } = makeDeps();
    deps.workspaceRoot = root;
    const result = await runDeepResearch({}, root, deps as never);
    expect(JSON.parse(result).success).toBe(false);
  });
});

function hits(prefix: string, count: number, site = "example.test") {
  return Array.from({ length: count }, (_, index) => ({
    title: `${prefix} ${index + 1}`,
    url: `https://${prefix}${index + 1}.${site}/page`,
    snippet: "s"
  }));
}

describe("runDeepResearch — reading list, quality and bounds", () => {
  it("reads across every planned angle, not just the first query's hits", async () => {
    const root = await tmpRoot();
    const fetchCalls: string[] = [];
    const deps = {
      workspaceRoot: root,
      runResearchPlanner: async (system: string) =>
        system.includes("plan web research") ? '["angle a", "angle b", "angle c"]' : null,
      webSearch: {
        search: async (query: string) => JSON.stringify(hits(query.replace("angle ", "q"), 8)),
        fetchUrl: async (url: string) => {
          fetchCalls.push(url);
          return webFetchPageFromContent(`facts of ${url}`, url);
        }
      }
    };

    await runDeepResearch({ topic: "topic", max_rounds: 1 }, root, deps as never);

    expect(fetchCalls).toHaveLength(8);
    for (const angle of ["qa", "qb", "qc"]) {
      expect(fetchCalls.some((url) => url.includes(`//${angle}`))).toBe(true);
    }
  });

  it("reads TOON-serialized search results", async () => {
    const root = await tmpRoot();
    const deps = {
      workspaceRoot: root,
      webSearch: {
        search: async () => formatToon(hits("toon", 2)),
        fetchUrl: async (url: string) => webFetchPageFromContent(`facts of ${url}`, url)
      }
    };

    const result = await runDeepResearch({ topic: "topic", max_rounds: 1 }, root, deps as never);

    expect(result).toContain("2 sources read");
    expect(result).toContain("https://toon1.example.test/page");
  });

  it("does not count irrelevant, walled or duplicate pages as sources, and never digests a page", async () => {
    resetPrefetchCacheForTests();
    const root = await tmpRoot();
    const fetchCalls: string[] = [];
    const digested: string[] = [];
    const deps = {
      workspaceRoot: root,
      // The wall page must stay a wall: no engine escalation in a unit test.
      webFetchEngine: "static",
      summarizeWebContent: async (content: string) => {
        digested.push(content);
        return "- a relevant fact";
      },
      // The off-topic page is read; the cross-check names it unusable.
      runResearchPlanner: async (system: string) => {
        if (system.includes("plan web research")) return '["q"]';
        if (system.includes("cross-check")) {
          return '{"unusable":["S2"],"claims":[{"claim":"useful","sources":["S1"]}],"conflicts":[],"gaps":[]}';
        }
        return '{"uncovered":[],"done":true,"queries":[]}';
      },
      webSearch: {
        search: async () =>
          JSON.stringify([
            { title: "Good", url: "https://good.test/a", snippet: "s" },
            { title: "Good again", url: "http://www.good.test/a/?utm_source=x#top", snippet: "s" },
            { title: "Off", url: "https://off.test/b", snippet: "s" },
            { title: "Wall", url: "https://wall.test/c", snippet: "s" }
          ]),
        fetchUrl: async (url: string) => {
          fetchCalls.push(url);
          if (url.includes("wall.test")) {
            return webFetchPageFromContent("Just a moment... Checking your browser", url);
          }
          const body = url.includes("off.test") ? "OFF-TOPIC page text " : "useful page text ";
          return webFetchPageFromContent(body.repeat(800), url);
        }
      }
    };

    const result = await runDeepResearch({ topic: "topic", max_rounds: 1 }, root, deps as never);

    expect(result).toContain("1 sources read (skipped: 1 not relevant, 1 blocked)");
    expect(fetchCalls.filter((url) => url.includes("good.test"))).toHaveLength(1);
    expect(result).not.toContain("https://off.test/b");
    expect(result).not.toContain("https://wall.test/c");
    expect(digested).toEqual([]);
  });

  it("stops when rounds stop yielding new sources, even if the planner keeps proposing", async () => {
    const root = await tmpRoot();
    let searches = 0;
    const deps = {
      workspaceRoot: root,
      runResearchPlanner: async (system: string) =>
        system.includes("plan web research")
          ? '["only query"]'
          : `{"queries": ["fresh query ${Math.random()}"]}`,
      webSearch: {
        search: async () => {
          searches++;
          return JSON.stringify([{ title: "Same", url: "https://same.test/page", snippet: "s" }]);
        },
        fetchUrl: async (url: string) => webFetchPageFromContent(`facts of ${url}`, url)
      }
    };

    const result = await runDeepResearch({ topic: "topic", max_rounds: 10 }, root, deps as never);

    expect(result).toContain("3 round(s)");
    expect(searches).toBe(3);
  });

  it("does not repeat planner queries that already ran", async () => {
    const root = await tmpRoot();
    const searched: string[] = [];
    const deps = {
      workspaceRoot: root,
      runResearchPlanner: async (system: string, user: string) => {
        if (system.includes("plan web research")) return '["alpha"]';
        if (system.includes("cross-check")) return null;
        expect(user).toContain("Queries already run");
        return '{"queries": ["Alpha", "beta"]}';
      },
      webSearch: {
        search: async (query: string) => {
          searched.push(query);
          return JSON.stringify(hits(query, 1));
        },
        fetchUrl: async (url: string) => webFetchPageFromContent(`facts of ${url}`, url)
      }
    };

    await runDeepResearch({ topic: "topic", max_rounds: 2 }, root, deps as never);

    expect(searched).toEqual(["alpha", "beta"]);
  });

  it("stops its own work when the call is cancelled", async () => {
    const root = await tmpRoot();
    const controller = new AbortController();
    let searches = 0;
    const deps = {
      workspaceRoot: root,
      webSearch: {
        search: async (query: string) => {
          searches++;
          controller.abort();
          return JSON.stringify(hits(query.replace(/\W+/g, ""), 1));
        },
        fetchUrl: async (url: string) => webFetchPageFromContent(`facts of ${url}`, url)
      }
    };

    const result = await runWithToolCallSignal(controller.signal, () =>
      runDeepResearch({ topic: "topic", max_rounds: 5 }, root, deps as never)
    );

    // Round 1's three heuristic queries ran in parallel; nothing after the abort.
    expect(searches).toBe(3);
    expect(JSON.parse(result).success).toBe(false);
  });

  it("ends at the time budget and says the result is partial", async () => {
    const root = await tmpRoot();
    let clock = Date.parse("2026-10-04T10:00:00Z");
    const deps = {
      workspaceRoot: root,
      now: () => new Date(clock),
      webSearch: {
        search: async (query: string) => {
          clock += DEEP_RESEARCH_TIME_BUDGET_MS;
          return JSON.stringify(hits(query.replace(/\W+/g, ""), 1));
        },
        fetchUrl: async (url: string) => webFetchPageFromContent(`facts of ${url}`, url)
      }
    };

    const result = await runDeepResearch({ topic: "topic", max_rounds: 5 }, root, deps as never);

    expect(result).toContain("1 round(s)");
    expect(result).toMatch(/Stopped at the \d+-minute time budget/);
  });

  it("cross-checks claims, flags conflicts and writes a per-run report", async () => {
    const root = await tmpRoot();
    const deps = {
      workspaceRoot: root,
      now: () => new Date("2026-10-04T10:00:00Z"),
      runResearchPlanner: async (system: string, user: string) => {
        if (system.includes("plan web research")) {
          expect(user).toContain("Today: 2026-10-04");
          return '["q"]';
        }
        if (system.includes("cross-check")) {
          return JSON.stringify({
            claims: [
              { claim: "Toucans live 20 years", sources: ["S1", "S2", "S9"] },
              { claim: "Toucans eat fruit", sources: ["S1"] }
            ],
            conflicts: [{ issue: "Weight: 500 g vs 700 g", sources: ["S1", "S2"] }],
            gaps: ["Breeding"]
          });
        }
        return '{"done": true}';
      },
      webSearch: {
        search: async () => JSON.stringify([...hits("a", 1), ...hits("b", 1, "other.test")]),
        fetchUrl: async (url: string) => webFetchPageFromContent(`facts of ${url}`, url)
      }
    };

    const result = await runDeepResearch({ topic: "toucans", max_rounds: 1 }, root, deps as never);

    expect(result).toContain("- Toucans live 20 years [S1][S2] ✓ confirmed");
    expect(result).toContain("- Toucans eat fruit [S1] (single source)");
    expect(result).toContain("Weight: 500 g vs 700 g [S1][S2]");
    expect(result).toContain("1/2 key claims confirmed by 2+ sites");
    expect(result).toContain("1 conflict between sources");
    const reportRel = result.match(/Full findings: (\S+\.md)/)?.[1];
    expect(reportRel).toMatch(/^\.mokun\/research\/runs\/.+-toucans\.md$/);
    const report = await readFile(path.join(root, reportRel!), "utf8");
    expect(report).toContain("## S1 · https://a1.example.test/page");
    expect(report).toContain("## S2 · https://b1.other.test/page");
    expect(report).toContain("facts of https://b1.other.test/page");
  });

  it("sizes the result to the live context budget, control lines first", async () => {
    const root = await tmpRoot();
    const deps = {
      workspaceRoot: root,
      webSearch: {
        search: async (query: string) => JSON.stringify(hits(query.replace(/\W+/g, ""), 8)),
        fetchUrl: async (url: string) => webFetchPageFromContent(`fact ${"x".repeat(5_000)}`, url)
      }
    };
    const budget = 16_384;

    const result = await runWithToolContextBudget(budget, () =>
      runDeepResearch({ topic: "topic", max_rounds: 1 }, root, deps as never)
    );

    const limit = resolveToolResultHistoryCharLimit("deep_research", {
      contextBudgetTokens: budget
    });
    expect(result.length).toBeLessThanOrEqual(limit);
    expect(result.indexOf("Next: synthesize")).toBeLessThan(result.indexOf("Sources:"));
    expect(result).toContain("### S8 ·");
  });

  it("does not guess an identity from the topic wording", async () => {
    const root = await tmpRoot();
    const deps = {
      workspaceRoot: root,
      webSearch: {
        search: async () =>
          JSON.stringify([
            { title: "Jane Doe – engineer at ACME", url: "https://acme.test/jane", snippet: "s" }
          ]),
        fetchUrl: async (url: string) => webFetchPageFromContent(`facts of ${url}`, url)
      }
    };

    const result = await runDeepResearch(
      { topic: "Who is Jane Doe?", max_rounds: 1 },
      root,
      deps as never
    );

    expect(result).toContain("1 sources read");
  });

  it("keeps researching past min_sources unless stop_when says otherwise", async () => {
    const root = await tmpRoot();
    let round = 0;
    const deps = {
      workspaceRoot: root,
      runResearchPlanner: async (system: string) => {
        if (system.includes("plan web research")) return '["q0"]';
        if (system.includes("cross-check")) return null;
        round++;
        return round < 3 ? `{"queries": ["q${round}"]}` : '{"done": true}';
      },
      webSearch: {
        search: async (query: string) => JSON.stringify(hits(query, 2)),
        fetchUrl: async (url: string) => webFetchPageFromContent(`facts of ${url}`, url)
      }
    };

    const result = await runDeepResearch(
      { topic: "topic", min_sources: 2, max_rounds: 6 },
      root,
      deps as never
    );

    expect(result).toContain("3 round(s), 6 sources read");
  });

  it("checks the paraphrased topic against the user's request and adopts a corrected framing", async () => {
    const root = await tmpRoot();
    const briefs: string[] = [];
    const deps = {
      workspaceRoot: root,
      getUserRequest: () => "Tell me about the later movement X, not the early one",
      runResearchPlanner: async (system: string, user: string) => {
        briefs.push(user);
        if (system.includes("plan web research")) return '["movement X"]';
        if (system.includes("cross-check")) return null;
        return briefs.length === 2
          ? '{"queries": ["movement X later period"], "reframe": "the later movement X"}'
          : '{"done": true}';
      },
      webSearch: {
        search: async (query: string) => JSON.stringify(hits(query.replace(/\W+/g, ""), 1)),
        fetchUrl: async (url: string) => webFetchPageFromContent(`facts of ${url}`, url)
      }
    };

    const result = await runDeepResearch(
      { topic: "movement X early period", max_rounds: 3 },
      root,
      deps as never
    );

    expect(briefs[0]).toContain("User's request (verbatim): Tell me about the later movement X");
    expect(briefs[1]).toContain("Topic (assistant's paraphrase): movement X early period");
    expect(briefs[2]).toContain("Topic (assistant's paraphrase): the later movement X");
    expect(result).toContain("Framing corrected during research");
    expect(result).toContain("“the later movement X”");
  });

  it("says why the claims were not cross-checked", async () => {
    const root = await tmpRoot();
    const deps = {
      workspaceRoot: root,
      runResearchPlanner: async (
        system: string,
        _user: string,
        options?: { onDiagnostics?: (d: unknown) => void }
      ) => {
        if (system.includes("plan web research")) return '["q"]';
        if (system.includes("cross-check")) {
          options?.onDiagnostics?.({
            outcome: "reasoning_exhausted",
            replyChars: 0,
            reasoningChars: 1
          });
          return null;
        }
        return '{"done": true}';
      },
      webSearch: {
        search: async () => JSON.stringify([...hits("a", 1), ...hits("b", 1)]),
        fetchUrl: async (url: string) => webFetchPageFromContent(`facts of ${url}`, url)
      }
    };

    const result = await runDeepResearch({ topic: "t", max_rounds: 1 }, root, deps as never);

    expect(result).toContain(
      "claims not cross-checked (the model spent its reply budget on reasoning)"
    );
  });
});

describe("runDeepResearch — planner pools follow the live window", () => {
  /** Planner briefs of one two-round run over six long pages, at `budget` tokens of window. */
  async function plannerBriefs(budget: number | undefined) {
    const root = await tmpRoot();
    const briefs: { gap: string[]; evidence: string[] } = { gap: [], evidence: [] };
    const page = (url: string) =>
      webFetchPageFromContent(
        Array.from(
          { length: 600 },
          (_, i) => `Reading ${i} at ${url}: the survey recorded toucan counts per canopy plot.`
        ).join("\n\n"),
        url
      );
    const deps = {
      workspaceRoot: root,
      runResearchPlanner: async (system: string, user: string) => {
        if (system.startsWith("You plan")) return '["toucan counts"]';
        if (system.includes("cross-check")) {
          briefs.evidence.push(user);
          return '{"claims":[],"conflicts":[],"gaps":[]}';
        }
        briefs.gap.push(user);
        return '{"done": true}';
      },
      webSearch: {
        search: async () => JSON.stringify(hits("p", 6)),
        fetchUrl: async (url: string) => page(url)
      }
    };
    const run = () => runDeepResearch({ topic: "toucans", max_rounds: 2 }, root, deps as never);
    await (budget === undefined ? run() : runWithToolContextBudget(budget, run));
    const after = (brief: string | undefined, marker: string) =>
      latinEquivalentLength((brief ?? "").slice((brief ?? "").indexOf(marker)));
    return {
      gap: after(briefs.gap[0], "Findings so far"),
      evidence: after(briefs.evidence[0], "Findings per source:")
    };
  }

  it("trims the gap and evidence findings to the default pools at the default window", async () => {
    const sizes = await plannerBriefs(DEFAULT_MAX_CONTEXT_TOKENS);
    expect(sizes.gap).toBeGreaterThan(5_000);
    expect(sizes.gap).toBeLessThanOrEqual(6_100);
    expect(sizes.evidence).toBeGreaterThan(11_000);
    expect(sizes.evidence).toBeLessThanOrEqual(12_100);
  });

  it("scales both pools with a doubled and a halved window", async () => {
    const doubled = await plannerBriefs(DEFAULT_MAX_CONTEXT_TOKENS * 2);
    expect(doubled.gap).toBeGreaterThan(11_000);
    expect(doubled.gap).toBeLessThanOrEqual(12_100);
    expect(doubled.evidence).toBeGreaterThan(23_000);
    expect(doubled.evidence).toBeLessThanOrEqual(24_100);

    const halved = await plannerBriefs(DEFAULT_MAX_CONTEXT_TOKENS / 2);
    expect(halved.gap).toBeGreaterThan(2_000);
    expect(halved.gap).toBeLessThanOrEqual(3_100);
    expect(halved.evidence).toBeGreaterThan(5_500);
    expect(halved.evidence).toBeLessThanOrEqual(6_100);
  });
});
