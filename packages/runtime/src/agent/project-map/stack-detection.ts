import { access, readFile } from "node:fs/promises";
import { constants } from "node:fs";
import path from "node:path";
import { resolvePackageStack } from "./stack-profiles.js";
import { readBootstrapMarker } from "./stack-marker.js";
import type { StackId } from "./stack-bootstrap-types.js";
import { isValidStackId } from "./stack-selection.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

/** Root manifests of the non-Node ecosystems: one of them present means an existing project. */
export const ECOSYSTEM_ROOT_MANIFESTS = [
  "Cargo.toml",
  "go.mod",
  "pyproject.toml",
  "Package.swift",
  "Gemfile"
] as const;

/** Root manifests that mean "already a project", Node included. */
export const PROJECT_ROOT_MANIFESTS = ["package.json", ...ECOSYSTEM_ROOT_MANIFESTS] as const;

/** Bootstrap catalog stack id → project-map profile id (single owner — no parallel sniff). */
export const STACK_ID_TO_PROJECT_MAP_PROFILE: Record<StackId, string> = {
  "vite-react": "react-spa",
  "next-app": "nextjs-app-router",
  "next-prisma": "nextjs-app-router",
  "next-fullstack": "nextjs-app-router",
  "vanilla-web": "vanilla-web",
  "python-app": "python-app",
  "python-flask": "python-flask",
  django: "django",
  "rust-cli": "rust-cli",
  "rust-lib": "rust-lib",
  "go-cli": "go-cli",
  "swift-spm-cli": "swift-spm",
  "swiftui-macos-spm": "swiftui-macos",
  "swiftui-xcode-macos": "swiftui-xcode",
  "rails-api": "rails"
};

export function projectMapProfileFromStackId(stackId: StackId): string {
  return STACK_ID_TO_PROJECT_MAP_PROFILE[stackId] ?? "generic";
}

export async function detectWorkspaceStack(workspaceRoot: string): Promise<string> {
  const marker = await readBootstrapMarker(workspaceRoot);
  if (marker?.stack && isValidStackId(marker.stack)) {
    return projectMapProfileFromStackId(marker.stack);
  }

  const markers = await readStackMarkers(workspaceRoot);
  return resolvePackageStack("", markers);
}

export async function detectPackageStack(
  workspaceRoot: string,
  packageRoot: string
): Promise<string> {
  const markers = await readStackMarkers(path.join(workspaceRoot, packageRoot));
  return resolvePackageStack(packageRoot, markers);
}

interface StackMarkers {
  hasNext?: boolean;
  hasReact?: boolean;
  hasExpress?: boolean;
  hasDjango?: boolean;
  hasRails?: boolean;
  hasRust?: boolean;
  hasRustLib?: boolean;
  hasGo?: boolean;
  hasSwift?: boolean;
  hasXcodeProj?: boolean;
  hasPython?: boolean;
  hasVanilla?: boolean;
}

async function readPackageJsonMarkers(rootDir: string, markers: StackMarkers): Promise<void> {
  try {
    const pkgRaw = await readFile(path.join(rootDir, "package.json"), "utf8");
    const pkg = JSON.parse(pkgRaw) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const deps = { ...pkg.dependencies, ...pkg.devDependencies };
    if (deps.next) markers.hasNext = true;
    if (deps.react) markers.hasReact = true;
    if (deps.express) markers.hasExpress = true;
  } catch (error) {
    // no package.json
    noteSuppressedError("stack-detection.readStackMarkers#1", error, "probe");
  }
}

async function readPythonMarkers(rootDir: string, markers: StackMarkers): Promise<void> {
  try {
    await access(path.join(rootDir, "manage.py"), constants.F_OK);
    markers.hasDjango = true;
  } catch (error) {
    noteSuppressedError("stack-detection.readStackMarkers#2", error, "probe");
  }

  try {
    await access(path.join(rootDir, "pyproject.toml"), constants.F_OK);
    markers.hasPython = true;
  } catch {
    try {
      await access(path.join(rootDir, "requirements.txt"), constants.F_OK);
      markers.hasPython = true;
    } catch (error) {
      noteSuppressedError("stack-detection.readStackMarkers#3", error, "probe");
    }
  }
}

async function readNativeMarkers(rootDir: string, markers: StackMarkers): Promise<void> {
  try {
    const cargoToml = await readFile(path.join(rootDir, "Cargo.toml"), "utf8");
    markers.hasRust = true;
    if (/^\[lib\]/m.test(cargoToml)) markers.hasRustLib = true;
  } catch (error) {
    noteSuppressedError("stack-detection.readStackMarkers#4", error, "probe");
  }

  try {
    await access(path.join(rootDir, "go.mod"), constants.F_OK);
    markers.hasGo = true;
  } catch (error) {
    noteSuppressedError("stack-detection.readStackMarkers#5", error, "probe");
  }

  try {
    await access(path.join(rootDir, "Package.swift"), constants.F_OK);
    markers.hasSwift = true;
  } catch (error) {
    noteSuppressedError("stack-detection.readStackMarkers#6", error, "probe");
  }

  try {
    await access(path.join(rootDir, "App.xcodeproj"), constants.F_OK);
    markers.hasSwift = true;
    markers.hasXcodeProj = true;
  } catch (error) {
    noteSuppressedError("stack-detection.readStackMarkers#7", error, "probe");
  }
}

async function readWebEntryMarkers(rootDir: string, markers: StackMarkers): Promise<void> {
  try {
    await access(path.join(rootDir, "index.html"), constants.F_OK);
    if (!markers.hasNext && !markers.hasReact) {
      markers.hasVanilla = true;
    }
  } catch (error) {
    noteSuppressedError("stack-detection.readStackMarkers#8", error, "probe");
  }
}

async function readRailsMarkers(rootDir: string, markers: StackMarkers): Promise<void> {
  try {
    await access(path.join(rootDir, "config/routes.rb"), constants.F_OK);
    markers.hasRails = true;
  } catch {
    try {
      await access(path.join(rootDir, "Gemfile"), constants.F_OK);
      const gemfile = await readFile(path.join(rootDir, "Gemfile"), "utf8");
      if (/gem\s+['"]rails['"]/i.test(gemfile)) markers.hasRails = true;
    } catch (error) {
      noteSuppressedError("stack-detection.readStackMarkers#9", error, "probe");
    }
  }
}

async function readStackMarkers(rootDir: string): Promise<StackMarkers> {
  const markers: StackMarkers = {};
  await readPackageJsonMarkers(rootDir, markers);
  await readPythonMarkers(rootDir, markers);
  await readNativeMarkers(rootDir, markers);
  // After package.json: a framework package rules the vanilla reading out.
  await readWebEntryMarkers(rootDir, markers);
  await readRailsMarkers(rootDir, markers);
  return markers;
}
