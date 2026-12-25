import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { venvCreators, venvExecutable } from "../../platform/venv-paths.js";
import { runCommand, tailOutput } from "./run-command.js";
import { VANILLA_WEB_STUBS } from "./scaffold-fingerprint.js";
import {
  copyScaffoldTree,
  sanitizeGoModulePath,
  sanitizePythonPackageName,
  sanitizeRustCrateName,
  sanitizeSwiftModuleName,
  writeScaffoldFiles,
  writeTextFile
} from "./scaffold-utils.js";
import type { BootstrapStackResult } from "../../agent/project-map/stack-bootstrap-types.js";

/** Driven as `python -m pip`: on Windows pip.exe cannot upgrade itself. */
const VENV_PYTHON = venvExecutable(".venv", "python");

async function createPythonVenv(workspaceRoot: string) {
  let last = null;
  for (const { command, args } of venvCreators()) {
    last = await runCommand(command, [...args, "-m", "venv", ".venv"], workspaceRoot, 120_000);
    if (last?.code === 0) return last;
  }
  return last;
}

async function ensurePythonVenv(workspaceRoot: string): Promise<{ ok: boolean; output: string }> {
  const venvPath = path.join(workspaceRoot, ".venv");
  if (!existsSync(venvPath)) {
    const created = await createPythonVenv(workspaceRoot);
    if (!created || created.code !== 0) {
      return {
        ok: false,
        output: created ? tailOutput(created.stdout, created.stderr) : "python -m venv failed."
      };
    }
  }
  const upgrade = await runCommand(
    VENV_PYTHON,
    ["-m", "pip", "install", "--upgrade", "pip"],
    workspaceRoot,
    120_000
  );
  if (!upgrade || upgrade.code !== 0) {
    return {
      ok: false,
      output: upgrade ? tailOutput(upgrade.stdout, upgrade.stderr) : "pip upgrade failed."
    };
  }
  return { ok: true, output: "Python venv ready." };
}

function pyprojectToml(projectName: string, deps: string, devDeps = ""): string {
  return `[project]
name = "${projectName}"
version = "0.1.0"
requires-python = ">=3.11"
dependencies = [
${deps}
]

[project.optional-dependencies]
dev = [
${devDeps || '  "pytest==8.4.1",\n  "ruff==0.12.4"'}
]

[tool.pytest.ini_options]
testpaths = ["tests"]

[tool.ruff]
line-length = 100
target-version = "py311"
`;
}

export async function bootstrapPythonStack(
  workspaceRoot: string,
  stackId: "python-app" | "python-flask" | "django",
  options: { force?: boolean } = {}
): Promise<BootstrapStackResult> {
  if (existsSync(path.join(workspaceRoot, ".venv")) && !options.force) {
    return {
      ok: true,
      stack: stackId,
      family: "python",
      action: "status",
      message: "Python stack already bootstrapped (.venv present)."
    };
  }

  const pkgName = sanitizePythonPackageName(path.basename(workspaceRoot));
  const filesWritten: string[] = [];

  if (stackId === "django") {
    const djangoAdmin = await runCommand(
      "django-admin",
      ["startproject", "config", "."],
      workspaceRoot,
      120_000
    );
    if (djangoAdmin && djangoAdmin.code === 0) {
      filesWritten.push("manage.py", "config/");
    } else {
      filesWritten.push(
        ...(await writeScaffoldFiles(workspaceRoot, {
          "manage.py": `#!/usr/bin/env python\nimport os\nimport sys\n\nif __name__ == "__main__":\n    os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")\n    from django.core.management import execute_from_command_line\n    execute_from_command_line(sys.argv)\n`,
          "config/__init__.py": "",
          "config/settings.py": `SECRET_KEY = "dev-only-change-me"\nDEBUG = True\nALLOWED_HOSTS = []\nINSTALLED_APPS = ["django.contrib.contenttypes", "django.contrib.auth"]\nMIDDLEWARE = []\nROOT_URLCONF = "config.urls"\nDATABASES = {"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": "db.sqlite3"}}\n`,
          "config/urls.py": `from django.urls import path\n\nurlpatterns = []\n`,
          "config/wsgi.py": `import os\nfrom django.core.wsgi import get_wsgi_application\nos.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")\napplication = get_wsgi_application()\n`
        }))
      );
    }
    if (
      await writeTextFile(
        workspaceRoot,
        "pyproject.toml",
        pyprojectToml(pkgName, '  "django==5.2.1",')
      )
    ) {
      filesWritten.push("pyproject.toml");
    }
  } else {
    const deps = stackId === "python-flask" ? '  "flask==3.1.1",\n  "gunicorn==23.0.0"' : "";
    if (await writeTextFile(workspaceRoot, "pyproject.toml", pyprojectToml(pkgName, deps))) {
      filesWritten.push("pyproject.toml");
    }
    filesWritten.push(
      ...(await writeScaffoldFiles(workspaceRoot, {
        ".gitignore": ".venv/\n__pycache__/\n*.pyc\n.pytest_cache/\n",
        [`src/${pkgName}/__init__.py`]: "",
        [`src/${pkgName}/main.py`]:
          stackId === "python-flask"
            ? `from flask import Flask\n\napp = Flask(__name__)\n\n@app.get("/")\ndef home():\n    return {"ok": True, "app": "${pkgName}"}\n`
            : `def main() -> None:\n    print("Hello from ${pkgName}")\n\nif __name__ == "__main__":\n    main()\n`,
        "tests/test_smoke.py": "def test_smoke():\n    assert True\n"
      }))
    );
  }

  const venv = await ensurePythonVenv(workspaceRoot);
  if (!venv.ok) {
    return {
      ok: false,
      stack: stackId,
      family: "python",
      action: "bootstrap",
      message: venv.output,
      filesWritten,
      error: "Python venv bootstrap failed."
    };
  }

  const installArgs =
    stackId === "django"
      ? ["install", "django==5.2.1", "pytest==8.4.1", "ruff==0.12.4"]
      : stackId === "python-flask"
        ? ["install", "-e", ".[dev]", "flask==3.1.1"]
        : ["install", "-e", ".[dev]"];
  const install = await runCommand(
    VENV_PYTHON,
    ["-m", "pip", ...installArgs],
    workspaceRoot,
    300_000
  );
  if (!install || install.code !== 0) {
    return {
      ok: false,
      stack: stackId,
      family: "python",
      action: "bootstrap",
      message: install ? tailOutput(install.stdout, install.stderr) : "pip install timed out.",
      filesWritten,
      error: "pip install failed."
    };
  }

  return {
    ok: true,
    stack: stackId,
    family: "python",
    action: "bootstrap",
    message: `Python ${stackId} bootstrapped.\n${tailOutput(install.stdout, install.stderr)}`,
    filesWritten,
    installed: true
  };
}

export async function bootstrapRustStack(
  workspaceRoot: string,
  stackId: "rust-cli" | "rust-lib",
  options: { force?: boolean } = {}
): Promise<BootstrapStackResult> {
  const hasToml = existsSync(path.join(workspaceRoot, "Cargo.toml"));
  if (hasToml && existsSync(path.join(workspaceRoot, "Cargo.lock")) && !options.force) {
    return {
      ok: true,
      stack: stackId,
      family: "rust",
      action: "status",
      message: "Rust stack already bootstrapped."
    };
  }

  const crateName = sanitizeRustCrateName(path.basename(workspaceRoot));
  const filesWritten: string[] = [];

  if (!hasToml) {
    const init = await runCommand(
      "cargo",
      ["init", "--name", crateName, ...(stackId === "rust-lib" ? ["--lib"] : [])],
      workspaceRoot,
      120_000
    );
    if (!init || init.code !== 0) {
      return {
        ok: false,
        stack: stackId,
        family: "rust",
        action: "bootstrap",
        message: init ? tailOutput(init.stdout, init.stderr) : "cargo init failed.",
        error: "cargo init failed — install Rust toolchain."
      };
    }
    filesWritten.push("Cargo.toml", "src/");
  }

  const build = await runCommand("cargo", ["build"], workspaceRoot, 300_000);
  if (!build || build.code !== 0) {
    return {
      ok: false,
      stack: stackId,
      family: "rust",
      action: "bootstrap",
      message: build ? tailOutput(build.stdout, build.stderr) : "cargo build timed out.",
      filesWritten,
      error: "cargo build failed."
    };
  }

  return {
    ok: true,
    stack: stackId,
    family: "rust",
    action: "bootstrap",
    message: `Rust ${stackId} bootstrapped.\n${tailOutput(build.stdout, build.stderr)}`,
    filesWritten,
    installed: true
  };
}

export async function bootstrapGoStack(
  workspaceRoot: string,
  stackId: "go-cli",
  options: { force?: boolean } = {}
): Promise<BootstrapStackResult> {
  if (existsSync(path.join(workspaceRoot, "go.mod")) && !options.force) {
    return {
      ok: true,
      stack: stackId,
      family: "go",
      action: "status",
      message: "Go stack already bootstrapped."
    };
  }

  const modulePath = sanitizeGoModulePath(path.basename(workspaceRoot));
  const filesWritten: string[] = [];

  if (!existsSync(path.join(workspaceRoot, "go.mod"))) {
    const init = await runCommand("go", ["mod", "init", modulePath], workspaceRoot, 60_000);
    if (!init || init.code !== 0) {
      return {
        ok: false,
        stack: stackId,
        family: "go",
        action: "bootstrap",
        message: init ? tailOutput(init.stdout, init.stderr) : "go mod init failed.",
        error: "go mod init failed."
      };
    }
    filesWritten.push("go.mod");
  }

  filesWritten.push(
    ...(await writeScaffoldFiles(workspaceRoot, {
      "main.go": `package main\n\nimport "fmt"\n\nfunc main() {\n\tfmt.Println("Hello from ${modulePath}")\n}\n`,
      ".gitignore": "bin/\n*.exe\n"
    }))
  );

  const tidy = await runCommand("go", ["mod", "tidy"], workspaceRoot, 120_000);
  const build = await runCommand("go", ["build", "-o", "bin/app", "."], workspaceRoot, 180_000);
  if (!build || build.code !== 0) {
    return {
      ok: false,
      stack: stackId,
      family: "go",
      action: "bootstrap",
      message: build ? tailOutput(build.stdout, build.stderr) : "go build failed.",
      filesWritten,
      error: "go build failed."
    };
  }

  return {
    ok: true,
    stack: stackId,
    family: "go",
    action: "bootstrap",
    message: `Go CLI bootstrapped.\n${tailOutput(tidy?.stdout ?? "", tidy?.stderr ?? "")}\n${tailOutput(build.stdout, build.stderr)}`,
    filesWritten,
    installed: true
  };
}

export async function bootstrapVanillaWeb(
  workspaceRoot: string,
  stackId: "vanilla-web"
): Promise<BootstrapStackResult> {
  const filesWritten = await writeScaffoldFiles(workspaceRoot, { ...VANILLA_WEB_STUBS });

  return {
    ok: true,
    stack: stackId,
    family: "vanilla",
    action: "bootstrap",
    message:
      'Vanilla web scaffold ready (no package manager). Run workspace_verify_project with checks: ["web_smoke"] to verify.',
    filesWritten,
    installed: true
  };
}

export async function bootstrapRailsStack(
  workspaceRoot: string,
  stackId: "rails-api"
): Promise<BootstrapStackResult> {
  if (existsSync(path.join(workspaceRoot, "Gemfile.lock"))) {
    return {
      ok: true,
      stack: stackId,
      family: "ruby",
      action: "status",
      message: "Rails stack already bootstrapped."
    };
  }

  const railsNew = await runCommand(
    "rails",
    ["new", ".", "--api", "--database=sqlite3", "--skip-git", "--force", "--skip-test"],
    workspaceRoot,
    300_000
  );
  const filesWritten: string[] = [];
  if (!railsNew || railsNew.code !== 0) {
    filesWritten.push(
      ...(await writeScaffoldFiles(workspaceRoot, {
        Gemfile: `source "https://rubygems.org"\ngem "rails", "8.0.2"\n`,
        "config/application.rb": `require "rails"\nrequire "active_model/railtie"\nrequire "active_record/railtie"\nmodule App\n  class Application < Rails::Application\n    config.load_defaults 8.0\n  end\nend\n`,
        "config/routes.rb": `Rails.application.routes.draw do\n  get "up" => "rails/health#show"\nend\n`
      }))
    );
  }

  const bundle = await runCommand("bundle", ["install"], workspaceRoot, 300_000);
  if (!bundle || bundle.code !== 0) {
    return {
      ok: false,
      stack: stackId,
      family: "ruby",
      action: "bootstrap",
      message: bundle ? tailOutput(bundle.stdout, bundle.stderr) : "bundle install failed.",
      filesWritten,
      error: "Rails bootstrap failed — install Ruby/Bundler or run bundle install."
    };
  }

  return {
    ok: true,
    stack: stackId,
    family: "ruby",
    action: "bootstrap",
    message: `Rails API bootstrapped.\n${tailOutput(bundle.stdout, bundle.stderr)}`,
    filesWritten,
    installed: true
  };
}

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

export async function bootstrapSwiftStack(
  workspaceRoot: string,
  stackId: "swift-spm-cli" | "swiftui-macos-spm" | "swiftui-xcode-macos",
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

  if (stackId === "swiftui-xcode-macos" && existsSync(path.join(workspaceRoot, "App.xcodeproj"))) {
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
      return {
        ok: false,
        stack: stackId,
        family: "swift",
        action: "bootstrap",
        message: tailOutput(xcodebuild.stdout, xcodebuild.stderr),
        filesWritten,
        error: "xcodebuild failed — open App.xcodeproj in Xcode if scheme/signing needs adjustment."
      };
    }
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
