import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import { createMemorySecretStore } from "../../../utils/os-secret-store.js";
import { ChromePairingStore, chromePairingPath } from "./extension-pairing.js";

function setup(): {
  file: string;
  store: ChromePairingStore;
  secrets: ReturnType<typeof createMemorySecretStore>;
} {
  const file = chromePairingPath(makeTempDirSync("mokun-pairing-"));
  const secrets = createMemorySecretStore();
  return { file, secrets, store: new ChromePairingStore(file, secrets) };
}

describe("ChromePairingStore", () => {
  it("keeps one token per browser profile, sealed, in an owner-only file", async () => {
    const { store, file } = setup();
    expect(await store.get("chrome:Default")).toBeUndefined();
    await store.set("chrome:Default", "token-a");
    await store.set("brave:Profile 1", "token-b");
    expect(await store.get("chrome:Default")).toBe("token-a");
    expect(await store.get("brave:Profile 1")).toBe("token-b");
    if (process.platform !== "win32") expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(path.basename(file)).toBe("chrome-extension-pairing.json");
    const text = readFileSync(file, "utf8");
    expect(text).not.toContain("token-a");
    expect(text).not.toContain("token-b");
  });

  it("survives a new instance, and two writes at once keep both tokens", async () => {
    const { store, file, secrets } = setup();
    await Promise.all([store.set("chrome:Default", "one"), store.set("edge:Default", "two")]);
    const reopened = new ChromePairingStore(file, secrets);
    expect(await reopened.get("chrome:Default")).toBe("one");
    expect(await reopened.get("edge:Default")).toBe("two");
  });

  it("replaces a re-paired token and leaves the other profiles", async () => {
    const { store } = setup();
    await store.set("chrome:Default", "old");
    await store.set("edge:Default", "kept");
    await store.set("chrome:Default", "new");
    expect(await store.get("chrome:Default")).toBe("new");
    expect(await store.get("edge:Default")).toBe("kept");
  });

  it("writes nothing to disk without a secure store, and cannot read a file sealed under another key", async () => {
    const { file, store } = setup();
    await store.set("chrome:Default", "sealed-token");
    const bare = new ChromePairingStore(file, null);
    await bare.set("chrome:Default", "memory-only");
    expect(readFileSync(file, "utf8")).not.toContain("memory-only");
    expect(
      await new ChromePairingStore(file, createMemorySecretStore()).get("chrome:Default")
    ).toBeUndefined();
  });
});
