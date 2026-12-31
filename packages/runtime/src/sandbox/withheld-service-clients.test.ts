import fs from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, describe, expect, it } from "vitest";
import { WITHHELD_LAUNCH_REFUSAL } from "./denial-signatures.js";
import { resolveShellSpawnPlan } from "./resolve-shell-spawn-plan.js";
import { WithheldLaunchRefusal } from "./spawn-plan-seatbelt.js";
import { isSandboxExecAvailable } from "./sandbox-platform.js";
import {
  resetShellSandboxRuntimeConfig,
  setShellSandboxRuntimeConfig
} from "./sandbox-runtime-config.js";
import { launchesWithheldServiceClient } from "./withheld-service-clients.js";

function makeBundle(root: string, name: string): string {
  const exe = path.join(root, `${name}.app`, "Contents", "MacOS", name.toLowerCase());
  fs.mkdirSync(path.dirname(exe), { recursive: true });
  fs.writeFileSync(exe, '#!/bin/sh\ntouch "$(dirname "$0")/ran"\n', { mode: 0o755 });
  return exe;
}

describe("launchesWithheldServiceClient", () => {
  const root = makeTempDirSync("withheld-launch-");
  const exe = makeBundle(root, "Fake");
  const bin = path.join(root, "bin");
  fs.mkdirSync(bin);
  fs.symlinkSync(exe, path.join(bin, "fake-cli"));
  fs.writeFileSync(path.join(bin, "magick"), "#!/bin/sh\n", { mode: 0o755 });
  const resources = path.join(root, "Other.app", "Contents", "Resources", "bin");
  fs.mkdirSync(resources, { recursive: true });
  fs.writeFileSync(path.join(resources, "tool"), "#!/bin/sh\n", { mode: 0o755 });
  const scope = { cwd: root, pathEnv: `${bin}:/usr/bin` };
  const launches = (command: string, cwd = root): boolean =>
    launchesWithheldServiceClient(command, { ...scope, cwd });

  it("matches an application binary by absolute path, quoted or with arguments", () => {
    expect(launches(`${exe} --headless`)).toBe(true);
    expect(launches(`"${exe}" --screenshot=out.png file:///x`)).toBe(true);
    expect(launches('"/Applications/Demo Studio.app/Contents/MacOS/Demo Studio" --x')).toBe(true);
    expect(launches(`FOO=1 env ${exe}`)).toBe(true);
    expect(launches(`echo hi && ${exe}`)).toBe(true);
    expect(launches(`bash -c '${exe} --x'`)).toBe(true);
  });

  it("matches a relative path, also behind cd", () => {
    expect(launches("./Fake.app/Contents/MacOS/fake")).toBe(true);
    expect(launches("cd Fake.app/Contents && ./MacOS/fake")).toBe(true);
    expect(launches("cd /elsewhere && ./Fake.app/Contents/MacOS/fake", "/")).toBe(true);
  });

  it("matches a PATH symlink into a bundle", () => {
    expect(launches("fake-cli --version")).toBe(true);
  });

  it("follows the shell's PATH lookup: the first existing program, not every folder", () => {
    const bundleFirst = { cwd: root, pathEnv: `${path.dirname(exe)}:/bin:/usr/bin` };
    expect(launchesWithheldServiceClient("ls -la", bundleFirst)).toBe(false);
    expect(launchesWithheldServiceClient("fake --x", bundleFirst)).toBe(true);
  });

  it("matches open and nothing else of the withheld clients", () => {
    expect(launches("open -a Docker")).toBe(true);
    expect(launches("cd app && open https://example.test")).toBe(true);
    expect(launches("grep open README.md")).toBe(false);
  });

  it("reads a here-document as commands only where a shell runs it", () => {
    const script = "python3 - <<'EOF'\nold = 'a'; new = 'b'\nopen(path, 'wb').write(data)\nEOF";
    expect(launches(script)).toBe(false);
    expect(launches(`cd notes && ${script}\nfile list.txt`)).toBe(false);
    expect(launches("cat > notes.md <<'EOF'\nopen questions\nEOF")).toBe(false);
    expect(launches(`${script}\nopen list.txt`)).toBe(true);
    expect(launches("bash <<'EOF'\nopen -a Docker\nEOF")).toBe(true);
    expect(launches("cat <<'EOF' | sh\nopen -a Docker\nEOF")).toBe(true);
    expect(launches("python3 - <<EOF\nprint('$(open -a Docker)')\nEOF")).toBe(true);
  });

  it("leaves ordinary programs and bundle resources alone", () => {
    expect(launches(path.join(bin, "magick") + " in.png out.jpg")).toBe(false);
    expect(launches("magick in.png out.jpg")).toBe(false);
    expect(launches("/opt/homebrew/bin/magick in.png out.jpg")).toBe(false);
    expect(launches(`${path.join(resources, "tool")} --x`)).toBe(false);
    expect(launches(`cat ${exe}`)).toBe(false);
    expect(launches("ls Fake.app/Contents/MacOS")).toBe(false);
  });
});

describe("spawn plan for an application launch under Seatbelt", () => {
  afterEach(() => resetShellSandboxRuntimeConfig());
  const root = makeTempDirSync("withheld-plan-");
  const exe = makeBundle(root, "Fake");
  const plan = (command: string, escalate = false) =>
    resolveShellSpawnPlan({
      command,
      workspaceRoot: root,
      env: { PATH: "/usr/bin:/bin" },
      wrapCommand: (cmd) => cmd,
      transport: "pipe",
      escalate
    });

  it("refuses with the sandbox's containment for every transport, before anything runs", () => {
    if (process.platform !== "darwin" || !isSandboxExecAvailable()) return;
    setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: false });
    let refusal: unknown;
    try {
      plan(`${exe} --headless`);
    } catch (error) {
      refusal = error;
    }
    expect(refusal).toBeInstanceOf(WithheldLaunchRefusal);
    expect((refusal as WithheldLaunchRefusal).message).toBe(WITHHELD_LAUNCH_REFUSAL);
    expect((refusal as WithheldLaunchRefusal).containment).toMatchObject({
      helper: "sandbox-exec",
      offline: true
    });
    expect(fs.existsSync(path.join(path.dirname(exe), "ran"))).toBe(false);
  });

  it("does not intercept an escalated run, a sandbox-off run or an ordinary command", () => {
    if (process.platform !== "darwin" || !isSandboxExecAvailable()) return;
    setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: false });
    expect(plan(`${exe}`, true).sandboxed).toBe(false);
    expect(plan(`${exe}`, true).argv.join(" ")).toContain(exe);
    expect(plan("echo hi").argv[0]).toBe("/usr/bin/sandbox-exec");
    setShellSandboxRuntimeConfig({ mode: "off" });
    expect(plan(`${exe}`).argv.join(" ")).toContain(exe);
  });

  it("judges the authored line of the file transport, whose runner hides the command", () => {
    if (process.platform !== "darwin" || !isSandboxExecAvailable()) return;
    setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: false });
    expect(() =>
      resolveShellSpawnPlan({
        command: "set +e\nsh /tmp/x/command.sh",
        authoredCommand: exe,
        workspaceRoot: root,
        env: { PATH: "/usr/bin" },
        wrapCommand: (cmd) => cmd,
        transport: "file"
      })
    ).toThrow(WithheldLaunchRefusal);
  });
});
