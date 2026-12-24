import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { runUserCommand } from "../../platform/run-user-command.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { opClass } from "../../utils/learned-deadline.js";
import { satisfiesSemverRange } from "../../utils/semver-range.js";

export interface ToolchainFinding {
  severity: "error" | "warning";
  rule: "toolchain-version-mismatch" | "toolchain-version-undetermined";
  message: string;
  file: string;
}

/**
 * `floor` files state what the project needs (a mismatch fails the build);
 * `pin` files state what the author develops with (a mismatch only warns).
 */
type RequirementKind = "floor" | "pin";

interface Requirement {
  file: string;
  kind: RequirementKind;
  /** The npm-style range this file demands, or null when it states none we can read. */
  read: (text: string) => string | null;
}

interface Toolchain {
  name: string;
  /** Tried in order; the first that prints a version wins. */
  probes: ReadonlyArray<{ command: string; args: readonly string[] }>;
  /** Names this toolchain carries inside `.tool-versions`. */
  toolVersionsNames: readonly string[];
  requirements: readonly Requirement[];
}

const firstLine = (text: string): string =>
  text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line !== "" && !line.startsWith("#")) ?? "";

/** A version file's first line when it names a concrete version (`v20`, `3.11.4`), else null. */
function concreteVersion(raw: string, prefix?: RegExp): string | null {
  const value = (prefix ? raw.replace(prefix, "") : raw).replace(/^v/, "");
  return /^\d+(?:\.(?:\d+|x|\*)){0,2}$/.test(value) ? value : null;
}

const versionFile = (file: string, prefix?: RegExp): Requirement => ({
  file,
  kind: "pin",
  read: (text) => concreteVersion(firstLine(text), prefix)
});

const tomlString =
  (key: string): ((text: string) => string | null) =>
  (text) =>
    new RegExp(`^\\s*${key}\\s*=\\s*["']([^"']+)["']`, "m").exec(text)?.[1] ?? null;

const atLeast =
  (read: (text: string) => string | null): ((text: string) => string | null) =>
  (text) => {
    const version = read(text);
    return version ? `>=${version}` : null;
  };

/** PEP 440 specifier -> npm range; clauses it cannot express (`!=`) are dropped, which only loosens. */
export function pep440ToRange(specifier: string): string | null {
  const clauses: string[] = [];
  for (const raw of specifier.split(",")) {
    const match = /^\s*(~=|==|>=|<=|>|<|!=)\s*(\d+(?:\.\d+)*)(\.\*)?\s*$/.exec(raw);
    if (!match) return null;
    const [, op, version, wildcard] = match;
    if (op === undefined || version === undefined) return null;
    const parts = version.split(".").map(Number);
    const padded = [...parts, 0, 0, 0].slice(0, 3).join(".");
    if (op === "!=") continue;
    if (op === "==") clauses.push(wildcard ? version : `=${padded}`);
    else if (op === ">" || op === "<=") clauses.push(`${op}${padded}`);
    else if (op === "~=") {
      if (parts.length < 2) return null;
      const head = parts.slice(0, -1);
      head[head.length - 1]! += 1;
      clauses.push(`>=${padded}`, `<${[...head, 0, 0, 0].slice(0, 3).join(".")}`);
    } else clauses.push(`${op}${version}`);
  }
  return clauses.join(" ");
}

function packageEnginesNode(text: string): string | null {
  try {
    const engines = (JSON.parse(text) as { engines?: { node?: unknown } }).engines;
    return typeof engines?.node === "string" && engines.node.trim() ? engines.node.trim() : null;
  } catch (error) {
    noteSuppressedError("workspace-toolchain-versions.packageEnginesNode", error, "probe");
    return null;
  }
}

function rustToolchainChannel(text: string): string | null {
  const channel = /^\s*channel\s*=\s*["']([^"']+)["']/m.exec(text)?.[1] ?? firstLine(text);
  return /^\d+\.\d+(?:\.\d+)?$/.test(channel) ? channel : null;
}

const TOOLCHAINS: readonly Toolchain[] = [
  {
    name: "node",
    probes: [{ command: "node", args: ["--version"] }],
    toolVersionsNames: ["nodejs", "node"],
    requirements: [
      { file: "package.json", kind: "floor", read: packageEnginesNode },
      versionFile(".nvmrc"),
      versionFile(".node-version")
    ]
  },
  {
    name: "python",
    probes: [
      { command: "python3", args: ["--version"] },
      { command: "python", args: ["--version"] }
    ],
    toolVersionsNames: ["python"],
    requirements: [
      {
        file: "pyproject.toml",
        kind: "floor",
        read: (text) => {
          const spec = tomlString("requires-python")(text);
          return spec ? pep440ToRange(spec) : null;
        }
      },
      versionFile(".python-version")
    ]
  },
  {
    name: "go",
    probes: [{ command: "go", args: ["version"] }],
    toolVersionsNames: ["golang", "go"],
    requirements: [
      {
        file: "go.mod",
        kind: "floor",
        read: atLeast((text) => /^go\s+(\d+\.\d+(?:\.\d+)?)\s*$/m.exec(text)?.[1] ?? null)
      }
    ]
  },
  {
    name: "rust",
    probes: [{ command: "rustc", args: ["--version"] }],
    toolVersionsNames: ["rust"],
    requirements: [
      { file: "Cargo.toml", kind: "floor", read: atLeast(tomlString("rust-version")) },
      { file: "rust-toolchain.toml", kind: "pin", read: rustToolchainChannel },
      { file: "rust-toolchain", kind: "pin", read: rustToolchainChannel }
    ]
  },
  {
    name: "ruby",
    probes: [{ command: "ruby", args: ["--version"] }],
    toolVersionsNames: ["ruby"],
    requirements: [versionFile(".ruby-version", /^ruby-/)]
  }
];

const TOOL_VERSIONS_FILE = ".tool-versions";

/** The first concrete version `.tool-versions` lists for any of `names`. */
function toolVersionsRequirement(toolchain: Toolchain): Requirement {
  return {
    file: TOOL_VERSIONS_FILE,
    kind: "pin",
    read: (text) => {
      for (const line of text.split(/\r?\n/)) {
        const [name, ...versions] = line.replace(/#.*/, "").trim().split(/\s+/);
        if (!name || !toolchain.toolVersionsNames.includes(name)) continue;
        const concrete = versions.map((v) => concreteVersion(v)).find((v) => v !== null);
        if (concrete) return concrete;
      }
      return null;
    }
  };
}

const PROBE_TIMEOUT_MS = 5_000; // @provenance prior
/**
 * Cap: what a wedged toolchain shim may cost one version probe.
 * @provenance cap
 */
const PROBE_CEILING_MS = 30_000;
const VERSION_RE = /(\d+)\.(\d+)(?:\.(\d+))?/;

/** The version of the toolchain the agent shell resolves, or null when it cannot be run. */
async function shellToolchainVersion(toolchain: string, cwd: string): Promise<string | null> {
  const probes = TOOLCHAINS.find((t) => t.name === toolchain)?.probes ?? [];
  for (const { command, args } of probes) {
    // `toolchain` is a name from the fixed TOOLCHAINS table.
    const result = await runUserCommand(command, [...args], cwd, {
      key: opClass("toolchain-probe", toolchain),
      priorMs: PROBE_TIMEOUT_MS,
      ceilingMs: PROBE_CEILING_MS
    });
    if (!result || result.code !== 0) continue;
    const match = VERSION_RE.exec(result.stdout || result.stderr);
    if (match) return `${match[1]}.${match[2]}.${match[3] ?? "0"}`;
  }
  return null;
}

export type ToolchainProbe = (toolchain: string, workspaceRoot: string) => Promise<string | null>;

interface Demand {
  file: string;
  kind: RequirementKind;
  range: string;
}

function readDemands(workspaceRoot: string, toolchain: Toolchain): Demand[] {
  const out: Demand[] = [];
  for (const requirement of [...toolchain.requirements, toolVersionsRequirement(toolchain)]) {
    const absolute = path.join(workspaceRoot, requirement.file);
    if (!existsSync(absolute)) continue;
    try {
      const range = requirement.read(readFileSync(absolute, "utf8"));
      if (range) out.push({ file: requirement.file, kind: requirement.kind, range });
    } catch (error) {
      noteSuppressedError("workspace-toolchain-versions.readDemands", error, "probe");
    }
  }
  return out;
}

async function checkToolchain(
  workspaceRoot: string,
  toolchain: Toolchain,
  probe: ToolchainProbe
): Promise<ToolchainFinding[]> {
  const demands = readDemands(workspaceRoot, toolchain);
  const first = demands[0];
  if (!first) return [];
  const version = await probe(toolchain.name, workspaceRoot);
  if (!version) {
    return [
      {
        severity: "warning",
        rule: "toolchain-version-undetermined",
        message: `${first.file} requires ${toolchain.name} ${first.range}, but ${toolchain.name} could not be run on the shell PATH — check that it is installed.`,
        file: first.file
      }
    ];
  }
  return demands
    .filter((demand) => satisfiesSemverRange(version, demand.range) === false)
    .map((demand) => ({
      severity: demand.kind === "floor" ? ("error" as const) : ("warning" as const),
      rule: "toolchain-version-mismatch" as const,
      message: `${demand.file} requires ${toolchain.name} ${demand.range}, but the shell's ${toolchain.name} is ${version}.`,
      file: demand.file
    }));
}

/** One table, one probe path: every ecosystem's version demand against the shell's own toolchain. */
export async function checkToolchainVersions(
  workspaceRoot: string,
  probe: ToolchainProbe = shellToolchainVersion
): Promise<ToolchainFinding[]> {
  const perToolchain = await Promise.all(
    TOOLCHAINS.map((toolchain) => checkToolchain(workspaceRoot, toolchain, probe))
  );
  return perToolchain.flat();
}
