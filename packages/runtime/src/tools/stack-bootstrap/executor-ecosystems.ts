import { existsSync } from "node:fs";
import path from "node:path";
import { runCommand, tailOutput } from "./run-command.js";
import { VANILLA_WEB_STUBS } from "./scaffold-fingerprint.js";
import {
  sanitizeGoModulePath,
  sanitizeRustCrateName,
  writeScaffoldFiles
} from "./scaffold-utils.js";
import type { BootstrapStackResult } from "../../agent/project-map/stack-bootstrap-types.js";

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
