import { describe, expect, it } from "vitest";
import { writeFileSync } from "node:fs";
import path from "node:path";
import {
  isAbortedManualNodeInit,
  isGreenfieldScaffoldPath,
  isScaffoldEstablished,
  resolveGreenfieldBootstrapMode
} from "./scaffold-guard.js";
import { makeTempDirSync } from "@mokun/core/test-support";

describe("greenfield-scaffold-guard", () => {
  it("protects scaffold manifest paths", () => {
    expect(isGreenfieldScaffoldPath("package.json")).toBe(true);
    expect(isGreenfieldScaffoldPath("./package-lock.json")).toBe(true);
    expect(isGreenfieldScaffoldPath("next.config.ts")).toBe(true);
    expect(isGreenfieldScaffoldPath("Cargo.toml")).toBe(true);
    expect(isGreenfieldScaffoldPath("Package.swift")).toBe(true);
    expect(isGreenfieldScaffoldPath("pyproject.toml")).toBe(true);
    expect(isGreenfieldScaffoldPath("mix.exs")).toBe(true);
    expect(isGreenfieldScaffoldPath("App.xcodeproj/project.pbxproj")).toBe(true);
    expect(isGreenfieldScaffoldPath("src/app/page.tsx")).toBe(false);
  });

  it("detects aborted npm init stubs", () => {
    const root = makeTempDirSync("mokun-npm-stub-");
    writeFileSync(
      path.join(root, "package.json"),
      JSON.stringify({
        name: "x",
        version: "1.0.0",
        scripts: { test: 'echo "Error: no test specified" && exit 1' }
      })
    );
    expect(isAbortedManualNodeInit(root)).toBe(true);
  });

  it("does not treat an uninstalled manifest with dependencies as an init stub", () => {
    const root = makeTempDirSync("mokun-npm-rich-");
    writeFileSync(
      path.join(root, "package.json"),
      JSON.stringify({ dependencies: { express: "4.21.2" } })
    );
    expect(isAbortedManualNodeInit(root)).toBe(false);
  });

  it("does not treat an unparseable manifest as an init stub", () => {
    const root = makeTempDirSync("mokun-npm-broken-");
    writeFileSync(path.join(root, "package.json"), '{ "name": "x", ');
    expect(isAbortedManualNodeInit(root)).toBe(false);
  });

  it("does not force bootstrap rails on an existing tree", () => {
    const root = makeTempDirSync("mokun-gf-existing-");
    expect(
      resolveGreenfieldBootstrapMode({
        stackBootstrapped: false,
        harnessGreenfield: false,
        workspaceRoot: root,
        occupancy: "existing"
      })
    ).toBe(false);
    expect(
      resolveGreenfieldBootstrapMode({
        stackBootstrapped: false,
        harnessGreenfield: true,
        workspaceRoot: root,
        occupancy: "empty"
      })
    ).toBe(true);
  });

  it("keeps greenfield sticky until bootstrapped", () => {
    const root = makeTempDirSync("mokun-gf-sticky-");
    expect(
      resolveGreenfieldBootstrapMode({
        stackBootstrapped: true,
        scaffoldEstablished: true,
        harnessGreenfield: true,
        workspaceRoot: root
      })
    ).toBe(false);
  });

  it("isScaffoldEstablished after manifest + successful install session signal", async () => {
    const root = makeTempDirSync("mokun-gf-mix-");
    writeFileSync(path.join(root, "mix.exs"), "defmodule Demo.MixProject do\nend\n");
    expect(await isScaffoldEstablished({ workspaceRoot: root })).toBe(false);
    expect(
      await isScaffoldEstablished({
        workspaceRoot: root,
        sessionSuccessfulToolchainInstall: true
      })
    ).toBe(true);
  });

  it.each([
    { file: "build.gradle", label: "Gradle" },
    { file: "composer.json", label: "Composer" },
    { file: "mix.exs", label: "Mix" }
  ])(
    "$label hand-scaffold exits greenfield rails after first successful install",
    async ({ file }) => {
      const root = makeTempDirSync(`mokun-gf-${file}-`);
      writeFileSync(path.join(root, file), "{}");
      expect(
        resolveGreenfieldBootstrapMode({
          stackBootstrapped: false,
          scaffoldEstablished: false,
          harnessGreenfield: true,
          workspaceRoot: root
        })
      ).toBe(true);
      expect(
        await isScaffoldEstablished({
          workspaceRoot: root,
          sessionSuccessfulToolchainInstall: true
        })
      ).toBe(true);
      expect(
        resolveGreenfieldBootstrapMode({
          stackBootstrapped: false,
          scaffoldEstablished: true,
          harnessGreenfield: true,
          workspaceRoot: root
        })
      ).toBe(false);
    }
  );
});
