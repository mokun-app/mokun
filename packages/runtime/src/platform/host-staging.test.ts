import { existsSync, statSync } from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mokunConfigDir } from "../tools/document/config-dir.js";
import { makeHostStagingDir, makeHostStagingDirSync } from "./host-staging.js";

describe("host staging dirs", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("creates private directories under the config dir, not the OS temp dir", async () => {
    const home = makeTempDirSync("mokun-staging-home-");
    vi.stubEnv("HOME", home);
    vi.stubEnv("USERPROFILE", home);
    vi.stubEnv("APPDATA", home);
    const a = makeHostStagingDirSync("mokun-a-");
    const b = await makeHostStagingDir("mokun-b-");
    for (const dir of [a, b]) {
      expect(existsSync(dir)).toBe(true);
      expect(path.dirname(dir)).toBe(path.join(mokunConfigDir(), "staging"));
      if (process.platform !== "win32") expect(statSync(dir).mode & 0o077).toBe(0);
    }
    expect(a).not.toBe(b);
    expect(path.basename(a).startsWith("mokun-a-")).toBe(true);
  });
});
