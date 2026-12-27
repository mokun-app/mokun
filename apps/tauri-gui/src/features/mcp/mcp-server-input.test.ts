import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { validateServerJson } from "./mcp-model.js";

// The runtime's verdict on the same texts: `packages/runtime/src/mcp/mcp-server-input-contract.test.ts`.
const { cases } = JSON.parse(
  readFileSync(new URL("../../../../../contracts/mcp-server-input.json", import.meta.url), "utf8")
) as { cases: { name: string; text: string; accepted: boolean; clientRefuses: boolean }[] };

describe("validateServerJson", () => {
  it.each(cases)("$name", ({ text, accepted, clientRefuses }) => {
    expect(validateServerJson(text) !== null).toBe(clientRefuses);
    if (accepted) expect(clientRefuses).toBe(false);
  });
});
