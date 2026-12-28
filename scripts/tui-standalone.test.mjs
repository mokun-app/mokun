import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";
import { buildStandalone } from "../apps/tui/build.mjs";

/** A whole client build; slower than a unit test on a loaded runner. @provenance cap */
const BUILD_TIMEOUT_MS = 60_000;
const HELPERS = { darwin: "darwin", linux: "linux", win32: "win32" };

let runtimeDir;
let outDir;
let metafile;

beforeAll(async () => {
  runtimeDir = makeTempDirSync("mokun-tui-standalone-");
  outDir = path.join(runtimeDir, "tui-dist");
  metafile = await buildStandalone({ outDir });
}, BUILD_TIMEOUT_MS);

const helperName = () =>
  path.join(
    "native",
    HELPERS[process.platform],
    "prebuilds",
    `${process.platform}-${process.arch}`
  );

describe("standalone terminal client", () => {
  it("starts from a folder without node_modules and asks for a terminal", () => {
    const run = spawnSync(process.execPath, [path.join(outDir, "main.mjs"), runtimeDir], {
      cwd: runtimeDir,
      encoding: "utf8"
    });
    expect(run.stderr).toContain("needs a terminal");
    expect(run.status).toBe(1);
  });

  it("carries its pictures", () => {
    expect(existsSync(path.join(outDir, "assets/pet/idle.png"))).toBe(true);
    expect(readFileSync(path.join(outDir, "main.mjs"), "utf8")).not.toContain("../assets/pet/");
  });

  it.runIf(HELPERS[process.platform])("carries a loadable native helper of its platform", () => {
    const file = `${process.platform}-platform${process.platform === "linux" ? "-x11" : ""}.node`;
    const helper = path.join(outDir, helperName(), file);
    expect(existsSync(helper)).toBe(true);
    // The X11 helper needs libX11, which a headless runner may not have.
    if (process.platform === "darwin") {
      expect(Object.keys(createRequire(import.meta.url)(helper))).not.toHaveLength(0);
    }
  });

  it(
    "refuses a target pi-tui has no helper for",
    async () => {
      const elsewhere = path.join(makeTempDirSync("mokun-tui-target-"), "tui-dist");
      await expect(
        buildStandalone({ outDir: elsewhere, platform: "linux", arch: "ia32" })
      ).rejects.toThrow(/no native helper for linux-ia32/);
    },
    BUILD_TIMEOUT_MS
  );

  it("bundles only packages the third-party list names", () => {
    const sbom = JSON.parse(readFileSync(new URL("../sbom.cdx.json", import.meta.url), "utf8"));
    const listed = new Set(sbom.components.map((component) => component.name));
    const bundled = new Set();
    for (const input of Object.keys(metafile.inputs)) {
      const name = /.*node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(input)?.[1];
      if (name && !name.startsWith("@mokun/")) bundled.add(name);
    }
    expect([...bundled].filter((name) => !listed.has(name))).toEqual([]);
  });
});
