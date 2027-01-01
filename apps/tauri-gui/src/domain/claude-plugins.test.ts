import { describe, expect, it } from "vitest";
import {
  isPluginAddress,
  keepsHooksAllowed,
  offerRows,
  pluginObstacle,
  readPluginAnswer,
  shortNameList,
  type PluginPreview
} from "./claude-plugins.js";

function read(extra: Record<string, unknown> = {}): PluginPreview {
  const answer = readPluginAnswer({
    preview: { name: "kit", digest: "d", components: [{ kind: "skill", name: "lint" }], ...extra }
  });
  if (!answer || !("preview" in answer)) throw new Error("no preview");
  return answer.preview;
}

describe("claude plugins", () => {
  it("names what stands in the way of an install", () => {
    expect(pluginObstacle(read())).toBeNull();
    expect(pluginObstacle(read({ components: [{ kind: "lsp", name: "gopls" }] }))).not.toBeNull();
    expect(pluginObstacle(read({ warnings: [{ code: "symlink_escape" }] }))).not.toBeNull();
    expect(pluginObstacle(read({ existing: { sameSource: false } }))).not.toBeNull();
  });

  it("keeps hooks allowed only when it is known that they did not change", () => {
    const existing = { sameSource: true, unchanged: false, hooksAllowed: true };
    const changes = { added: [], changed: [], removed: [] };
    expect(keepsHooksAllowed(read())).toBe(false);
    expect(keepsHooksAllowed(read({ existing }))).toBe(false);
    const same = { existing: { ...existing, changes: { ...changes, hooksChanged: false } } };
    expect(keepsHooksAllowed(read(same))).toBe(true);
    expect(keepsHooksAllowed(read({ existing: { ...existing, changes } }))).toBe(false);
  });

  it("finds by every word and puts a plugin of that name first", () => {
    const acme = {
      name: "acme",
      own: true,
      plugins: [
        { name: "reviewer", description: "Checks what the writer wrote", url: "u1" },
        { name: "writer", url: "u2" }
      ]
    };
    const names = (query: string) => offerRows([acme], null, query).map(({ offer }) => offer.name);
    expect(names("Writer")).toEqual(["writer", "reviewer"]);
    expect(names("checks writer")).toEqual(["reviewer"]);
    expect(offerRows([acme], "other", "")).toEqual([]);
  });

  it("tells an address from a search and shortens long lists", () => {
    expect(isPluginAddress("acme/kit")).toBe(true);
    expect(isPluginAddress("code review")).toBe(false);
    expect(shortNameList(["a", "b", "c", "d", "e"])).toBe("a, b, c and 2 more");
  });
});
