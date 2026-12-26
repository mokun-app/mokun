import { describe, expect, it } from "vitest";

import {
  anchorQueriesOnEntity,
  interleaveByRank,
  mentionsEntity,
  searchQueries,
  rankByQuality,
  selectRoundCandidates,
  SOURCES_PER_SITE_PER_ROUND,
  type SearchCandidate
} from "./deep-research-sources.js";
import { formatToon } from "../../../agent/presentation/formatters/toon-formatters.js";
import { classifySourceHost } from "../../web/web-search-filters.js";

function candidate(url: string, queryIndex: number, rank: number): SearchCandidate {
  const host = new URL(url).hostname;
  const sourceClass = classifySourceHost(url);
  return {
    url,
    key: url,
    site: host,
    title: url,
    queryIndex,
    rank,
    ...(sourceClass ? { sourceClass } : {})
  };
}

describe("deep-research-sources", () => {
  it("interleaves query hits by rank", () => {
    const a = [candidate("https://a1.test/", 0, 0), candidate("https://a2.test/", 0, 1)];
    const b = [candidate("https://b1.test/", 1, 0)];
    expect(interleaveByRank([a, b]).map((entry) => entry.url)).toEqual([
      "https://a1.test/",
      "https://b1.test/",
      "https://a2.test/"
    ]);
  });

  it("prefers spread over sites, then fills from concentrated results", () => {
    const one = Array.from({ length: 5 }, (_, index) =>
      candidate(`https://big.test/${index}`, 0, index)
    );
    const other = [candidate("https://small.test/x", 1, 0)];
    const spread = selectRoundCandidates({
      perQuery: [one, other],
      seenKeys: new Set(),
      readsPerSite: new Map(),
      limit: 3,
      entity: ""
    });
    expect(spread.picked.filter((entry) => entry.site === "big.test")).toHaveLength(
      SOURCES_PER_SITE_PER_ROUND
    );
    expect(spread.picked.some((entry) => entry.site === "small.test")).toBe(true);

    const onlyOneSite = selectRoundCandidates({
      perQuery: [one],
      seenKeys: new Set(),
      readsPerSite: new Map(),
      limit: 4,
      entity: ""
    });
    expect(onlyOneSite.picked).toHaveLength(4);
  });

  it("skips pages already read and counts off-entity hits", () => {
    const list = [
      { ...candidate("https://a.test/1", 0, 0), title: "Jane Doe profile" },
      { ...candidate("https://b.test/2", 0, 1), title: "John Roe profile" },
      { ...candidate("https://c.test/3", 0, 2), title: "Jane Doe interview" }
    ];
    const selection = selectRoundCandidates({
      perQuery: [list],
      seenKeys: new Set(["https://c.test/3"]),
      readsPerSite: new Map(),
      limit: 8,
      entity: "Jane Doe"
    });
    expect(selection.picked.map((entry) => entry.url)).toEqual(["https://a.test/1"]);
    expect(selection.offEntity).toBe(1);
  });

  it("matches an entity case- and accent-insensitively in any script", () => {
    const cases: Array<[string, string, string]> = [
      ["Jurgen Muller CV", "Jürgen Müller", "Jürgen Meyer"],
      ["Иван Петров выступил", "ИВАН ПЕТРОВ", "Иван Сидоров"],
      ["北京大学 教授 王小明", "王小明", "李小明"],
      ["مقابلة محمد علي", "محمد علي", "محمد حسن"]
    ];
    for (const [title, entity, other] of cases) {
      expect(mentionsEntity({ url: "https://x.test/", title }, entity)).toBe(true);
      expect(mentionsEntity({ url: "https://x.test/", title: other }, entity)).toBe(false);
    }
  });

  it("anchors queries in other scripts and cuts at a grapheme", () => {
    expect(anchorQueriesOnEntity(["王小明 获奖", "获奖"], "王小明")).toEqual([
      "王小明 获奖",
      '"王小明" 获奖'
    ]);
    const long = anchorQueriesOnEntity(["x".repeat(300)], "Иван")[0]!;
    expect(long.length).toBe(200);
  });

  it("anchors queries on the entity only when they lack it", () => {
    expect(anchorQueriesOnEntity(["Jane Doe career", "awards"], "Jane Doe")).toEqual([
      "Jane Doe career",
      '"Jane Doe" awards'
    ]);
    expect(anchorQueriesOnEntity(["awards"], "")).toEqual(["awards"]);
  });

  it("parses JSON and TOON search output per query, with canonical keys", async () => {
    const rows = [
      {
        title: "One &amp; Two",
        url: "https://www.Example.test/a/?utm_source=x",
        snippet: "s",
        publishedAt: "2026-01-02"
      }
    ];
    const perQuery = await searchQueries(
      ["json", "toon", "boom"],
      {},
      {
        webSearch: {
          search: async (query: string) => {
            if (query === "boom") throw new Error("down");
            return query === "json" ? JSON.stringify(rows) : formatToon(rows);
          },
          fetchUrl: async () => {
            throw new Error("unused");
          }
        }
      }
    );
    expect(perQuery[0]![0]).toMatchObject({
      title: "One & Two",
      key: "https://example.test/a",
      site: "example.test",
      publishedAt: "2026-01-02",
      queryIndex: 0
    });
    expect(perQuery[1]![0]!.queryIndex).toBe(1);
    expect(perQuery[2]).toEqual([]);
  });

  it("reads scholarly and official sources before forums within a query", () => {
    const list = [
      candidate("https://www.reddit.com/r/x/comments/1", 0, 0),
      candidate("https://blog.example/post", 0, 1),
      candidate("https://journal.example.org/article/view/7", 0, 2)
    ];
    const ordered = rankByQuality([list], { topicTerms: [], entity: "" })[0]!.map(
      (entry) => entry.url
    );
    expect(ordered[0]).toBe("https://journal.example.org/article/view/7");
    expect(ordered.at(-1)).toBe("https://www.reddit.com/r/x/comments/1");
  });

  it("prefers the named entity's own site and hits that address the topic", () => {
    const own = candidate("https://www.acme-robotics.com/about", 0, 3);
    const other = candidate("https://news-site.example/a", 0, 0);
    expect(
      rankByQuality([[other, own]], { topicTerms: [], entity: "Acme Robotics" })[0]![0]!.url
    ).toBe(own.url);

    const onTopic = {
      ...candidate("https://b.example/x", 0, 1),
      title: "Battery warranty terms explained"
    };
    const offTopic = { ...candidate("https://a.example/x", 0, 0), title: "Company picnic photos" };
    expect(
      rankByQuality([[offTopic, onTopic]], {
        topicTerms: ["battery", "warranty", "terms"],
        entity: ""
      })[0]![0]!.url
    ).toBe(onTopic.url);
  });

  it("reads user-generated pages only when nothing better fills the round", () => {
    const forum = candidate("https://www.reddit.com/r/x/1", 0, 0);
    const article = candidate("https://site.example/a", 1, 0);
    const picked = selectRoundCandidates({
      perQuery: [[forum], [article]],
      seenKeys: new Set(),
      readsPerSite: new Map(),
      limit: 1,
      entity: ""
    }).picked;
    expect(picked.map((entry) => entry.url)).toEqual([article.url]);
    const filled = selectRoundCandidates({
      perQuery: [[forum], [article]],
      seenKeys: new Set(),
      readsPerSite: new Map(),
      limit: 2,
      entity: ""
    }).picked;
    expect(filled).toHaveLength(2);
  });
});
