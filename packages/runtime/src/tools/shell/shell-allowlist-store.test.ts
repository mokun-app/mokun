import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import { defaultSettings } from "../../settings/default-settings.js";
import { isShellCommandAllowed } from "./shell-allowlist-policy.js";
import {
  allowShippedEverywhere,
  changeProjectCommands,
  keepShippedInside,
  loadAllowedCommands,
  loadProjectCommands,
  loadShippedEverywhere,
  updateAllowedCommands
} from "./shell-allowlist-store.js";

const shipped = defaultSettings.allowedCommands;

function configDirWith(content?: unknown): string {
  const dir = makeTempDirSync("mokun-allowlist-store-");
  if (content !== undefined) {
    fs.writeFileSync(
      path.join(dir, "shell-allowed-commands.json"),
      typeof content === "string" ? content : JSON.stringify(content)
    );
  }
  return dir;
}

/** One write as the settings pipeline makes it: from the list a process holds to the next one. */
function change(dir: string, next: (held: string[]) => string[], held = loadAllowedCommands(dir)) {
  updateAllowedCommands(dir, held, next(held));
}

describe("the shipped allow list", () => {
  it.each([
    "node -e 'x()'",
    "python3 build.py",
    "curl https://example.com",
    "npm install left-pad",
    "cp notes.txt ~/.zshrc",
    "mkdir build",
    "find . -name '*.ts' -exec node run.js {} +"
  ])("does not answer %j", (command) => {
    expect(isShellCommandAllowed(command, shipped, "/work/project")).toBe(false);
  });

  it("answers looking around, also from a subfolder", () => {
    expect(isShellCommandAllowed("cd src && ls -la | head -5", shipped, "/work/project")).toBe(
      true
    );
  });
});

describe("the stored allow list", () => {
  it("is the shipped list where nothing is stored or the file is damaged", () => {
    expect(loadAllowedCommands(configDirWith())).toEqual(shipped);
    expect(loadAllowedCommands(configDirWith("{ not json"))).toEqual(shipped);
  });

  it("keeps a removed shipped prefix removed and brings it back when it is added again", () => {
    const dir = configDirWith();
    change(dir, (held) => held.filter((prefix) => prefix !== "cat"));
    expect(loadAllowedCommands(dir)).not.toContain("cat");
    change(dir, (held) => [...held, "npm test"]);
    expect(loadAllowedCommands(dir)).not.toContain("cat");
    change(dir, (held) => [...held, "cat"]);
    expect(loadAllowedCommands(dir)).toEqual([...shipped, "npm test"]);
  });

  it("applies only the change of a process that holds an older list", () => {
    const dir = configDirWith();
    const older = loadAllowedCommands(dir);
    change(dir, (held) => [...held.filter((prefix) => prefix !== "cat"), "make lint"]);
    change(dir, (held) => [...held, "npm test"], older);
    const stored = loadAllowedCommands(dir);
    expect(stored).not.toContain("cat");
    expect(stored).toEqual(expect.arrayContaining(["make lint", "npm test"]));
  });

  it("writes nothing when the list did not change", () => {
    const dir = configDirWith();
    change(dir, (held) => [...held]);
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it("reads the user's own prefixes out of a file the whole shipped list was written into", () => {
    const listed = [...shipped, "npm", "node", "curl", "docker", "npm test", "make lint"];
    for (const file of [{ schemaVersion: 1, allowedCommands: listed }, listed]) {
      expect(loadAllowedCommands(configDirWith(file))).toEqual([
        ...shipped,
        "npm test",
        "make lint"
      ]);
    }
  });

  it("reads a shipped prefix missing from such a file as removed", () => {
    const dir = configDirWith({ schemaVersion: 1, allowedCommands: ["ls", "cd", "npm test"] });
    expect(loadAllowedCommands(dir)).toEqual(["ls", "cd", "npm test"]);
  });

  it("keeps a prefix that used to be shipped once the user adds it", () => {
    const dir = configDirWith({ schemaVersion: 1, allowedCommands: [...shipped, "npm"] });
    expect(loadAllowedCommands(dir)).not.toContain("npm");
    change(dir, (held) => [...held, "npm"]);
    expect(loadAllowedCommands(dir)).toContain("npm");
  });
});

describe("a shipped command the user allowed everywhere", () => {
  it("is remembered beside the list, which shows it once", () => {
    const dir = configDirWith();
    allowShippedEverywhere(dir, ["cat", "npm"]);
    expect(loadShippedEverywhere(dir)).toEqual(["cat"]);
    expect(loadAllowedCommands(dir)).toEqual(shipped);
  });

  it("ends when it is removed, and a later write of the list does not bring it back", () => {
    const dir = configDirWith();
    allowShippedEverywhere(dir, ["cat"]);
    change(dir, (held) => held.filter((prefix) => prefix !== "cat"));
    expect(loadShippedEverywhere(dir)).toEqual([]);
    change(dir, (held) => [...held, "cat"]);
    expect(loadAllowedCommands(dir)).toContain("cat");
    expect(loadShippedEverywhere(dir)).toEqual([]);
  });

  it("comes back to the list when it was removed before", () => {
    const dir = configDirWith();
    change(dir, (held) => held.filter((prefix) => prefix !== "cat"));
    allowShippedEverywhere(dir, ["cat"]);
    expect(loadAllowedCommands(dir)).toContain("cat");
  });

  it("answers for the project only again after a reset, and the user's own stay", () => {
    const dir = configDirWith();
    change(dir, (held) => [...held, "make lint"]);
    allowShippedEverywhere(dir, ["cat"]);
    keepShippedInside(dir);
    expect(loadShippedEverywhere(dir)).toEqual([]);
    expect(loadAllowedCommands(dir)).toEqual([...shipped, "make lint"]);
  });
});

describe("commands allowed in one project", () => {
  it("survive every write of the app's list and leave with their last entry", () => {
    const dir = configDirWith();
    changeProjectCommands(dir, "/work/station", { add: ["npm test", "make lint"] });
    changeProjectCommands(dir, "/work/harbour", { add: ["go test"] });
    change(dir, (held) => [...held, "npm run"]);
    allowShippedEverywhere(dir, ["cat"]);
    keepShippedInside(dir);
    expect(loadProjectCommands(dir, "/work/station")).toEqual(["npm test", "make lint"]);
    expect(loadProjectCommands(dir, "/work/harbour")).toEqual(["go test"]);
    changeProjectCommands(dir, "/work/harbour", { remove: ["go test"] });
    expect(loadProjectCommands(dir, "/work/harbour")).toEqual([]);
    expect(loadAllowedCommands(dir)).toEqual([...shipped, "npm run"]);
  });
});
