import path from "node:path";
import { describe, expect, it } from "vitest";
import { bundledResourceEnv, sharedRuntimeEnv } from "./runtime.js";

const resources = path.join(path.sep, "Applications", "Lindenhof.app", "Contents", "Resources");
const node = path.join(resources, "node");
const bundled = (file: string): boolean =>
  file === path.join(resources, "runtime", "host-dist", "bin.js");

describe("bundledResourceEnv", () => {
  it("names the app's resources when Node runs from an app bundle", () => {
    expect(bundledResourceEnv(node, bundled)).toEqual({
      MOKUN_RESOURCES: resources,
      MOKUN_BUNDLE_ROOT: path.join(resources, "runtime")
    });
  });

  it("finds a Windows or Linux app's Node inside its runtime folder", () => {
    const root = path.join(path.sep, "usr", "lib", "Lindenhof");
    const inside = path.join(root, "runtime", "node");
    const hostBin = path.join(root, "runtime", "host-dist", "bin.js");
    expect(bundledResourceEnv(inside, (file) => file === hostBin)).toEqual({
      MOKUN_RESOURCES: root,
      MOKUN_BUNDLE_ROOT: path.join(root, "runtime")
    });
  });

  it("names nothing for a Node outside a bundle", () => {
    expect(bundledResourceEnv(path.join(path.sep, "usr", "local", "bin", "node"), bundled)).toEqual(
      {}
    );
  });
});

describe("sharedRuntimeEnv", () => {
  it("gives a shared runtime the bundle's resources and the required sandbox", () => {
    const env = sharedRuntimeEnv(
      "code",
      { LANG: "de_DE.UTF-8" },
      bundledResourceEnv(node, bundled)
    );
    expect(env.MOKUN_RESOURCES).toBe(resources);
    expect(env.MOKUN_OS_SHELL_SANDBOX_FLOOR).toBe("require");
  });

  it("keeps what the caller already set and drops what described the caller's own child", () => {
    const env = sharedRuntimeEnv(
      "chat",
      { MOKUN_RESOURCES: "/opt/finch/resources", MOKUN_PARENT_PID: "4711" },
      bundledResourceEnv(node, bundled)
    );
    expect(env.MOKUN_RESOURCES).toBe("/opt/finch/resources");
    expect(env.MOKUN_PARENT_PID).toBeUndefined();
  });
});
