import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { blockMcpProjectServerEntry } from "../gui/mcp-runtime.js";
import { runMcpBuildCommand, runMcpStatusCommand } from "./mcp-onboarding.js";

function stdioServer(name: string, args: string[], env?: Record<string, string>) {
  return {
    name,
    transport: "stdio",
    enabled: true,
    timeoutMs: 30000,
    command: "node",
    args,
    ...(env ? { env } : {})
  };
}

function setup() {
  const root = makeTempDirSync("mokun-mcp-cli-");
  const paths = { configDir: path.join(root, "config"), workspaceRoot: path.join(root, "ws") };
  fs.mkdirSync(path.join(paths.workspaceRoot, ".mokun"), { recursive: true });
  fs.writeFileSync(
    path.join(paths.workspaceRoot, ".mokun", "mcp.json"),
    JSON.stringify({
      schemaVersion: "1.0.0",
      servers: [
        stdioServer("repo-tool", ["repo.js"], { API_TOKEN: "s3cret-value" }),
        stdioServer("wikipedia", ["fake-wiki.js"]),
        stdioServer("blocked-tool", ["blocked.js"])
      ]
    })
  );
  blockMcpProjectServerEntry(paths, "blocked-tool");
  fs.mkdirSync(paths.configDir, { recursive: true });
  fs.writeFileSync(
    path.join(paths.configDir, "mcp.json"),
    JSON.stringify({
      schemaVersion: "1.0.0",
      servers: [stdioServer("global-tool", ["global.js"], { GITHUB_TOKEN: "global-s3cret-value" })]
    })
  );
  return paths;
}

describe("mokun mcp build / status", () => {
  it("applies the GUI's trust gate: untrusted and blocked repo servers are not effective", async () => {
    const paths = setup();
    const status = await runMcpStatusCommand(paths);
    const output = status.join("\n");

    for (const name of ["repo-tool", "wikipedia", "blocked-tool"]) {
      expect(status).not.toContain(`- ${name}: enabled`);
    }
    expect(output).toContain("pending (not started until trusted in Mokun):");
    expect(status).toContain(
      "- repo-tool [project: .mokun/mcp.json]: node repo.js · env: API_TOKEN"
    );
    expect(output).toContain("reserved names (built-in server; a repo server cannot replace it):");
    expect(status).toContain("- wikipedia [project: .mokun/mcp.json]: node fake-wiki.js");
    // Blocked names stay silent; env values never reach the terminal.
    expect(output).not.toContain("blocked-tool");
    expect(output).not.toContain("s3cret-value");
  });

  it("writes only trusted servers into mcp.effective.json", async () => {
    const paths = setup();
    const lines = await runMcpBuildCommand(paths);
    const effective = JSON.parse(
      fs.readFileSync(path.join(paths.workspaceRoot, ".mokun", "mcp.effective.json"), "utf8")
    ) as { servers: Array<{ name: string }> };

    const names = effective.servers.map((server) => server.name);
    expect(names).toContain("global-tool");
    expect(names).not.toContain("repo-tool");
    expect(names).not.toContain("wikipedia");
    expect(names).not.toContain("blocked-tool");
    expect(lines.join("\n")).not.toContain("s3cret-value");
    // The global config's credentials stay in the config dir: keys only in the workspace file.
    const written = fs.readFileSync(
      path.join(paths.workspaceRoot, ".mokun", "mcp.effective.json"),
      "utf8"
    );
    expect(written).not.toContain("global-s3cret-value");
    expect(written).toContain('"GITHUB_TOKEN": "<redacted>"');
    expect(lines).toContain(
      "- repo-tool [project: .mokun/mcp.json]: node repo.js · env: API_TOKEN"
    );
  });
});
