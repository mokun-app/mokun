import fs from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { createLocalKeySecretStore, LOCAL_SEAL_SALT_FILE } from "./os-secret-local.js";
import { ensureSealKey } from "./sealed-json.js";

const INPUTS = { machineId: "machine-a", uid: 1000 };

describe("local-key secret store", () => {
  it("derives one stable 64-hex key per account", async () => {
    const dir = makeTempDirSync("mokun-local-key-");
    const store = createLocalKeySecretStore(dir, INPUTS);
    const first = await store.get("mcp-oauth-data-key");
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(await store.get("mcp-oauth-data-key")).toBe(first);
    expect(await store.get("browser-pane-cookie-key")).not.toBe(first);
    expect(await createLocalKeySecretStore(dir, INPUTS).get("mcp-oauth-data-key")).toBe(first);
  });

  it("binds the key to the machine, the user and the salt file", async () => {
    const dir = makeTempDirSync("mokun-local-key-");
    const key = await createLocalKeySecretStore(dir, INPUTS).get("a");
    expect(
      await createLocalKeySecretStore(dir, { ...INPUTS, machineId: "machine-b" }).get("a")
    ).not.toBe(key);
    expect(await createLocalKeySecretStore(dir, { ...INPUTS, uid: 1001 }).get("a")).not.toBe(key);
    expect(
      await createLocalKeySecretStore(makeTempDirSync("mokun-local-key-"), INPUTS).get("a")
    ).not.toBe(key);
  });

  it("creates the salt owner-only and never mints through ensureSealKey", async () => {
    const dir = makeTempDirSync("mokun-local-key-");
    const store = createLocalKeySecretStore(dir, INPUTS);
    const key = await ensureSealKey(store, "acct");
    expect(key.toString("hex")).toBe(await store.get("acct"));
    const salt = path.join(dir, LOCAL_SEAL_SALT_FILE);
    expect(fs.readFileSync(salt)).toHaveLength(32);
    if (process.platform !== "win32") expect(fs.statSync(salt).mode & 0o777).toBe(0o600);
  });
});
