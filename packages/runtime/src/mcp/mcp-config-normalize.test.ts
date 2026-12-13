import { describe, expect, it } from "vitest";

import { normalizeMcpServers, readMcpConfigDocument } from "./mcp-config-normalize.js";

const enabledOf = (entry: Record<string, unknown>, defaultEnabled: boolean) =>
  normalizeMcpServers({ name: "docs", command: "node", ...entry }, defaultEnabled)?.[0]?.enabled;

describe("normalizeMcpServers enabled flag", () => {
  it("takes the default when the entry says nothing", () => {
    expect(enabledOf({}, true)).toBe(true);
    expect(enabledOf({}, false)).toBe(false);
  });

  it("lets an explicit enabled: true beat a false default", () => {
    expect(enabledOf({ enabled: true }, false)).toBe(true);
  });

  it("lets enabled: false and disabled: true beat a true default", () => {
    expect(enabledOf({ enabled: false }, true)).toBe(false);
    expect(enabledOf({ disabled: true }, true)).toBe(false);
  });

  it("keeps disabled: true off even when enabled: true is also present", () => {
    expect(enabledOf({ disabled: true, enabled: true }, true)).toBe(false);
  });
});

describe("readMcpConfigDocument", () => {
  it("passes a Mokun document through and gives a missing schemaVersion the default", () => {
    const servers = [{ name: "docs", transport: "stdio", command: "node" }];
    expect(readMcpConfigDocument({ schemaVersion: "2.0.0", servers })).toEqual({
      schemaVersion: "2.0.0",
      servers
    });
    expect(readMcpConfigDocument({ servers })?.schemaVersion).toBe("1.0.0");
  });

  it("reads nothing from a non-record or a file without servers", () => {
    expect(readMcpConfigDocument([])).toBeUndefined();
    expect(readMcpConfigDocument({ schemaVersion: "1.0.0" })).toBeUndefined();
  });
});
