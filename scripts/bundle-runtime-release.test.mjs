import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";

const ROOT = path.resolve(import.meta.dirname, "..");
const read = (rel) => readFileSync(path.join(ROOT, rel), "utf8");
const LIB = path.join(ROOT, "scripts", "lib", "bundle-part.sh");

function run(release, body) {
  return spawnSync(
    "bash",
    ["-c", `set -euo pipefail; source "$1"; RELEASE=${release}; ${body}`, "bash", LIB],
    { encoding: "utf8" }
  );
}

describe.skipIf(process.platform === "win32")("a bundled part that is missing", () => {
  it("stops a release build and only warns a local one", () => {
    const body = 'false || missing_part "speech part not staged"; echo sealed';
    const release = run("true", body);
    expect(release.status).toBe(1);
    expect(release.stdout).not.toContain("sealed");
    expect(release.stderr).toContain("speech part not staged");

    const local = run("false", body);
    expect(local.status).toBe(0);
    expect(local.stdout).toContain("sealed");
  });

  it("counts an absent or empty file as missing", () => {
    const dir = makeTempDirSync("bundle-part-");
    const present = path.join(dir, "present.js");
    const empty = path.join(dir, "empty.js");
    writeFileSync(present, "export {};\n");
    writeFileSync(empty, "");
    const check = (file) => run("true", `require_part_files assets "${present}" "${file}"`);
    expect(check(present).status).toBe(0);
    expect(check(empty).status).toBe(1);
    expect(check(path.join(dir, "absent.js")).status).toBe(1);
  });
});

describe("the macOS release bundle", () => {
  const script = read("scripts/bundle-runtime.sh").replaceAll("\\\n", " ");

  it("stages every part with a lenient mode strictly", () => {
    for (const stager of [
      "stage-model-assets",
      "stage-design-pack",
      "stage-whisper",
      "stage-llama-cpp",
      "stage-speech-models"
    ]) {
      const call = script
        .split("\n")
        .find((line) => line.startsWith(`node "$ROOT/scripts/${stager}.mjs"`));
      expect(call, stager).toMatch(/--strict|STRICT_FLAG/);
    }
  });

  it("is what the release workflow asks for", () => {
    expect(read(".github/workflows/build-macos-app.yml")).toContain(
      "bundle-runtime.sh --skip-install ${{ inputs.release && '--release' || '' }}"
    );
  });
});
