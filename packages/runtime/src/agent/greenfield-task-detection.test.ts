import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  detectTaskHarnessContext,
  formatSpecMarkdownHarnessMessage
} from "./greenfield-task-detection.js";
import {
  findSpecMarkdownFiles,
  formatOccupancyTailNotice,
  isSparseWorkspace,
  isSpecMarkdownPath,
  resolveWorkspaceOccupancy
} from "./workspace-occupancy.js";
import { resolveLiveProviderContext, resolveServingClass } from "../models/serving-class.js";
import { makeTempDir } from "@mokun/core/test-support";

describe("greenfield-task-detection", () => {
  it("finds spec markdown in workspace root", async () => {
    const root = await makeTempDir("mokun-spec-");
    await writeFile(path.join(root, "design_document.md"), "# Spec\n", "utf8");
    await writeFile(path.join(root, "notes.txt"), "x", "utf8");
    expect(await findSpecMarkdownFiles(root)).toEqual(["design_document.md"]);
    expect(isSpecMarkdownPath("design_document.md")).toBe(true);
    expect(formatSpecMarkdownHarnessMessage(["design_document.md"])).toContain("workplan");
  });

  it("finds spec markdown in nested docs folders", async () => {
    const root = await makeTempDir("mokun-nested-spec-");
    await mkdir(path.join(root, "docs"), { recursive: true });
    await writeFile(path.join(root, "docs", "requirements.md"), "# Requirements\n", "utf8");
    await writeFile(path.join(root, "docs", "notes.md"), "# Notes\n", "utf8");

    expect(await findSpecMarkdownFiles(root)).toEqual(["docs/requirements.md"]);
  });

  it("does not treat a sparse workspace alone as greenfield intent", async () => {
    const root = await makeTempDir("mokun-sparse-nonbuild-");
    await writeFile(path.join(root, "notes.txt"), "x\n", "utf8");
    const ctx = await detectTaskHarnessContext({
      workspaceRoot: root,
      userMessage: "what files are in this repo?"
    });

    expect(ctx.occupancy).toBe("sparse");
    expect(ctx.greenfield).toBe(false);
    expect(ctx.largeTask).toBe(false);
    // Without the overlay the structural class answers: no spec, nothing pasted.
    expect(ctx.actClass).toBe("bounded_act");
  });

  it("treats manifest shell without code as sparse; manifest + code as existing (Phase 3b)", async () => {
    for (const manifest of ["Cargo.toml", "go.mod", "pyproject.toml", "Package.swift", "Gemfile"]) {
      const root = await makeTempDir(`mokun-manifest-${manifest}-`);
      await writeFile(path.join(root, manifest), "# stub\n", "utf8");
      expect(await resolveWorkspaceOccupancy(root)).toBe("sparse");
      await writeFile(path.join(root, "a.ts"), "1\n", "utf8");
      await writeFile(path.join(root, "b.ts"), "2\n", "utf8");
      await writeFile(path.join(root, "c.ts"), "3\n", "utf8");
      expect(await resolveWorkspaceOccupancy(root)).toBe("existing");
    }
    const empty = await makeTempDir("mokun-empty-sparse-");
    expect(await isSparseWorkspace(empty)).toBe(true);
  });

  describe("Phase 3b occupancy gray zones", () => {
    it("README-only root (with .git) is empty, not existing", async () => {
      const root = await makeTempDir("mokun-occ-readme-git-");
      await mkdir(path.join(root, ".git"), { recursive: true });
      await writeFile(path.join(root, "README.md"), "# New repo\n", "utf8");
      expect(await resolveWorkspaceOccupancy(root)).toBe("empty");
    });

    it("aborted bootstrap: package.json shell with fewer than three code files is sparse", async () => {
      const root = await makeTempDir("mokun-occ-aborted-bootstrap-");
      await writeFile(path.join(root, "package.json"), '{"name":"stub"}\n', "utf8");
      await writeFile(path.join(root, "app.js"), "console.log('hi')\n", "utf8");
      expect(await resolveWorkspaceOccupancy(root)).toBe("sparse");
    });

    it("lockfile-only without manifest is sparse", async () => {
      const root = await makeTempDir("mokun-occ-lockfile-only-");
      await writeFile(path.join(root, "package-lock.json"), '{"lockfileVersion":3}\n', "utf8");
      expect(await resolveWorkspaceOccupancy(root)).toBe("sparse");
    });

    it("monorepo new package: occupancy scoped to subfolder, not sibling packages", async () => {
      const root = await makeTempDir("mokun-occ-monorepo-new-pkg-");
      await writeFile(
        path.join(root, "package.json"),
        '{"name":"mono","workspaces":["packages/*"]}\n',
        "utf8"
      );
      const matureDir = path.join(root, "packages", "mature", "src");
      await mkdir(matureDir, { recursive: true });
      await writeFile(
        path.join(root, "packages", "mature", "package.json"),
        '{"name":"mature"}\n',
        "utf8"
      );
      for (let i = 0; i < 3; i++) {
        await writeFile(path.join(matureDir, `mod-${i}.ts`), `export const v = ${i};\n`, "utf8");
      }
      const newPkgDir = path.join(root, "packages", "new-pkg");
      await mkdir(newPkgDir, { recursive: true });
      await writeFile(path.join(newPkgDir, "package.json"), '{"name":"new-pkg"}\n', "utf8");
      expect(await resolveWorkspaceOccupancy(root)).toBe("existing");
      expect(await resolveWorkspaceOccupancy(newPkgDir)).toBe("sparse");
    });

    it("subfolder-as-root with manifest and code is existing", async () => {
      const root = await makeTempDir("mokun-occ-subfolder-root-");
      const appDir = path.join(root, "apps", "web", "src");
      await mkdir(appDir, { recursive: true });
      await writeFile(path.join(root, "apps", "web", "package.json"), '{"name":"web"}\n', "utf8");
      for (let i = 0; i < 3; i++) {
        await writeFile(
          path.join(appDir, `page-${i}.tsx`),
          `export default function P${i}(){}\n`,
          "utf8"
        );
      }
      expect(await resolveWorkspaceOccupancy(path.join(root, "apps", "web"))).toBe("existing");
    });
  });

  it("treats a sparse workspace with a spec as a large greenfield task, in any language", async () => {
    for (const userMessage of [
      "please build what is described in the design document",
      "設計書に書いてある通りに作って"
    ]) {
      const root = await makeTempDir("mokun-greenfield-");
      await writeFile(path.join(root, "design_document.md"), "# Portfolio\n", "utf8");
      const ctx = await detectTaskHarnessContext({ workspaceRoot: root, userMessage });
      expect(ctx.greenfield, userMessage).toBe(true);
      expect(ctx.largeTask, userMessage).toBe(true);
      expect(ctx.actClass, userMessage).toBe("greenfield_build");
      expect(ctx.specMarkdownPaths).toContain("design_document.md");
    }
  });

  it("detects greenfield when only markdown spec exists", async () => {
    const root = await makeTempDir("mokun-md-only-");
    await mkdir(path.join(root, ".mokun"), { recursive: true });
    await writeFile(path.join(root, "README.md"), "# Tetris\nBuild a canvas game.\n", "utf8");
    const ctx = await detectTaskHarnessContext({
      workspaceRoot: root,
      userMessage: "I want a tetris game"
    });
    expect(ctx.largeTask).toBe(true);
    expect(ctx.greenfield).toBe(true);
    expect(ctx.actClass).toBe("greenfield_build");
    expect(ctx.occupancy).not.toBe("existing");
  });

  it("classifies occupancy empty vs sparse vs existing", async () => {
    const empty = await makeTempDir("mokun-occ-empty-");
    expect(await resolveWorkspaceOccupancy(empty)).toBe("empty");

    const sparse = await makeTempDir("mokun-occ-sparse-");
    await writeFile(path.join(sparse, "notes.txt"), "x\n", "utf8");
    expect(await resolveWorkspaceOccupancy(sparse)).toBe("sparse");

    const existing = await makeTempDir("mokun-occ-existing-");
    await mkdir(path.join(existing, "js"), { recursive: true });
    await writeFile(path.join(existing, "a.js"), "1\n", "utf8");
    await writeFile(path.join(existing, "b.js"), "2\n", "utf8");
    await writeFile(path.join(existing, "c.js"), "3\n", "utf8");
    expect(await resolveWorkspaceOccupancy(existing)).toBe("existing");
  });

  it("formats occupancy as a tail fact only for existing trees", () => {
    expect(formatOccupancyTailNotice("empty")).toBeUndefined();
    expect(formatOccupancyTailNotice("sparse")).toBeUndefined();
    expect(formatOccupancyTailNotice("existing")).toContain("existing project");
    expect(formatOccupancyTailNotice("existing")).not.toContain("optional, not required");
  });

  it("resolves serving class from URL + reliability tier, not a model name", () => {
    expect(resolveServingClass({ providerUrl: "http://localhost:1234/v1" })).toBe("local_fragile");
    expect(
      resolveServingClass({
        providerUrl: "http://localhost:1234/v1",
        reliabilityTier: "capable"
      })
    ).toBe("local_capable");
    expect(
      resolveServingClass({
        providerUrl: "https://api.edenai.run/v3",
        reliabilityTier: "fragile"
      })
    ).toBe("hosted");
    expect(
      resolveServingClass({
        providerUrl: "http://localhost:1234/v1",
        provider: "openrouter",
        reliabilityTier: "fragile"
      })
    ).toBe("hosted");
    expect(resolveServingClass({})).toBe("local_fragile");
  });

  it("lets the URL decide for a custom provider slot, as for plain custom", () => {
    const live = (url: string) =>
      resolveServingClass(
        resolveLiveProviderContext({
          endpointUrl: url,
          settingsBaseUrl: url,
          settingsProvider: "custom:0f3c9a2e-5b1d-4c7e-9a10-2b6d8e4f7c31"
        })
      );
    expect(live("http://127.0.0.1:1235/v1")).toBe("local_fragile");
    expect(live("http://192.168.1.20:8080/v1")).toBe("local_fragile");
    expect(live("https://inference.example.com/v1")).toBe("hosted");
  });

  it("classes a custom endpoint on loopback, LAN, tailnet or .local as self-hosted", () => {
    for (const host of ["127.0.0.1", "192.168.1.20", "100.100.1.2", "studio.local"]) {
      expect(
        resolveServingClass({ providerUrl: `http://${host}:8080/v1`, provider: "custom" }),
        host
      ).toBe("local_fragile");
    }
    expect(
      resolveServingClass({ providerUrl: "https://api.example.com/v1", provider: "custom" })
    ).toBe("hosted");
  });

  it("prefers hosted identity and non-loopback URL over leftover localhost", () => {
    const live = resolveLiveProviderContext({
      endpointUrl: "http://localhost:1234/v1",
      settingsBaseUrl: "https://openrouter.ai/api/v1",
      gatewayIdentity: "openai-compatible",
      settingsProvider: "openrouter"
    });
    expect(live.provider).toBe("openrouter");
    expect(live.providerUrl).toBe("https://openrouter.ai/api/v1");
    expect(resolveServingClass({ ...live, reliabilityTier: "fragile" })).toBe("hosted");
  });

  it("stamps hosted on the submit snapshot when leftover localhost sits beside a hosted registry id", async () => {
    const root = await makeTempDir("mokun-live-identity-");
    const live = resolveLiveProviderContext({
      endpointUrl: "http://localhost:1234/v1",
      settingsBaseUrl: "https://openrouter.ai/api/v1",
      gatewayIdentity: "openai-compatible",
      settingsProvider: "openrouter"
    });
    const ctx = await detectTaskHarnessContext({
      workspaceRoot: root,
      userMessage: "build a 3d simulation of the solar system",
      ...live,
      reliabilityTier: "fragile"
    });
    expect(ctx.servingClass).toBe("hosted");
  });

  it("treats explicit undefined live-provider fields as absent", () => {
    expect(
      resolveLiveProviderContext({
        endpointUrl: undefined,
        settingsBaseUrl: undefined,
        gatewayIdentity: undefined,
        settingsProvider: undefined
      })
    ).toEqual({});
  });

  it("detectTaskHarnessContext pins OmniTool polish on an existing tree", async () => {
    const root = await makeTempDir("mokun-omnitool-ctx-");
    await mkdir(path.join(root, "js"), { recursive: true });
    await mkdir(path.join(root, "css"), { recursive: true });
    await writeFile(path.join(root, "index.html"), "<html></html>\n", "utf8");
    await writeFile(path.join(root, "js", "app.js"), "export {}\n", "utf8");
    await writeFile(path.join(root, "js", "deep-clone.js"), "export {}\n", "utf8");
    await writeFile(path.join(root, "server.js"), "export {}\n", "utf8");
    await writeFile(path.join(root, "css", "base.css"), "body{}\n", "utf8");

    const polish = await detectTaskHarnessContext({
      workspaceRoot: root,
      userMessage: "please use the impeccable skill to refine and fix and enhance the design",
      providerUrl: "https://api.edenai.run/v3",
      reliabilityTier: "capable"
    });
    expect(polish.occupancy).toBe("existing");
    expect(polish.greenfield).toBe(false);
    expect(polish.actClass).toBe("bounded_act");
    expect(polish.servingClass).toBe("hosted");
    expect(polish.qualityPassRequested).toBe(false);

    // Until-done from wording is the overlay's (not loaded here); the
    // language-free pin is the structural path.
    const untilDone = await detectTaskHarnessContext({
      workspaceRoot: root,
      userMessage:
        "please fix and implement all open slices, dont come back to me in between, just continue until done",
      goalRequested: true
    });
    expect(untilDone.greenfield).toBe(false);
    expect(untilDone.actClass).toBe("until_done");

    const continueBare = await detectTaskHarnessContext({
      workspaceRoot: root,
      userMessage: "bitte mach weiter"
    });
    expect(continueBare.actClass).not.toBe("greenfield_build");
    expect(continueBare.actClass).not.toBe("bug_report");

    const pinned = await detectTaskHarnessContext({
      workspaceRoot: root,
      userMessage: "what do you think about the layout?",
      goalRequested: true
    });
    expect(pinned.actClass).toBe("until_done");
    expect(pinned.untilDonePinned).toBe(true);
    expect(pinned.greenfield).toBe(false);

    const emptyPin = await detectTaskHarnessContext({
      workspaceRoot: root,
      userMessage: "",
      goalRequested: true
    });
    expect(emptyPin.actClass).toBe("until_done");
    expect(emptyPin.untilDonePinned).toBe(true);
  });

  it("keeps greenfield_build when the /goal pin is set on an empty tree", async () => {
    const root = await makeTempDir("mokun-pin-greenfield-");
    const ctx = await detectTaskHarnessContext({
      workspaceRoot: root,
      userMessage: "Build me a new app from scratch in this empty folder",
      goalRequested: true
    });
    expect(ctx.occupancy).toBe("empty");
    expect(ctx.actClass).toBe("greenfield_build");
    expect(ctx.untilDonePinned).toBe(true);
    expect(ctx.greenfield).toBe(true);
  });
});

describe("submit snapshot owns every task-shape view (audit 2026-09-28)", () => {
  async function existingTree(): Promise<string> {
    const root = await makeTempDir("mokun-snapshot-views-");
    for (const file of ["a.ts", "b.ts", "c.ts"]) {
      await writeFile(path.join(root, file), "export {}\n", "utf8");
    }
    return root;
  }

  it("derives runGoal from the act class — commitments change, investigations answer", async () => {
    const root = await existingTree();
    const untilDone = await detectTaskHarnessContext({
      workspaceRoot: root,
      userMessage: "review the open slices and continue until done",
      goalRequested: true
    });
    expect(untilDone.actClass).toBe("until_done");
    expect(untilDone.runGoal).toBe("change");

    const defect = await detectTaskHarnessContext({
      workspaceRoot: root,
      userMessage:
        "Beim Speichern kommt das:\nTypeError: Cannot read properties of undefined (reading 'id')\n    at save (src/store.ts:12:7)"
    });
    expect(defect.actClass).toBe("bug_report");
    expect(defect.runGoal).toBe("change");
  });

  it("never marks a defect report research-only", async () => {
    const root = await existingTree();
    const defect = await detectTaskHarnessContext({
      workspaceRoot: root,
      userMessage:
        "look up why this happens:\nTypeError: req.body is undefined\n    at handler (src/api.ts:9:3)"
    });
    expect(defect.actClass).toBe("bug_report");
    expect(defect.researchOnly).toBe(false);
  });
});
