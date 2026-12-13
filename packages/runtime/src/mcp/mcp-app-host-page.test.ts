import { describe, expect, it } from "vitest";

import {
  buildMcpAppHostPage,
  McpAppDocumentError,
  MCP_APP_HOST_BOOTSTRAP,
  secureMcpAppHtml
} from "./mcp-app-host-page.js";

const CSP = "default-src 'none'";
const META = `<meta http-equiv="Content-Security-Policy" content="${CSP}">`;
const NO_DOMAINS = {
  connectDomains: [],
  resourceDomains: [],
  frameDomains: [],
  baseUriDomains: []
};

describe("MCP App host page", () => {
  it("puts the CSP first in the view's head", () => {
    expect(secureMcpAppHtml("<!doctype html><html><head><title>t</title></head></html>", CSP)).toBe(
      `<!doctype html><html><head>${META}<title>t</title></head></html>`
    );
    expect(secureMcpAppHtml("<html><body>x</body></html>", CSP)).toBe(
      `<html><head>${META}</head><body>x</body></html>`
    );
    expect(secureMcpAppHtml("<p>fragment</p>", CSP)).toBe(
      `<!doctype html><html><head>${META}</head><body><p>fragment</p></body></html>`
    );
  });

  it("rejects markup that would run before the policy", () => {
    expect(() => secureMcpAppHtml("<script>x()</script><html><head></head></html>", CSP)).toThrow(
      McpAppDocumentError
    );
    expect(() => secureMcpAppHtml("<html><script>x()</script><head></head></html>", CSP)).toThrow(
      McpAppDocumentError
    );
  });

  it("is self-contained and escapes the embedded view so it cannot close the bootstrap script", () => {
    const page = buildMcpAppHostPage({
      appHtml: "<html><head></head><body></script><script>alert(1)</script></body></html>",
      csp: { ...NO_DOMAINS, connectDomains: ["https://api.example"] },
      toolInput: { q: "</script>" },
      toolResult: { content: [{ type: "text", text: "ok" }] },
      theme: "dark",
      toolName: "show"
    });
    // One inline bootstrap script, no external requests.
    expect(page.match(/<script>/g)).toHaveLength(1);
    expect(page).not.toMatch(/<script[^>]+src=|<link /);
    expect(page).toContain('sandbox="allow-scripts"');
    expect(page).not.toContain("allow-same-origin");
    expect(page).toContain("connect-src https://api.example");
    expect(page).toContain('"theme":"dark"');
    expect(page.indexOf("</script>")).toBe(page.lastIndexOf("</script>"));
  });

  it("implements the documented subset of the view protocol", () => {
    for (const method of [
      "ui/initialize",
      "ui/notifications/initialized",
      "ui/notifications/tool-input",
      "ui/notifications/tool-result",
      "ui/notifications/size-changed",
      "tools/call",
      "ui/open-link",
      "ui/request-display-mode"
    ]) {
      expect(MCP_APP_HOST_BOOTSTRAP).toContain(`"${method}"`);
    }
    expect(MCP_APP_HOST_BOOTSTRAP).toContain("-32601");
  });
});
