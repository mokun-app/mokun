import { existsSync, mkdirSync, readdirSync, symlinkSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";
describe("readProgramArguments (live eval cowork_hard 2026-10-06)", () => {
  it("runs program text sent as script as code, and a .py named as file as the script", async () => {
    const { readProgramArguments } = await import("./analysis-scripts.js");
    const inline = readProgramArguments({ script: "import pandas as pd\nprint(1)" });
    expect(inline).toMatchObject({
      script: "",
      code: "import pandas as pd\nprint(1)",
      fileAsScript: false
    });
    expect(inline.note).toContain("ran as `code`");
    const fileScript = readProgramArguments({ file: "tmp_calc.py" });
    expect(fileScript).toMatchObject({ script: "tmp_calc.py", code: "", fileAsScript: true });
    expect(fileScript.note).toContain("ran as `script`");
  });

  it("leaves real script paths, data files and explicit code alone", async () => {
    const { readProgramArguments } = await import("./analysis-scripts.js");
    expect(readProgramArguments({ script: "artifacts/scripts/summe.py" })).toEqual({
      script: "artifacts/scripts/summe.py",
      code: "",
      fileAsScript: false
    });
    expect(readProgramArguments({ file: "Export/zahlungen.csv", code: "result = 1" })).toEqual({
      script: "",
      code: "result = 1",
      fileAsScript: false
    });
    expect(readProgramArguments({ file: "helper.py", code: "result = 1" }).fileAsScript).toBe(
      false
    );
  });
});

describe("resolveScriptArgument through planted links", () => {
  it("refuses to save a program through a linked scripts folder", async () => {
    const { resolveScriptArgument } = await import("./analysis-scripts.js");
    const base = await makeTempDir("mokun-scripts-link-");
    const root = path.join(base, "project");
    const outside = path.join(base, "elsewhere");
    mkdirSync(path.join(root, "artifacts"), { recursive: true });
    mkdirSync(outside, { recursive: true });
    symlinkSync(outside, path.join(root, "artifacts", "scripts"));
    const result = await resolveScriptArgument(
      "artifacts/scripts/calc.py",
      "print(1)",
      { workspaceRoot: root },
      { workspaceRoot: root }
    );
    expect(result).toHaveProperty("error");
    expect(existsSync(path.join(outside, "calc.py"))).toBe(false);
  });
});

describe("the draft of a failed program", () => {
  const failed = { success: false, dataFiles: [] };
  const program = "x = 1\n".repeat(12);

  it("goes to the scratch folder and is not kept without one", async () => {
    const { keepInlineProgram } = await import("./analysis-scripts.js");
    const root = await makeTempDir("mokun-scripts-draft-");
    expect(await keepInlineProgram(program, failed, { workspaceRoot: root })).toBeNull();
    expect(readdirSync(root)).toEqual([]);
    const io = { workspaceRoot: root, draftDir: ".mokun/tmp/harbor-7" };
    expect(await keepInlineProgram(program, failed, io)).toBe(".mokun/tmp/harbor-7/draft.py");
    expect(readdirSync(root)).toEqual([".mokun"]);
  });

  it("is not kept for a sub-agent", async () => {
    const { scriptIo } = await import("../definitions/handlers/analysis-disclosure.js");
    const { runAsSubAgentWorker } = await import("../shell/shell-task-owner.js");
    const deps = { workspaceRoot: "/project", sessionId: "harbor-7" };
    expect(scriptIo(deps).draftDir).toBe(".mokun/tmp/harbor-7");
    const worker = { id: "sub-1", name: "Glyph" };
    expect(runAsSubAgentWorker(worker, () => scriptIo(deps)).draftDir).toBeUndefined();
  });
});

describe("keepInlineProgram names", () => {
  it.each([
    ["umsatz.csv", "umsatz.py"],
    ["Выручка.csv", "выручка.py"],
    ["売上データ.csv", "売上データ.py"]
  ])("names the saved script after the data file (%s)", async (dataFile, expected) => {
    const { keepInlineProgram } = await import("./analysis-scripts.js");
    const root = await makeTempDir("mokun-scripts-name-");
    const saved = await keepInlineProgram("result = 1", { success: true, dataFiles: [dataFile] }, {
      workspaceRoot: root
    } as never);
    expect(saved && path.basename(saved)).toBe(expected);
  });
});
