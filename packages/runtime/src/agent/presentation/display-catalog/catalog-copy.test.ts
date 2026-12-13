import { describe, expect, it } from "vitest";
import { MCP_CONNECTOR_CATALOG } from "../../../mcp/connector-catalog.js";
import { PROVIDER_REGISTRY } from "../../../provider/provider-types.js";
import { CATALOG_COPY } from "./catalog-copy.js";

describe("catalog copy", () => {
  const connectorIds = MCP_CONNECTOR_CATALOG.map((entry) => entry.id).sort();
  const providerIds = Object.keys(PROVIDER_REGISTRY).sort();

  for (const [locale, copy] of Object.entries(CATALOG_COPY)) {
    it(`${locale} covers every provider and connector exactly once`, () => {
      expect(Object.keys(copy.providers).sort()).toEqual(providerIds);
      expect(Object.keys(copy.connectors).sort()).toEqual(connectorIds);
    });

    it(`${locale} words differ from the English source and are not blank`, () => {
      for (const [id, meta] of Object.entries(PROVIDER_REGISTRY)) {
        const text = copy.providers[id as keyof typeof copy.providers];
        expect(text.trim(), id).not.toBe("");
        expect(text, id).not.toBe(meta.description);
      }
      for (const entry of MCP_CONNECTOR_CATALOG) {
        expect(copy.connectors[entry.id]?.trim(), entry.id).toBeTruthy();
      }
      expect(copy.sharedChatSummary.trim()).not.toBe("");
    });
  }
});
