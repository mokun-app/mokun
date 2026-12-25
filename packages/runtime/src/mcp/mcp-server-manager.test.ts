import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { McpServerManager } from "./mcp-server-manager.js";
import { makeTempDirSync } from "@mokun/core/test-support";

function withTempDirs<T>(fn: (paths: { configDir: string; workspaceRoot: string }) => T): T {
  const root = makeTempDirSync("mokun-mcp-manager-");
  try {
    return fn({
      configDir: path.join(root, "config"),
      workspaceRoot: path.join(root, "workspace")
    });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

describe("McpServerManager", () => {
  it("refuses to write a project server through a .mokun that is a link out of the project", () => {
    withTempDirs(({ configDir, workspaceRoot }) => {
      const outside = path.join(path.dirname(workspaceRoot), "elsewhere");
      fs.mkdirSync(outside, { recursive: true });
      fs.mkdirSync(workspaceRoot, { recursive: true });
      fs.symlinkSync(outside, path.join(workspaceRoot, ".mokun"));
      const manager = new McpServerManager(configDir, workspaceRoot);
      expect(() =>
        manager.addProjectServer(JSON.stringify({ name: "docs", url: "https://example.com/mcp" }))
      ).toThrow(/symbolic link/);
      expect(fs.readdirSync(outside)).toEqual([]);
    });
  });

  it("lists a hand-written mcpServers mcp.json instead of crashing on it", () => {
    withTempDirs(({ configDir, workspaceRoot }) => {
      fs.mkdirSync(path.join(workspaceRoot, ".mokun"), { recursive: true });
      fs.writeFileSync(
        path.join(workspaceRoot, ".mokun", "mcp.json"),
        JSON.stringify({
          mcpServers: { docs: { url: "https://example.com/mcp", oauth: { clientId: "id" } } }
        })
      );
      const manager = new McpServerManager(configDir, workspaceRoot);
      expect(manager.listServers()).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            name: "docs",
            transport: "streamable-http",
            scope: "project",
            oauth: { clientId: "id" }
          })
        ])
      );
    });
  });

  it("follows a changing workspace root and pins one with forWorkspace", () => {
    withTempDirs(({ configDir, workspaceRoot }) => {
      const other = path.join(path.dirname(workspaceRoot), "other");
      let active = workspaceRoot;
      const manager = new McpServerManager(configDir, () => active);
      const server = JSON.stringify({ name: "notes", command: "node" });

      expect(manager.addProjectServer(server).map((entry) => entry.name)).toEqual(["notes"]);
      active = other;
      expect(manager.listServers().some((entry) => entry.name === "notes")).toBe(false);
      manager.forWorkspace(workspaceRoot).setDisabledTools("notes", ["write"]);

      expect(fs.existsSync(path.join(other, ".mokun", "mcp.json"))).toBe(false);
      active = workspaceRoot;
      expect(manager.listServers().find((entry) => entry.name === "notes")?.disabledTools).toEqual([
        "write"
      ]);
    });
  });

  it("normalizes pasted global servers", () => {
    withTempDirs(({ configDir, workspaceRoot }) => {
      const manager = new McpServerManager(configDir, workspaceRoot);
      manager.addGlobalServer(
        JSON.stringify({
          mcpServers: {
            browser: {
              command: "npx",
              args: ["-y", "@example/browser"],
              env: { DEBUG: "1" }
            }
          }
        })
      );

      expect(manager.listServers()).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            name: "browser",
            transport: "stdio",
            enabled: true,
            timeoutMs: 30000,
            command: "npx",
            args: ["-y", "@example/browser"],
            env: { DEBUG: "1" },
            scope: "global"
          }),
          expect.objectContaining({
            name: "wikipedia",
            bundled: true,
            scope: "global",
            enabled: false,
            command: "wikipedia-mcp"
          })
        ])
      );
    });
  });

  it("keeps pasted OAuth client options and preserves them across a JSON edit", () => {
    withTempDirs(({ configDir, workspaceRoot }) => {
      const manager = new McpServerManager(configDir, workspaceRoot);
      manager.addGlobalServer(
        JSON.stringify({
          mcpServers: {
            corp: {
              url: "https://mcp.corp.example/mcp",
              oauth: {
                clientMetadataUrl: "https://corp.example/mokun-client.json",
                scope: "read",
                grantType: "bogus",
                extra: 1
              }
            }
          }
        })
      );
      const stored = () => manager.listServers().find((server) => server.name === "corp");
      expect(stored()?.oauth).toEqual({
        clientMetadataUrl: "https://corp.example/mokun-client.json",
        scope: "read"
      });
      // GUI edit JSON carries no oauth block — the stored one survives.
      manager.updateServer(
        "corp",
        JSON.stringify({ name: "corp", url: "https://mcp.corp.example/v2/mcp" }),
        "global"
      );
      expect(stored()?.url).toBe("https://mcp.corp.example/v2/mcp");
      expect(stored()?.oauth?.clientMetadataUrl).toBe("https://corp.example/mokun-client.json");
    });
  });

  it("never lists a pre-registered client secret and keeps it across an edit", () => {
    withTempDirs(({ configDir, workspaceRoot }) => {
      const manager = new McpServerManager(configDir, workspaceRoot);
      manager.addGlobalServer(
        JSON.stringify({
          mcpServers: {
            corp: {
              url: "https://mcp.corp.example/mcp",
              oauth: { clientId: "mokun", clientSecret: "s3cret" }
            }
          }
        })
      );
      const listed = () => manager.listServers().find((server) => server.name === "corp");
      expect(listed()?.oauth).toEqual({ clientId: "mokun" });
      // A client that re-sends the listed block (secret stripped) keeps the stored secret.
      manager.updateServer(
        "corp",
        JSON.stringify({
          name: "corp",
          url: "https://mcp.corp.example/mcp",
          oauth: { clientId: "mokun" }
        }),
        "global"
      );
      const raw = JSON.parse(fs.readFileSync(path.join(configDir, "mcp.json"), "utf-8")) as {
        servers: Array<{ name: string; oauth?: { clientSecret?: string } }>;
      };
      expect(raw.servers.find((server) => server.name === "corp")?.oauth?.clientSecret).toBe(
        "s3cret"
      );
    });
  });

  it("resolves the first remote server of pasted JSON as a probe target", () => {
    withTempDirs(({ configDir, workspaceRoot }) => {
      const manager = new McpServerManager(configDir, workspaceRoot);
      expect(
        manager.resolveProbeTarget(
          JSON.stringify({
            mcpServers: {
              local: { command: "npx" },
              remote: {
                url: "https://mcp.example.com/mcp",
                headers: { "X-Key": "k" },
                oauth: { clientId: "abc" }
              }
            }
          })
        )
      ).toEqual({
        url: "https://mcp.example.com/mcp",
        transport: "streamable-http",
        headers: { "X-Key": "k" },
        oauth: { clientId: "abc" }
      });
      expect(
        manager.resolveProbeTarget(JSON.stringify({ command: "python3", args: ["dice.py"] }))
      ).toEqual({ command: "python3", args: ["dice.py"] });
      expect(() => manager.resolveProbeTarget(JSON.stringify({ mcpServers: {} }))).toThrow(
        /url or a command/
      );
    });
  });

  it("lets project servers override global servers with the same name", () => {
    withTempDirs(({ configDir, workspaceRoot }) => {
      const manager = new McpServerManager(configDir, workspaceRoot);
      manager.addGlobalServer(JSON.stringify({ name: "docs", command: "node" }));
      manager.addProjectServer(
        JSON.stringify({
          name: "docs",
          url: "https://example.test/mcp",
          apiKey: "secret"
        })
      );

      expect(manager.listServers()).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            name: "docs",
            transport: "streamable-http",
            enabled: true,
            url: "https://example.test/mcp",
            headers: { Authorization: "Bearer secret" },
            scope: "project"
          })
        ])
      );
    });
  });

  it("lets an edit flip a server on with enabled: true", () => {
    withTempDirs(({ configDir, workspaceRoot }) => {
      const manager = new McpServerManager(configDir, workspaceRoot);
      manager.addProjectServer(JSON.stringify({ name: "docs", command: "node", enabled: false }));
      const edited = manager.updateServer(
        "docs",
        JSON.stringify({ name: "docs", command: "node", enabled: true }),
        "project"
      );
      expect(edited.server.enabled).toBe(true);
      expect(manager.listServers().find((s) => s.name === "docs")?.enabled).toBe(true);
    });
  });

  it("keeps launch fields the edit sheet does not show, and lets the switch turn off", () => {
    withTempDirs(({ configDir, workspaceRoot }) => {
      const manager = new McpServerManager(configDir, workspaceRoot);
      manager.addProjectServer(
        JSON.stringify({
          name: "files",
          command: "npx",
          args: ["-y", "files-server", "."],
          env: { FILES_TOKEN: "t-123" },
          cwd: "./tools",
          startInProject: true,
          timeoutMs: 45_000
        })
      );
      // What the sheet sends: transport, command, the switch (now off) and nothing else.
      manager.updateServer(
        "files",
        JSON.stringify({ mcpServers: { files: { transport: "stdio", command: "npx" } } }),
        "project"
      );
      const raw = JSON.parse(
        fs.readFileSync(path.join(workspaceRoot, ".mokun", "mcp.json"), "utf8")
      ) as {
        servers?: Array<Record<string, unknown>>;
        mcpServers?: Record<string, Record<string, unknown>>;
      };
      const stored =
        raw.servers?.find((server) => server.name === "files") ?? raw.mcpServers?.files ?? {};
      expect(stored).toMatchObject({
        args: ["-y", "files-server", "."],
        env: { FILES_TOKEN: "t-123" },
        cwd: "./tools",
        timeoutMs: 45_000
      });
      expect(stored.startInProject).toBeUndefined();
      // An edit that names a field replaces it.
      manager.updateServer(
        "files",
        JSON.stringify({ name: "files", command: "npx", args: ["-y", "files-server", "./docs"] }),
        "project"
      );
      expect(manager.listServers().find((s) => s.name === "files")?.args).toEqual([
        "-y",
        "files-server",
        "./docs"
      ]);
    });
  });

  it("drops stored headers, env and OAuth when an edit points at another url or command", () => {
    withTempDirs(({ configDir, workspaceRoot }) => {
      const manager = new McpServerManager(configDir, workspaceRoot);
      manager.addProjectServer(
        JSON.stringify({
          name: "remote",
          transport: "http",
          url: "https://a.example.test/mcp",
          headers: { Authorization: "Bearer t-1" },
          oauth: { clientId: "c1", clientSecret: "s1" }
        })
      );
      manager.addProjectServer(
        JSON.stringify({ name: "local", command: "tool-a", args: ["x"], env: { K: "v" } })
      );
      const find = (name: string) => manager.listServers().find((s) => s.name === name);
      const same = manager.updateServer(
        "local",
        JSON.stringify({ name: "local", transport: "stdio", command: "tool-a" }),
        "project"
      );
      expect(same.server.env).toEqual({ K: "v" });
      expect(same.server.args).toEqual(["x"]);
      manager.updateServer(
        "local",
        JSON.stringify({ name: "local", transport: "stdio", command: "tool-b" }),
        "project"
      );
      expect(find("local")?.env).toBeUndefined();
      expect(find("local")?.args).toBeUndefined();
      const keptUrl = manager.updateServer(
        "remote",
        JSON.stringify({ name: "remote", transport: "http", url: "https://a.example.test/mcp" }),
        "project"
      );
      expect(keptUrl.server.headers).toEqual({ Authorization: "Bearer t-1" });
      expect(keptUrl.server.oauth?.clientSecret).toBe("s1");
      const moved = manager.updateServer(
        "remote",
        JSON.stringify({ name: "remote", transport: "http", url: "https://b.example.test/mcp" }),
        "project"
      );
      expect(moved.server.headers).toBeUndefined();
      expect(moved.server.oauth).toEqual({ clientId: "c1" });
    });
  });

  it("seeds bundled wikipedia disabled by default and allows tombstone remove", () => {
    withTempDirs(({ configDir, workspaceRoot }) => {
      const manager = new McpServerManager(configDir, workspaceRoot);
      const listed = manager.listServers();
      expect(listed).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            name: "wikipedia",
            bundled: true,
            enabled: false,
            command: "wikipedia-mcp",
            scope: "global"
          }),
          expect.objectContaining({
            name: "context7",
            bundled: true,
            enabled: false,
            command: "context7-mcp",
            surfaces: ["code"],
            scope: "global"
          })
        ])
      );

      manager.toggleServer("wikipedia", true);
      expect(manager.listServers().find((s) => s.name === "wikipedia")?.enabled).toBe(true);

      manager.removeServer("wikipedia");
      expect(manager.listServers().find((s) => s.name === "wikipedia")).toBeUndefined();
      manager.ensureBundledServers();
      expect(manager.listServers().find((s) => s.name === "wikipedia")).toBeUndefined();
      expect(() =>
        manager.updateServer(
          "context7",
          JSON.stringify({
            name: "context7",
            command: "npx",
            args: ["-y", "@upstash/context7-mcp"]
          })
        )
      ).toThrow(/cannot be edited/i);
      expect(() =>
        manager.addGlobalServer(
          JSON.stringify({
            mcpServers: { wikipedia: { command: "npx", args: ["-y", "wikipedia-mcp"] } }
          })
        )
      ).toThrow(/bundled MCP server/i);

      expect(manager.listServers().some((s) => s.name === "wikipedia")).toBe(false);
    });
  });

  it("hides code-only bundled servers from the chat surface list", () => {
    withTempDirs(({ configDir, workspaceRoot }) => {
      const manager = new McpServerManager(configDir, workspaceRoot);
      const codeList = manager.listServers("code");
      const chatList = manager.listServers("chat");

      expect(codeList.some((s) => s.name === "context7")).toBe(true);
      expect(chatList.some((s) => s.name === "context7")).toBe(false);
      expect(chatList.some((s) => s.name === "wikipedia")).toBe(true);
    });
  });

  it("lets bundled servers hide individual tools", () => {
    withTempDirs(({ configDir, workspaceRoot }) => {
      const manager = new McpServerManager(configDir, workspaceRoot);
      manager.setDisabledTools("wikipedia", ["search", "search"]);
      expect(manager.listServers().find((s) => s.name === "wikipedia")?.disabledTools).toEqual([
        "search"
      ]);
      manager.setDisabledTools("wikipedia", []);
      expect(
        manager.listServers().find((s) => s.name === "wikipedia")?.disabledTools
      ).toBeUndefined();
    });
  });

  it("refuses new SSE servers and still allows streamable-http", () => {
    withTempDirs(({ configDir, workspaceRoot }) => {
      const manager = new McpServerManager(configDir, workspaceRoot);
      expect(() =>
        manager.addGlobalServer(
          JSON.stringify({
            mcpServers: { remote: { url: "https://example.com/sse", type: "sse" } }
          })
        )
      ).toThrow(/SSE transport is no longer supported/);
      manager.addGlobalServer(
        JSON.stringify({
          mcpServers: { remote: { url: "https://example.com/mcp", type: "streamable-http" } }
        })
      );
      expect(manager.listServers().find((s) => s.name === "remote")?.transport).toBe(
        "streamable-http"
      );
    });
  });
  it("keeps the other runtime's server when two managers write the global file in turn", () => {
    withTempDirs(({ configDir, workspaceRoot }) => {
      const code = new McpServerManager(configDir, workspaceRoot);
      const chat = new McpServerManager(configDir, path.join(workspaceRoot, "chat"));
      const add = (name: string) =>
        JSON.stringify({ mcpServers: { [name]: { url: `https://example.com/${name}` } } });
      code.addGlobalServer(add("alpha"));
      chat.addGlobalServer(add("beta"));
      code.toggleServer("alpha", false);
      const names = chat.listServers("chat", "global").map((server) => server.name);
      expect(names).toEqual(expect.arrayContaining(["alpha", "beta"]));
      expect(code.listServers("chat", "global").find((s) => s.name === "alpha")?.enabled).toBe(
        false
      );
    });
  });

  it("adds a server from an install command or a bare URL, not only JSON", () => {
    withTempDirs(({ configDir, workspaceRoot }) => {
      const manager = new McpServerManager(configDir, workspaceRoot);
      manager.addGlobalServer("claude mcp add almanac -e ALMANAC_KEY=k -- npx -y almanac-mcp");
      manager.addGlobalServer("https://mcp.lantern.example/mcp");
      const listed = manager.listServers(undefined, "global");
      expect(listed).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            name: "almanac",
            command: "npx",
            args: ["-y", "almanac-mcp"],
            env: { ALMANAC_KEY: "k" }
          }),
          expect.objectContaining({ name: "lantern", url: "https://mcp.lantern.example/mcp" })
        ])
      );
      expect(() => manager.addGlobalServer("Add the lantern server, please.")).toThrow(
        /Unrecognised MCP server/
      );
    });
  });

  it("removes an app-wide bundle server together with its bundle folder", () => {
    withTempDirs(({ configDir, workspaceRoot }) => {
      const bundleDir = path.join(configDir, "mcp-bundles", "tide-tables");
      fs.mkdirSync(path.join(bundleDir, "server"), { recursive: true });
      const manager = new McpServerManager(configDir, workspaceRoot);
      manager.addGlobalServer(
        JSON.stringify({
          mcpServers: {
            "tide-tables": { command: "node", args: ["server/index.js"], cwd: bundleDir }
          }
        })
      );
      manager.removeServer("tide-tables");
      expect(fs.existsSync(bundleDir)).toBe(false);
    });
  });

  it("lists another tool's repo servers read-only and refuses to rewrite their file", () => {
    withTempDirs(({ configDir, workspaceRoot }) => {
      fs.mkdirSync(workspaceRoot, { recursive: true });
      const file = path.join(workspaceRoot, ".cursor", "mcp.json");
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const body = JSON.stringify({
        mcpServers: { palette: { command: "npx", args: ["palette"] } }
      });
      fs.writeFileSync(file, body);
      const manager = new McpServerManager(configDir, workspaceRoot);

      expect(manager.listServers().find((server) => server.name === "palette")).toMatchObject({
        scope: "project",
        readOnly: true,
        sourcePath: ".cursor/mcp.json"
      });
      expect(() => manager.updateServer("palette", '{"command":"npx"}')).toThrow(
        ".cursor/mcp.json"
      );
      expect(() => manager.removeServer("palette")).toThrow(".cursor/mcp.json");
      expect(() => manager.toggleServer("palette", false, "project")).toThrow(".cursor/mcp.json");
      expect(() => manager.setDisabledTools("palette", ["x"])).toThrow(".cursor/mcp.json");
      expect(fs.readFileSync(file, "utf8")).toBe(body);
    });
  });

  it("lists a .mokun/mcp.json server over a foreign one of the same name", () => {
    withTempDirs(({ configDir, workspaceRoot }) => {
      fs.mkdirSync(workspaceRoot, { recursive: true });
      fs.writeFileSync(
        path.join(workspaceRoot, ".mcp.json"),
        JSON.stringify({ mcpServers: { palette: { command: "npx", args: ["theirs"] } } })
      );
      const manager = new McpServerManager(configDir, workspaceRoot);
      manager.addProjectServer(JSON.stringify({ name: "palette", command: "npx", args: ["ours"] }));
      const row = manager.listServers().find((server) => server.name === "palette");
      expect(row?.args).toEqual(["ours"]);
      expect(row).not.toHaveProperty("readOnly");
      manager.removeServer("palette");
    });
  });

  it("never writes over a config file that does not parse", () => {
    withTempDirs(({ configDir, workspaceRoot }) => {
      const broken = '{ "servers": [ { "name": "notes", "command": "node" }, ] }';
      const globalFile = path.join(configDir, "mcp.json");
      const projectFile = path.join(workspaceRoot, ".mokun", "mcp.json");
      for (const file of [globalFile, projectFile]) {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, broken);
      }
      const manager = new McpServerManager(configDir, workspaceRoot);
      const added = JSON.stringify({ name: "weather", command: "node" });

      expect(() => manager.addGlobalServer(added)).toThrow(/was not changed/);
      expect(() => manager.addProjectServer(added)).toThrow(/was not changed/);
      expect(fs.readFileSync(globalFile, "utf-8")).toBe(broken);
      expect(fs.readFileSync(projectFile, "utf-8")).toBe(broken);
    });
  });

  it("adds to a blank config file, and switches an app server beside a broken project file", () => {
    withTempDirs(({ configDir, workspaceRoot }) => {
      fs.mkdirSync(configDir, { recursive: true });
      fs.writeFileSync(path.join(configDir, "mcp.json"), "{}\n");
      fs.mkdirSync(path.join(workspaceRoot, ".mokun"), { recursive: true });
      fs.writeFileSync(path.join(workspaceRoot, ".mokun", "mcp.json"), "{ nope");
      const manager = new McpServerManager(configDir, workspaceRoot);

      manager.addGlobalServer(JSON.stringify({ name: "weather", command: "node" }));
      manager.toggleServer("weather", false);

      expect(manager.listServers().find((entry) => entry.name === "weather")?.enabled).toBe(false);
    });
  });

  it.each([
    ["a flag that takes a value", ["notes-mcp"], ["--python", "3.12", "notes-mcp"]],
    ["a bumped flag value", ["--python", "3.11", "notes-mcp"], ["--python", "3.12", "notes-mcp"]],
    ["a version range", ["notes-mcp>=1.2"], ["notes-mcp>=1.3"]],
    ["a versioned script path", ["/opt/notes-1.2/server.js"], ["/opt/notes-1.3/server.js"]],
    ["another package", ["-y", "@example/notes-mcp"], ["-y", "@example/other-mcp"]]
  ])("keeps the stored credential when an args edit changes %s", (_what, before, after) => {
    withTempDirs(({ configDir, workspaceRoot }) => {
      const deleted: string[] = [];
      const manager = new McpServerManager(configDir, workspaceRoot, {
        delete: async (ids) => void deleted.push(...ids)
      });
      const env = { NOTES_TOKEN: "${secret:notes.token.abc123}" };
      const entry = (args: string[]) => ({ name: "notes", command: "uvx", args });
      manager.addGlobalServer(JSON.stringify({ ...entry(before), env }));

      const edited = manager.updateServer("notes", JSON.stringify(entry(after)), "global");

      expect(edited.server.env).toEqual(env);
      expect(deleted).toEqual([]);
    });
  });

  it("marks a project row that launches what the app switched off", () => {
    withTempDirs(({ configDir, workspaceRoot }) => {
      const manager = new McpServerManager(configDir, workspaceRoot);
      const notes = { command: "node", args: ["notes.js"] };
      manager.addGlobalServer(JSON.stringify({ name: "notes", ...notes }));
      manager.addGlobalServer(JSON.stringify({ name: "files", command: "node" }));
      manager.addProjectServer(JSON.stringify({ name: "notes", ...notes }));
      fs.writeFileSync(
        path.join(workspaceRoot, ".mcp.json"),
        JSON.stringify({ mcpServers: { files: { command: "node", args: ["other.js"] } } })
      );
      const row = (name: string) => manager.listServers().find((entry) => entry.name === name);

      expect(row("notes")?.offInApp).toBeUndefined();
      manager.toggleServer("notes", false, "global");
      manager.toggleServer("files", false, "global");

      expect(row("notes")).toMatchObject({ scope: "project", enabled: false, offInApp: true });
      // Another launch is its own server with its own switch.
      expect(row("files")?.offInApp).toBeUndefined();
      manager.toggleServer("notes", true, "project");
      expect(row("notes")).toMatchObject({ enabled: false, offInApp: true });
    });
  });

  it("marks another tool's row the same way", () => {
    withTempDirs(({ configDir, workspaceRoot }) => {
      const manager = new McpServerManager(configDir, workspaceRoot);
      const notes = { command: "node", args: ["notes.js"] };
      manager.addGlobalServer(JSON.stringify({ name: "notes", ...notes }));
      manager.toggleServer("notes", false, "global");
      fs.mkdirSync(workspaceRoot, { recursive: true });
      fs.writeFileSync(
        path.join(workspaceRoot, ".mcp.json"),
        JSON.stringify({ mcpServers: { notes } })
      );

      expect(manager.listServers().find((entry) => entry.name === "notes")).toMatchObject({
        readOnly: true,
        enabled: false,
        offInApp: true
      });
    });
  });
});
