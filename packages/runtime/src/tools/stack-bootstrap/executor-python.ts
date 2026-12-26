/** Bootstraps the Python stacks: scaffold files, `.venv` and the pinned installs. */

import { existsSync } from "node:fs";
import path from "node:path";

import { venvCreators, venvExecutable } from "../../platform/venv-paths.js";
import { runCommand, tailOutput } from "./run-command.js";
import { sanitizePythonPackageName, writeScaffoldFiles, writeTextFile } from "./scaffold-utils.js";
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

/** `django-admin startproject`, or the same files written by hand, plus the pyproject. */
async function writeDjangoProject(workspaceRoot: string, pkgName: string): Promise<string[]> {
  const filesWritten: string[] = [];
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
  return filesWritten;
}

/** The src-layout package of a plain or Flask app. */
async function writePythonPackage(
  workspaceRoot: string,
  stackId: "python-app" | "python-flask",
  pkgName: string
): Promise<string[]> {
  const filesWritten: string[] = [];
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
  return filesWritten;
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
    filesWritten.push(...(await writeDjangoProject(workspaceRoot, pkgName)));
  } else {
    filesWritten.push(...(await writePythonPackage(workspaceRoot, stackId, pkgName)));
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
