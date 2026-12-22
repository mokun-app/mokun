import { describe, expect, it } from "vitest";

import {
  hasMcpPlaceholders,
  isMcpCredentialEntry,
  mcpSecretRefIds,
  McpSecretMissingError,
  mintMcpSecretId,
  resolveMcpServerSecrets,
  sealMcpServerSecrets
} from "./mcp-secret-refs.js";

const fixed = (_name: string, key: string) => `srv.${key.toLowerCase()}`;

describe("isMcpCredentialEntry", () => {
  it("flags credential names and secret-shaped values only when a value is present", () => {
    expect(isMcpCredentialEntry("PLAUSIBLE_API_KEY", "abc123")).toBe(true);
    expect(isMcpCredentialEntry("Authorization", "Bearer xyz")).toBe(true);
    expect(isMcpCredentialEntry("PLAUSIBLE_API_KEY", "")).toBe(false);
    expect(isMcpCredentialEntry("LOG_LEVEL", "debug")).toBe(false);
  });

  it("leaves references and env placeholders alone", () => {
    expect(isMcpCredentialEntry("API_KEY", "${secret:srv.api-key.ab12cd}")).toBe(false);
    expect(isMcpCredentialEntry("API_KEY", "${env:MY_KEY}")).toBe(false);
    expect(isMcpCredentialEntry("Authorization", "Bearer ${MY_TOKEN}")).toBe(false);
  });
});

describe("mintMcpSecretId", () => {
  it("is readable, charset-safe and unique per call", () => {
    const a = mintMcpSecretId("My Server!", "API_KEY");
    expect(a).toMatch(/^my-server\.api-key\.[0-9a-f]{6}$/);
    expect(mintMcpSecretId("My Server!", "API_KEY")).not.toBe(a);
  });
});

describe("sealMcpServerSecrets", () => {
  it("turns credential env and header values into references", () => {
    const server = {
      name: "stats",
      env: { PLAUSIBLE_API_KEY: "k-123", LOG_LEVEL: "debug" },
      headers: { Authorization: "Bearer t-456", Accept: "application/json" }
    };
    const sealed = sealMcpServerSecrets(server, { mintId: fixed });
    expect(sealed.server.env).toEqual({
      PLAUSIBLE_API_KEY: "${secret:srv.plausible_api_key}",
      LOG_LEVEL: "debug"
    });
    expect(sealed.server.headers?.Authorization).toBe("${secret:srv.authorization}");
    expect(sealed.secrets).toEqual({
      "srv.plausible_api_key": "k-123",
      "srv.authorization": "Bearer t-456"
    });
    expect(server.env.PLAUSIBLE_API_KEY).toBe("k-123");
  });

  it("keeps a reference sent back, so an edit does not replace the stored secret", () => {
    const sealed = sealMcpServerSecrets(
      { name: "stats", env: { API_KEY: "${secret:srv.api_key.ab12cd}" } },
      { mintId: fixed }
    );
    expect(sealed.secrets).toEqual({});
    expect(sealed.server.env?.API_KEY).toBe("${secret:srv.api_key.ab12cd}");
  });

  it("replaces sensitive values everywhere, embedded too, with one id per value", () => {
    const sealed = sealMcpServerSecrets(
      {
        name: "bundle",
        args: ["--token=s3cr3t-value", "run"],
        url: "https://x.test/?k=s3cr3t-value",
        env: { NOTE: "uses s3cr3t-value here" }
      },
      { sensitiveValues: ["s3cr3t-value"], mintId: fixed }
    );
    expect(Object.values(sealed.secrets)).toEqual(["s3cr3t-value"]);
    const id = Object.keys(sealed.secrets)[0]!;
    expect(sealed.server.args?.[0]).toBe(`--token=\${secret:${id}}`);
    expect(sealed.server.url).toBe(`https://x.test/?k=\${secret:${id}}`);
    expect(sealed.server.env?.NOTE).toBe(`uses \${secret:${id}} here`);
    expect(JSON.stringify(sealed.server)).not.toContain("s3cr3t-value");
  });
});

describe("placeholders", () => {
  const server = {
    name: "stats",
    args: ["--root", "${workspaceFolder}", "--dir", "${user_config.dir}"],
    env: { API_KEY: "${secret:a.b}", HOME_DIR: "${env:MY_HOME}", MODE: "${MODE:-fast}" },
    headers: { Authorization: "Bearer ${secret:a.c}" }
  };

  it("lists ids and detects placeholders without matching mcpb or workspace tokens", () => {
    expect(mcpSecretRefIds(server).sort()).toEqual(["a.b", "a.c"]);
    expect(hasMcpPlaceholders(server)).toBe(true);
    expect(
      hasMcpPlaceholders({
        name: "x",
        args: ["${workspaceFolder}", "${user_config.k}", "${__dirname}"]
      })
    ).toBe(false);
    expect(hasMcpPlaceholders({ name: "x", env: { A: "b" } })).toBe(false);
  });

  it("expands secrets, env and defaults, and leaves other tokens untouched", () => {
    const out = resolveMcpServerSecrets(
      server,
      { "a.b": "KEY", "a.c": "TOK" },
      { MY_HOME: "/home/u" }
    );
    expect(out.env).toEqual({ API_KEY: "KEY", HOME_DIR: "/home/u", MODE: "fast" });
    expect(out.headers?.Authorization).toBe("Bearer TOK");
    expect(out.args).toEqual(["--root", "${workspaceFolder}", "--dir", "${user_config.dir}"]);
  });

  it("does not expand placeholders inside a stored value", () => {
    const out = resolveMcpServerSecrets(
      { name: "x", env: { A: "${secret:i}" } },
      { i: "${B}" },
      {
        B: "nope"
      }
    );
    expect(out.env?.A).toBe("${B}");
  });

  it("names server and locations, never a value, when a secret is missing", () => {
    let error: unknown;
    try {
      resolveMcpServerSecrets(server, { "a.b": "TOPSECRET" }, { MY_HOME: "/h" });
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(McpSecretMissingError);
    const message = (error as Error).message;
    expect(message).toContain("stats");
    expect(message).toContain("headers.Authorization");
    expect(message).toContain("Enter it again");
    expect(message).not.toContain("TOPSECRET");
  });

  it("reports an unset environment variable as such", () => {
    expect(() => resolveMcpServerSecrets({ name: "x", env: { A: "${NEED_IT}" } }, {}, {})).toThrow(
      /env\.A/
    );
  });
});

describe("placeholder scan on hostile text", () => {
  it("reads repeated unclosed `${A:-` in linear time", () => {
    const start = performance.now();
    const text = "${A:-".repeat(100_000);
    expect(mcpSecretRefIds({ name: "x", args: [text] })).toEqual([]);
    expect(isMcpCredentialEntry("NOTE", text)).toBe(false);
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
