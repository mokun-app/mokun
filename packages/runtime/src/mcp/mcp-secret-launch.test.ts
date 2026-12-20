import { describe, expect, it, vi } from "vitest";

import { probeMcpServer } from "./mcp-preflight.js";
import { McpSecretMissingError } from "./mcp-secret-refs.js";
import { expandMcpLaunchSecrets } from "./mcp-secret-vault.js";
import { StdioMcpClient } from "./stdio-client.js";

describe("expandMcpLaunchSecrets", () => {
  it("does not look anything up for an entry without references", async () => {
    const lookup = vi.fn();
    const server = { name: "plain", env: { LOG: "debug" }, args: ["${workspaceFolder}"] };
    expect(await expandMcpLaunchSecrets(server, lookup)).toBe(server);
    expect(lookup).not.toHaveBeenCalled();
  });

  it("reads only the referenced ids", async () => {
    const lookup = vi.fn(async () => ({ "s.k": "KEY" }));
    const out = await expandMcpLaunchSecrets(
      { name: "s", headers: { Authorization: "Bearer ${secret:s.k}" } },
      lookup
    );
    expect(lookup).toHaveBeenCalledWith(["s.k"]);
    expect(out.headers?.Authorization).toBe("Bearer KEY");
  });
});

describe("missing secrets at start", () => {
  it("fails a stdio connect with the actionable error before spawning", async () => {
    const client = new StdioMcpClient({
      id: "stats",
      command: "definitely-not-run",
      env: { PLAUSIBLE_API_KEY: "${secret:stats.key.aaaaaa}" },
      secretLookup: async () => ({})
    });
    const failure = await client.connect().catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(McpSecretMissingError);
    expect((failure as Error).message).toContain("env.PLAUSIBLE_API_KEY");
  });

  it("reports a remote probe as a start failure without dialing", async () => {
    const baseFetch = vi.fn();
    const report = await probeMcpServer({
      url: "https://mcp.example.test/mcp",
      headers: { Authorization: "${secret:x.auth.aaaaaa}" },
      secretLookup: async () => ({}),
      baseFetch
    });
    expect(report.status).toBe("error");
    expect(report.warnings[0]?.code).toBe("secret_missing");
    expect(baseFetch).not.toHaveBeenCalled();
  });
});
