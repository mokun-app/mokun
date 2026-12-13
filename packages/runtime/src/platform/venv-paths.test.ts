import { describe, expect, it } from "vitest";

import { venvBinDir, venvCreators, venvExecutable } from "./venv-paths.js";

describe("venv paths", () => {
  it("uses bin on POSIX and Scripts with .exe on Windows", () => {
    expect(venvBinDir("proj/.venv", "linux")).toBe("proj/.venv/bin");
    expect(venvExecutable("proj/.venv", "pip", "darwin")).toBe("proj/.venv/bin/pip");
    expect(venvBinDir("proj/.venv", "win32")).toMatch(/Scripts$/);
    expect(venvExecutable("proj/.venv", "python", "win32")).toMatch(/Scripts[\\/]python\.exe$/);
  });

  it("creates venvs with python3 on POSIX and python then the py launcher on Windows", () => {
    expect(venvCreators("linux")).toEqual([{ command: "python3", args: [] }]);
    expect(venvCreators("win32")).toEqual([
      { command: "python", args: [] },
      { command: "py", args: ["-3"] }
    ]);
  });
});
