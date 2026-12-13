import { writeFileSync } from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import {
  declaredScriptPort,
  listProjectScripts,
  readPackageManifest
} from "./project-tooling-probe.js";

function project(scripts: Record<string, string>, lockfile?: string): string {
  const root = makeTempDirSync("scripts-probe-");
  writeFileSync(path.join(root, "package.json"), JSON.stringify({ name: "demo", scripts }));
  if (lockfile) writeFileSync(path.join(root, lockfile), "");
  return root;
}

describe("declaredScriptPort", () => {
  it("reads a port the script text names, in every spelling", () => {
    expect(declaredScriptPort("storybook dev -p 6006")).toBe(6006);
    expect(declaredScriptPort("serve --port 4000 dist")).toBe(4000);
    expect(declaredScriptPort("serve --port=4001")).toBe(4001);
    expect(declaredScriptPort("PORT=3100 node server.js")).toBe(3100);
  });

  it("never invents a port the text does not declare", () => {
    expect(declaredScriptPort("vite")).toBeUndefined();
    expect(declaredScriptPort("tsc -p tsconfig.json")).toBeUndefined();
    expect(declaredScriptPort("serve --port $PORT")).toBeUndefined();
    expect(declaredScriptPort("serve --port 99999")).toBeUndefined();
  });
});

describe("listProjectScripts", () => {
  it("gives the command the project's own manager runs", () => {
    expect(listProjectScripts(project({ dev: "vite" }, "pnpm-lock.yaml"))[0]?.command).toBe(
      "pnpm run dev"
    );
    expect(listProjectScripts(project({ dev: "vite" }, "yarn.lock"))[0]?.command).toBe(
      "yarn run dev"
    );
    expect(listProjectScripts(project({ dev: "vite" }))[0]?.command).toBe("npm run dev");
  });

  it("carries the declared port, skips hooks of another script and empty scripts", () => {
    const scripts = listProjectScripts(
      project({
        storybook: "storybook dev -p 6006",
        prebuild: "clean",
        build: "tsc",
        postinstall: "patch",
        empty: " "
      })
    );
    expect(scripts.map((script) => script.name)).toEqual(["storybook", "build", "postinstall"]);
    expect(scripts[0]).toMatchObject({ port: 6006, script: "storybook dev -p 6006" });
    expect(scripts[1]).not.toHaveProperty("port");
  });

  it("is empty without a readable package.json", () => {
    expect(listProjectScripts(makeTempDirSync("scripts-none-"))).toEqual([]);
  });
});

describe("readPackageManifest", () => {
  it("tells an absent, an unparseable and a non-object manifest apart from a parsed one", () => {
    const dir = makeTempDirSync("manifest-read-");
    expect(readPackageManifest(dir)).toEqual({ status: "missing" });
    writeFileSync(path.join(dir, "package.json"), "{ not json");
    expect(readPackageManifest(dir)).toEqual({ status: "invalid" });
    writeFileSync(path.join(dir, "package.json"), "[1]");
    expect(readPackageManifest(dir).status).toBe("invalid");
    writeFileSync(path.join(dir, "package.json"), '{"name":"demo","scripts":{"dev":"vite"}}');
    expect(readPackageManifest(dir)).toEqual({
      status: "ok",
      pkg: { name: "demo", scripts: { dev: "vite" } }
    });
  });
});
