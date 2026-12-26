import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";

import { EvidenceLedger } from "../../evidence/evidence-ledger.js";
import { judgeUnrunTests, testDefinitionPending } from "../../../tools/project-test-definition.js";
import { noteChangedTestDefinition } from "./tool-call-post-effects-test-definition.js";
import type { PostEffectContext } from "./tool-call-post-effects-context.js";

const manifest = (test: string, extra: object = {}) =>
  JSON.stringify({ name: "rechner", scripts: { test }, ...extra });

/** A run that wrote `package.json`; `earlier` is its checkpoint pre-image, if one was kept. */
async function write(now: string, earlier: string | null) {
  const root = await makeTempDir("mokun-test-definition-");
  await mkdir(path.join(root, ".mokun"), { recursive: true });
  await writeFile(path.join(root, "package.json"), now, "utf8");
  const ledger = new EvidenceLedger();
  await noteChangedTestDefinition({
    workspaceRoot: root,
    loopCtx: {
      files: {
        filesModifiedThisSession: new Map([["package.json", "workspace_replace"]]),
        sessionCreatedPaths: new Set()
      },
      evidenceLedger: ledger
    },
    preRunTree: { currentRunPreImageText: () => earlier }
  } as unknown as PostEffectContext);
  return { root, ledger };
}

describe("the note of a changed test definition", () => {
  it("is taken at write time and holds in a later run that wrote nothing", async () => {
    const { root, ledger } = await write(manifest("nod --test"), manifest("node --test"));
    expect(testDefinitionPending(ledger.all(), root)).toBe(true);
    const later = await judgeUnrunTests({ workspaceRoot: root, tests: "unrun", writtenFiles: [] });
    expect(later).toEqual({ definitionPending: true, machines: false });
  });

  it("is not taken for a new dependency when the earlier text is known", async () => {
    const script = "docker compose run tests";
    const { root, ledger } = await write(
      manifest(script, { dependencies: { dayjs: "1.11.23" } }),
      manifest(script)
    );
    expect(testDefinitionPending(ledger.all(), root)).toBe(false);
  });

  it("is taken when no earlier text of a defining file exists", async () => {
    const { root, ledger } = await write(manifest("docker compose run tests"), null);
    expect(testDefinitionPending(ledger.all(), root)).toBe(true);
  });

  it("is not taken for a definition a test run already executed", async () => {
    const root = await makeTempDir("mokun-test-definition-ran-");
    await writeFile(path.join(root, "package.json"), manifest("node --test"), "utf8");
    await judgeUnrunTests({ workspaceRoot: root, tests: "ran", writtenFiles: [] });
    const ledger = new EvidenceLedger();
    await noteChangedTestDefinition({
      workspaceRoot: root,
      loopCtx: {
        files: {
          filesModifiedThisSession: new Map([["package.json", "workspace_replace"]]),
          sessionCreatedPaths: new Set()
        },
        evidenceLedger: ledger
      }
    } as unknown as PostEffectContext);
    expect(ledger.all()).toEqual([]);
  });
});
