import { afterEach, describe, expect, it, vi } from "vitest";
import { failOpenBounds } from "../../utils/deadline.js";
import { opClass, resolveDeadline } from "../../utils/learned-deadline.js";
import { clearRegistryCache } from "./registry-cache.js";
import {
  getRegistrySkillDetail,
  installableRegistryGitUrl,
  searchRegistrySkills
} from "./skills-sh-client.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

/** Answers each request by the first route whose prefix its path starts with. */
function stubRoutes(routes: Record<string, () => Response>): string[] {
  const seen: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn().mockImplementation(async (input: string) => {
      const url = new URL(input);
      const pathAndQuery = `${url.pathname}${url.search}`;
      seen.push(pathAndQuery);
      const route = Object.keys(routes).find((prefix) => pathAndQuery.startsWith(prefix));
      return route ? routes[route]!() : new Response("not found", { status: 404 });
    })
  );
  return seen;
}

describe("skills-sh-client search", () => {
  afterEach(() => {
    clearRegistryCache();
    vi.unstubAllGlobals();
  });

  it("searches by query and maps each hit to a summary of its source", async () => {
    const seen = stubRoutes({
      "/api/search": () =>
        jsonResponse({
          query: "charts",
          skills: [
            {
              id: "maple-labs/agent-kit/chart-helper",
              source: "maple-labs/agent-kit",
              skillId: "chart-helper",
              name: "chart-helper",
              installs: 1200
            },
            {
              id: "docs.example.org/chart-docs",
              source: "docs.example.org",
              skillId: "chart-docs",
              name: "chart-docs",
              installs: 30
            }
          ]
        })
    });

    const result = await searchRegistrySkills({ query: "charts", page: 3 });

    expect(seen[0]).toBe("/api/search?q=charts&limit=100");
    expect(result.skills).toEqual([
      {
        provider: "skills.sh",
        id: "maple-labs/agent-kit/chart-helper",
        namespace: "maple-labs/agent-kit",
        slug: "chart-helper",
        displayName: "chart-helper",
        installs: 1200,
        gitUrl: "https://github.com/maple-labs/agent-kit",
        webUrl: "https://skills.sh/maple-labs/agent-kit/chart-helper"
      },
      expect.objectContaining({ namespace: "docs.example.org", gitUrl: null })
    ]);
    expect(result.pagination).toEqual({
      currentPage: 1,
      pageSize: 2,
      totalPages: 1,
      totalCount: 2
    });
  });

  it("shows the leaderboard page for a query shorter than two characters", async () => {
    const seen = stubRoutes({
      "/api/skills/all-time/1": () =>
        jsonResponse({
          skills: [
            { source: "maple-labs/agent-kit", skillId: "a", name: "a", installs: 9 },
            { source: "maple-labs/agent-kit", skillId: "b", name: "b", installs: 8 }
          ],
          total: 5,
          hasMore: true,
          page: 1
        })
    });

    const result = await searchRegistrySkills({ query: " x ", page: 2 });

    expect(seen).toEqual(["/api/skills/all-time/1"]);
    expect(result.pagination).toEqual({
      currentPage: 2,
      pageSize: 2,
      totalPages: 3,
      totalCount: 5
    });
  });

  it("hides skills Anthropic publishes from results and the count", async () => {
    stubRoutes({
      "/api/skills/all-time/0": () =>
        jsonResponse({
          skills: [
            { source: "anthropics/skills", skillId: "docx", name: "docx" },
            { source: "Anthropics/extras", skillId: "brand", name: "brand" },
            { source: "maple-labs/anthropic-notes", skillId: "notes", name: "notes" }
          ],
          total: 3,
          hasMore: false
        })
    });

    const result = await searchRegistrySkills({});

    expect(result.skills.map((skill) => skill.namespace)).toEqual(["maple-labs/anthropic-notes"]);
    expect(result.pagination.totalCount).toBe(1);
    expect(result.pagination.totalPages).toBe(1);
  });

  it("reports a failed search with its status", async () => {
    stubRoutes({ "/api/search": () => jsonResponse({ error: "busy" }, 503) });
    await expect(searchRegistrySkills({ query: "charts" })).rejects.toThrow(
      "skills.sh request failed (503)"
    );
  });
});

describe("skills-sh-client detail", () => {
  afterEach(() => {
    clearRegistryCache();
    vi.unstubAllGlobals();
  });

  it("reads the description from the snapshot's SKILL.md and keeps known audit verdicts", async () => {
    stubRoutes({
      "/api/download/maple-labs/agent-kit/chart-helper": () =>
        jsonResponse({
          hash: "abc",
          files: [
            { path: "scripts/plot.py", contents: "print(1)" },
            {
              path: "SKILL.md",
              contents: "---\nname: chart-helper\ndescription: Draws tidy charts.\n---\nBody"
            }
          ]
        }),
      "/api/v1/skills/audit/maple-labs/agent-kit/chart-helper": () =>
        jsonResponse({
          audits: [
            { provider: "Scanner One", status: "pass", summary: "No issues" },
            { provider: "Scanner Two", status: "FAIL", summary: "Flagged a download" },
            { provider: "Scanner Three", status: "pending" }
          ]
        })
    });

    const detail = await getRegistrySkillDetail({
      namespace: "maple-labs/agent-kit",
      slug: "chart-helper"
    });

    expect(detail).toEqual({
      namespace: "maple-labs/agent-kit",
      slug: "chart-helper",
      description: "Draws tidy charts.",
      audits: [
        { provider: "Scanner One", status: "pass", summary: "No issues" },
        { provider: "Scanner Two", status: "fail", summary: "Flagged a download" }
      ]
    });
  });

  it("still answers when skills.sh has neither a snapshot nor audits", async () => {
    stubRoutes({});
    await expect(
      getRegistrySkillDetail({ namespace: "maple-labs/agent-kit", slug: "missing" })
    ).resolves.toEqual({
      namespace: "maple-labs/agent-kit",
      slug: "missing",
      description: null,
      audits: []
    });
  });

  it("refuses a source or slug that would leave its skills.sh path", async () => {
    const seen = stubRoutes({});
    await expect(getRegistrySkillDetail({ namespace: "../../api", slug: "x" })).rejects.toThrow(
      "Skill not found"
    );
    await expect(
      getRegistrySkillDetail({ namespace: "x/../anthropics/skills", slug: "pdf" })
    ).rejects.toThrow("Skill not found");
    await expect(
      getRegistrySkillDetail({ namespace: "maple-labs/agent-kit", slug: ".." })
    ).rejects.toThrow("Skill not found");
    expect(seen).toEqual([]);
    expect(() => installableRegistryGitUrl("maple-labs/..", "a")).toThrow(
      "no public source repository"
    );
  });

  it("does not cache a detail whose lookup failed, so the next open asks again", async () => {
    let auditCalls = 0;
    stubRoutes({
      "/api/download/": () => new Response("not found", { status: 404 }),
      "/api/v1/skills/audit/": () => {
        auditCalls += 1;
        return auditCalls === 1
          ? jsonResponse({ error: "busy" }, 503)
          : jsonResponse({ audits: [{ provider: "Scanner One", status: "warn", summary: "" }] });
      }
    });
    const options = { namespace: "maple-labs/agent-kit", slug: "chart-helper" };

    expect((await getRegistrySkillDetail(options)).audits).toEqual([]);
    expect((await getRegistrySkillDetail(options)).audits).toEqual([
      { provider: "Scanner One", status: "warn", summary: "" }
    ]);
    await getRegistrySkillDetail(options);
    expect(auditCalls).toBe(2);
  });

  it("refuses the detail of a skill Anthropic publishes", async () => {
    stubRoutes({});
    await expect(
      getRegistrySkillDetail({ namespace: "anthropics/skills", slug: "xlsx" })
    ).rejects.toThrow("Skill not found: anthropics/skills/xlsx");
  });
});

describe("installableRegistryGitUrl", () => {
  it("clones a GitHub source and refuses a hidden or non-GitHub one", () => {
    expect(installableRegistryGitUrl("maple-labs/agent-kit", "a")).toBe(
      "https://github.com/maple-labs/agent-kit"
    );
    expect(() => installableRegistryGitUrl("docs.example.org", "a")).toThrow(
      "no public source repository"
    );
    expect(() => installableRegistryGitUrl("anthropics/skills", "pdf")).toThrow("Skill not found");
  });
});

describe("skills-sh-client deadline", () => {
  afterEach(() => {
    clearRegistryCache();
    vi.unstubAllGlobals();
  });

  it("learns the request deadline: a timer cut raises the next one above the prior", async () => {
    vi.stubGlobal("fetch", async () => {
      throw Object.assign(new Error("The operation timed out"), { name: "TimeoutError" });
    });
    await expect(searchRegistrySkills({ query: "cut" })).rejects.toThrow("timed out");
    expect(resolveDeadline(opClass("registry", "skills.sh"), failOpenBounds(20_000))).toMatchObject(
      { ms: 40_000, backoff: 1 }
    );
  });
});
