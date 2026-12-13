import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { evaluateLicense, loadPolicy, reviewedRow } from "./third-party-policy.mjs";
import { SIDECAR_RESOURCE_DIRS } from "../../apps/tauri-gui/scripts/sidecar-manifest.mjs";
import { THIRD_PARTY_FILES } from "../stage-backend-bundle.mjs";

const ROOT = path.resolve(import.meta.dirname, "../..");
const read = (rel) => readFileSync(path.join(ROOT, rel), "utf8");
const readJson = (rel) => JSON.parse(read(rel));

const policy = loadPolicy();
const sbom = readJson("sbom.cdx.json");
const notices = read("THIRD_PARTY_NOTICES");
const shipped = sbom.components.filter((component) => component.scope !== "excluded");
const byRef = new Map(sbom.components.map((component) => [component["bom-ref"], component]));
const licenseOf = (component) =>
  component.licenses[0]?.expression ??
  component.licenses[0]?.license?.id ??
  component.licenses[0]?.license?.name;

const REGENERATE =
  "run `node scripts/release/third-party-notices.mjs` and commit THIRD_PARTY_NOTICES + sbom.cdx.json";

describe("licence expressions", () => {
  const allowed = ["MIT", "Apache-2.0", "BSD-3-Clause"];

  it("lets an OR pass on one allowed branch and an AND need every branch", () => {
    expect(evaluateLicense("(MIT OR GPL-3.0-or-later)", allowed).ok).toBe(true);
    expect(evaluateLicense("MIT AND LGPL-3.0-or-later", allowed)).toEqual({
      ok: false,
      offending: ["LGPL-3.0-or-later"]
    });
    expect(evaluateLicense("(BSD-3-Clause AND Apache-2.0) OR GPL-2.0-only", allowed).ok).toBe(true);
  });

  it("reads Cargo's slash form, lower-case operators and WITH exceptions", () => {
    expect(evaluateLicense("MIT/Apache-2.0", allowed).ok).toBe(true);
    expect(evaluateLicense("mit or apache-2.0", allowed).ok).toBe(true);
    expect(evaluateLicense("Apache-2.0 WITH LLVM-exception", allowed).ok).toBe(true);
  });

  it("treats a missing or unparsable expression as unknown", () => {
    expect(evaluateLicense(undefined, allowed).offending).toEqual(["UNKNOWN"]);
    expect(evaluateLicense("MIT )", allowed).ok).toBe(false);
  });

  it("matches reviewed rows by exact licence and trailing-star names", () => {
    const row = { name: "@img/sharp-libvips-*", license: "LGPL-3.0-or-later" };
    expect(
      reviewedRow({ reviewed: [row] }, "@img/sharp-libvips-darwin-arm64", "LGPL-3.0-or-later")
    ).toBe(row);
    expect(
      reviewedRow({ reviewed: [row] }, "@img/sharp-libvips-darwin-arm64", "GPL-3.0-only")
    ).toBeUndefined();
  });
});

describe("third-party list covers what ships", () => {
  it("is a CycloneDX 1.5 document", () => {
    expect(sbom.bomFormat).toBe("CycloneDX");
    expect(sbom.specVersion).toBe("1.5");
  });

  it("lists every package of the bundle lockfile with its locked version and licence", () => {
    const lock = readJson("scripts/bundle-package-lock.json").packages;
    const missing = [];
    for (const [key, entry] of Object.entries(lock)) {
      if (!key.includes("node_modules/") || entry.link) continue;
      const name = key.slice(key.lastIndexOf("node_modules/") + "node_modules/".length);
      if (name.startsWith("@mokun/")) continue;
      const component = shipped.find(
        (item) => item.name === name && item.version === entry.version
      );
      if (!component) missing.push(`${name}@${entry.version}`);
      else if (entry.license) expect(licenseOf(component), name).toBe(entry.license);
    }
    expect(missing, `not in sbom.cdx.json - ${REGENERATE}`).toEqual([]);
  });

  it("accounts for every crate in Cargo.lock (shipped or marked build-only)", () => {
    const lock = read("apps/tauri-gui/src-tauri/Cargo.lock");
    const missing = [];
    for (const block of lock.split("[[package]]").slice(1)) {
      const name = /^name = "(.+)"$/m.exec(block)?.[1];
      const version = /^version = "(.+)"$/m.exec(block)?.[1];
      if (!/^source = /m.test(block) || !name || !version) continue;
      if (!byRef.has(`pkg:cargo/${name}@${version}`)) missing.push(`${name}@${version}`);
    }
    expect(missing, `not in sbom.cdx.json - ${REGENERATE}`).toEqual([]);
  });

  it("lists every pinned binary, model and wheel at its pinned version", () => {
    const assets = readJson("scripts/release/third-party-assets.json");
    const missing = [];
    for (const asset of assets.components) {
      if (!asset.versionFrom) continue;
      const [file, dotted] = asset.versionFrom.split("#");
      const version = String(
        dotted.split(".").reduce((value, key) => value[key], readJson(`scripts/${file}`))
      );
      if (!byRef.has(`mokun:asset/${asset.name}@${version}`))
        missing.push(`${asset.name}@${version}`);
    }
    for (const [name, pin] of Object.entries(
      readJson("scripts/python-packages-pin.json").packages
    )) {
      if (!byRef.has(`pkg:pypi/${name}@${pin.version}`)) missing.push(`${name}@${pin.version}`);
    }
    for (const [id, source] of Object.entries(readJson("scripts/design-pack-pin.json").sources)) {
      if (!byRef.has(`mokun:design-pack/${id}@${source.revision}`))
        missing.push(`${id}@${source.revision}`);
    }
    expect(missing, `pin moved without the list - ${REGENERATE}`).toEqual([]);
  });

  it("names every shipped component in THIRD_PARTY_NOTICES", () => {
    const missing = shipped
      .filter((component) => !notices.includes(`${component.name} ${component.version} - `))
      .map((component) => `${component.name}@${component.version}`);
    expect(missing, `THIRD_PARTY_NOTICES is stale - ${REGENERATE}`).toEqual([]);
  });
});

describe("licence allowlist", () => {
  const allowed = policy.allowed;

  it("has no shipped component with a licence outside the allowlist unless the owner's list names it", () => {
    const open = shipped
      .map((component) => ({ component, result: evaluateLicense(licenseOf(component), allowed) }))
      .filter(({ result }) => !result.ok)
      .filter(({ component }) => !reviewedRow(policy, component.name, licenseOf(component)))
      .map(
        ({ component, result }) =>
          `${component.name}@${component.version}: ${licenseOf(component) ?? "no licence"} (${result.offending.join(", ")})`
      );
    expect(
      open,
      "new copyleft, custom or unknown licence: add a row to scripts/release/third-party-policy.json for the owner to decide"
    ).toEqual([]);
  });

  it("drops reviewed rows that no longer match a shipped component", () => {
    const stale = policy.reviewed.filter(
      (row) =>
        !shipped.some(
          (component) =>
            licenseOf(component) === row.license &&
            reviewedRow({ reviewed: [row] }, component.name, row.license)
        )
    );
    expect(stale.map((row) => row.name)).toEqual([]);
  });

  it("states what every reviewed licence demands", () => {
    for (const row of policy.reviewed) {
      expect(row.why, row.name).toBeTruthy();
      expect(row.demand, row.name).toBeTruthy();
    }
  });
});

describe("where users read the licence texts", () => {
  const swiftList = (text, name) =>
    [...new RegExp(`${name}\\s*=\\s*\\[([^\\]]*)\\]`).exec(text)[1].matchAll(/"([^"]+)"/g)].map(
      (match) => match[1]
    );
  const textFiles = THIRD_PARTY_FILES.filter((name) => name !== "sbom.cdx.json");

  it("has the Mac viewer read the folder and names bundle-runtime.sh writes", () => {
    const viewer = read("packages/swift-gui/Mokun/Views/Licenses/OpenSourceLicenses.swift");
    const script = read("scripts/bundle-runtime.sh");
    const directory = /stagedDirectory\s*=\s*"([^"]+)"/.exec(viewer)[1];
    const dest = /^DEST="\$ROOT\/packages\/swift-gui\/Mokun\/([^"]+)"/m.exec(script)[1];
    expect(directory).toBe(dest);
    expect(swiftList(viewer, "stagedFiles")).toEqual(textFiles);
    const copied = /^cp (.+) "\$DEST\/"$/m.exec(script)[1];
    for (const name of THIRD_PARTY_FILES) expect(copied).toContain(`"$ROOT/${name}"`);
  });

  it("has the Tauri command read the sidecar bundle folder and names the stager writes", () => {
    const rust = read("apps/tauri-gui/src-tauri/src/open_source_licenses.rs");
    const sidecar = read("apps/tauri-gui/src-tauri/src/sidecar.rs");
    const names = [
      ...(/STAGED_FILES: \[&str; \d+\] = \[([^\]]*)\]/.exec(rust)?.[1] ?? "").matchAll(/"([^"]+)"/g)
    ].map((match) => match[1]);
    expect(names).toEqual(textFiles);
    expect(sidecar).toContain(`resource_dir.join("${SIDECAR_RESOURCE_DIRS.runtime}")`);
    expect(rust).toContain("SidecarPaths::bundle_root_for");
  });

  it("stages the Companion's Mermaid license under the name the iPhone view loads", () => {
    const view = read("packages/ios-gui/MokunCompanion/OpenSourceLicensesView.swift");
    const script = read("scripts/bundle-web-preview-assets.sh");
    const resource = /forResource: "([^"]+)", withExtension: "([^"]+)"/.exec(view);
    expect(script).toContain(`IOS_MERMAID_LICENSE="$IOS_DEST/${resource[1]}.${resource[2]}"`);
  });
});
