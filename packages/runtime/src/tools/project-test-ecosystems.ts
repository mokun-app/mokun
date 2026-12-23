/**
 * The test command of an ecosystem whose project marker the Node / Python /
 * Rust / Go resolver does not read: Ruby (Bundler), JVM (Maven, Gradle), .NET,
 * PHP (PHPUnit) and SwiftPM. One command per project, found from its manifest
 * and the runner it ships; a build tool that is not installed is a skip that
 * says which one. Dependencies are expected to be installed already: the
 * offline switch of each tool keeps the run from reaching for the network the
 * sandbox does not give it.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { noteSuppressedError } from "../utils/unknown-error.js";
import type { ProjectTestResolution } from "./project-test-resolve.js";

type BinaryLookup = (name: string) => Promise<string | null>;

function has(root: string, rel: string): boolean {
  return existsSync(path.join(root, rel));
}

function entries(root: string): string[] {
  try {
    return readdirSync(root);
  } catch (error) {
    noteSuppressedError("project-test-ecosystems.entries", error, "probe");
    return [];
  }
}

function missing(manifest: string, tool: string): ProjectTestResolution {
  return { skipped: true, skipReason: `${manifest} present but ${tool} is not installed` };
}

async function rubyTest(root: string, lookup: BinaryLookup): Promise<ProjectTestResolution | null> {
  if (!has(root, "Gemfile")) return null;
  const specs = has(root, ".rspec") || (has(root, "spec") && !has(root, "test"));
  // `rake test` needs tests to run: an app that only uses Rake or Bundler for tooling has none.
  if (!specs && !(has(root, "Rakefile") && has(root, "test"))) return null;
  if (!(await lookup("bundle"))) return missing("Gemfile", "bundler");
  return specs
    ? { command: "bundle", args: ["exec", "rspec"], label: "bundle-rspec" }
    : { command: "bundle", args: ["exec", "rake", "test"], label: "bundle-rake-test" };
}

async function mavenTest(
  root: string,
  lookup: BinaryLookup
): Promise<ProjectTestResolution | null> {
  if (!has(root, "pom.xml")) return null;
  const wrapper = has(root, "mvnw") ? path.join(root, "mvnw") : null;
  const mvn = wrapper ?? (await lookup("mvn"));
  if (!mvn) return missing("pom.xml", "maven");
  return { command: mvn, args: ["-o", "-B", "-q", "test"], label: "maven-test" };
}

/** A Kotlin Multiplatform build has no `test` task: its JVM and other targets run under `allTests`. */
function isMultiplatformBuild(root: string): boolean {
  for (const name of ["build.gradle.kts", "build.gradle"]) {
    const files = [path.join(root, name), ...moduleBuildFiles(root, name)];
    for (const file of files) {
      try {
        if (/\bmultiplatform\b/.test(readFileSync(file, "utf8"))) return true;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
          noteSuppressedError("project-test-ecosystems.isMultiplatformBuild", error, "probe");
        }
      }
    }
  }
  return false;
}

function moduleBuildFiles(root: string, name: string): string[] {
  return entries(root)
    .filter((entry) => !entry.startsWith("."))
    .map((entry) => path.join(root, entry, name))
    .filter((file) => existsSync(file));
}

async function gradleTest(
  root: string,
  lookup: BinaryLookup
): Promise<ProjectTestResolution | null> {
  const manifest = [
    "build.gradle.kts",
    "build.gradle",
    "settings.gradle.kts",
    "settings.gradle"
  ].find((name) => has(root, name));
  if (!manifest) return null;
  const gradle = has(root, "gradlew") ? path.join(root, "gradlew") : await lookup("gradle");
  if (!gradle) return missing(manifest, "gradle");
  const task = isMultiplatformBuild(root) ? "allTests" : "test";
  return { command: gradle, args: ["--offline", "--no-daemon", task], label: "gradle-test" };
}

async function dotnetTest(
  root: string,
  lookup: BinaryLookup
): Promise<ProjectTestResolution | null> {
  const names = entries(root);
  const solution = names.find((name) => /\.(?:sln|slnx)$/i.test(name));
  const project = names.find((name) => /\.(?:cs|fs|vb)proj$/i.test(name));
  const target = solution ?? project;
  if (!target) return null;
  if (!(await lookup("dotnet"))) return missing(target, "dotnet");
  return {
    command: "dotnet",
    args: ["test", target, "--no-restore", "--nologo"],
    label: "dotnet-test"
  };
}

function phpunitTest(root: string): ProjectTestResolution | null {
  if (!has(root, "phpunit.xml") && !has(root, "phpunit.xml.dist")) return null;
  const bin = path.join(root, "vendor", "bin", "phpunit");
  if (!existsSync(bin)) {
    return {
      skipped: true,
      skipReason: "phpunit config present but vendor/bin/phpunit is missing — run composer install"
    };
  }
  return { command: bin, args: ["--no-coverage", "--colors=never"], label: "phpunit" };
}

async function swiftTest(
  root: string,
  lookup: BinaryLookup
): Promise<ProjectTestResolution | null> {
  if (!has(root, "Package.swift")) return null;
  // An app's Xcode project beside the manifest: its tests need the simulator
  // (xcodebuild test), which a harness check does not start; `swift test` on
  // the host fails on the app's UIKit code before a test runs.
  if (entries(root).some((name) => /\.(?:xcodeproj|xcworkspace)$/.test(name))) {
    return {
      skipped: true,
      skipReason:
        "Xcode app project: its tests run on a simulator through xcodebuild, not swift test"
    };
  }
  if (!(await lookup("swift"))) return missing("Package.swift", "swift");
  return { command: "swift", args: ["test"], label: "swift-test" };
}

/** The test command for `root` from the first of these ecosystems whose marker it holds; null when none. */
export async function resolveEcosystemTest(
  root: string,
  lookup: BinaryLookup
): Promise<ProjectTestResolution | null> {
  return (
    (await rubyTest(root, lookup)) ??
    (await mavenTest(root, lookup)) ??
    (await gradleTest(root, lookup)) ??
    (await dotnetTest(root, lookup)) ??
    phpunitTest(root) ??
    (await swiftTest(root, lookup))
  );
}
