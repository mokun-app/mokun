import { describe, expect, it } from "vitest";

import { buildToolPresentation } from "./build-tool-presentation.js";
import { LiveTurnTracker } from "./live-turn-tracker.js";

function built(
  toolName: string,
  args: Record<string, unknown>,
  phase: "completed" | "running" = "completed"
) {
  return buildToolPresentation({ toolName, args, phase, rawOutput: "plain text output" });
}

describe("rail target of shell calls", () => {
  it("names the program in its own field and a subfolder as the target, never a cwd of '.'", () => {
    const dot = built("shell_exec", { command: "npm test", working_directory: "." });
    expect([dot.program, dot.subtitle]).toEqual(["npm", undefined]);
    const start = built("shell_start", { command: "pytest -q", cwd: "./" });
    expect([start.program, start.subtitle]).toEqual(["pytest", undefined]);
    const folder = built("shell_exec", { command: "make build", cwd: "web" });
    expect([folder.program, folder.subtitle]).toEqual(["make", "web"]);
  });

  it("carries the program while the step runs and not on other shell tools", () => {
    expect(built("shell_exec", { command: "ls -la" }, "running").program).toBe("ls");
    expect(built("shell_read", { task_id: "t1" }).program).toBeUndefined();
  });

  it("names the program of the line's last step, read by the shell parser", () => {
    const brief = (command: string) => built("shell_exec", { command }).program;
    expect(brief("npm test 2>&1 | tail -40")).toBe("npm");
    expect(brief('grep -rn "TODO\\|FIXME\\|HACK" --exclude-dir=.git . 2>&1')).toBe("grep");
    expect(brief("awk -F, 'NR>1{t[$1]+=$3}' umsatz.csv | sort")).toBe("awk");
    expect(brief("git log --oneline -5; echo; git status --short")).toBe("git");
    expect(brief("cd web && CI=1 npx vitest run")).toBe("vitest");
    expect(brief("uv run pytest -q")).toBe("pytest");
    expect(brief("uv pip install requests")).toBe("uv");
    expect(brief("sudo /usr/bin/make install")).toBe("make");
    expect(brief('bash -c "npm run build"')).toBe("bash");
  });

  it("keeps the full command expand-only", () => {
    expect(built("shell_exec", { command: "npm test --silent" }).command).toBe("npm test --silent");
  });
});

describe("rail target of search and read calls", () => {
  it("names the query of a search, not its scope", () => {
    for (const path of [undefined, ".", "src"]) {
      const p = built("workspace_search", { query: "needle", ...(path ? { path } : {}) });
      expect(p.subtitle).toBe("needle");
      expect(p.summary).toBe("needle");
      expect(p.targetPath).toBeUndefined();
    }
  });

  it("names the first file of a multi-file read and how many follow", () => {
    expect(built("workspace_read", { paths: ["src/a.ts", "src/b.ts", "c.ts"] })).toMatchObject({
      subtitle: "src/a.ts and 2 more",
      targetPath: "src/a.ts"
    });
    expect(built("workspace_read", { paths: ["only.ts"] }).subtitle).toBe("only.ts");
  });

  it("names the file of a document reference", () => {
    expect(built("workspace_read", { ref: "sheet.xlsx#Costs!A1:C3" })).toMatchObject({
      subtitle: "sheet.xlsx",
      targetPath: "sheet.xlsx"
    });
  });
});

describe("LiveTurnTracker.completeTool target", () => {
  it("keeps the running row's subtitle when the completion carries none", () => {
    const tracker = new LiveTurnTracker();
    tracker.upsertTool({
      toolCallId: "c1",
      toolName: "workspace_search",
      args: { query: "needle" }
    });
    tracker.completeTool("c1", "completed", undefined, { title: "Searched the project" });
    expect(tracker.getPresentation()!.steps[0]!.subtitle).toBe("needle");
  });
});
