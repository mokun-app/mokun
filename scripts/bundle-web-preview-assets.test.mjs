import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = "scripts/bundle-web-preview-assets.sh";
const RESOURCES = "packages/swift-gui/Mokun/Resources";

/** A copy of the script in an empty checkout, with an `npm` that installs from this one. */
function scratchCheckout() {
  const root = makeTempDirSync("web-preview-");
  mkdirSync(path.join(root, "scripts"));
  cpSync(path.join(REPO, SCRIPT), path.join(root, SCRIPT));
  const mermaid = /MERMAID_VERSION="([^"]+)"/.exec(
    readFileSync(path.join(REPO, SCRIPT), "utf8")
  )[1];
  mkdirSync(path.join(root, "bin"));
  writeFileSync(
    path.join(root, "bin/npm"),
    `#!/bin/sh
[ "$1" = install ] || exit 0
mkdir -p node_modules/mermaid/dist
echo 'version:"${mermaid}"' > node_modules/mermaid/dist/mermaid.min.js
echo license > node_modules/mermaid/LICENSE
cp -R "${path.join(REPO, "node_modules/katex")}" node_modules/katex
`
  );
  chmodSync(path.join(root, "bin/npm"), 0o755);
  const env = { ...process.env, PATH: `${path.join(root, "bin")}:${process.env.PATH}` };
  const script = path.join(root, SCRIPT);
  const run = () => execFileSync("/bin/bash", [script], { env, stdio: "pipe" });
  const calls = path.join(root, "npm-calls");
  /** Cuts the registry off; `npmWasCalled` tells whether the script reached for it. */
  const goOffline = () =>
    writeFileSync(path.join(root, "bin/npm"), `#!/bin/sh\necho "$1" >> "${calls}"\nexit 1\n`);
  return {
    root,
    resources: path.join(root, RESOURCES),
    run,
    tryRun: () => spawnSync("/bin/bash", [script], { env, encoding: "utf8" }),
    goOffline,
    npmWasCalled: () => existsSync(calls)
  };
}

function installKatex(root) {
  const target = path.join(root, "node_modules/katex");
  cpSync(path.join(REPO, "node_modules/katex"), target, { recursive: true });
  return target;
}

/** Staged once, then left without its fonts and without a network. */
function offlineWithoutFonts() {
  const checkout = scratchCheckout();
  checkout.run();
  rmSync(path.join(checkout.resources, "web-preview/katex/fonts"), { recursive: true });
  checkout.goOffline();
  return checkout;
}

function stagedFiles(resources) {
  return readdirSync(path.join(resources, "web-preview"), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(resources, path.join(entry.parentPath, entry.name)))
    .sort();
}

function stylesheetFonts(resources) {
  const css = readFileSync(path.join(resources, "web-preview/katex/katex.min.css"), "utf8");
  return [...css.matchAll(/url\((fonts\/[^)]+\.woff2)\)/g)].map(
    (match) => `web-preview/katex/${match[1]}`
  );
}

describe.skipIf(process.platform === "win32")("the Mac app's web preview assets", () => {
  it("stages every font the KaTeX stylesheet loads, as declared Xcode outputs", () => {
    const { resources, run } = scratchCheckout();
    run();
    const staged = stagedFiles(resources);
    const fonts = stylesheetFonts(resources);
    expect(fonts.length).toBeGreaterThan(0);
    expect(staged).toEqual(expect.arrayContaining(fonts));

    // The build phase runs sandboxed: a file it does not declare cannot be written.
    const project = readFileSync(
      path.join(REPO, "packages/swift-gui/Mokun.xcodeproj/project.pbxproj"),
      "utf8"
    );
    const declared = [
      ...project.matchAll(/"\$\(SRCROOT\)\/Mokun\/Resources\/(web-preview\/[^"]+)",/g)
    ]
      .map((match) => match[1])
      .sort();
    expect(declared).toEqual(staged);
  });

  it("restages when only the fonts are missing", () => {
    const { resources, run } = scratchCheckout();
    run();
    rmSync(path.join(resources, "web-preview/katex/fonts"), { recursive: true });
    run();
    expect(stagedFiles(resources)).toEqual(expect.arrayContaining(stylesheetFonts(resources)));
  });

  it("takes missing fonts from the checkout's own KaTeX before the network", () => {
    const { root, resources, tryRun, npmWasCalled } = offlineWithoutFonts();
    installKatex(root);
    expect(tryRun().status).toBe(0);
    expect(npmWasCalled()).toBe(false);
    expect(stagedFiles(resources)).toEqual(expect.arrayContaining(stylesheetFonts(resources)));
  });

  it("fails naming the fonts when neither the checkout nor the network has them", () => {
    const { root, tryRun, npmWasCalled } = offlineWithoutFonts();
    const other = installKatex(root);
    writeFileSync(path.join(other, "package.json"), '{ "version": "0.0.0" }\n');
    const result = tryRun();
    expect(npmWasCalled()).toBe(true);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("KaTeX_Main-Regular.woff2");
  });
});
