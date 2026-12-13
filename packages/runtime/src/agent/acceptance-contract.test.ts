import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { ACCEPTANCE_CONTRACT_REL, loadAcceptanceContract } from "./acceptance-contract.js";
import { makeTempDir } from "@mokun/core/test-support";

async function withContract(body: string | null, run: (root: string) => Promise<void>) {
  const root = await makeTempDir("mokun-acceptance-");
  try {
    if (body !== null) {
      await mkdir(path.join(root, ".mokun"), { recursive: true });
      await writeFile(path.join(root, ACCEPTANCE_CONTRACT_REL), body, "utf8");
    }
    await run(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

describe("legacy acceptance contract reader", () => {
  it("reads a contract recorded before the derive path was retired", async () => {
    const contract = {
      version: 1,
      request: "Build a single-file HTML canvas game",
      updatedAt: "2026-08-01T00:00:00.000Z",
      criteria: [
        {
          id: "standalone-delivery",
          description: "Runs from file://",
          evidence: "standalone_html_policy",
          blocking: true,
          source: "request"
        }
      ]
    };
    await withContract(JSON.stringify(contract), async (root) => {
      expect((await loadAcceptanceContract(root))?.criteria[0]?.evidence).toBe(
        "standalone_html_policy"
      );
    });
  });

  it("returns null for a missing, malformed or foreign-version file", async () => {
    await withContract(null, async (root) => {
      expect(await loadAcceptanceContract(root)).toBeNull();
    });
    await withContract("{not json", async (root) => {
      expect(await loadAcceptanceContract(root)).toBeNull();
    });
    await withContract(JSON.stringify({ version: 2, criteria: [] }), async (root) => {
      expect(await loadAcceptanceContract(root)).toBeNull();
    });
  });
});
