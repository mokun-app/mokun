import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import {
  MOKUN_DEV_EXTENSION_ID,
  MOKUN_STORE_EXTENSION_ID,
  TRUSTED_EXTENSION_IDS,
  findExtensionProfiles,
  installedExtensionId
} from "./extension-profiles.js";

const ENABLED = { state: 1, path: "/somewhere/extension", location: 4 };

function writeJson(file: string, value: unknown): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(value));
}

/** A macOS home with Chrome profiles: `Default` and `Profile 1`, each with a cookie store. */
function chromeHome(profiles: Record<string, unknown>): { home: string; applications: string } {
  const home = makeTempDirSync("mokun-ext-profiles-");
  const root = path.join(home, "Library", "Application Support", "Google", "Chrome");
  writeJson(path.join(root, "Local State"), {
    profile: {
      info_cache: Object.fromEntries(
        Object.keys(profiles).map((dir) => [dir, { name: `Name of ${dir}` }])
      )
    }
  });
  for (const [dir, preferences] of Object.entries(profiles)) {
    mkdirSync(path.join(root, dir, "Network"), { recursive: true });
    writeFileSync(path.join(root, dir, "Network", "Cookies"), "");
    if (preferences !== undefined) writeJson(path.join(root, dir, "Preferences"), preferences);
  }
  const applications = path.join(home, "Applications");
  const executable = path.join(
    applications,
    "Google Chrome.app",
    "Contents",
    "MacOS",
    "Google Chrome"
  );
  mkdirSync(path.dirname(executable), { recursive: true });
  writeFileSync(executable, "");
  return { home, applications };
}

describe("trusted extension ids", () => {
  it("holds the development id, and the store id once it exists", () => {
    expect(TRUSTED_EXTENSION_IDS).toContain(MOKUN_DEV_EXTENSION_ID);
    expect(TRUSTED_EXTENSION_IDS).not.toContain("");
    expect(typeof MOKUN_STORE_EXTENSION_ID).toBe("string");
  });
});

describe("installedExtensionId", () => {
  it("accepts a populated settings record in Preferences or Secure Preferences", async () => {
    const profile = makeTempDirSync("mokun-ext-profile-");
    writeJson(path.join(profile, "Preferences"), { extensions: { settings: {} } });
    writeJson(path.join(profile, "Secure Preferences"), {
      extensions: { settings: { [MOKUN_DEV_EXTENSION_ID]: ENABLED } }
    });
    expect(await installedExtensionId(profile, [MOKUN_DEV_EXTENSION_ID])).toBe(
      MOKUN_DEV_EXTENSION_ID
    );
  });

  it("ignores an orphaned empty record and a disabled extension", async () => {
    const orphan = makeTempDirSync("mokun-ext-profile-");
    writeJson(path.join(orphan, "Preferences"), {
      extensions: { settings: { [MOKUN_DEV_EXTENSION_ID]: {} } }
    });
    expect(await installedExtensionId(orphan, [MOKUN_DEV_EXTENSION_ID])).toBeUndefined();
    const disabled = makeTempDirSync("mokun-ext-profile-");
    writeJson(path.join(disabled, "Preferences"), {
      extensions: { settings: { [MOKUN_DEV_EXTENSION_ID]: { ...ENABLED, disable_reasons: [1] } } }
    });
    expect(await installedExtensionId(disabled, [MOKUN_DEV_EXTENSION_ID])).toBeUndefined();
  });

  it("accepts a store install that only left its unpacked folder", async () => {
    const profile = makeTempDirSync("mokun-ext-profile-");
    mkdirSync(path.join(profile, "Extensions", MOKUN_DEV_EXTENSION_ID, "0.1.0_0"), {
      recursive: true
    });
    expect(await installedExtensionId(profile, [MOKUN_DEV_EXTENSION_ID])).toBe(
      MOKUN_DEV_EXTENSION_ID
    );
  });

  it("picks the first trusted id that is installed", async () => {
    const profile = makeTempDirSync("mokun-ext-profile-");
    writeJson(path.join(profile, "Preferences"), {
      extensions: { settings: { storeidstoreidstoreidstoreidstor: ENABLED } }
    });
    expect(
      await installedExtensionId(profile, [
        MOKUN_DEV_EXTENSION_ID,
        "storeidstoreidstoreidstoreidstor"
      ])
    ).toBe("storeidstoreidstoreidstoreidstor");
  });
});

describe("findExtensionProfiles", () => {
  it("lists only the profiles that have the extension, with the browser to open", async () => {
    const { home, applications } = chromeHome({
      Default: { extensions: { settings: {} } },
      "Profile 1": { extensions: { settings: { [MOKUN_DEV_EXTENSION_ID]: ENABLED } } }
    });
    const found = await findExtensionProfiles({
      platform: "darwin",
      homeDir: home,
      env: {},
      applicationDirs: [applications]
    });
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      id: "chrome:Profile 1",
      browserName: "Google Chrome",
      profileDir: "Profile 1",
      extensionId: MOKUN_DEV_EXTENSION_ID,
      executablePath: path.join(
        applications,
        "Google Chrome.app",
        "Contents",
        "MacOS",
        "Google Chrome"
      )
    });
    expect(found[0]?.userDataDir).toBe(
      path.join(home, "Library", "Application Support", "Google", "Chrome")
    );
  });

  it("finds nothing on a computer without a Chromium browser", async () => {
    const home = makeTempDirSync("mokun-ext-empty-");
    expect(
      await findExtensionProfiles({
        platform: "darwin",
        homeDir: home,
        env: {},
        applicationDirs: []
      })
    ).toEqual([]);
  });
});
