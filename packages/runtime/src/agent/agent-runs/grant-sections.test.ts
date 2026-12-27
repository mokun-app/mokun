import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { permissionRuleIdentity } from "../../permissions/permission-rule-parse.js";
import { editAgentGrants } from "./grant-edit.js";
import { buildGrantSections, describeAgentGrantsForEditor } from "./grant-sections.js";

const vector = JSON.parse(
  readFileSync(new URL("../../../../../contracts/agent-grant-diff.json", import.meta.url), "utf8")
) as { saved: string[]; draft: string[]; description: unknown };

const describeAgainst = (draft: string[], saved: string[]) =>
  describeAgentGrantsForEditor(draft, "en", { catalog: [], saved, now: 0 });

/** Removes the row's rules and gives it back with the change the runtime sent. */
function restored(saved: string[], draft: string[]): string[] {
  const { removed } = describeAgainst(draft, saved).diff!;
  const rows = [
    ...removed.connections,
    ...removed.folders,
    ...(removed.web.search ? [removed.web.search] : []),
    ...removed.web.sites,
    ...removed.commands,
    ...removed.other
  ];
  return rows.reduce((grants, row) => editAgentGrants(grants, row.restore, []), draft);
}

const identities = (rules: readonly string[]) => rules.map(permissionRuleIdentity).sort();

describe("the rows of a draft against the saved agent", () => {
  it("answers the shared vector the clients decode", () => {
    expect(describeAgainst(vector.draft, vector.saved)).toEqual(vector.description);
  });

  it("names nothing when no saved list is given, and nothing when nothing changed", () => {
    expect(describeAgentGrantsForEditor(["WebSearch"], "en", { catalog: [] }).diff).toBeUndefined();
    expect(describeAgainst(["WebSearch"], ["WebSearch"]).diff).toMatchObject({
      added: [],
      changed: []
    });
  });

  it("marks a row whose rules differ under the same id", () => {
    const { diff } = describeAgainst(["Read(//d/**)", "Edit(//d/**)"], ["Read(//d/**)"]);
    expect(diff!.changed).toEqual(["folder:/d"]);
    expect(diff!.added).toEqual([]);
  });

  it("does not count a rule spelled another way as a change", () => {
    expect(describeAgainst(["Bash(git :*)"], ["Bash(git:*)"]).diff!.changed).toEqual([]);
  });

  it("gives the same row id to the same subject in any list", () => {
    const ids = (rules: string[]) =>
      buildGrantSections(rules, { catalog: [] }).folders.map((row) => row.rowId);
    expect(ids(["Read(//d/**)"])).toEqual(ids(["Delete(//d/**)", "Edit(//d/**)"]));
  });
});

describe("restoring a removed row grants exactly what it did", () => {
  it.each([
    ["a star typed in a command", "Bash(ls \\*)"],
    ["a command pattern", "Bash(git log *)"],
    ["any website", "WebFetch"],
    ["any website in the browser", "browser"],
    ["a folder that only may delete", "Delete(//d/**)"],
    ["a folder that only may edit", "Edit(//d/**)"],
    ["a folder with a star in its name", "Read(//d/a[*]b/**)"],
    ["a server-wide connection", "mcp__notes"],
    ["web search", "WebSearch"],
    ["a rule no control owns", "Read"]
  ])("%s", (_name, rule) => {
    const saved = [rule, "Bash(npm test)"];
    expect(identities(restored(saved, ["Bash(npm test)"]))).toEqual(identities(saved));
  });

  it("brings the saved rules back, not the ones a row of that subject held since", () => {
    const saved = ["Read(//d/**)"];
    const widened = ["Read(//d/**)", "Edit(//d/**)", "Delete(//d/**)"];
    expect(describeAgainst(widened, saved).diff!.changed).toEqual(["folder:/d"]);
    expect(restored(saved, [])).toEqual(saved);
  });

  it("adds no row for a subject the draft still has", () => {
    expect(restored(["Read(//d/**)"], ["Delete(//d/**)"])).toEqual(["Delete(//d/**)"]);
  });
});
