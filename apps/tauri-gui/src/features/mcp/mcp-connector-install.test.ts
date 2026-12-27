import { describe, expect, it } from "vitest";
import { customServerNames } from "./mcp-connector-install.js";

describe("customServerNames", () => {
  it("names only the servers added from a config", () => {
    expect(
      customServerNames(
        [
          { name: "github", bundled: false },
          { name: "linear", bundled: false },
          { name: "codegraph", bundled: true },
          { name: "notes-server", bundled: false }
        ],
        [
          { name: "github", installed: true },
          { name: "linear", installed: false }
        ]
      )
    ).toEqual(["linear", "notes-server"]);
  });
});
