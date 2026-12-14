#!/usr/bin/env node
/**
 * Writes THIRD_PARTY_NOTICES (list + licence texts) and sbom.cdx.json
 * (CycloneDX 1.5) at the repo root from the lockfiles, `cargo metadata`, the
 * pins and `third-party-assets.json`. Run after a dependency or pin change:
 *
 *   node scripts/release/third-party-notices.mjs
 *
 * Needs `cargo` with the crates in its offline cache (a Tauri build host) and,
 * for the Homebrew-built Mac tools, `brew`'s Cellar. The ratchet
 * (`third-party-notices.inventory.test.mjs`) reads only the committed output.
 */
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ROOT, collectAll } from "./third-party-collect.mjs";
import { evaluateLicense, licenseFamily, loadPolicy, reviewedRow } from "./third-party-policy.mjs";

const byName = (a, b) =>
  a.ecosystem.localeCompare(b.ecosystem) ||
  a.name.localeCompare(b.name) ||
  a.version.localeCompare(b.version);

/** Text status as the SBOM records it. */
export function textStatus(component) {
  if (component.texts.length > 0) return "included";
  return component.textShips ? "ships-with-artifact" : "missing";
}

export function flag(component, policy) {
  const result = evaluateLicense(component.license, policy.allowed);
  if (result.ok) return undefined;
  return {
    offending: result.offending,
    row: reviewedRow(policy, component.name, component.license)
  };
}

function cdxLicenses(license) {
  if (!license) return [];
  if (/^LicenseRef-/.test(license)) return [{ license: { name: license } }];
  return /[\s()]/.test(license) ? [{ expression: license }] : [{ license: { id: license } }];
}

export function buildSbom(components, policy) {
  const properties = (component) =>
    [
      ["mokun:ecosystem", component.ecosystem],
      ["mokun:ships", component.ships.join(",")],
      ["mokun:license-text", textStatus(component)],
      ["mokun:pin", component.pin],
      ["mokun:note", component.note]
    ]
      .filter(([, value]) => value)
      .map(([name, value]) => ({ name, value }));
  return {
    bomFormat: "CycloneDX",
    specVersion: "1.5",
    version: 1,
    metadata: {
      component: {
        type: "application",
        name: "Mokun",
        "bom-ref": "mokun",
        licenses: [{ license: { id: "Apache-2.0" } }]
      },
      properties: [{ name: "mokun:policy-allowed", value: policy.allowed.join(",") }]
    },
    components: [...components].sort(byName).map((component) => ({
      type: component.type,
      "bom-ref": component.id,
      name: component.name,
      version: component.version,
      scope:
        component.scope === "optional"
          ? "optional"
          : component.scope === "excluded"
            ? "excluded"
            : "required",
      ...(component.id.startsWith("pkg:") ? { purl: component.id } : {}),
      licenses: cdxLicenses(component.license),
      ...(component.source
        ? { externalReferences: [{ type: "website", url: component.source }] }
        : {}),
      properties: properties(component)
    }))
  };
}

const RULE = "=".repeat(78);

function flaggedSection(components, policy) {
  const lines = [
    "LICENCES THAT NEED THE OWNER'S DECISION",
    "Components whose licence is not on the allowlist (copyleft, custom or unknown). Listed, not judged.",
    ""
  ];
  const rows = components
    .map((component) => ({ component, flagged: flag(component, policy) }))
    .filter((row) => row.flagged);
  for (const { component, flagged } of rows) {
    const family = [...new Set(flagged.offending.map(licenseFamily))].join("/");
    lines.push(
      `* ${component.name} ${component.version}: ${component.license}  [${family}; ships: ${component.ships.join(", ")}]`
    );
    lines.push(
      `    ${flagged.row ? `${flagged.row.why} Demands: ${flagged.row.demand}` : "NOT REVIEWED - add a row to scripts/release/third-party-policy.json"}`
    );
  }
  return rows.length > 0 ? [...lines, ""] : [];
}

function lgplSection() {
  return [
    "SOURCE OF THE LGPL COMPONENTS",
    "Every release attaches third-party-sources-<version>.tar.gz to its GitHub release (",
    "https://github.com/mokun-app/mokun/releases ): the exact upstream source of the libvips,",
    "FFmpeg, Playwright ffmpeg and Python (enum-tools) versions that ship, with SOURCES.json",
    "(origin and sha256 of each file) and a README on replacing a library with your own build.",
    "The LGPL parts are separate libraries or programs Mokun loads or starts, never modified:",
    "libvips as a shared library, ffmpeg as its own executable, enum-tools as plain Python files.",
    ""
  ];
}

function textBlocks(components) {
  const groups = new Map();
  for (const component of components) {
    for (const { file, text } of component.texts) {
      const key = createHash("sha256").update(text.trim()).digest("hex");
      const group = groups.get(key) ?? { text: text.trim(), users: [] };
      group.users.push(`${component.name} ${component.version} (${file})`);
      groups.set(key, group);
    }
  }
  return [...groups.values()].sort((a, b) => a.users[0].localeCompare(b.users[0]));
}

export function renderNotices(components, policy) {
  const shipped = components.filter((component) => component.scope !== "excluded").sort(byName);
  const lines = [
    "THIRD-PARTY NOTICES",
    "",
    "Mokun is licensed under the Apache License 2.0 (see LICENSE). It includes the",
    "third-party components listed below, each under its own licence.",
    "Generated by scripts/release/third-party-notices.mjs - do not edit by hand.",
    "",
    ...lgplSection(),
    ...flaggedSection(shipped, policy),
    RULE,
    "COMPONENTS",
    RULE,
    ""
  ];
  let ecosystem = "";
  for (const component of shipped) {
    if (component.ecosystem !== ecosystem) {
      ecosystem = component.ecosystem;
      lines.push(`[${ecosystem}]`);
    }
    const textNote =
      textStatus(component) === "included" ? "" : `  (text: ${textStatus(component)})`;
    lines.push(
      `${component.name} ${component.version} - ${component.license ?? "UNKNOWN"}${textNote}`
    );
  }
  lines.push("", RULE, "LICENCE TEXTS", RULE, "");
  for (const { text, users } of textBlocks(shipped)) {
    lines.push(
      users.map((user) => `Applies to: ${user}`).join("\n"),
      "",
      text,
      "",
      "-".repeat(78),
      ""
    );
  }
  return `${lines.join("\n")}\n`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const policy = loadPolicy();
  const components = collectAll();
  writeFileSync(path.join(ROOT, "THIRD_PARTY_NOTICES"), renderNotices(components, policy));
  writeFileSync(
    path.join(ROOT, "sbom.cdx.json"),
    `${JSON.stringify(buildSbom(components, policy), null, 2)}\n`
  );
  const shipped = components.filter((component) => component.scope !== "excluded");
  const open = shipped.filter(
    (component) => flag(component, policy) && !flag(component, policy).row
  );
  const noText = shipped.filter((component) => textStatus(component) === "missing");
  console.log(
    `[third-party] ${shipped.length} shipped components (${components.length - shipped.length} lockfile-only excluded)`
  );
  console.log(
    `[third-party] ${open.length} flagged without a reviewed row; ${noText.length} without licence text`
  );
  for (const component of open)
    console.log(`  FLAG ${component.name}@${component.version}: ${component.license}`);
  for (const component of noText)
    console.log(`  TEXT ${component.ecosystem}:${component.name}@${component.version}`);
}
