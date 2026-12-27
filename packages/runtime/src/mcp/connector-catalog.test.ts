import { describe, expect, it } from "vitest";
import { MCP_CONNECTOR_ICONS } from "./connector-icons.js";
import { listMcpConnectorCatalog, MCP_CONNECTOR_CATALOG } from "./connector-catalog.js";

describe("MCP connector catalog", () => {
  it("has unique ids and server names", () => {
    const ids = MCP_CONNECTOR_CATALOG.map((entry) => entry.id);
    const names = MCP_CONNECTOR_CATALOG.map((entry) => entry.name);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(names).size).toBe(names.length);
  });

  it("does not clash with bundled server names", () => {
    const names = new Set(MCP_CONNECTOR_CATALOG.map((entry) => entry.name));
    expect(names.has("wikipedia")).toBe(false);
    expect(names.has("context7")).toBe(false);
  });

  it("includes popular official remotes that advertise DCR", () => {
    const ids = new Set(MCP_CONNECTOR_CATALOG.map((entry) => entry.id));
    for (const id of [
      "gitlab",
      "supabase",
      "clickup",
      "canva",
      "prisma",
      "huggingface",
      "dropbox",
      "datadog",
      "posthog",
      "grafana",
      "trello",
      "pipedrive",
      "exa",
      "aws"
    ]) {
      expect(ids.has(id)).toBe(true);
    }
    const huggingface = MCP_CONNECTOR_CATALOG.find((entry) => entry.id === "huggingface");
    expect(huggingface?.json).toContain("huggingface.co/mcp?login");
    // Without these query flags the server answers initialize anonymously and
    // the connect never reaches the OAuth handshake.
    const exa = MCP_CONNECTOR_CATALOG.find((entry) => entry.id === "exa");
    expect(exa?.json).toContain("mcp.exa.ai/mcp?login");
    const aws = MCP_CONNECTOR_CATALOG.find((entry) => entry.id === "aws");
    expect(aws?.json).toContain("?oauth=initialize");
  });

  it("lists the image-generation servers the vendors publish themselves", () => {
    // Each URL is the one in the vendor's own MCP docs (checked 2026-11-30); all answer 401 with
    // OAuth metadata whose authorization server registers clients dynamically.
    const urls = new Map<string, string>();
    for (const entry of MCP_CONNECTOR_CATALOG) {
      const parsed = JSON.parse(entry.json) as { mcpServers: Record<string, { url: string }> };
      urls.set(entry.id, parsed.mcpServers[entry.name]?.url ?? "");
    }
    expect(urls.get("higgsfield")).toBe("https://mcp.higgsfield.ai/mcp");
    expect(urls.get("fal")).toBe("https://mcp.fal.ai/mcp-relay");
    expect(urls.get("recraft")).toBe("https://mcp.recraft.ai/mcp");
    expect(urls.get("bfl")).toBe("https://mcp.bfl.ai");
    expect(urls.get("ideogram")).toBe("https://mcp.ideogram.ai/mcp");
  });

  it("leaves out remotes whose sign-in needs a vendor-registered OAuth app", () => {
    // Verified 2026-10-10: no DCR / CIMD-only on these authorization servers.
    const hosts = MCP_CONNECTOR_CATALOG.map((entry) => {
      const parsed = JSON.parse(entry.json) as { mcpServers: Record<string, { url: string }> };
      return new URL(parsed.mcpServers[entry.name]?.url ?? "").host;
    });
    for (const host of [
      "gmailmcp.googleapis.com",
      "drivemcp.googleapis.com",
      "calendarmcp.googleapis.com",
      "bigquery.googleapis.com",
      "workiq.svc.cloud.microsoft",
      "mcp.box.com",
      "mcp.zoom.us",
      "mcp.zendesk.com",
      "setup.shopify.com",
      "mcp.calendly.com",
      // No DCR (GitHub Copilot, Slack, HubSpot, Asana v2) or a client-name allowlist (Figma).
      "api.githubcopilot.com",
      "mcp.slack.com",
      "mcp.hubspot.com",
      "mcp.asana.com",
      "mcp.figma.com"
    ]) {
      expect(hosts).not.toContain(host);
    }
  });

  it("is remote OAuth HTTPS recipes with no secrets, stdio, or JSON fill-ins", () => {
    expect(MCP_CONNECTOR_CATALOG.length).toBeGreaterThanOrEqual(35);
    for (const entry of MCP_CONNECTOR_CATALOG) {
      expect(entry.kind).toBe("remote");
      expect(entry.auth).toBe("oauth");
      expect(entry.defaultScope).toBe("global");
      const parsed = JSON.parse(entry.json) as {
        mcpServers: Record<string, { transport?: string; url?: string; command?: string }>;
      };
      const server = parsed.mcpServers[entry.name];
      expect(server).toBeTruthy();
      if (!server) continue;
      expect(server.transport).toBe("http");
      expect(server.url).toMatch(/^https:\/\//);
      expect(server.command).toBeUndefined();
      expect(entry.json).not.toMatch(/YOUR_|PATH\/TO|Bearer YOUR|npx/i);
    }
  });

  it("ships the official SVG mark where one exists, else the SF Symbol fallback", () => {
    const ids = new Set(MCP_CONNECTOR_CATALOG.map((entry) => entry.id));
    for (const id of Object.keys(MCP_CONNECTOR_ICONS)) expect(ids.has(id)).toBe(true);
    for (const entry of MCP_CONNECTOR_CATALOG) {
      expect(entry.systemImage.length).toBeGreaterThan(0);
      if (!MCP_CONNECTOR_ICONS[entry.id]) {
        expect(entry.iconSvg).toBe("");
        continue;
      }
      expect(entry.iconSvg.startsWith("<svg")).toBe(true);
      expect(entry.iconSvg).toContain("viewBox");
      expect(entry.iconSvg).toMatch(/fill="#[0-9A-F]{6}"/);
      expect(entry.iconSvg).toContain("<title>");
      expect(MCP_CONNECTOR_ICONS[entry.id]).toBe(entry.iconSvg);
    }
    for (const id of ["gitlab", "posthog", "grafana", "trello", "planetscale", "mapbox"]) {
      expect(MCP_CONNECTOR_ICONS[id]?.startsWith("<svg")).toBe(true);
    }
  });

  it("keeps installed connectors in the catalog (Connected, not hidden)", () => {
    const gitlab = MCP_CONNECTOR_CATALOG.find((entry) => entry.name === "gitlab");
    const linear = MCP_CONNECTOR_CATALOG.find((entry) => entry.name === "linear");
    expect(gitlab).toBeTruthy();
    expect(linear).toBeTruthy();
    if (!gitlab || !linear) return;
    expect(MCP_CONNECTOR_CATALOG.some((entry) => entry.name === "gitlab")).toBe(true);
  });

  it("ships every brand mark as an inert, self-contained SVG", () => {
    // Both clients paint the string as SVG (Mac CoreSVG, Tauri inline DOM): only
    // static shape markup, no script, styling, external reference or raster.
    const allowedElements = new Set([
      "svg",
      "title",
      "g",
      "path",
      "circle",
      "rect",
      "polygon",
      "ellipse",
      "line",
      "polyline",
      "defs",
      "linearGradient",
      "radialGradient",
      "stop",
      "clipPath"
    ]);
    for (const [id, svg] of Object.entries(MCP_CONNECTOR_ICONS)) {
      expect(svg.length, id).toBeLessThan(8 * 1024);
      expect(svg, id).toMatch(/^<svg [^>]*\bviewBox="[-\d.]+ [-\d.]+ [\d.]+ [\d.]+"/);
      expect(svg, id).toMatch(/^<svg [^>]*\bwidth="24" height="24"/);
      expect(svg, id).toMatch(/^<svg [^>]*\brole="img"/);
      expect(svg, id).toMatch(/<title>[^<]+<\/title>/);
      expect(svg.endsWith("</svg>"), id).toBe(true);
      expect(svg, id).not.toMatch(/[\r\n]/);
      for (const match of svg.matchAll(/<\/?([A-Za-z][\w:.-]*)/g)) {
        expect(allowedElements.has(match[1] ?? ""), `${id}: <${match[1]}>`).toBe(true);
      }
      expect(svg, id).not.toMatch(/\son[a-z]+\s*=/i);
      expect(svg, id).not.toMatch(/\sstyle\s*=|<style|<!--|<!\[CDATA|<\?/i);
      expect(svg, id).not.toMatch(/javascript:|data:/i);
      // Only fragment references (gradients, clip paths) — never a URL.
      for (const ref of svg.matchAll(/\b(?:xlink:)?href\s*=\s*"([^"]*)"/g)) {
        expect(ref[1]?.startsWith("#"), `${id}: href ${ref[1]}`).toBe(true);
      }
      for (const ref of svg.matchAll(/url\(([^)]*)\)/g)) {
        expect(ref[1]?.startsWith("#"), `${id}: url(${ref[1]})`).toBe(true);
      }
      // Tauri inlines every tile into one DOM: gradient / clip ids must not collide.
      for (const declared of svg.matchAll(/\bid="([^"]*)"/g)) {
        expect(declared[1]?.startsWith(`${id}-`), `${id}: id ${declared[1]}`).toBe(true);
      }
    }
  });

  it("says which connectors are configured, by name and address", () => {
    const installed = (servers: Array<{ name: string; url?: string }>) =>
      listMcpConnectorCatalog(servers)
        .connectors.filter((entry) => entry.installed)
        .map((entry) => entry.name);
    expect(installed([])).toEqual([]);
    expect(installed([{ name: "fal", url: " HTTPS://MCP.FAL.AI:443/mcp-relay/ " }])).toEqual([
      "fal"
    ]);
    expect(installed([{ name: "fal", url: "https://mcp.fal.ai/MCP-RELAY" }])).toEqual([]);
    expect(installed([{ name: "fal", url: "https://mcp.example.test/mcp" }])).toEqual([]);
    expect(installed([{ name: "my-fal", url: "https://mcp.fal.ai/mcp-relay" }])).toEqual([]);
    expect(installed([{ name: "fal" }])).toEqual([]);
  });

  it("IPC list payload is a copy of the catalog", () => {
    const listed = listMcpConnectorCatalog();
    expect(listed.connectors).toEqual(
      MCP_CONNECTOR_CATALOG.map((entry) => ({ ...entry, installed: false }))
    );
    listed.connectors.pop();
    expect(MCP_CONNECTOR_CATALOG).toHaveLength(listed.connectors.length + 1);
  });
});
