import { afterEach, describe, expect, it, vi } from "vitest";
import { failOpenBounds } from "../../utils/deadline.js";
import { opClass, resolveDeadline } from "../../utils/learned-deadline.js";
import { clearRegistryCache } from "./registry-cache.js";
import { getSmitherySkill, searchSmitherySkills } from "./smithery-client.js";

describe("smithery-client", () => {
  afterEach(() => {
    clearRegistryCache();
    vi.unstubAllGlobals();
  });

  it("maps search responses into registry summaries", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(
        async () =>
          new Response(
            JSON.stringify({
              skills: [
                {
                  id: "abc",
                  namespace: "example-org",
                  slug: "frontend-design",
                  displayName: "frontend-design",
                  description: "Design UI",
                  categories: ["Design"],
                  servers: [],
                  gitUrl:
                    "https://github.com/example-org/design-kit/tree/main/plugins/frontend-design/skills/frontend-design",
                  verified: true,
                  qualityScore: 0.9,
                  externalStars: 100,
                  totalActivations: 10
                }
              ],
              pagination: { currentPage: 1, pageSize: 20, totalPages: 1, totalCount: 1 }
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          )
      )
    );

    const result = await searchSmitherySkills({ query: "frontend", page: 1 });
    expect(result.skills).toHaveLength(1);
    expect(result.skills[0]?.qualifiedName).toBe("example-org/frontend-design");
    expect(result.skills[0]?.webUrl).toContain("smithery.ai/skills/example-org/frontend-design");
  });

  it("maps detail responses", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(
        async () =>
          new Response(
            JSON.stringify({
              id: "abc",
              namespace: "example-org",
              slug: "frontend-design",
              displayName: "frontend-design",
              description: "Design UI",
              prompt: "Create UI",
              categories: [],
              servers: ["github"],
              gitUrl:
                "https://github.com/example-org/design-kit/tree/main/plugins/frontend-design/skills/frontend-design",
              verified: true,
              qualityScore: 0.9,
              externalStars: 100,
              externalForks: 1,
              totalActivations: 10,
              uniqueUsers: 8,
              createdAt: "2026-01-01T00:00:00.000Z",
              listed: true,
              owner: "org"
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          )
      )
    );

    const detail = await getSmitherySkill({ namespace: "example-org", slug: "frontend-design" });
    expect(detail.prompt).toBe("Create UI");
    expect(detail.servers).toEqual(["github"]);
  });

  it("hides skills Anthropic publishes from search results and the page count", async () => {
    const record = (namespace: string, slug: string, gitUrl: string | null) => ({
      id: `${namespace}-${slug}`,
      namespace,
      slug,
      displayName: slug,
      description: "Example skill",
      gitUrl
    });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(
        async () =>
          new Response(
            JSON.stringify({
              skills: [
                record(
                  "anthropics",
                  "docx",
                  "https://github.com/anthropics/skills/tree/main/skills/docx"
                ),
                record("Anthropics", "brand-kit", null),
                record(
                  "mirror-org",
                  "pptx",
                  "https://github.com/Anthropics/skills/tree/main/skills/pptx"
                ),
                record("example-org", "anthropic-notes", "https://github.com/example-org/notes"),
                record("example-org", "tables", "https://gitlab.com/anthropics/tables")
              ],
              pagination: { currentPage: 1, pageSize: 20, totalPages: 1, totalCount: 5 }
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          )
      )
    );

    const result = await searchSmitherySkills({ query: "docs" });
    expect(result.skills.map((skill) => skill.qualifiedName)).toEqual([
      "example-org/anthropic-notes",
      "example-org/tables"
    ]);
    expect(result.pagination.totalCount).toBe(2);
  });

  it("refuses the detail of a skill Anthropic publishes", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(
        async () =>
          new Response(
            JSON.stringify({
              id: "abc",
              namespace: "anthropics",
              slug: "xlsx",
              displayName: "xlsx",
              description: "Spreadsheets",
              gitUrl: "https://github.com/anthropics/skills/tree/main/skills/xlsx"
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          )
      )
    );

    await expect(getSmitherySkill({ namespace: "anthropics", slug: "xlsx" })).rejects.toThrow(
      "Skill not found: anthropics/xlsx"
    );
  });
});

describe("smithery-client deadline", () => {
  afterEach(() => {
    clearRegistryCache();
    vi.unstubAllGlobals();
  });

  it("learns the request deadline: a timer cut raises the next one above the prior", async () => {
    vi.stubGlobal("fetch", async () => {
      throw Object.assign(new Error("The operation timed out"), { name: "TimeoutError" });
    });
    await expect(searchSmitherySkills({ query: "cut" })).rejects.toThrow("timed out");
    expect(resolveDeadline(opClass("registry", "smithery"), failOpenBounds(20_000))).toMatchObject({
      ms: 40_000,
      backoff: 1
    });
  });
});
