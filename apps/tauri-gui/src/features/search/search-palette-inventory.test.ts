import { describe, expect, it } from "vitest";
import {
  offeredKinds,
  offeredScopes,
  paletteOffers,
  readInventory,
  scopeControlShown,
  shownKindOf,
  shownScopeOf
} from "./search-palette-inventory.js";

const ALL = ["all", "workspace", "archived"] as const;

describe("search palette inventory", () => {
  it("reads the runtime's answer and drops unknown values", () => {
    expect(readInventory({ scopes: ["workspace", "bogus"], kinds: ["chat", 3] })).toEqual({
      scopes: ["workspace"],
      kinds: ["chat"]
    });
    expect(readInventory(undefined)).toBeNull();
    expect(readInventory({ scopes: ["all"] })).toBeNull();
  });

  it("offers everything while the inventory is unknown", () => {
    expect(offeredScopes(ALL, null)).toEqual([...ALL]);
    expect(offeredKinds(null)).toEqual(["all", "chat", "project", "artifact"]);
  });

  it("narrows the client's scopes and keeps their order", () => {
    const inventory = { scopes: ["archived", "all"] as const, kinds: [] };
    expect(offeredScopes(ALL, inventory)).toEqual(["all", "archived"]);
    expect(offeredScopes(["all", "archived"], { scopes: ["workspace"], kinds: [] })).toEqual([
      "all",
      "archived"
    ]);
  });

  it("hides the control for one scope and falls back to the first offered", () => {
    expect(scopeControlShown(["workspace"])).toBe(false);
    expect(scopeControlShown(["all", "archived"])).toBe(true);
    expect(shownScopeOf("all", ["workspace"])).toBe("workspace");
    expect(shownScopeOf("archived", ["all", "archived"])).toBe("archived");
  });

  it("shows tabs only for existing kinds and none below two", () => {
    const kinds = (list: Array<"chat" | "project" | "artifact">) =>
      offeredKinds({ scopes: ["all"], kinds: list });
    expect(kinds([])).toEqual([]);
    expect(kinds(["chat"])).toEqual([]);
    expect(kinds(["chat", "artifact"])).toEqual(["all", "chat", "artifact"]);
    expect(shownKindOf("project", ["all", "chat", "artifact"])).toBe("all");
    expect(shownKindOf("chat", ["all", "chat", "artifact"])).toBe("chat");
  });

  it("falls back as one: a missing scope, a missing tab, no tab in the archive", () => {
    const inventory = {
      scopes: ["workspace", "archived"] as const,
      kinds: ["chat", "artifact"] as const
    };
    expect(paletteOffers(ALL, inventory, "all", "project")).toMatchObject({
      scopes: ["workspace", "archived"],
      shownScope: "workspace",
      shownKind: "all"
    });
    expect(paletteOffers(ALL, inventory, "archived", "chat").shownKind).toBe("all");
    expect(paletteOffers(ALL, inventory, "workspace", "chat").shownKind).toBe("chat");
  });
});
