import path from "node:path";
import { writeFileAtomicAsync } from "../../utils/atomic-write.js";
import { openHarnessOwnedDir, readHarnessOwnedText } from "../../utils/harness-fs.js";
import type { WorkspaceOccupancy } from "../../contracts/task-shape.js";
import {
  CONTRACT_MAP_JSON_REL,
  CONTRACT_MAP_MD_REL,
  type ContractMapUpdateResult,
  type ProjectContracts
} from "./types.js";
import { detectContractDrift } from "./contract-drift.js";
import { scanProjectContracts } from "./scanner.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

function relPath(root: string, rel: string): string {
  return path.join(root, rel);
}

export function contractMapExists(workspaceRoot: string): boolean {
  return readHarnessOwnedText(workspaceRoot, CONTRACT_MAP_JSON_REL) !== null;
}

export function loadContractMap(workspaceRoot: string): ProjectContracts | null {
  try {
    const raw = readHarnessOwnedText(workspaceRoot, CONTRACT_MAP_JSON_REL);
    if (raw === null) return null;
    const parsed = JSON.parse(raw) as ProjectContracts;
    if (parsed.version === 1 && Array.isArray(parsed.symbols) && Array.isArray(parsed.bindings)) {
      return {
        ...parsed,
        shapes: Array.isArray(parsed.shapes) ? parsed.shapes : [],
        signatures: Array.isArray(parsed.signatures) ? parsed.signatures : []
      };
    }
  } catch (error) {
    // no map yet
    noteSuppressedError("store.loadContractMap", error, "probe");
  }
  return null;
}

export async function saveContractMap(workspaceRoot: string, map: ProjectContracts): Promise<void> {
  await openHarnessOwnedDir(workspaceRoot, ".mokun");
  await writeFileAtomicAsync(
    relPath(workspaceRoot, CONTRACT_MAP_JSON_REL),
    JSON.stringify(map, null, 2)
  );
  await writeFileAtomicAsync(
    relPath(workspaceRoot, CONTRACT_MAP_MD_REL),
    renderContractMapMarkdown(map)
  );
}

export function shouldEnableContractMap(input: {
  mapAlreadyExists?: boolean;
  occupancy?: WorkspaceOccupancy;
}): boolean {
  // An existing tree has its own names; the on-demand contract check scans
  // them, so nothing is listed in (or scanned for) the prompt.
  if (input.occupancy === "existing") return false;
  if (input.mapAlreadyExists) return true;
  return input.occupancy === "sparse";
}

export async function ensureContractMap(
  workspaceRoot: string,
  options: { changedPaths?: string[] } = {}
): Promise<ContractMapUpdateResult> {
  const previous = loadContractMap(workspaceRoot);
  const map = await scanProjectContracts(workspaceRoot);
  const findings = detectContractDrift(map, previous, options.changedPaths ?? []);
  await saveContractMap(workspaceRoot, map);
  return { map, findings };
}

export async function workspaceContractCheck(
  workspaceRoot: string,
  args: Record<string, unknown> = {}
): Promise<string> {
  const changedPaths = Array.isArray(args.paths)
    ? args.paths.filter(
        (item): item is string => typeof item === "string" && item.trim().length > 0
      )
    : [];
  const { map, findings } = await ensureContractMap(workspaceRoot, { changedPaths });
  const errors = findings.filter((f) => f.severity === "error");
  // Only real errors fail the check — a warning-band similarity is advisory
  // naming feedback, not a blocker (`options` vs
  // `do_OPTIONS` must not rank as "Primary failure" and cost rename rounds).
  const success = errors.length === 0;
  return JSON.stringify(
    {
      success,
      summary:
        findings.length === 0
          ? `Contract check passed (${map.symbols.length} symbols, ${map.bindings.length} bindings, ${map.shapes.length} shapes, ${map.signatures.length} signatures).`
          : success
            ? `Contract check passed with ${findings.length} naming-drift warning(s) — advisory, review or rename if intentional.`
            : `${errors.length} error(s), ${findings.length - errors.length} warning(s) in shared naming contracts.`,
      symbols: map.symbols.length,
      bindings: map.bindings.length,
      shapes: map.shapes.length,
      signatures: map.signatures.length,
      findings
    },
    null,
    2
  );
}

export function formatContractMapPrompt(map: ProjectContracts): string {
  const exported = map.symbols
    .filter((s) => s.exported || s.kind === "component" || /^[A-Z]/.test(s.name))
    .slice(0, 24);
  const bindings = map.bindings.slice(0, 16);
  const shapes = map.shapes.slice(0, 12);
  const signatures = map.signatures.slice(0, 12);
  if (
    exported.length === 0 &&
    bindings.length === 0 &&
    shapes.length === 0 &&
    signatures.length === 0
  ) {
    return [
      "## PROJECT CONTRACTS (harness)",
      "No shared names have been established yet. As you create files, keep exported symbols, props, storage keys, routes, and event names consistent."
    ].join("\n");
  }
  const lines = [
    "## PROJECT CONTRACTS",
    `Shared names are recorded in \`${CONTRACT_MAP_MD_REL}\`: reuse them across files, and rename a shared concept everywhere in the same slice.`,
    ""
  ];
  if (exported.length > 0) {
    lines.push("**Canonical symbols:**");
    for (const symbol of exported) {
      lines.push(`- \`${symbol.name}\` (${symbol.kind}) → \`${symbol.path}:${symbol.line}\``);
    }
    lines.push("");
  }
  if (bindings.length > 0) {
    lines.push("**Canonical bindings:**");
    for (const binding of bindings) {
      lines.push(`- ${binding.kind} \`${binding.key}\` → \`${binding.path}:${binding.line}\``);
    }
  }
  if (shapes.length > 0) {
    lines.push("", "**Canonical shapes:**");
    for (const shape of shapes) {
      lines.push(
        `- \`${shape.name}\` props: ${shape.properties
          .slice(0, 8)
          .map((p) => `\`${p}\``)
          .join(", ")} → \`${shape.path}:${shape.line}\``
      );
    }
  }
  if (signatures.length > 0) {
    lines.push("", "**Canonical API signatures:**");
    for (const signature of signatures) {
      lines.push(
        `- \`${signature.name}(${signature.parameters.slice(0, 8).join(", ")})\` → \`${signature.path}:${signature.line}\``
      );
    }
  }
  return lines.join("\n");
}

export function renderContractMapMarkdown(map: ProjectContracts): string {
  const lines = [
    "# Project Contracts",
    "",
    "Machine source of truth: `.mokun/project-contracts.json`.",
    "Mokun uses this to keep shared names stable across Greenfield work.",
    "",
    "## Symbols"
  ];
  for (const symbol of map.symbols.slice(0, 200)) {
    lines.push(
      `- \`${symbol.name}\` (${symbol.kind}${symbol.exported ? ", exported" : ""}) — \`${symbol.path}:${symbol.line}\``
    );
  }
  if (map.symbols.length === 0) lines.push("- None yet.");
  lines.push("", "## Bindings");
  for (const binding of map.bindings.slice(0, 200)) {
    lines.push(`- ${binding.kind} \`${binding.key}\` — \`${binding.path}:${binding.line}\``);
  }
  if (map.bindings.length === 0) lines.push("- None yet.");
  lines.push("", "## Shapes");
  for (const shape of map.shapes.slice(0, 200)) {
    lines.push(
      `- \`${shape.name}\` — ${shape.properties.map((p) => `\`${p}\``).join(", ")} — \`${shape.path}:${shape.line}\``
    );
  }
  if (map.shapes.length === 0) lines.push("- None yet.");
  lines.push("", "## API Signatures");
  for (const signature of map.signatures.slice(0, 200)) {
    lines.push(
      `- \`${signature.name}(${signature.parameters.join(", ")})\` — \`${signature.path}:${signature.line}\``
    );
  }
  if (map.signatures.length === 0) lines.push("- None yet.");
  return `${lines.join("\n")}\n`;
}
