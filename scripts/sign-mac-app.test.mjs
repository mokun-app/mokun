import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), "sign-mac-app.sh");
const MACHO_64 = Buffer.from("cffaedfe0c000001000000000200000000000000", "hex");
const JAVA_CLASS = Buffer.from("cafebabe0000003d0000000000000000", "hex");

function put(root, rel, bytes, mode = 0o644) {
  const file = path.join(root, rel);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, bytes);
  chmodSync(file, mode);
}

/** A made-up app: Mach-O by magic under odd names, a text script and a Java class that must be left alone. */
function fakeApp() {
  const app = path.join(makeTempDirSync("sign-app-"), "Mokun.app");
  put(app, "Contents/MacOS/Mokun", MACHO_64, 0o755);
  put(app, "Contents/Resources/node/bin/node", MACHO_64, 0o755);
  put(app, "Contents/Resources/python/lib/ext.so", MACHO_64);
  put(app, "Contents/Resources/runtime/addon.data", MACHO_64);
  put(app, "Contents/Resources/runtime/run.sh", "#!/bin/sh\necho hello\n", 0o755);
  put(app, "Contents/Resources/runtime/Foo.class", JAVA_CLASS);
  put(app, "Contents/Frameworks/Sparkle.framework/Versions/B/Sparkle", MACHO_64, 0o755);
  put(
    app,
    "Contents/Frameworks/Sparkle.framework/Versions/B/XPCServices/Installer.xpc/Contents/MacOS/Installer",
    MACHO_64,
    0o755
  );
  return app;
}

const dryRun = (app, identity = "Developer ID Application: Test (ABCDE12345)") =>
  execFileSync("bash", [SCRIPT, "--dry-run", app, identity], { encoding: "utf8" })
    .split("\n")
    .filter((line) => line.startsWith("sign"));

describe("sign-mac-app.sh --dry-run", () => {
  it("finds Mach-O files by magic and nothing else, deepest first, the app last", () => {
    const lines = dryRun(fakeApp());
    const paths = lines.map((line) => line.replace(/^sign( \(entitled\))?: /, ""));
    expect(paths.at(-1)).toMatch(/Mokun\.app$/);
    expect(paths).toEqual(
      expect.arrayContaining([
        "Contents/Resources/runtime/addon.data",
        "Contents/Resources/python/lib/ext.so"
      ])
    );
    expect(paths.join("\n")).not.toMatch(/run\.sh|Foo\.class/);
    const index = (needle) => paths.findIndex((p) => p.endsWith(needle));
    expect(index("Installer.xpc/Contents/MacOS/Installer")).toBeLessThan(index("Installer.xpc"));
    expect(index("Installer.xpc")).toBeLessThan(index("Sparkle.framework"));
    expect(index("Sparkle.framework")).toBeLessThan(paths.length - 1);
  });

  it("gives the runtime entitlements to resource executables only", () => {
    const entitled = dryRun(fakeApp()).filter((line) => line.startsWith("sign (entitled)"));
    expect(entitled.some((line) => line.endsWith("node/bin/node"))).toBe(true);
    expect(entitled.some((line) => /\.so$|Sparkle|addon\.data/.test(line))).toBe(false);
    expect(entitled.some((line) => line.endsWith("Mokun.app"))).toBe(true);
  });

  it("refuses a folder that is no app and a wrong argument count", () => {
    expect(() =>
      execFileSync("bash", [SCRIPT, "--dry-run", makeTempDirSync("x-"), "-"], { stdio: "pipe" })
    ).toThrow();
    expect(() => execFileSync("bash", [SCRIPT, "--dry-run"], { stdio: "pipe" })).toThrow();
  });
});
