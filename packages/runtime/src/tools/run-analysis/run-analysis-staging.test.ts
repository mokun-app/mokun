import { existsSync, mkdirSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import { finalizeStaged } from "./run-analysis-staging.js";

function stagedWorkspace() {
  const workspace = makeTempDirSync("mokun-staging-ws-");
  const outside = makeTempDirSync("mokun-staging-outside-");
  const stage = makeTempDirSync("mokun-staging-stage-");
  writeFileSync(path.join(stage, "chart.png"), "png-bytes");
  writeFileSync(path.join(stage, "rows.json"), "[]");
  mkdirSync(path.join(workspace, "artifacts"), { recursive: true });
  return { workspace, outside, stage };
}

it("refuses to stage plots and data through a linked artifacts folder", async () => {
  const { workspace, outside, stage } = stagedWorkspace();
  symlinkSync(outside, path.join(workspace, "artifacts", "charts"));
  symlinkSync(outside, path.join(workspace, "artifacts", "data"));
  const written: string[] = [];

  const staged = await finalizeStaged(stage, null, {
    workspace,
    plotsDirAbs: path.join(workspace, "artifacts", "charts"),
    dataDirAbs: path.join(workspace, "artifacts", "data"),
    beforePlotWrite: (name) => written.push(name),
    beforeDataWrite: (name) => written.push(name)
  });

  expect(readdirSync(outside)).toEqual([]);
  expect(written).toEqual([]);
  expect(staged.finalizedPlots).toEqual([]);
  expect(staged.finalizedData).toEqual([]);
  expect(staged.plotDropped.length).toBeGreaterThan(0);
});

it("still stages into real artifacts folders inside the workspace", async () => {
  const { workspace, stage } = stagedWorkspace();
  const staged = await finalizeStaged(stage, null, {
    workspace,
    plotsDirAbs: path.join(workspace, "artifacts", "charts"),
    dataDirAbs: path.join(workspace, "artifacts", "data")
  });
  expect(staged.finalizedPlots).toHaveLength(1);
  expect(staged.finalizedData).toHaveLength(1);
  expect(existsSync(path.join(workspace, "artifacts", "charts", "chart.png"))).toBe(true);
});
