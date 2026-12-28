import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  statSync,
  symlinkSync,
  writeFileSync
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";
import {
  planTerminalCommand,
  TERMINAL_COMMAND_MARKER,
  writeTerminalCommand,
  type TerminalCommandFacts
} from "./terminal-command.js";

const APP = "/Applications/Lindenhof.app/Contents/Resources";

function macFacts(resources = APP, home = "/Users/demo"): TerminalCommandFacts {
  return {
    platform: "darwin",
    execPath: `${resources}/node`,
    bundle: { MOKUN_RESOURCES: resources, MOKUN_BUNDLE_ROOT: `${resources}/runtime` },
    releaseBuild: false,
    home,
    homeRedirected: false,
    env: {}
  };
}

const WIN_LOCAL = "C:\\Users\\demo\\AppData\\Local";

function windowsFacts(install: string): TerminalCommandFacts {
  return {
    platform: "win32",
    execPath: `${install}\\runtime\\node.exe`,
    bundle: { MOKUN_RESOURCES: install, MOKUN_BUNDLE_ROOT: `${install}\\runtime` },
    releaseBuild: true,
    home: "C:\\Users\\demo",
    homeRedirected: false,
    env: { LOCALAPPDATA: WIN_LOCAL, USERPROFILE: "C:\\Users\\demo" }
  };
}

describe("planTerminalCommand", () => {
  it("puts the command of an installed Mac app into ~/.local/bin", () => {
    const plan = planTerminalCommand(macFacts())[0]!;
    expect(plan.file).toBe("/Users/demo/.local/bin/mokun");
    expect(plan.script).toContain(TERMINAL_COMMAND_MARKER);
    expect(plan.script).toContain(`cli='${APP}/runtime/host-dist/bin.js'`);
  });

  it("knows the app by the folder Xcode nests its resources in", () => {
    expect(planTerminalCommand(macFacts(`${APP}/Resources`))).toHaveLength(1);
  });

  it.each([
    ["a checkout without a bundle", { bundle: {} }],
    ["a redirected home", { homeRedirected: true }]
  ])("plans nothing for %s", (_name, change) => {
    expect(planTerminalCommand({ ...macFacts(), ...change })).toEqual([]);
  });

  it.each([
    "/private/var/folders/x/AppTranslocation/1F/d/Lindenhof.app/Contents/Resources",
    "/Volumes/Lindenhof/Lindenhof.app/Contents/Resources",
    "/Users/demo/Library/Developer/Xcode/DerivedData/L-1/Build/Products/Debug/L.app/Contents/Resources",
    "/Users/demo/code/lindenhof/Resources"
  ])("plans nothing for an app at %s", (resources) => {
    expect(planTerminalCommand(macFacts(resources))).toEqual([]);
  });

  it("leaves Linux to the command its package installs", () => {
    const root = "/usr/lib/Lindenhof";
    const facts: TerminalCommandFacts = {
      ...macFacts(root),
      platform: "linux",
      execPath: `${root}/runtime/node`,
      releaseBuild: true
    };
    expect(planTerminalCommand(facts)).toEqual([]);
  });

  it("writes a batch file for Windows that names the user's folder by variable", () => {
    const plan = planTerminalCommand(windowsFacts(`${WIN_LOCAL}\\Lindenhof 100%`))[0]!;
    expect(plan.file).toBe(`${WIN_LOCAL}\\Microsoft\\WindowsApps\\mokun.cmd`);
    expect(plan.createFolder).toBe(false);
    expect(plan.script).toContain(
      '"%LOCALAPPDATA%\\Lindenhof 100%%\\runtime\\node.exe" ' +
        '"%LOCALAPPDATA%\\Lindenhof 100%%\\runtime\\host-dist\\bin.js" %*\r\n'
    );
    expect(plan.script).toContain(TERMINAL_COMMAND_MARKER);
    expect(plan.script).toContain("exit /b 127");
    expect(plan.script).not.toContain("chcp");
  });

  it("switches the code page only for a Windows path outside ASCII", () => {
    const plan = planTerminalCommand(windowsFacts("D:\\Werkzeuge\\Grünhof"))[0]!;
    expect(plan.script).toContain("chcp 65001 >nul");
  });

  it("gives Git Bash a script under the plain name, with paths it can read", () => {
    const plan = planTerminalCommand(windowsFacts("D:\\Werkzeuge\\Grünhof"))[1]!;
    expect(plan.file).toBe(`${WIN_LOCAL}\\Microsoft\\WindowsApps\\mokun`);
    expect(plan.script).toContain("node='D:/Werkzeuge/Grünhof/runtime/node.exe'");
    expect(plan.script).not.toContain("\r");
  });
});

/** A plan whose command lives in a temp home and runs a stand-in for the bundled Node. */
function tempPlan(folderName = "Lindenhof.app") {
  const root = makeTempDirSync("mokun-terminal-command-");
  const resources = path.join(root, folderName, "Contents", "Resources");
  mkdirSync(path.join(resources, "runtime"), { recursive: true });
  const node = path.join(resources, "node");
  writeFileSync(node, "#!/bin/sh\nprintf '%s\\n' \"$@\"\n", { mode: 0o755 });
  const facts = macFacts(resources, path.join(root, "home"));
  return { plan: planTerminalCommand(facts)[0]!, facts, root };
}

describe.skipIf(process.platform === "win32")("writeTerminalCommand", () => {
  it("writes an executable script that passes its arguments to the bundled CLI", () => {
    const { plan, facts } = tempPlan(`It's "my" $HOME 100%.app`);
    expect(writeTerminalCommand(plan)).toBe(true);
    expect(statSync(plan.file).mode & 0o111).not.toBe(0);
    const run = spawnSync(plan.file, ["exec", "two words"], { encoding: "utf8" });
    expect(run.stdout.split("\n")).toEqual([
      `${facts.bundle.MOKUN_BUNDLE_ROOT}/host-dist/bin.js`,
      "exec",
      "two words",
      ""
    ]);
  });

  it("says in one line that the app was moved and exits 127", () => {
    const { plan } = tempPlan();
    writeTerminalCommand({
      ...plan,
      script: plan.script.replace(/^node=.*$/m, "node='/nope/node'")
    });
    const run = spawnSync(plan.file, [], { encoding: "utf8" });
    expect(run.status).toBe(127);
    expect(run.stderr.trim().split("\n")).toHaveLength(1);
    expect(run.stderr).toContain("moved or removed");
  });

  it("rewrites its own script when the app moved, and only then", () => {
    const { plan, facts, root } = tempPlan();
    writeTerminalCommand(plan);
    expect(writeTerminalCommand(plan)).toBe(false);
    const moved = path.join(root, "Elsewhere.app", "Contents", "Resources");
    const next = planTerminalCommand(macFacts(moved, facts.home))[0]!;
    expect(writeTerminalCommand(next)).toBe(true);
    expect(readFileSync(plan.file, "utf8")).toBe(next.script);
  });

  it("leaves another program's file alone", () => {
    const { plan } = tempPlan();
    mkdirSync(path.dirname(plan.file), { recursive: true });
    writeFileSync(plan.file, "#!/bin/sh\necho theirs\n");
    expect(writeTerminalCommand(plan)).toBe(false);
    expect(readFileSync(plan.file, "utf8")).toBe("#!/bin/sh\necho theirs\n");
  });

  it("leaves a link the user made alone, even one to a script of ours", () => {
    const { plan, root } = tempPlan();
    const target = path.join(root, "own-copy");
    writeFileSync(target, `# ${TERMINAL_COMMAND_MARKER}\n`);
    mkdirSync(path.dirname(plan.file), { recursive: true });
    symlinkSync(target, plan.file);
    expect(writeTerminalCommand(plan)).toBe(false);
    expect(lstatSync(plan.file).isSymbolicLink()).toBe(true);
  });

  it("does not create the Windows command folder", () => {
    const { plan } = tempPlan();
    expect(writeTerminalCommand({ ...plan, createFolder: false })).toBe(false);
  });
});

describe.skipIf(process.platform === "win32")("the command inside the Mac app", () => {
  const launcher = fileURLToPath(new URL("../../../swift-gui/launcher/mokun", import.meta.url));

  it("finds the app's own Node through a chain of links", () => {
    const root = makeTempDirSync("terminal-launcher-");
    const resources = path.join(root, "Linden hof.app", "Resources");
    mkdirSync(resources, { recursive: true });
    copyFileSync(launcher, path.join(resources, "mokun"));
    writeFileSync(path.join(resources, "node"), '#!/bin/sh\nprintf "%s|" "$@"\n', { mode: 0o755 });
    symlinkSync(path.join(resources, "mokun"), path.join(root, "first"));
    symlinkSync("first", path.join(root, "second"));
    const run = spawnSync(path.join(root, "second"), ["-p", "zwei Worte"], { encoding: "utf8" });
    const cli = path.join(realpathSync(resources), "runtime", "host-dist", "bin.js");
    expect(run.stdout).toBe(`${cli}|-p|zwei Worte|`);
  });
});
