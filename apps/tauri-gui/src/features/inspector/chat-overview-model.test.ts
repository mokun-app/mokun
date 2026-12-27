import { describe, expect, it } from "vitest";
import type { ArtifactEntry } from "../../application/artifact-catalog.js";
import {
  chatOverviewHasContent,
  collectOverviewSources,
  overviewFileGroups
} from "./chat-overview-model.js";

const entry = (
  path: string,
  origin: ArtifactEntry["origin"],
  category?: ArtifactEntry["category"]
): ArtifactEntry => ({
  path,
  displayName: path.split("/").pop() ?? path,
  size: 0,
  modifiedAt: 0,
  origin,
  category,
  source: "test"
});

const message = (
  id: string,
  order: number,
  role: "user" | "assistant" | "tool",
  citations?: Array<{ url: string; title?: string; favicon?: string }>
) => ({
  id,
  order,
  createdAt: order,
  role,
  text: `${role} ${id}`,
  ...(citations ? { citations } : {})
});

describe("overviewFileGroups", () => {
  const created = entry("artifacts/report.html", "generated");
  const skill = entry("skill_output/data.csv", "generated", "skills");
  const upload = entry("/Users/dev/photo.png", "uploaded");

  it("groups Created · Skill output · Uploaded and drops empty groups", () => {
    expect(
      overviewFileGroups([upload, skill, created]).map((group) => [
        group.title,
        group.files.map((file) => file.displayName)
      ])
    ).toEqual([
      ["Created", ["report.html"]],
      ["Skill output", ["data.csv"]],
      ["Uploaded", ["photo.png"]]
    ]);
    expect(overviewFileGroups([created]).map((group) => group.id)).toEqual(["created"]);
  });

  it("filters by name or kind label", () => {
    expect(overviewFileGroups([created, skill, upload], "spreadsheet")[0]?.files).toEqual([skill]);
    expect(overviewFileGroups([created, skill, upload], "PHOTO")[0]?.files).toEqual([upload]);
    expect(overviewFileGroups([created], "nothing")).toEqual([]);
  });
});

describe("chatOverviewHasContent", () => {
  const empty = { todos: [], artifacts: [], sourceCount: 0, runLogAvailable: false };

  it("is false for an empty chat", () => {
    expect(chatOverviewHasContent(empty)).toBe(false);
  });

  it("is true for any plan step, overview file, source or run log", () => {
    const todo = { id: "t1", content: "Plan", status: "pending" as const };
    expect(chatOverviewHasContent({ ...empty, todos: [todo] })).toBe(true);
    expect(
      chatOverviewHasContent({ ...empty, artifacts: [entry("/Users/dev/a.png", "uploaded")] })
    ).toBe(true);
    expect(
      chatOverviewHasContent({ ...empty, artifacts: [entry("skill_output/x.csv", "generated")] })
    ).toBe(true);
    expect(chatOverviewHasContent({ ...empty, sourceCount: 1 })).toBe(true);
    expect(chatOverviewHasContent({ ...empty, runLogAvailable: true })).toBe(true);
    expect(chatOverviewHasContent({ ...empty, agentCount: 1 })).toBe(true);
  });
});

describe("collectOverviewSources", () => {
  it("dedupes by URL, newest answer first, with tool sources owned by the next answer", () => {
    const sources = collectOverviewSources([
      message("u1", 1, "user"),
      message("t1", 2, "tool", [{ url: "https://www.example.com/a", title: "Example A" }]),
      message("a1", 3, "assistant"),
      message("u2", 4, "user"),
      message("a2", 5, "assistant", [
        { url: "https://docs.rust-lang.org/book", title: "  " },
        { url: "https://www.example.com/a", title: "Example A again" },
        { url: "javascript:alert(1)" }
      ])
    ]);
    expect(sources.map((source) => [source.url, source.title, source.domain])).toEqual([
      ["https://docs.rust-lang.org/book", "docs.rust-lang.org", "docs.rust-lang.org"],
      ["https://www.example.com/a", "Example A again", "example.com"]
    ]);
  });

  it("shows a loaded site's icon on every source of that site, and only there", () => {
    const icon = "data:image/png;base64,iVBORw0KGgo=";
    const sources = collectOverviewSources([
      message("a1", 1, "assistant", [
        { url: "https://wiki.example.org/a", title: "A", favicon: icon },
        { url: "https://shop.example.com/b", title: "B" }
      ]),
      message("a2", 2, "assistant", [
        { url: "https://www.wiki.example.org/c", title: "C" },
        { url: "https://wiki.example.org/a", title: "A again" }
      ])
    ]);
    expect(sources.map((source) => [source.url, source.favicon])).toEqual([
      ["https://www.wiki.example.org/c", icon],
      ["https://wiki.example.org/a", icon],
      ["https://shop.example.com/b", undefined]
    ]);
  });

  it("returns nothing for missing transcripts", () => {
    expect(collectOverviewSources(undefined)).toEqual([]);
    expect(collectOverviewSources([message("u1", 1, "user")])).toEqual([]);
  });
});
