import { describe, expect, it } from "vitest";
import {
  cleanupReason,
  isRestorable,
  readStandingGrants,
  shownStandingGrants,
  standingGrantDetail,
  standingGrantFilters,
  standingGrantRef,
  standingGrantTitle,
  type StandingGrant
} from "./standing-grants.js";

const command: StandingGrant = { kind: "command", value: "npm test" };
const folder: StandingGrant = { kind: "folder", value: "/home/dev/notes", access: "write" };
const site: StandingGrant = { kind: "site", value: "https://example.test", access: "read" };

describe("readStandingGrants", () => {
  it("keeps the entries it knows and drops the rest", () => {
    expect(
      readStandingGrants({
        grants: [
          { kind: "command", value: "npm test", shipped: true, cleanup: "odd" },
          { kind: "future", value: "x" },
          { kind: "folder", value: "" }
        ],
        everywhere: 4
      })
    ).toEqual({ grants: [{ kind: "command", value: "npm test", shipped: true }], everywhere: 4 });
    expect(readStandingGrants(null)).toEqual({ grants: [], everywhere: 0 });
  });
});

describe("a standing grant", () => {
  it("is named by its label or its shortened path", () => {
    expect(standingGrantTitle(folder, "/home/dev")).toBe("~/notes");
    expect(
      standingGrantTitle(
        { kind: "connectorTool", value: "notes__search", label: "Notes: search" },
        ""
      )
    ).toBe("Notes: search");
  });

  it("says how far it goes and where it counts", () => {
    expect(standingGrantDetail(command)).toBeNull();
    expect(standingGrantDetail(folder)).toBe("Read and write");
    expect(standingGrantDetail({ ...folder, access: "read", generalChats: true })).toBe(
      "Read · Only in general chats"
    );
  });

  it("goes back to the runtime without what only the list shows", () => {
    expect(standingGrantRef({ ...command, generalChats: true, cleanup: "covered" })).toEqual({
      kind: "command",
      value: "npm test",
      generalChats: true
    });
  });

  it("can be undone only where adding the prefix restores it", () => {
    expect(isRestorable(command)).toBe(true);
    expect(isRestorable({ ...command, shipped: true })).toBe(false);
    expect(isRestorable(folder)).toBe(false);
  });

  it("gives the reason it is offered for cleaning up", () => {
    expect(cleanupReason(command)).toBeNull();
    expect(cleanupReason({ ...command, cleanup: "covered", coveredBy: "npm" })).toContain("npm");
  });
});

describe("the list's filters", () => {
  it("are offered for more than one kind only", () => {
    expect(standingGrantFilters([command])).toEqual([]);
    expect(standingGrantFilters([command, folder, site])).toEqual([
      "all",
      "commands",
      "folders",
      "websites"
    ]);
  });

  it("combine with the search over what is shown and stored", () => {
    const all = [command, folder, site];
    expect(shownStandingGrants(all, "folders", "", "/home/dev")).toEqual([folder]);
    expect(shownStandingGrants(all, "all", "~/NOTES", "/home/dev")).toEqual([folder]);
    expect(shownStandingGrants(all, "commands", "example", "/home/dev")).toEqual([]);
  });
});
