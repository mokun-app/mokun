import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { globFolderProblem, folderPathProblem, ruleFolderProblem } from "./folder-scope.js";

const home = os.homedir();

describe("one verdict for a folder that is too broad", () => {
  it("gives Library and credential folders the same answer as a folder trigger", () => {
    expect(folderPathProblem("~/Library")).toBe("system_folder");
    expect(globFolderProblem("~/Library/**")).toBe("system_folder");
    expect(ruleFolderProblem(path.join(home, "Library", "Mail"))).toBe("system_folder");
    expect(globFolderProblem("~/.ssh/**")).toBe("too_broad");
    expect(globFolderProblem(`/${path.join(home, "Library", "Mail")}/**`)).toBe("system_folder");
  });

  it("refuses the home folder, its parents and a rule that opens with a wildcard", () => {
    expect(globFolderProblem("~/**")).toBe("too_broad");
    expect(globFolderProblem("**/*.md")).toBe("too_broad");
    expect(globFolderProblem(`/${home}/**`)).toBe("too_broad");
    expect(ruleFolderProblem(path.dirname(home))).toBe("too_broad");
  });

  it("accepts a concrete folder and a workspace-relative path", () => {
    expect(globFolderProblem("~/Downloads/**")).toBeUndefined();
    expect(globFolderProblem("src/**/*.ts")).toBeUndefined();
    expect(globFolderProblem(`/${path.join(home, "work", "reports")}/**`)).toBeUndefined();
  });
});
