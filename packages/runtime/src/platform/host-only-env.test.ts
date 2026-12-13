import { describe, expect, it } from "vitest";

import { HOST_ONLY_ENV_KEYS, isCredentialEnvKey, stripHostOnlyEnv } from "./host-only-env.js";

describe("isCredentialEnvKey", () => {
  it("matches product, provider and cloud secrets by shape", () => {
    for (const key of [
      "MOKUN_API_KEY",
      "MOKUN_TOKEN",
      "MOKUN_IPC_TOKEN",
      "MOKUN_RUNTIME_TOKEN",
      "OAUTH_STATE_TOKEN",
      "OPENAI_API_KEY",
      "AZURE_OPENAI_KEY",
      "STRIPE_SECRET",
      "CLIENT_SECRET",
      "AWS_SECRET_ACCESS_KEY",
      "AWS_SESSION_TOKEN"
    ]) {
      expect(isCredentialEnvKey(key), key).toBe(true);
    }
  });

  it("keeps workflow tokens, sockets, public keys and ordinary variables", () => {
    for (const key of [
      "GITHUB_TOKEN",
      "GH_TOKEN",
      "NPM_TOKEN",
      "HF_TOKEN",
      "SSH_AUTH_SOCK",
      "DEPLOY_PUBLIC_KEY",
      "MOKUN_RESOURCES",
      "MOKUN_DEBUG",
      "PATH",
      "MONKEY"
    ]) {
      expect(isCredentialEnvKey(key), key).toBe(false);
    }
  });
});

describe("stripHostOnlyEnv", () => {
  it("drops every host-only key, keeps the rest and leaves the input untouched", () => {
    const input: NodeJS.ProcessEnv = {
      PATH: "/usr/bin",
      NODE_OPTIONS: "--max-old-space-size=4096"
    };
    for (const key of HOST_ONLY_ENV_KEYS) input[key] = "host-value";
    const out = stripHostOnlyEnv(input);
    expect(out).toEqual({ PATH: "/usr/bin", NODE_OPTIONS: "--max-old-space-size=4096" });
    for (const key of HOST_ONLY_ENV_KEYS) expect(input[key]).toBe("host-value");
  });
});
