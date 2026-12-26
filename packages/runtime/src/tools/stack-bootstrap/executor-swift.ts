/** Bootstraps the Swift stacks: package and sources, the Xcode template and a first build. */

import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { runCommand, tailOutput } from "./run-command.js";
import {
  copyScaffoldTree,
  sanitizeSwiftModuleName,
  writeScaffoldFiles,
  writeTextFile
} from "./scaffold-utils.js";
import type { BootstrapStackResult } from "../../agent/project-map/stack-bootstrap-types.js";

type SwiftStackId = "swift-spm-cli" | "swiftui-macos-spm" | "swiftui-xcode-macos";

function swiftPackageSwift(moduleName: string, platforms: string): string {
  return `// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "${moduleName}",
    platforms: [${platforms}],
    targets: [
        .executableTarget(name: "${moduleName}", path: "Sources/${moduleName}")
    ]
)
`;
}

/** The files of a Swift stack that are not there yet, and the sources. */
async function writeSwiftPackage(
  workspaceRoot: string,
  stackId: SwiftStackId,
  moduleName: string,
  options: { force?: boolean }
): Promise<string[]> {
  const filesWritten: string[] = [];
  const isSwiftUi = stackId !== "swift-spm-cli";

  if (stackId === "swiftui-xcode-macos") {
    const templateDir = path.join(
      path.dirname(fileURLToPath(import.meta.url)),
      "templates",
      "swiftui-xcode-macos"
    );
    if (existsSync(templateDir)) {
      await copyScaffoldTree(templateDir, workspaceRoot, { force: options.force === true });
      filesWritten.push("App.xcodeproj/", "App/");
    }
  }

  if (!existsSync(path.join(workspaceRoot, "Package.swift"))) {
    await writeTextFile(
      workspaceRoot,
      "Package.swift",
      swiftPackageSwift(moduleName, isSwiftUi ? ".macOS(.v14)" : ".macOS(.v13)")
    );
    filesWritten.push("Package.swift");
  }

  if (isSwiftUi) {
    filesWritten.push(
      ...(await writeScaffoldFiles(workspaceRoot, {
        [`Sources/${moduleName}/App.swift`]: `import SwiftUI\n\n@main\nstruct ${moduleName}App: App {\n    var body: some Scene {\n        WindowGroup {\n            ContentView()\n        }\n    }\n}\n`,
        [`Sources/${moduleName}/ContentView.swift`]: `import SwiftUI\n\nstruct ContentView: View {\n    var body: some View {\n        VStack(spacing: 16) {\n            Text("${moduleName}")\n                .font(.largeTitle)\n            Text("Ready for feature work")\n                .foregroundStyle(.secondary)\n        }\n        .padding()\n    }\n}\n`
      }))
    );
  } else {
    filesWritten.push(
      ...(await writeScaffoldFiles(workspaceRoot, {
        [`Sources/${moduleName}/main.swift`]: `print("Hello from ${moduleName}")\n`
      }))
    );
  }
  return filesWritten;
}

/** Build the Xcode template; the build output when it fails. */
async function buildXcodeApp(workspaceRoot: string, stackId: SwiftStackId): Promise<string | null> {
  if (stackId !== "swiftui-xcode-macos" || !existsSync(path.join(workspaceRoot, "App.xcodeproj"))) {
    return null;
  }
  const xcodebuild = await runCommand(
    "xcodebuild",
    [
      "-project",
      "App.xcodeproj",
      "-scheme",
      "App",
      "-destination",
      "platform=macOS",
      "build",
      "CODE_SIGNING_ALLOWED=NO"
    ],
    workspaceRoot,
    300_000
  );
  if (xcodebuild && xcodebuild.code !== 0) {
    return tailOutput(xcodebuild.stdout, xcodebuild.stderr);
  }
  return null;
}

export async function bootstrapSwiftStack(
  workspaceRoot: string,
  stackId: SwiftStackId,
  options: { force?: boolean } = {}
): Promise<BootstrapStackResult> {
  if (existsSync(path.join(workspaceRoot, "Package.swift")) && !options.force) {
    const build = await runCommand("swift", ["build"], workspaceRoot, 300_000);
    if (build && build.code === 0) {
      return {
        ok: true,
        stack: stackId,
        family: "swift",
        action: "status",
        message: "Swift package already bootstrapped."
      };
    }
  }

  const moduleName = sanitizeSwiftModuleName(path.basename(workspaceRoot));
  const filesWritten: string[] = [];
  filesWritten.push(...(await writeSwiftPackage(workspaceRoot, stackId, moduleName, options)));

  const build = await runCommand("swift", ["build"], workspaceRoot, 300_000);
  if (!build || build.code !== 0) {
    return {
      ok: false,
      stack: stackId,
      family: "swift",
      action: "bootstrap",
      message: build ? tailOutput(build.stdout, build.stderr) : "swift build failed.",
      filesWritten,
      error: "swift build failed — install Xcode command line tools."
    };
  }

  const xcodeFailure = await buildXcodeApp(workspaceRoot, stackId);
  if (xcodeFailure !== null) {
    return {
      ok: false,
      stack: stackId,
      family: "swift",
      action: "bootstrap",
      message: xcodeFailure,
      filesWritten,
      error: "xcodebuild failed — open App.xcodeproj in Xcode if scheme/signing needs adjustment."
    };
  }

  const openHint =
    stackId === "swiftui-xcode-macos"
      ? " Open App.xcodeproj in Xcode for UI work."
      : stackId === "swiftui-macos-spm"
        ? " Open Package.swift in Xcode."
        : "";

  return {
    ok: true,
    stack: stackId,
    family: "swift",
    action: "bootstrap",
    message: `Swift ${stackId} bootstrapped.\n${tailOutput(build.stdout, build.stderr)}${openHint}`,
    filesWritten,
    installed: true
  };
}
