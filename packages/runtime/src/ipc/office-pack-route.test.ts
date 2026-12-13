import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { OFFICE_PACK, officePackTarget } from "../tools/document/office-pack.js";
import { officePackRouteStatus } from "./office-pack-route.js";

const KEYS = ["MOKUN_LIBREOFFICE", "MOKUN_OFFICE_PACK_DIR"] as const;
const saved = Object.fromEntries(KEYS.map((key) => [key, process.env[key]]));
afterEach(() => {
  for (const key of KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
});

function fakeSoffice(file: string): string {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, "#!/bin/sh\n");
  chmodSync(file, 0o755);
  return file;
}

describe("officePackRouteStatus", () => {
  it("reports a LibreOffice of the system when no pack is installed", async () => {
    const dir = await makeTempDir("mokun-office-route-");
    process.env.MOKUN_OFFICE_PACK_DIR = path.join(dir, "pack");
    const soffice = fakeSoffice(path.join(dir, "bin", "soffice"));
    process.env.MOKUN_LIBREOFFICE = soffice;
    const status = officePackRouteStatus();
    expect(status.installed).toBe(false);
    expect(status.systemSoffice).toBe(soffice);
  });

  it("reports nothing usable when neither a pack nor a system install exists", async () => {
    const dir = await makeTempDir("mokun-office-route-");
    process.env.MOKUN_OFFICE_PACK_DIR = path.join(dir, "pack");
    process.env.MOKUN_LIBREOFFICE = path.join(dir, "missing", "soffice");
    const status = officePackRouteStatus();
    expect(status.installed).toBe(false);
    expect(status.systemSoffice).toBeUndefined();
  });

  it.skipIf(!officePackTarget())(
    "leaves an installed pack as the pack, not as a system copy",
    async () => {
      const dir = await makeTempDir("mokun-office-route-");
      const root = path.join(dir, "pack", OFFICE_PACK.version);
      process.env.MOKUN_OFFICE_PACK_DIR = path.join(dir, "pack");
      delete process.env.MOKUN_LIBREOFFICE;
      const target = officePackTarget();
      const soffice = fakeSoffice(
        target === "darwin-arm64"
          ? path.join(root, "LibreOffice.app", "Contents", "MacOS", "soffice")
          : target === "win32-x64"
            ? path.join(root, "LibreOffice", "program", "soffice.exe")
            : path.join(root, "opt", "libreoffice26.8", "program", "soffice")
      );
      const status = officePackRouteStatus();
      expect(status.installed).toBe(true);
      expect(status.path).toBe(soffice);
      expect(status.systemSoffice).toBeUndefined();
    }
  );
});
