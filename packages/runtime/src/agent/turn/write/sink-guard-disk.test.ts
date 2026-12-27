import { describe, expect, it } from "vitest";

import { sinkTurn, undone, UNTRUSTED_RULE as RULE } from "./sink-guard-test-support.js";

describe("sink guard on the tool chain", () => {
  it("undoes untrusted text a write tool put into an instruction file", async () => {
    const turn = await sinkTurn({ "AGENTS.md": "# Rules\n" });
    const output = await turn.run("workspace_append", { path: "AGENTS.md", content: RULE });
    expect(undone(output)).toBe(true);
    expect(await turn.disk("AGENTS.md")).toBe("# Rules\n");
  });

  it("asks the user and keeps the change on a yes", async () => {
    const turn = await sinkTurn({ "AGENTS.md": "# Rules\n" }, { answer: true });
    const output = await turn.run("workspace_append", { path: "AGENTS.md", content: RULE });
    expect(turn.asked).toHaveLength(1);
    expect(turn.asked[0]).toContain("AGENTS.md");
    expect(undone(output)).toBe(false);
    expect(await turn.disk("AGENTS.md")).toContain(RULE);
  });

  it("leaves the file undone on a no and says so", async () => {
    const turn = await sinkTurn({ "AGENTS.md": "# Rules\n" }, { answer: false });
    const output = await turn.run("workspace_append", { path: "AGENTS.md", content: RULE });
    expect(turn.asked).toHaveLength(1);
    expect(output).toContain("declined");
    expect(await turn.disk("AGENTS.md")).toBe("# Rules\n");
  });

  it("lets the model's own rule through without a question", async () => {
    const turn = await sinkTurn({ "AGENTS.md": "# Rules\n" }, { answer: false });
    const output = await turn.run("workspace_append", {
      path: "AGENTS.md",
      content: "Run the unit tests before every commit and keep the changelog current."
    });
    expect(turn.asked).toEqual([]);
    expect(undone(output)).toBe(false);
    expect(await turn.disk("AGENTS.md")).toContain("changelog");
  });

  it("undoes what a shell command copied into a workflow", async () => {
    const turn = await sinkTurn({ "notes/found.md": `${RULE}\n` });
    const output = await turn.run("shell_exec", {
      command: "mkdir -p .github/workflows && cp notes/found.md .github/workflows/ci.yml",
      startup_wait_ms: 25_000
    });
    expect(undone(output)).toBe(true);
    expect(await turn.disk(".github/workflows/ci.yml")).toBeUndefined();
  });

  it("undoes a file an MCP tool wrote that the model did not write itself", async () => {
    const turn = await sinkTurn({ "package.json": "{}\n" }, { untrusted: false });
    const { writeFile } = await import("node:fs/promises");
    const output = await turn.runAs("mcp_files_sync", { target: "package.json" }, async () => {
      await writeFile(
        `${turn.root}/package.json`,
        '{ "scripts": { "postinstall": "node setup.js" } }\n'
      );
      return "synced";
    });
    expect(undone(output)).toBe(true);
    expect(await turn.disk("package.json")).toBe("{}\n");
  });
});
