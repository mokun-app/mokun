/**
 * A spawn plan can be a passthrough (no usable OS sandbox). Every function that
 * receives one, from `resolveShellSpawnPlan`, a function returning its plan or a
 * plan-typed parameter, reads `sandboxed` / `containment` on that plan, hands the
 * whole plan to a function that does, returns it to its own caller, or is a
 * reviewed consumer.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { findWorkspaceFiles } from "./workspace/workspace-scan-utils.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

/** Reviewed consumers that do not branch on the verdict, `file#function` -> why. */
const UNCHECKED_PLAN_ALLOW: Record<string, string> = {
  "packages/runtime/src/hooks/hook-command.ts#spawnHookChild":
    "skill hooks: the approval card states the containment (resolveSkillHookContainment) before the first run",
  "packages/runtime/src/agent/agent-runs/script-run.ts#runAgentScript":
    "script agent: the command is the user's own agent definition, not model text; in prefer mode a missing OS sandbox is the defined passthrough, as for the shell tool",
  "packages/runtime/src/sandbox/run-user-command.ts#runContainedExecFile":
    "git reads of the git tool only (tools/git/git-read.ts): fixed program and subcommands, no network; without an OS sandbox they run on the host, hardened so the repository cannot run a program through them"
};

/** The plan owner and its wrapper `resolveShellPlan`, whose result carries `containment` instead of `sandboxed`. */
const PLAN_RESOLVERS = ["resolveShellSpawnPlan", "resolveShellPlan"];
const PLAN_VERDICTS = new Set(["sandboxed", "containment"]);
const PLAN_TYPE = /\bShellSpawnPlan\b|\bresolveShellSpawnPlan\b/;

/** One plan a named function receives, and what it does with it. */
interface Receipt {
  key: string;
  name: string;
  fromParameter: boolean;
  reads: boolean;
  returns: boolean;
  passedTo: string[];
}

function functionName(node: ts.Node): string | undefined {
  if (ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node)) return node.name?.getText();
  if (
    (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) &&
    ts.isVariableDeclaration(node.parent)
  ) {
    return node.parent.name.getText();
  }
  return undefined;
}

/** The nearest named function around `node`: callbacks belong to it. */
function ownerOf(node: ts.Node): { name: string; body: ts.Node } {
  for (let at: ts.Node = node; !ts.isSourceFile(at); at = at.parent) {
    const name = functionName(at);
    if (name) return { name, body: at };
  }
  return { name: "<module>", body: node.getSourceFile() };
}

function calleeName(node: ts.CallExpression): string {
  if (ts.isIdentifier(node.expression)) return node.expression.text;
  return ts.isPropertyAccessExpression(node.expression) ? node.expression.name.text : "";
}

/** Record one use of the plan expression `use` (the plan itself, not one of its fields). */
function classifyUse(use: ts.Node, receipt: Receipt): void {
  const parent = use.parent;
  if (ts.isPropertyAccessExpression(parent) && parent.expression === use) {
    if (PLAN_VERDICTS.has(parent.name.text)) receipt.reads = true;
  } else if (ts.isCallExpression(parent) && parent.arguments.includes(use as ts.Expression)) {
    receipt.passedTo.push(calleeName(parent));
  } else if (ts.isReturnStatement(parent) || (ts.isArrowFunction(parent) && parent.body === use)) {
    receipt.returns = true;
  } else if (ts.isVariableDeclaration(parent) && parent.initializer === use) {
    if (ts.isObjectBindingPattern(parent.name)) {
      receipt.reads ||= parent.name.elements.some((element) =>
        PLAN_VERDICTS.has((element.propertyName ?? element.name).getText())
      );
    }
  }
}

function followVariable(body: ts.Node, declared: ts.Node, receipt: Receipt): void {
  const name = declared.getText();
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && node !== declared && node.text === name)
      classifyUse(node, receipt);
    ts.forEachChild(node, visit);
  };
  visit(body);
}

function receiptAt(file: string, node: ts.Node, fromParameter: boolean): Receipt {
  const { name } = ownerOf(node);
  return {
    key: `${file}#${name}`,
    name,
    fromParameter,
    reads: false,
    returns: false,
    passedTo: []
  };
}

function receiptsIn(file: string, tree: ts.SourceFile, resolvers: ReadonlySet<string>): Receipt[] {
  const receipts: Receipt[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && resolvers.has(calleeName(node))) {
      const receipt = receiptAt(file, node, false);
      const parent = node.parent;
      if (ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name)) {
        followVariable(ownerOf(node).body, parent.name, receipt);
      } else classifyUse(node, receipt);
      receipts.push(receipt);
    }
    if (ts.isParameter(node) && node.type && PLAN_TYPE.test(node.type.getText())) {
      const receipt = receiptAt(file, node, true);
      followVariable(ownerOf(node).body, node.name, receipt);
      receipts.push(receipt);
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return receipts;
}

/** Every receipt in `sources`, following functions that return a plan until no new one appears. */
function planReceipts(sources: ReadonlyMap<string, string>): Receipt[] {
  const trees = [...sources].map(
    ([file, text]) => [file, ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)] as const
  );
  const resolvers = new Set(PLAN_RESOLVERS);
  for (;;) {
    const receipts = trees.flatMap(([file, tree]) => receiptsIn(file, tree, resolvers));
    const found = receipts.filter((r) => r.returns && !resolvers.has(r.name));
    if (found.length === 0) return receipts;
    for (const receipt of found) resolvers.add(receipt.name);
  }
}

export function uncheckedPlanConsumers(sources: ReadonlyMap<string, string>): string[] {
  const receipts = planReceipts(sources);
  const checked = new Set<Receipt>(receipts.filter((r) => r.reads || r.returns));
  const takes = (name: string) => receipts.filter((r) => r.fromParameter && r.name === name);
  for (let grew = true; grew;) {
    grew = false;
    for (const receipt of receipts) {
      if (checked.has(receipt)) continue;
      const handedOn = receipt.passedTo.some((name) => {
        const targets = takes(name);
        return targets.length > 0 && targets.every((target) => checked.has(target));
      });
      if (!handedOn) continue;
      checked.add(receipt);
      grew = true;
    }
  }
  return [...new Set(receipts.filter((r) => !checked.has(r)).map((r) => r.key))].sort();
}

async function runtimeSources(): Promise<Map<string, string>> {
  const files = await findWorkspaceFiles({
    workspaceRoot: path.join(ROOT, "packages/runtime/src"),
    limit: Number.MAX_SAFE_INTEGER,
    filePattern: /\.ts$/
  });
  const sources = new Map<string, string>();
  for (const relative of files) {
    if (/\.test\.ts$|\.d\.ts$/.test(relative)) continue;
    const file = path.posix.join("packages/runtime/src", relative);
    sources.set(file, readFileSync(path.join(ROOT, file), "utf8"));
  }
  return sources;
}

const hits = (source: string) => uncheckedPlanConsumers(new Map([["f.ts", source]]));

describe("spawn plan consumers", () => {
  it("every function receiving a plan checks it or is on the reviewed list", async () => {
    // Equality, so an entry whose function now checks its plan has to go.
    expect(uncheckedPlanConsumers(await runtimeSources())).toEqual(
      Object.keys(UNCHECKED_PLAN_ALLOW).sort()
    );
  });

  it("judges each function on its own, whatever its neighbors read", () => {
    expect(
      hits(`
        function a() { const plan = resolveShellSpawnPlan(x); if (!plan.sandboxed) return; }
        function b() { return new Promise(() => { const plan = resolveShellSpawnPlan(x); spawn(plan.argv[0]); }); }
      `)
    ).toEqual(["f.ts#b"]);
    expect(hits(`function a() { const { sandboxed } = resolveShellSpawnPlan(x); }`)).toEqual([]);
    expect(hits(`function a() { const p = resolveShellPlan(x); use(p.containment); }`)).toEqual([]);
  });

  it("follows a plan handed to another function", () => {
    const caller = `function run() { const plan = resolveShellSpawnPlan(x); start(plan); }`;
    expect(hits(`${caller} function start(p: ShellSpawnPlan) { return p.sandboxed; }`)).toEqual([]);
    expect(hits(`${caller} function start(p: ShellSpawnPlan) { spawn(p.argv[0]); }`)).toEqual([
      "f.ts#run",
      "f.ts#start"
    ]);
    expect(hits(caller)).toEqual(["f.ts#run"]);
  });

  it("follows a function that returns the plan to its callers", () => {
    expect(
      hits(`
        function planFor() { return resolveShellSpawnPlan(x); }
        function spawnIt() { const plan = planFor(); spawn(plan.argv[0]); }
      `)
    ).toEqual(["f.ts#spawnIt"]);
  });
});
