import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync
} from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

import { bundleBackendJs, findWorkerEntries } from "./bundle-backend-js.mjs";
import { makeTempDirSync } from "@mokun/core/test-support";

function write(file, text) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

/** A staged runtime in miniature: host-dist + node_modules/@mokun/runtime with a worker and an asset. */
function stagedRuntime() {
  const root = makeTempDirSync("mokun-bundle-js-");
  const dist = path.join(root, "node_modules", "@mokun", "runtime", "dist");
  write(
    path.join(dist, "..", "package.json"),
    JSON.stringify({
      name: "@mokun/runtime",
      type: "module",
      exports: { ".": { default: "./dist/index.js" } }
    })
  );
  write(path.join(dist, "deep", "greeting.txt"), "hello from the asset");
  write(
    path.join(dist, "deep", "asset.js"),
    [
      'import { readFileSync } from "node:fs";',
      'export const asset = readFileSync(new URL("./greeting.txt", import.meta.url), "utf8");',
      'export const literal = "keep import.meta.url in this string";',
      "// Kommentar mit Umlauten äöü — und Pfeil →",
      'export const umlaut = "Grüße — ok";'
    ].join("\n")
  );
  write(path.join(dist, "lazy", "cold.js"), 'export const cold = "cold feature";\n');
  write(
    path.join(dist, "work", "job-worker.js"),
    [
      'import { parentPort } from "node:worker_threads";',
      'import { asset } from "../deep/asset.js";',
      'parentPort.postMessage("worker saw: " + asset);'
    ].join("\n")
  );
  write(
    path.join(dist, "work", "host.js"),
    [
      'import { Worker } from "node:worker_threads";',
      "export function runJob() {",
      '  const worker = new Worker(new URL("./job-worker.js", import.meta.url));',
      '  return new Promise((resolve) => worker.once("message", (m) => { worker.terminate(); resolve(m); }));',
      "}"
    ].join("\n")
  );
  write(
    path.join(dist, "index.js"),
    [
      'export { asset, literal, umlaut } from "./deep/asset.js";',
      'export { runJob } from "./work/host.js";',
      'export async function loadCold() { return (await import("./lazy/cold.js")).cold; }'
    ].join("\n")
  );
  write(
    path.join(root, "host-dist", "bin.js"),
    [
      'import { asset, literal, umlaut, runJob, loadCold } from "@mokun/runtime";',
      'import { helper } from "./parts/helper.js";',
      "const out = { asset, literal, umlaut, helper, worker: await runJob(), cold: await loadCold() };",
      "console.log(JSON.stringify(out));"
    ].join("\n")
  );
  write(
    path.join(root, "host-dist", "parts", "helper.js"),
    'export const helper = "cli helper";\n'
  );
  return { root, dist };
}

function runCli(root) {
  return JSON.parse(
    execFileSync(process.execPath, [path.join(root, "host-dist", "bin.js")], {
      cwd: root,
      encoding: "utf8"
    })
  );
}

describe("bundleBackendJs", () => {
  it("finds worker entries named by new URL(..., import.meta.url)", () => {
    const { dist } = stagedRuntime();
    expect(findWorkerEntries(dist)).toEqual([path.join(dist, "work", "job-worker.js")]);
  });

  it("bundles in place and behaves exactly like the unbundled tree", async () => {
    const { root, dist } = stagedRuntime();
    const before = runCli(root);

    const summary = await bundleBackendJs(root, () => {});

    expect(summary.map((s) => [s.label, s.entries])).toEqual([
      ["runtime", 2],
      ["host", 1]
    ]);
    expect(runCli(root)).toEqual(before);
    expect(before).toEqual({
      asset: "hello from the asset",
      literal: "keep import.meta.url in this string",
      umlaut: "Grüße — ok",
      helper: "cli helper",
      worker: "worker saw: hello from the asset",
      cold: "cold feature"
    });
  });

  it("keeps working after the bundled tree is copied elsewhere and the original is gone", async () => {
    const { root } = stagedRuntime();
    const before = runCli(root);
    await bundleBackendJs(root, () => {});

    const moved = path.join(makeTempDirSync("mokun-bundle-moved-"), "runtime");
    cpSync(root, moved, { recursive: true });
    rmSync(root, { recursive: true, force: true });

    expect(runCli(moved)).toEqual(before);
    const outputs = [
      path.join(moved, "host-dist", "bin.js"),
      ...readdirSync(path.join(moved, "node_modules/@mokun/runtime/dist/_chunks"))
        .filter((f) => f.endsWith(".js"))
        .map((f) => path.join(moved, "node_modules/@mokun/runtime/dist/_chunks", f))
    ];
    for (const file of outputs) expect(readFileSync(file, "utf8")).not.toContain(root);
  });

  it("keeps the start line of an entry that reads its own address", async () => {
    const { root } = stagedRuntime();
    const bin = path.join(root, "host-dist", "bin.js");
    write(bin, "#!/usr/bin/env node\nconsole.log(JSON.stringify(import.meta.url));\n");

    await bundleBackendJs(root, () => {});

    expect(readFileSync(bin, "utf8").split("\n")[0]).toBe("#!/usr/bin/env node");
    expect(runCli(root)).toBe(pathToFileURL(realpathSync(bin)).href);
  });

  it("leaves a function that is sent into a web page runnable on its own", async () => {
    const { root, dist } = stagedRuntime();
    write(
      path.join(dist, "index.js"),
      [
        "export function inPage(n) {",
        "  const twice = (value) => value * 2;",
        "  function plusOne(value) { return value + 1; }",
        "  return plusOne(twice(n));",
        "}"
      ].join("\n")
    );
    write(path.join(root, "host-dist", "bin.js"), 'console.log("{}");\n');
    await bundleBackendJs(root, () => {});

    const { inPage } = await import(pathToFileURL(path.join(dist, "index.js")).href);
    // What Playwright's evaluate(fn, arg) does: the source text, run in another context.
    expect(runInNewContext(`(${inPage.toString()})(20)`)).toBe(41);
  });

  it("writes ASCII without comments and keeps a dynamic import in its own chunk", async () => {
    const { root, dist } = stagedRuntime();
    await bundleBackendJs(root, () => {});

    const index = readFileSync(path.join(dist, "index.js"), "utf8");
    expect(index).not.toMatch(/[^\x00-\x7f]/);
    expect(index).not.toContain("Kommentar");
    expect(index).not.toContain("cold feature");
    const chunks = readdirSync(path.join(dist, "_chunks")).filter((f) => f.endsWith(".js"));
    expect(
      chunks.some((f) =>
        readFileSync(path.join(dist, "_chunks", f), "utf8").includes("cold feature")
      )
    ).toBe(true);
    expect(existsSync(path.join(dist, "deep", "greeting.txt"))).toBe(true);
  });
});
