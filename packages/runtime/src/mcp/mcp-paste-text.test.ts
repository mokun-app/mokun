import { describe, expect, it } from "vitest";

import { parsePastedMcpText, serverNameFor } from "./mcp-paste-text.js";

function one(text: string) {
  const servers = parsePastedMcpText(text, true);
  expect(servers).toHaveLength(1);
  return servers![0]!;
}

describe("parsePastedMcpText", () => {
  it("keeps reading every JSON shape the normalizer owns", () => {
    const server = one('{"mcpServers":{"notes":{"command":"npx","args":["-y","notes-mcp"]}}}');
    expect(server).toMatchObject({ name: "notes", transport: "stdio", command: "npx" });
  });

  it("reads a bare remote address as a Streamable HTTP server named after its host", () => {
    expect(one("https://mcp.tidepool.example/mcp")).toMatchObject({
      name: "tidepool",
      transport: "streamable-http",
      url: "https://mcp.tidepool.example/mcp"
    });
    expect(one("https://relay.example.dev/sse")).toMatchObject({ transport: "sse" });
  });

  it("reads claude mcp add for remote and stdio servers, options on either side of the name", () => {
    expect(
      one("claude mcp add --transport http ledger https://ledger.example.com/mcp -H 'X-Team: blue'")
    ).toMatchObject({
      name: "ledger",
      transport: "streamable-http",
      url: "https://ledger.example.com/mcp",
      headers: { "X-Team": "blue" }
    });
    expect(
      one('claude mcp add orchard -e API_KEY="k 1" -s user -- npx -y @orchard/mcp --verbose')
    ).toMatchObject({
      name: "orchard",
      transport: "stdio",
      command: "npx",
      args: ["-y", "@orchard/mcp", "--verbose"],
      env: { API_KEY: "k 1" }
    });
  });

  it("keeps launch flags after the command as arguments, not as add options", () => {
    expect(one("claude mcp add box docker run -i --rm -e TOKEN acme/box-mcp")).toMatchObject({
      command: "docker",
      args: ["run", "-i", "--rm", "-e", "TOKEN", "acme/box-mcp"]
    });
  });

  it("reads add-json, code --add-mcp and codex --url", () => {
    expect(
      one(`claude mcp add-json atlas '{"type":"http","url":"https://atlas.example/mcp"}'`)
    ).toMatchObject({ name: "atlas", transport: "streamable-http" });
    expect(
      one(`code --add-mcp '{"name":"kite","command":"uvx","args":["kite-mcp-server"]}'`)
    ).toMatchObject({ name: "kite", command: "uvx", args: ["kite-mcp-server"] });
    expect(one("codex mcp add pier --url https://pier.example/mcp")).toMatchObject({
      name: "pier",
      url: "https://pier.example/mcp"
    });
  });

  it("reads a bare launch line with leading env assignments and a shell prompt", () => {
    expect(one("$ FOLDER_TOKEN=abc npx -y @acme/server-filesystem ~/Notes")).toMatchObject({
      name: "filesystem",
      command: "npx",
      args: ["-y", "@acme/server-filesystem", "~/Notes"],
      env: { FOLDER_TOKEN: "abc" }
    });
  });

  it("reads install links with a base64 or URL-encoded config", () => {
    const config = Buffer.from(
      JSON.stringify({ command: "npx", args: ["-y", "fern-mcp"] })
    ).toString("base64");
    expect(
      one(`cursor://anysphere.cursor-deeplink/mcp/install?name=fern&config=${config}`)
    ).toMatchObject({ name: "fern", command: "npx" });
    const encoded = encodeURIComponent(
      JSON.stringify({ type: "http", url: "https://moss.example/mcp" })
    );
    expect(
      one(`https://insiders.vscode.dev/redirect/mcp/install?name=moss&config=${encoded}`)
    ).toMatchObject({
      name: "moss",
      transport: "streamable-http",
      url: "https://moss.example/mcp"
    });
    const inline = encodeURIComponent(
      JSON.stringify({ name: "reed", command: "uvx", args: ["reed"] })
    );
    expect(one(`vscode:mcp/install?${inline}`)).toMatchObject({ name: "reed", command: "uvx" });
  });

  it("answers undefined for prose and for several commands", () => {
    expect(parsePastedMcpText("Please install the weather server for me.", true)).toBeUndefined();
    expect(parsePastedMcpText("npm install -g foo\nfoo --serve", true)).toBeUndefined();
    expect(parsePastedMcpText("   ", true)).toBeUndefined();
  });
});

describe("serverNameFor", () => {
  it("names a server after the package or image it launches", () => {
    expect(serverNameFor({ command: "npx", args: ["-y", "@scope/server-files@1.2.0"] })).toBe(
      "files"
    );
    expect(serverNameFor({ command: "uvx", args: ["mcp-server-git"] })).toBe("git");
    expect(
      serverNameFor({
        command: "docker",
        args: ["run", "-i", "ghcr.io/acme/acme-mcp-server:latest"]
      })
    ).toBe("acme");
    expect(serverNameFor({ command: "./bin/tool" })).toBe("tool");
  });
});

describe("serverNameFor slug", () => {
  it("drops dashes at both ends of the name", () => {
    expect(serverNameFor({ command: "./bin/--tool--" })).toBe("tool");
  });

  it("slugs a name with a long inner run of dashes in linear time", () => {
    const start = performance.now();
    const name = serverNameFor({ command: `a${"-".repeat(200_000)}!b` });
    expect(name).toBe(`a${"-".repeat(200_001)}b`);
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
