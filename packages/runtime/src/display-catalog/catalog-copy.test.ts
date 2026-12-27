import { describe, expect, it } from "vitest";
import { COMPOSER_COMMANDS } from "../agent/composer-command-catalog.js";
import { MCP_CONNECTOR_CATALOG } from "../mcp/connector-catalog.js";
import { PROVIDER_REGISTRY } from "../models/provider-registry.js";
import { CATALOG_COPY } from "./catalog-copy.js";

describe("catalog copy", () => {
  const connectorIds = MCP_CONNECTOR_CATALOG.map((entry) => entry.id).sort();
  const providerIds = Object.keys(PROVIDER_REGISTRY).sort();

  for (const [locale, copy] of Object.entries(CATALOG_COPY)) {
    it(`${locale} covers every provider and connector exactly once`, () => {
      expect(Object.keys(copy.providers).sort()).toEqual(providerIds);
      expect(Object.keys(copy.connectors).sort()).toEqual(connectorIds);
    });

    it(`${locale} words every built-in command`, () => {
      expect(Object.keys(copy.commands).sort()).toEqual(COMPOSER_COMMANDS.map((c) => c.id).sort());
      for (const command of COMPOSER_COMMANDS) {
        const words = copy.commands[command.id]!;
        expect(words.label.trim(), command.id).not.toBe("");
        expect(words.detail.trim(), command.id).not.toBe("");
        expect(words.detail, command.id).not.toBe(command.detail);
      }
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
