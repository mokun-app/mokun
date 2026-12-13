import { readFile, stat } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";

import { createMemorySecretStore } from "../../utils/os-secret-store.js";
import {
  ChatgptPlanCredentialStore,
  chatgptPlanCredentialsPath,
  type ChatgptPlanCredentials
} from "./chatgpt-plan-credentials.js";

const CREDENTIALS: ChatgptPlanCredentials = {
  agentHostId: "urn:uuid:host",
  registration: {
    clientId: "oaiapp_issued",
    subject: "user-1",
    email: "pat@example.test",
    idToken: "id-secret",
    tokens: {
      accessToken: "access-secret",
      refreshToken: "refresh-secret",
      expiresAt: 1_800_000_000_000,
      scopes: ["openid", "chatgpt.tokens.use.direct"]
    },
    savedAt: 5
  }
};

async function fileIn(dir: string) {
  return chatgptPlanCredentialsPath(dir);
}

describe("ChatGPT plan credential store", () => {
  it("seals the tokens under the secure store's key and reads them back", async () => {
    const file = await fileIn(await makeTempDir("mokun-chatgpt-plan-"));
    const secrets = createMemorySecretStore();
    const store = new ChatgptPlanCredentialStore(file, secrets);
    await store.write(CREDENTIALS);

    const onDisk = await readFile(file, "utf8");
    for (const secret of ["access-secret", "refresh-secret", "id-secret"]) {
      expect(onDisk).not.toContain(secret);
    }
    expect((await stat(file)).mode & 0o077).toBe(0);
    await expect(new ChatgptPlanCredentialStore(file, secrets).read()).resolves.toEqual(
      CREDENTIALS
    );
  });

  it("cannot open a sealed file once the key is gone, and says nothing was stored", async () => {
    const file = await fileIn(await makeTempDir("mokun-chatgpt-plan-"));
    await new ChatgptPlanCredentialStore(file, createMemorySecretStore()).write(CREDENTIALS);
    await expect(
      new ChatgptPlanCredentialStore(file, createMemorySecretStore()).read()
    ).resolves.toBeUndefined();
  });

  it("falls back to an owner-only file without a secure store", async () => {
    const file = await fileIn(await makeTempDir("mokun-chatgpt-plan-"));
    const store = new ChatgptPlanCredentialStore(file, null);
    await store.write(CREDENTIALS);
    expect((await stat(file)).mode & 0o077).toBe(0);
    await expect(store.read()).resolves.toEqual(CREDENTIALS);
  });

  it("drops fields of the wrong type and reads a missing file as signed out", async () => {
    const dir = await makeTempDir("mokun-chatgpt-plan-");
    const store = new ChatgptPlanCredentialStore(path.join(dir, "none.json"), null);
    await expect(store.read()).resolves.toBeUndefined();
    const file = await fileIn(dir);
    const broken = new ChatgptPlanCredentialStore(file, null);
    await broken.write({
      agentHostId: "urn:uuid:host",
      registration: { clientId: "c", subject: "s", savedAt: 1, tokens: { accessToken: 7 } }
    } as unknown as ChatgptPlanCredentials);
    const read = await broken.read();
    expect(read?.registration?.tokens).toBeUndefined();
    expect(read?.registration?.clientId).toBe("c");
  });

  it("removes the file", async () => {
    const file = await fileIn(await makeTempDir("mokun-chatgpt-plan-"));
    const store = new ChatgptPlanCredentialStore(file, null);
    await store.write(CREDENTIALS);
    await store.remove();
    await expect(store.read()).resolves.toBeUndefined();
    await store.remove();
  });
});
