import { execFileSync } from "node:child_process";
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { AGENT_PROMPT_MAX_CHARS } from "./agent-definition-fields.js";
import { loadAgentCatalog } from "./agent-definitions.js";

function setup() {
  const workspaceRoot = makeTempDirSync("mokun-agent-diag-ws-");
  const homeDir = makeTempDirSync("mokun-agent-diag-home-");
  const dir = path.join(workspaceRoot, ".mokun", "agents");
  mkdirSync(dir, { recursive: true });
  const write = (file: string, frontmatter: string, body = "Do the job well.") =>
    writeFileSync(path.join(dir, file), `---\n${frontmatter}\n---\n${body}\n`);
  return { paths: { workspaceRoot, homeDir }, dir, write };
}

describe("agent definition files", () => {
  it("never reads a device, a pipe or a folder in place of a definition", () => {
    const { paths, dir, write } = setup();
    write("ok.md", "name: ok\ndescription: fine");
    symlinkSync("/dev/zero", path.join(dir, "zero.md"));
    execFileSync("mkfifo", [path.join(dir, "pipe.md")]);
    mkdirSync(path.join(dir, "folder.md"));
    const catalog = loadAgentCatalog(paths);
    expect(catalog.agents.map((a) => a.name)).toEqual(["ok"]);
    const refused = catalog.diagnostics.filter((d) => d.message.includes("not a regular file"));
    expect(refused.map((d) => path.basename(d.path)).sort()).toEqual([
      "folder.md",
      "pipe.md",
      "zero.md"
    ]);
  });

  it("refuses a file larger than any legal definition", () => {
    const { paths, dir, write } = setup();
    write("big.md", "name: big\ndescription: huge", "x".repeat(2_000_000));
    const catalog = loadAgentCatalog(paths);
    expect(catalog.agents).toEqual([]);
    expect(catalog.diagnostics[0]?.message).toMatch(/more than the \d+ an agent definition/);
    expect(path.basename(dir)).toBe("agents");
  });

  it("names the agent in what it cuts or ignores", () => {
    const { paths, write } = setup();
    write(
      "long.md",
      [
        "name: long",
        "description: d",
        "script: ./run.sh",
        "notify: never",
        "model: some-id",
        "skills: [no-such-skill]",
        "grants:",
        "  - Bash(git log --format=%h: %s)"
      ].join("\n"),
      "y".repeat(AGENT_PROMPT_MAX_CHARS + 10)
    );
    const catalog = loadAgentCatalog({ ...paths, skillResolves: () => false });
    expect(catalog.agents[0]?.prompt).toHaveLength(AGENT_PROMPT_MAX_CHARS);
    const messages = catalog.diagnostics.map((d) => d.message).join("\n");
    expect(catalog.diagnostics.every((d) => d.agent === "long")).toBe(true);
    expect(messages).toMatch(/only the first 16000 are kept/);
    expect(messages).toMatch(/"script" is ignored without mode: script/);
    expect(messages).toMatch(/write "notify: \{ mode: never \}"/);
    expect(messages).toMatch(/"model" must be a map/);
    expect(messages).toMatch(/skill "no-such-skill" is not installed/);
    expect(messages).toMatch(/YAML read the entry as a map/);
    expect(messages).not.toMatch(/\[object Object\]/);
  });

  it("says which files the agent limit dropped", () => {
    const { paths, dir, write } = setup();
    for (let i = 0; i < 34; i += 1) {
      const name = `a${String(i).padStart(2, "0")}`;
      write(`${name}.md`, `name: ${name}\ndescription: d`);
    }
    const catalog = loadAgentCatalog(paths);
    expect(catalog.agents).toHaveLength(32);
    const dropped = catalog.diagnostics.filter((d) => d.message.includes("at most 32"));
    expect(dropped.map((d) => d.agent)).toEqual(["a32", "a33"]);
    expect(path.dirname(dropped[0]!.path)).toBe(dir);
  });
});
