import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, describe, expect, it, vi } from "vitest";

import { globalGitIdentityEnv } from "./host-git-identity.js";
import { resetLoginShellEnvCache } from "../platform/login-shell-env.js";

afterEach(() => {
  vi.unstubAllEnvs();
  resetLoginShellEnvCache();
});

function account(config: string): string {
  const home = makeTempDirSync("git-ident-home-");
  writeFileSync(path.join(home, ".gitconfig"), config);
  return home;
}

describe("globalGitIdentityEnv", () => {
  it("reads only the identity from an account home the process cannot see", async () => {
    const home = account(
      "[user]\n\tname = Ada Example\n\temail = ada@example.invalid\n[credential]\n\thelper = store\n"
    );
    vi.stubEnv("HOME", makeTempDirSync("git-ident-other-"));
    resetLoginShellEnvCache();
    const env = await globalGitIdentityEnv(makeTempDirSync("git-ident-cwd-"), home);
    expect(env).toEqual({
      GIT_AUTHOR_NAME: "Ada Example",
      GIT_COMMITTER_NAME: "Ada Example",
      GIT_AUTHOR_EMAIL: "ada@example.invalid",
      GIT_COMMITTER_EMAIL: "ada@example.invalid"
    });
  });

  it("falls back to the XDG config file", async () => {
    const home = makeTempDirSync("git-ident-home-");
    mkdirSync(path.join(home, ".config", "git"), { recursive: true });
    writeFileSync(
      path.join(home, ".config", "git", "config"),
      "[user]\n\tname = Bo Example\n\temail = bo@example.invalid\n"
    );
    vi.stubEnv("GIT_CONFIG_GLOBAL", "/dev/null");
    resetLoginShellEnvCache();
    const env = await globalGitIdentityEnv(makeTempDirSync("git-ident-cwd-"), home);
    expect(env?.GIT_AUTHOR_EMAIL).toBe("bo@example.invalid");
  });

  it("needs both name and email", async () => {
    const home = account("[user]\n\tname = Only Name\n");
    vi.stubEnv("GIT_CONFIG_GLOBAL", "/dev/null");
    resetLoginShellEnvCache();
    expect(await globalGitIdentityEnv(makeTempDirSync("git-ident-cwd-"), home)).toBeNull();
  });

  it("leaves a home git already reads alone", async () => {
    const home = account("[user]\n\tname = Cy\n\temail = cy@example.invalid\n");
    vi.stubEnv("HOME", home);
    vi.stubEnv("GIT_CONFIG_GLOBAL", undefined);
    resetLoginShellEnvCache();
    expect(await globalGitIdentityEnv(makeTempDirSync("git-ident-cwd-"), home)).toBeNull();
  });
});
