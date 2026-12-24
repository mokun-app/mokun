import { readFile, stat } from "node:fs/promises";
import path from "node:path";

import {
  DEFAULT_SCAN_IGNORED_DIRS,
  findWorkspaceFiles,
  isTestFilePath
} from "../../tools/workspace/workspace-scan-utils.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { walk, type Arg, type Expr } from "./swift-expr.js";
import { readSwiftModule } from "./swift-read.js";
import type { SourceMember } from "./tokens.js";
import type { ViewDecl } from "./swift-read.js";

/**
 * The Swift side of a codebase as plain data: every source module read once —
 * its static members, views and `#Preview` bodies — with the file each came
 * from, and the sample arguments a `#Preview` gives each view.
 */

/**
 * Swift files listed in a codebase.
 * @provenance cap
 */
const MAX_SWIFT_FILES = 4_000;
/**
 * A Swift file larger than this is generated code, not a view or a theme.
 * @provenance cap
 */
const MAX_SWIFT_BYTES = 256 * 1024;

/** Dependency and build folders of Swift tooling, besides the scan's own. */
const SWIFT_IGNORED = new Set([
  ...DEFAULT_SCAN_IGNORED_DIRS,
  "Pods",
  "Carthage",
  "DerivedData",
  "SourcePackages",
  "checkouts"
]);

/** `FooTests/…` and `Tests/…`: test targets by the folder convention of Swift packages and Xcode. */
const TEST_TARGET = /(?:^|\/)[A-Za-z0-9_]*Tests\//;

export interface View extends ViewDecl {
  file: string;
}

export interface SwiftCodebase {
  members: SourceMember[];
  views: View[];
  /** Cases of each enum, by dotted owner path. */
  enums: Map<string, string[]>;
  /** Per view name, the arguments its first `#Preview` gives it. */
  samples: Map<string, Arg[]>;
  /** Swift files that were read, relative to the root. */
  files: string[];
}

async function readText(root: string, file: string): Promise<string | null> {
  try {
    const abs = path.join(root, file);
    return (await stat(abs)).size <= MAX_SWIFT_BYTES ? await readFile(abs, "utf8") : null;
  } catch (error) {
    noteSuppressedError("design-native-components.read", error, "probe");
    return null;
  }
}

/** The arguments the first `#Preview` gives each view: the calls in preview bodies named after a view. */
function previewSamples(
  previews: readonly Expr[][],
  names: ReadonlySet<string>
): Map<string, Arg[]> {
  const samples = new Map<string, Arg[]>();
  for (const body of previews) {
    for (const statement of body) {
      walk(statement, (expr) => {
        if (expr.k !== "call" || expr.fn.k !== "path" || expr.fn.parts.length !== 1) return;
        const name = expr.fn.parts[0]!;
        if (names.has(name) && !samples.has(name)) samples.set(name, expr.args);
      });
    }
  }
  return samples;
}

/** The Swift modules of the codebase under `root`; null when it has none. */
export async function readSwiftCodebase(root: string): Promise<SwiftCodebase | null> {
  const listed = await findWorkspaceFiles({
    workspaceRoot: root,
    limit: MAX_SWIFT_FILES,
    filePattern: /\.swift$/i,
    ignoredDirs: SWIFT_IGNORED
  });
  const files = listed.filter((file) => !isTestFilePath(file) && !TEST_TARGET.test(file));
  const out: SwiftCodebase = {
    members: [],
    views: [],
    enums: new Map(),
    samples: new Map(),
    files: []
  };
  const previews: Expr[][] = [];
  for (const file of files) {
    const source = await readText(root, file);
    const module = source === null ? null : await readSwiftModule(file, source);
    if (!module) continue;
    out.files.push(file);
    out.members.push(...module.statics.map((member) => ({ ...member, file })));
    out.views.push(...module.views.map((view) => ({ ...view, file })));
    for (const [owner, cases] of module.enums) out.enums.set(owner, cases);
    previews.push(...module.previews);
  }
  if (out.members.length === 0 && out.views.length === 0) return null;
  out.samples = previewSamples(previews, new Set(out.views.map((view) => view.name)));
  return out;
}
