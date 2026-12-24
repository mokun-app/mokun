import { execFileSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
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
  const run = () =>
    execFileSync("/bin/bash", [path.join(root, SCRIPT)], {
      env: { ...process.env, PATH: `${path.join(root, "bin")}:${process.env.PATH}` },
      stdio: "pipe"
    });
  return { resources: path.join(root, RESOURCES), run };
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
});
