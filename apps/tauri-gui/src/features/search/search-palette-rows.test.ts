import { describe, expect, it } from "vitest";
import type { AgentView } from "../../domain/agents.js";
import { matchingCommands, type SearchHit, type SearchResult } from "./search-palette-model.js";
import {
  firstRowOf,
  groupTitle,
  paletteRows,
  rowDetail,
  rowGlyph,
  rowGroup,
  rowLabel,
  rowTags,
  rowTime,
  rowTitle,
  type LayoutInput,
  type PaletteRow
} from "./search-palette-rows.js";

const at = (day: number, hour: number): number => new Date(2026, 9, day, hour).getTime();
const NOW = new Date(2026, 9, 10, 12);

const chat: SearchHit = {
  kind: "chat",
  id: "s1",
  title: "Tomato varieties",
  subtitle: "",
  modifiedAt: at(10, 9),
  projectId: "garden",
  projectName: "Garden",
  sessionId: "s1"
};
const project: SearchHit = {
  kind: "project",
  id: "garden",
  title: "Garden",
  subtitle: "",
  modifiedAt: 0,
  projectId: "garden",
  chatCount: 3,
  icon: "plant"
};
const artifact: SearchHit = {
  kind: "artifact",
  id: "/p/garden/chats/s1/artifacts/plan/plan.html",
  title: "plan.html",
  subtitle: "Tomato varieties",
  modifiedAt: at(9, 9),
  projectId: "garden",
  projectName: "Garden",
  sessionId: "s1",
  sessionTitle: "Tomato varieties",
  path: "artifacts/plan/plan.html",
  area: "session",
  absolutePath: "/p/garden/chats/s1/artifacts/plan/plan.html"
};
const agent = (over: Partial<AgentView> = {}): AgentView =>
  ({
    name: "weekly-digest",
    title: "Weekly digest",
    description: "Summarises the inbox",
    source: "project",
    paused: false,
    waiting: false,
    ...over
  }) as AgentView;

const result = (over: Partial<SearchResult> = {}): SearchResult => ({
  query: "to",
  chats: [chat],
  projects: [project],
  artifacts: [artifact],
  ...over
});
const layout = (over: Partial<LayoutInput> = {}): PaletteRow[] =>
  paletteRows({
    result: result(),
    commands: [],
    automations: [],
    settings: [],
    askQuery: null,
    capped: true,
    ...over
  });
const manyChats = (count: number): SearchHit[] =>
  Array.from({ length: count }, (_, i) => ({ ...chat, id: `c${i}`, sessionId: `c${i}` }));

describe("palette rows", () => {
  it("lays the groups out in order with the client's own groups after the runtime's", () => {
    const rows = layout({
      commands: matchingCommands("new chat", true).slice(0, 1),
      automations: [agent()],
      settings: [
        { id: "providers.keys", category: "providers", title: "Keys", place: "Providers" }
      ],
      askQuery: "to"
    });
    expect(rows.map((row) => row.group)).toEqual([
      "commands",
      "chats",
      "projects",
      "artifacts",
      "automations",
      "settings",
      "ask"
    ]);
    expect(firstRowOf(rows, "projects")).toBe(2);
    expect(firstRowOf(layout({ result: result({ chats: [] }) }), "chats")).toBe(-1);
  });

  it("caps a group at five on the All tab and points to its tab", () => {
    const rows = layout({
      result: result({ chats: manyChats(8), totals: { chat: 12, project: 1, artifact: 1 } })
    });
    const chats = rows.filter((row) => rowGroup(row) === "chats");
    expect(chats).toHaveLength(6);
    expect(chats.at(-1)).toMatchObject({
      group: "more",
      target: "chats",
      total: 12,
      atLeast: false
    });
    expect(rowTitle(chats.at(-1)!)).toBe("Show all 12 chats");
    // The "Show all" row is no jump target.
    expect(firstRowOf(rows, "chats")).toBe(0);
  });

  it("says 'Show more' for a lower-bound total and for an unknown one", () => {
    const bounded = layout({
      result: result({ chats: manyChats(6), totals: { chat: 50 }, totalsAtLeast: ["chat"] })
    });
    expect(rowTitle(bounded.find((row) => row.group === "more")!)).toBe("Show more chats");
    const unknown = layout({ result: result({ chats: manyChats(7) }) });
    expect(rowTitle(unknown.find((row) => row.group === "more")!)).toBe("Show more chats");
    const exact = layout({ result: result({ chats: manyChats(5), totals: { chat: 5 } }) });
    expect(exact.some((row) => row.group === "more")).toBe(false);
  });

  it("shows every hit, with no Show all row, on a kind tab", () => {
    const rows = layout({
      capped: false,
      result: result({ chats: manyChats(9), totals: { chat: 9 } })
    });
    expect(rows.filter((row) => row.group === "chats")).toHaveLength(9);
    expect(rows.some((row) => row.group === "more")).toBe(false);
  });

  it("titles the chat group Recent chats for an empty query", () => {
    expect(groupTitle("chats", true)).toBe("Recent chats");
    expect(groupTitle("chats", false)).toBe("Chats");
    expect(groupTitle("automations", false)).toBe("Automations");
    expect(groupTitle("ask", false)).toBeNull();
  });

  it("draws plain glyphs for chats and own groups, tiles for projects and files", () => {
    const [chatRow, projectRow, artifactRow] = layout();
    expect(rowGlyph(chatRow!)).toEqual({ glyph: "chat-circle", tint: "accent", tile: false });
    expect(rowGlyph(projectRow!)).toEqual({ glyph: "plant", tint: "accent", tile: true });
    expect(rowGlyph(artifactRow!)).toEqual({ glyph: "globe", tint: "accent", tile: true });
    const [automationRow] = layout({
      result: result({ chats: [], projects: [], artifacts: [] }),
      automations: [agent()]
    });
    expect(rowGlyph(automationRow!)?.glyph).toBe("lightning");
  });

  it("writes the secondary line without the date or the scope", () => {
    const [chatRow, projectRow, artifactRow] = layout();
    expect(rowDetail(chatRow!, "all")).toEqual({ lead: "Garden" });
    expect(rowDetail(chatRow!, "workspace")).toBeNull();
    const passage = layout({
      result: result({
        chats: [{ ...chat, subtitle: "…the tomato beds…", subtitleRanges: [[5, 11]] }]
      })
    })[0]!;
    expect(rowDetail(passage, "all")).toEqual({
      lead: "Garden",
      text: "…the tomato beds…",
      ranges: [[5, 11]]
    });
    expect(rowDetail(projectRow!, "all")).toEqual({ text: "3 chats" });
    expect(rowDetail(artifactRow!, "all")).toEqual({ lead: "Garden", text: "Tomato varieties" });
    const [automationRow] = layout({
      automations: [agent()],
      result: result({ chats: [], projects: [], artifacts: [] })
    });
    expect(rowDetail(automationRow!, "all")).toEqual({ text: "Summarises the inbox" });
    expect(rowLabel(chatRow!, "all")).toBe("Tomato varieties, Garden");
  });

  it("drops a leading repeat of the title from the passage and shifts its ranges", () => {
    const row = layout({
      result: result({
        chats: [
          {
            ...chat,
            subtitle: "Tomato varieties: Roma and San Marzano grow well",
            subtitleRanges: [
              [0, 6],
              [26, 31]
            ]
          }
        ]
      })
    })[0]!;
    expect(rowDetail(row, "all")).toEqual({
      lead: "Garden",
      text: "Roma and San Marzano grow well",
      ranges: [[8, 13]]
    });
    const echoOnly = layout({
      result: result({ chats: [{ ...chat, subtitle: "Tomato varieties" }] })
    })[0]!;
    expect(rowDetail(echoOnly, "all")).toEqual({ lead: "Garden" });
  });

  it("writes no count line for a project without chats", () => {
    const empty = layout({
      result: result({ projects: [{ ...project, chatCount: 0 }] })
    })[1]!;
    expect(rowDetail(empty, "all")).toBeNull();
  });

  it("shows the clock time today, else the date label, and the archive date in the archive", () => {
    const [chatRow, , artifactRow] = layout();
    expect(rowTime(chatRow!, "all", NOW)).toMatch(/9/);
    expect(rowTime(artifactRow!, "all", NOW)).toBe("Yesterday");
    const archived = layout({
      result: result({ chats: [{ ...chat, archived: true, archivedAt: at(9, 15) }] })
    })[0]!;
    expect(rowTime(archived, "archived", NOW)).toBe("Yesterday");
    expect(rowTime(layout()[1]!, "all", NOW)).toBeNull();
  });

  it("tags related, design and automation states; archived only outside the archive", () => {
    const tagsOf = (hit: SearchHit, scope: "all" | "archived" = "all") =>
      rowTags(layout({ result: result({ chats: [hit], projects: [], artifacts: [] }) })[0]!, scope);
    expect(tagsOf(chat)).toEqual([]);
    expect(tagsOf({ ...chat, matchType: "semantic" })).toEqual(["related"]);
    expect(tagsOf({ ...chat, design: true })).toEqual(["design"]);
    expect(tagsOf({ ...chat, archived: true })).toEqual(["archived"]);
    expect(tagsOf({ ...chat, archived: true }, "archived")).toEqual([]);
    const tagOf = (over: Partial<AgentView>) =>
      rowTags(
        layout({
          result: result({ chats: [], projects: [], artifacts: [] }),
          automations: [agent(over)]
        })[0]!,
        "all"
      );
    expect(tagOf({})).toEqual([]);
    expect(tagOf({ paused: true })).toEqual(["paused"]);
    expect(tagOf({ waiting: true })).toEqual(["running"]);
  });
});
