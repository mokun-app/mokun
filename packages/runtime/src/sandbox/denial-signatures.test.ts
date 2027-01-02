import fs from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";
import { deniedRepositoryFolder } from "./denial-targets.js";
import {
  deniedResourceOf,
  isSeatbeltDenialLine,
  showsSandboxDenial,
  storePlaceholderNote,
  WITHHELD_LAUNCH_REFUSAL
} from "./denial-signatures.js";
import { sandboxEscalateHint } from "./escalate-guidance.js";
import { inSandboxSwitchNote, withInSandboxSwitch } from "./in-sandbox-switches.js";
import type { ShellContainment } from "./types.js";

const seatbelt = (offline: boolean): ShellContainment => ({ helper: "sandbox-exec", offline });
const bwrap = (offline: boolean): ShellContainment => ({ helper: "bwrap", offline });
const srtWin = (offline: boolean): ShellContainment => ({ helper: "srt-win", offline });

const BWRAP_FILESYSTEM = [
  "touch: cannot touch '/home/demo/notes.txt': Read-only file system",
  "Error: EROFS: read-only file system, open '/home/demo/projects/other/out.json'"
];
const WINDOWS_FILESYSTEM = [
  "Access is denied.",
  "Error: EACCES: permission denied, open 'C:\\Users\\demo\\Documents\\out.txt'",
  "Error: EACCES: operation failed, mkdir 'C:\\Users\\demo\\Documents\\build'"
];
const OFFLINE_NETWORK = [
  "npm error code EAI_AGAIN\nnpm error getaddrinfo EAI_AGAIN registry.example.test",
  "curl: (6) Could not resolve host: example.test",
  "ssh: Could not resolve hostname git.example.test: Temporary failure in name resolution",
  "Error: getaddrinfo ENOTFOUND api.example.test",
  "Error: connect ENETUNREACH 203.0.113.7:443",
  "Error: connect EHOSTUNREACH 203.0.113.7:443",
  "curl: (7) Failed to connect to example.test port 443: Network is unreachable",
  "Error: connect EACCES 203.0.113.7:443",
  "An attempt was made to access a socket in a way forbidden by its access permissions.",
  "curl: (56) CONNECT tunnel failed, response 403"
];
const NOT_A_DENIAL = [
  "Error: connect ECONNREFUSED 127.0.0.1:5173",
  "Error: ETIMEDOUT: connection timed out",
  "FAIL src/app.test.ts\n  ✗ renders the sidebar (3 ms)\n\nExpected: 2 received: 3",
  "(no output)",
  ""
];

describe("showsSandboxDenial", () => {
  it("keeps the Seatbelt signatures: plain permission denied and connect EPERM", () => {
    const containment = seatbelt(true);
    expect(showsSandboxDenial(containment, "permission denied while trying to connect")).toBe(true);
    expect(showsSandboxDenial(containment, "Error: connect EPERM 127.0.0.1:5432")).toBe(true);
    for (const output of NOT_A_DENIAL) expect(showsSandboxDenial(containment, output)).toBe(false);
  });

  it.each([
    ["bwrap", bwrap(false), BWRAP_FILESYSTEM],
    ["srt-win", srtWin(false), WINDOWS_FILESYSTEM]
  ])("recognizes %s filesystem denials online and offline", (_name, online, outputs) => {
    for (const output of outputs) {
      expect(showsSandboxDenial(online, output), output).toBe(true);
      expect(showsSandboxDenial({ ...online, offline: true }, output), output).toBe(true);
    }
  });

  it("reads Go's failed certificate check as a Seatbelt denial, online too", () => {
    const output =
      'go: example.org/mod@v1.0.0: Get "https://proxy.golang.org/example.org/mod/@v/v1.0.0.info": tls: failed to verify certificate: x509: OSStatus -26276';
    expect(showsSandboxDenial(seatbelt(false), output)).toBe(true);
    expect(showsSandboxDenial(bwrap(false), output)).toBe(false);
  });

  it("reads .NET's failed certificate check as a Seatbelt denial and leads with the audit switch", () => {
    const restore = [
      "Determining projects to restore...",
      "CSSM_ModuleLoad(): One or more parameters passed to a function were not valid.",
      "/w/src/App/App.csproj : error NU1900: Warning As Error: Error occurred while getting package vulnerability data: Unable to load the service index for source https://api.nuget.org/v3/index.json."
    ].join("\n");
    const build =
      "/w/src/App.Tests/App.Tests.csproj : error NU1900: Warning As Error: Error occurred while getting package vulnerability data: Unable to load the service index for source https://api.nuget.org/v3/index.json. [TargetFramework=net10.0]";
    const download = "/w/src/Bench/Bench.csproj : error NU1301:   bad certificate format";
    for (const output of [restore, build, download]) {
      expect(showsSandboxDenial(seatbelt(false), output), output).toBe(true);
      expect(showsSandboxDenial(bwrap(false), output), output).toBe(false);
    }
    const hint = sandboxEscalateHint("sandbox-exec", { output: build });
    expect(hint.startsWith("NuGet's vulnerability audit")).toBe(true);
    expect(hint).toContain("-p:NuGetAudit=false");
    expect(hint).toContain("Only if that does not work, retry with escalate=true");
    // A package that must be downloaded has no in-sandbox fix: plain escalate.
    expect(sandboxEscalateHint("sandbox-exec", { output: download })).not.toContain("NuGetAudit");
  });

  it("reads the closed simulator services as a Seatbelt denial and names the escalate route", () => {
    const output = [
      "[-[SimDiskImageManager init]:226] ERROR : Could not kickstart simdiskimaged; SimDiskImageManager services will not be available",
      '2026-01-02 10:00:00.000 xcodebuild[1:2] Error Domain=NSPOSIXErrorDomain Code=61 "Connection refused" UserInfo={NSLocalizedDescription=CoreSimulatorService connection became invalid.  Simulator services will no longer be available.}'
    ].join("\n");
    expect(showsSandboxDenial(seatbelt(false), output)).toBe(true);
    expect(showsSandboxDenial(bwrap(false), output)).toBe(false);
    const hint = sandboxEscalateHint("sandbox-exec", { output });
    expect(hint).toContain("iOS simulator services are closed");
    expect(hint).toContain("escalate=true");
    // One escalate instruction, not the generic sentence beside the specific one.
    expect(hint).not.toContain("Retry with escalate=true to leave the sandbox");
  });

  it("reads a nested sandbox_apply refusal as a Seatbelt denial", () => {
    const output =
      "error: 'demo': Invalid manifest\nsandbox-exec: sandbox_apply: Operation not permitted";
    expect(showsSandboxDenial(seatbelt(false), output)).toBe(true);
    expect(showsSandboxDenial(bwrap(false), output)).toBe(false);
  });

  it("does not read one adapter's filesystem texts as another's denial", () => {
    for (const output of BWRAP_FILESYSTEM)
      expect(showsSandboxDenial(seatbelt(false), output)).toBe(false);
    expect(showsSandboxDenial(bwrap(false), "Access is denied.")).toBe(false);
    expect(showsSandboxDenial(srtWin(false), BWRAP_FILESYSTEM[0]!)).toBe(false);
  });

  it.each([
    ["sandbox-exec", seatbelt],
    ["bwrap", bwrap],
    ["srt-win", srtWin]
  ])("recognizes offline network denials under %s only while offline", (_name, make) => {
    for (const output of OFFLINE_NETWORK) {
      expect(showsSandboxDenial(make(true), output), output).toBe(true);
    }
    for (const output of OFFLINE_NETWORK.filter((text) => !text.includes("EACCES"))) {
      expect(showsSandboxDenial(make(false), output), output).toBe(false);
    }
  });

  it("matches error codes on word boundaries", () => {
    expect(showsSandboxDenial(bwrap(true), "token ENOTFOUNDRY seen")).toBe(false);
    expect(showsSandboxDenial(bwrap(true), "XEROFS")).toBe(false);
  });

  it("never blames the sandbox for a refused connection, a timeout or an ordinary failure", () => {
    for (const containment of [seatbelt(true), bwrap(true), srtWin(true)]) {
      for (const output of NOT_A_DENIAL) {
        expect(showsSandboxDenial(containment, output), output).toBe(false);
      }
    }
  });

  it("counts the spawn plan's refusal of an application launch only under Seatbelt", () => {
    expect(showsSandboxDenial(seatbelt(true), WITHHELD_LAUNCH_REFUSAL)).toBe(true);
    expect(showsSandboxDenial(bwrap(true), WITHHELD_LAUNCH_REFUSAL)).toBe(false);
    expect(showsSandboxDenial(srtWin(true), WITHHELD_LAUNCH_REFUSAL)).toBe(false);
  });

  it("counts an application bundle that aborted under a script, and no other abort", () => {
    const bundle = "/Users/demo/Library/Caches/tool/Demo Browser.app/Contents/MacOS/Demo Browser";
    for (const output of [
      `<launching> ${bundle} --headless\n<process did exit: exitCode=null, signal=SIGABRT>`,
      `Command '['${bundle}']' died with <Signals.SIGABRT: 6>.`,
      `run.sh: line 3: 4242 Abort trap: 6           "${bundle}" --version`
    ]) {
      expect(showsSandboxDenial(seatbelt(true), output), output).toBe(true);
      expect(showsSandboxDenial(bwrap(true), output), output).toBe(false);
    }
    for (const output of [
      "./build/solver: died with <Signals.SIGABRT: 6>",
      `<launching> ${bundle}\n<process did exit: exitCode=1, signal=null>`
    ]) {
      expect(showsSandboxDenial(seatbelt(true), output), output).toBe(false);
    }
  });

  it("reads a long output line without a bundle path in linear time", () => {
    const output = `Abort trap: 6\n${"x".repeat(100_000)}.app/Contents`;
    expect(showsSandboxDenial(seatbelt(true), output)).toBe(false);
  });

  it("names a page-viewing tool next to a refused launch only when it is offered", () => {
    const hint = (offered?: string[]): string =>
      sandboxEscalateHint("sandbox-exec", {
        output: WITHHELD_LAUNCH_REFUSAL,
        ...(offered ? { offeredTools: new Set(offered) } : {})
      });
    expect(hint(["workspace_browser_verify", "shell_exec"])).toContain(
      "`workspace_browser_verify`"
    );
    expect(hint(["shell_exec"])).not.toContain("workspace_browser_verify");
    expect(hint()).not.toContain("`browser`");
    expect(hint(["browser"])).toContain("escalate=true");
  });
});

describe("Windows Store placeholder denials", () => {
  const forward =
    "/usr/bin/bash: line 4: /c/Users/demo/AppData/Local/Microsoft/WindowsApps/python3: Permission denied";
  const backslash =
    "bash: C:\\Users\\demo\\AppData\\Local\\Microsoft\\WindowsApps\\python3.exe: Permission denied";

  it("are not sandbox denials, and are named as placeholders", () => {
    for (const out of [forward, backslash]) {
      expect(showsSandboxDenial(srtWin(false), out)).toBe(false);
      expect(storePlaceholderNote(out)).toMatch(/Windows Store placeholder/);
    }
  });

  it("leave a real denial on another line in force", () => {
    const out = `${forward}\ncp: cannot create /c/Users/demo/x: Permission denied`;
    expect(showsSandboxDenial(srtWin(false), out)).toBe(true);
  });

  it("add no note to an ordinary permission denial", () => {
    expect(storePlaceholderNote("cp: /c/Users/demo/x: Permission denied")).toBe("");
  });
});

describe("sandboxEscalateHint", () => {
  it("keeps the neutral core for every adapter and without one", () => {
    for (const helper of [undefined, "sandbox-exec", "bwrap", "srt-win"] as const) {
      const hint = sandboxEscalateHint(helper);
      expect(hint).toMatch(/writes stay in the workspace, temp folders and toolchain caches/);
      expect(hint).toMatch(/credential folders such as ~\/\.ssh are hidden/);
      expect(hint).toMatch(/outbound network reaches at most the package registries/);
      expect(hint).toMatch(/Retry with escalate=true/);
      expect(hint).toMatch(/do not treat the shell tool as unavailable/);
    }
  });

  it("names only the adapter's own restrictions", () => {
    expect(sandboxEscalateHint()).not.toMatch(/`open`|read-only|sandbox account/);
    expect(sandboxEscalateHint("sandbox-exec")).toMatch(/`open`/);
    expect(sandboxEscalateHint("bwrap")).toMatch(/read-only/);
    expect(sandboxEscalateHint("bwrap")).not.toMatch(/`open`/);
    expect(sandboxEscalateHint("srt-win")).toMatch(/separate sandbox account/);
    expect(sandboxEscalateHint("srt-win")).not.toMatch(/`open`|read-only/);
  });
});

describe("sandboxEscalateHint fetch steer", () => {
  const offered = new Set(["web_fetch", "download_file", "shell_exec"]);

  it("steers a denied curl or wget to the offered fetch tools before escalate", () => {
    for (const command of [
      "curl -sL https://example.test/a.zip -o a.zip",
      "cd out && wget https://example.test/a.zip"
    ]) {
      const hint = sandboxEscalateHint("sandbox-exec", { command, offeredTools: offered });
      expect(hint).toContain("`web_fetch` / `download_file`");
      expect(hint.indexOf("web_fetch")).toBeLessThan(hint.indexOf("escalate=true"));
    }
  });

  it("names only the fetch tools that are offered", () => {
    const hint = sandboxEscalateHint("bwrap", {
      command: "curl https://example.test",
      offeredTools: new Set(["web_fetch"])
    });
    expect(hint).toContain("`web_fetch`");
    expect(hint).not.toContain("download_file");
  });

  it("stays silent for other commands, no offered set, or none of the two offered", () => {
    const plain = sandboxEscalateHint("sandbox-exec");
    expect(
      sandboxEscalateHint("sandbox-exec", { command: "git push", offeredTools: offered })
    ).toBe(plain);
    expect(sandboxEscalateHint("sandbox-exec", { command: "curl https://example.test" })).toBe(
      plain
    );
    expect(
      sandboxEscalateHint("sandbox-exec", {
        command: "curl https://example.test",
        offeredTools: new Set(["shell_exec"])
      })
    ).toBe(plain);
  });
});

describe("nested repository denial guidance", () => {
  function seed(): string {
    const root = fs.realpathSync(makeTempDirSync("mokun-denial-repo-"));
    fs.mkdirSync(path.join(root, "src", "lib", ".git", "hooks"), { recursive: true });
    fs.mkdirSync(path.join(root, "docs"));
    return root;
  }

  it("names the folder a denied move or delete holds a repository in", () => {
    const root = seed();
    expect(deniedRepositoryFolder("mv: rename src to lib/src: Operation not permitted", root)).toBe(
      "src"
    );
    expect(deniedRepositoryFolder("rm: src/lib/.git: Operation not permitted", root)).toBe(
      "src/lib/.git"
    );
    expect(deniedRepositoryFolder("mv: rename docs to x: Operation not permitted", root)).toBe(
      undefined
    );
    expect(deniedRepositoryFolder("src is a folder", root)).toBeUndefined();
  });

  it("says what still happened when git could not write its config", () => {
    const hint = sandboxEscalateHint("sandbox-exec", {
      output:
        "error: could not write config file .git/config: Operation not permitted\nSwitched to a new branch 'feature'"
    });
    expect(hint).toContain("was not held back");
    expect(hint).toContain("that one git command again with escalate=true");
    // An author identity goes on the commit, not into a config the sandbox keeps closed.
    expect(hint).toContain("git -c user.name=");
    expect(
      sandboxEscalateHint("sandbox-exec", { output: "mkdir: docs/x: Operation not permitted" })
    ).not.toContain(".git/config");
  });

  it("adds the reason and the way out to the escalate hint", () => {
    const root = seed();
    const hint = sandboxEscalateHint("sandbox-exec", {
      cwd: root,
      output: "mv: rename src to lib/src: Operation not permitted"
    });
    expect(hint).toContain("`src` holds a git repository");
    expect(hint).toContain("escalate=true");
    expect(
      sandboxEscalateHint("sandbox-exec", {
        cwd: root,
        output: "mkdir: docs/x: Operation not permitted"
      })
    ).not.toContain("git repository");
  });
});

describe("Seatbelt and ssh key texts", () => {
  const eperm = "touch: /Users/demo/other/notes.txt: Operation not permitted";

  it("reads Seatbelt's EPERM as a filesystem denial under sandbox-exec only", () => {
    expect(showsSandboxDenial(seatbelt(false), eperm)).toBe(true);
    expect(showsSandboxDenial(bwrap(false), eperm)).toBe(false);
    expect(showsSandboxDenial(srtWin(false), eperm)).toBe(false);
  });

  it.each([
    'Load key "/home/demo/.ssh/id_demo": No such file or directory',
    'Load key "/home/demo/.ssh/id_demo": Operation not permitted'
  ])("reads %j as a credential denial under any containment", (output) => {
    expect(deniedResourceOf(output)).toBe("credential");
    expect(showsSandboxDenial(bwrap(false), output)).toBe(true);
  });

  it("knows a bare denial line", () => {
    expect(isSeatbeltDenialLine("x.sh:1: operation not permitted: /dev/null")).toBe(true);
    expect(isSeatbeltDenialLine("hello")).toBe(false);
  });
});

describe("denial shapes of other clients", () => {
  it.each([
    ["socket.gaierror: [Errno 8] nodename nor servname provided, or not known", "network"],
    ['Exception in thread "main" java.net.UnknownHostException: repo.example.test', "network"],
    ["dial tcp: lookup proxy.example.test: no such host", "network"],
    ["dial tcp: lookup proxy.example.test on 127.0.0.53:53: no such host", "network"],
    ["npm error tunneling socket could not be established, statusCode=403", "network"],
    [
      "ProxyError('Cannot connect to proxy.', OSError('Tunnel connection failed: 403 Forbidden'))",
      "network"
    ],
    ["TypeError: fetch failed\n  Proxy response (403) !== 200 when HTTP Tunneling", "network"],
    [
      "fatal: unable to access 'https://x.test/r.git/': Received HTTP code 403 from proxy after CONNECT",
      "network"
    ],
    [
      "fatal: could not read Username for 'https://git.example.test': terminal prompts disabled",
      "credential"
    ],
    [
      "fatal: could not read Username for 'https://git.example.test': Device not configured",
      "credential"
    ],
    [
      "ERROR:  While executing gem ... (Gem::FilePermissionError)\n    You don't have write permissions for the /Library/Ruby/Gems/2.6.0 directory.",
      "filesystem"
    ]
  ] as const)("reads %j as a %s denial", (output, denied) => {
    expect(deniedResourceOf(output)).toBe(denied);
  });

  it("counts a network shape only offline, the others under any containment", () => {
    const network = "dial tcp: lookup proxy.example.test: no such host";
    expect(showsSandboxDenial(seatbelt(true), network)).toBe(true);
    expect(showsSandboxDenial(seatbelt(false), network)).toBe(false);
    const credential =
      "fatal: could not read Username for 'https://x.test': terminal prompts disabled";
    expect(showsSandboxDenial(seatbelt(false), credential)).toBe(true);
    expect(
      showsSandboxDenial(
        bwrap(false),
        "You don't have write permissions for the /var/lib/gems directory."
      )
    ).toBe(true);
  });

  it("keeps ordinary failures out", () => {
    for (const output of [
      ...NOT_A_DENIAL,
      "fatal: could not read Username for 'x': invalid",
      "Proxy response (200)"
    ]) {
      expect(deniedResourceOf(output), output).toBeUndefined();
    }
  });
});

describe("escalate hint notes keyed on the denied path", () => {
  it("names the workspace-local setting for a toolchain home the shell may not write", () => {
    const cases: [string, string][] = [
      [
        "Error: EACCES: permission denied, mkdir '/Users/demo/.cache/node/corepack/v1'",
        "COREPACK_HOME"
      ],
      [
        "error: failed to create directory `/Users/demo/.local/share/uv/python`: Operation not permitted",
        "UV_PYTHON_INSTALL_DIR"
      ],
      [
        "EACCES: permission denied, mkdir '/Users/demo/Library/Caches/ms-playwright/chromium'",
        "PLAYWRIGHT_BROWSERS_PATH"
      ],
      [
        "[Errno 1] Operation not permitted: '/Users/demo/Library/Caches/pypoetry/virtualenvs/app-x'",
        "POETRY_VIRTUALENVS_IN_PROJECT"
      ],
      ["mkdir: /Users/demo/.gem: Operation not permitted", "BUNDLE_PATH"]
    ];
    for (const [output, variable] of cases) {
      expect(sandboxEscalateHint("sandbox-exec", { output }), output).toContain(variable);
    }
  });

  it("stays silent when the denied path is elsewhere, even if the command names the tool", () => {
    const hint = sandboxEscalateHint("sandbox-exec", {
      command: "corepack enable",
      output: "mkdir: /Users/demo/notes: Operation not permitted"
    });
    expect(hint).not.toMatch(/COREPACK_HOME|no escalate needed/);
  });

  it("keeps an Xcode build whose macros failed inside the sandbox", () => {
    const output = [
      "CoreSimulatorService connection became invalid.",
      "Dock.swift:5:13: error: external macro implementation type 'DemoMacros.DemoMacro' could not be found for macro 'Demo()'; '/Applications/Xcode.app/usr/bin/swift-plugin-server' produced malformed response"
    ].join("\n");
    const hint = sandboxEscalateHint("sandbox-exec", { output, command: "xcodebuild build" });
    expect(hint).toContain("'OTHER_SWIFT_FLAGS=$(inherited) -disable-sandbox'");
    expect(hint).not.toContain("simulator services are closed");
    expect(hint).toContain("Only if that does not work, retry with escalate=true");
  });

  it("leads a nested sandbox refusal with its switch and keeps escalate as the fallback", () => {
    const output =
      "error: 'demo': Invalid manifest\nsandbox-exec: sandbox_apply: Operation not permitted";
    const hint = sandboxEscalateHint("sandbox-exec", { output, command: "swift build" });
    expect(hint.startsWith("The program tried to start its own macOS sandbox")).toBe(true);
    expect(hint).toContain("--disable-sandbox");
    expect(hint).toContain("Only if that does not work, retry with escalate=true");
    expect(hint.indexOf("--disable-sandbox")).toBeLessThan(hint.indexOf("escalate=true"));
    const plain = sandboxEscalateHint("sandbox-exec", {
      output: "mkdir: /x: Operation not permitted"
    });
    expect(plain).not.toContain("--disable-sandbox");
    expect(plain).toContain("Retry with escalate=true");
    expect(sandboxEscalateHint("bwrap", { output })).not.toContain("--disable-sandbox");
  });

  it("points a denied database socket at loopback TCP, on Seatbelt only", () => {
    const output =
      'psql: error: connection to server on socket "/tmp/.s.PGSQL.5432" failed: Operation not permitted';
    expect(sandboxEscalateHint("sandbox-exec", { output })).toContain("127.0.0.1");
    expect(sandboxEscalateHint("bwrap", { output })).not.toContain("127.0.0.1");
    expect(
      sandboxEscalateHint("sandbox-exec", {
        output: "mysql: Can't connect, /tmp/mysql.sock: Operation not permitted"
      })
    ).toContain("127.0.0.1");
  });

  it("explains a git credential-helper failure as a closed credential store", () => {
    const hint = sandboxEscalateHint("sandbox-exec", {
      output: "fatal: could not read Username for 'https://x.test': terminal prompts disabled"
    });
    expect(hint).toContain("credential stores");
    expect(hint).toContain("escalate=true");
  });
});

describe("harness-run commands inside Seatbelt", () => {
  it("adds SwiftPM's switch for its own sandbox, once and only where it applies", () => {
    expect(withInSandboxSwitch(["swift", "build"])).toEqual([
      "swift",
      "build",
      "--disable-sandbox"
    ]);
    expect(withInSandboxSwitch(["/usr/bin/swift", "test", "--filter", "X"])).toEqual([
      "/usr/bin/swift",
      "test",
      "--disable-sandbox",
      "--filter",
      "X"
    ]);
    expect(withInSandboxSwitch(["swift", "build", "--disable-sandbox"])).toEqual([
      "swift",
      "build",
      "--disable-sandbox"
    ]);
    expect(withInSandboxSwitch(["swift", "--version"])).toEqual(["swift", "--version"]);
    expect(withInSandboxSwitch(["cargo", "build"])).toEqual(["cargo", "build"]);
  });

  it("keeps a .NET build on one MSBuild node unless it names its own count", () => {
    expect(withInSandboxSwitch(["dotnet", "test", "App.sln", "--no-restore"])).toEqual([
      "dotnet",
      "test",
      "-m:1",
      "App.sln",
      "--no-restore"
    ]);
    expect(withInSandboxSwitch(["dotnet", "build", "/m:2"])).toEqual(["dotnet", "build", "/m:2"]);
    expect(withInSandboxSwitch(["dotnet", "--info"])).toEqual(["dotnet", "--info"]);
  });
});

describe("a contained command that would hang without its switch", () => {
  it("tells a dotnet build without -m:1 why it would wait forever", () => {
    const note = inSandboxSwitchNote(
      "sandbox-exec",
      "cd src && MSBUILDDISABLENODEREUSE=1 dotnet test App.Tests.csproj --filter Ledger | tail -20"
    );
    expect(note).toContain("-m:1");
    expect(note).toContain("/tmp");
  });

  it("says nothing once the build runs on one node, or outside Seatbelt", () => {
    expect(inSandboxSwitchNote("sandbox-exec", "dotnet build -m:1 App.csproj")).toBe("");
    expect(inSandboxSwitchNote("sandbox-exec", "dotnet build -maxcpucount:1")).toBe("");
    expect(inSandboxSwitchNote("sandbox-exec", "dotnet --list-sdks; swift build")).toBe("");
    expect(inSandboxSwitchNote("bwrap", "dotnet build App.csproj")).toBe("");
    expect(inSandboxSwitchNote("sandbox-exec", "grep -r 'dotnet build' docs")).toBe("");
  });
});

describe("one escalate instruction per denial", () => {
  it("leaves out the generic escalate sentence when a specific note already decided it", () => {
    const hint = sandboxEscalateHint("sandbox-exec", {
      output: "cat: .env: Operation not permitted",
      cwd: "/tmp/demo",
      facts: { credentialFiles: [], hosts: [] }
    });
    expect(hint).toContain("is a credential file");
    expect(hint).not.toContain("to leave the sandbox after a permission prompt — e.g. git push");
    expect(hint.match(/escalate=true/g)).toHaveLength(1);
  });

  it("keeps the generic sentence for a plain denial", () => {
    const hint = sandboxEscalateHint("sandbox-exec", {
      output: "mkdir: /x: Operation not permitted"
    });
    expect(hint).toContain("Retry with escalate=true to leave the sandbox");
  });
});

describe("Schannel failures under the Windows sandbox", () => {
  const SCHANNEL: [string, string, string] = [
    "curl: (35) schannel: AcquireCredentialsHandle failed: SEC_E_NO_CREDENTIALS (0x8009030E) - No credentials are available in the security package",
    "SEC_E_NO_CREDENTIALS",
    "System.ComponentModel.Win32Exception (0x8009030E): No credentials are available in the security package"
  ];

  it("counts a Schannel failure under srt-win only, online or offline, never as a network denial", () => {
    for (const output of SCHANNEL) {
      expect(deniedResourceOf(output), output).toBe("service");
      expect(showsSandboxDenial(srtWin(false), output), output).toBe(true);
      expect(showsSandboxDenial(srtWin(true), output), output).toBe(true);
      expect(showsSandboxDenial(seatbelt(false), output), output).toBe(false);
      expect(showsSandboxDenial(bwrap(false), output), output).toBe(false);
    }
  });

  it("keeps the Seatbelt service shapes off srt-win", () => {
    const output = "x509: OSStatus -26276";
    expect(showsSandboxDenial(seatbelt(false), output)).toBe(true);
    expect(showsSandboxDenial(srtWin(false), output)).toBe(false);
  });

  it("says why Windows TLS fails, offers clients with their own TLS and keeps escalate as the fallback", () => {
    const hint = sandboxEscalateHint("srt-win", {
      command: "curl.exe -O https://example.test/a.zip",
      output: SCHANNEL[0],
      offeredTools: new Set(["web_fetch", "download_file"])
    });
    expect(hint).toContain("Schannel");
    expect(hint).toContain("Python, Node, git");
    expect(hint).toContain("CURL_SSL_BACKEND=openssl");
    expect(hint).toContain("`web_fetch` / `download_file`");
    expect(hint).toContain("Only if that does not work, retry with escalate=true");
    expect(hint).not.toContain("e.g. git push over SSH");
  });

  it("steers a non-curl Schannel client to the fetch tools only when they are offered", () => {
    const input = { command: "Invoke-WebRequest https://example.test", output: SCHANNEL[2] };
    expect(sandboxEscalateHint("srt-win", input)).not.toContain("web_fetch");
    expect(
      sandboxEscalateHint("srt-win", { ...input, offeredTools: new Set(["web_fetch"]) })
    ).toContain("`web_fetch`");
  });

  it("adds no Schannel note under another adapter and describes the Windows account truthfully", () => {
    expect(sandboxEscalateHint("sandbox-exec", { output: SCHANNEL[0] })).not.toContain(
      "Schannel TLS"
    );
    const facts = sandboxEscalateHint("srt-win");
    expect(facts).toMatch(
      /reads the user's profile only when the sandbox setup granted that \(credential stores never\)/
    );
    expect(facts).toMatch(/Schannel\) cannot make HTTPS requests/);
  });
});

describe("R package library that the shell may not write", () => {
  const rLine = (lib: string) =>
    `Warning in install.packages("jsonlite") :\n  'lib = "${lib}"' is not writable\nError in install.packages("jsonlite") : unable to install packages`;

  it.each([
    "C:/Users/demo/AppData/Local/R/win-library/4.5",
    "/Users/demo/Library/R/arm64/4.5/library",
    "/home/demo/R/x86_64-pc-linux-gnu-library/4.5"
  ])("names the project library for %s, without an escalate", (lib) => {
    const output = rLine(lib);
    for (const helper of ["srt-win", "sandbox-exec", "bwrap"] as const) {
      expect(showsSandboxDenial({ helper, offline: false }, output)).toBe(true);
      const hint = sandboxEscalateHint(helper, { output });
      expect(hint).toContain("no escalate needed");
      expect(hint).toContain("renv::init()");
      expect(hint).toContain("R_LIBS_USER");
    }
  });

  it("reads a library path with backslashes too", () => {
    const output = rLine("C:\\Users\\demo\\AppData\\Local\\R\\win-library\\4.5");
    expect(sandboxEscalateHint("srt-win", { output })).toContain("R_LIBS_USER");
  });

  it("leaves a non-R 'is not writable' line alone", () => {
    const output = "error: /Users/demo/notes.txt is not writable";
    expect(showsSandboxDenial(seatbelt(false), output)).toBe(false);
    expect(sandboxEscalateHint("sandbox-exec", { output })).not.toContain("renv");
    const other = "error: 'dir = \"/Users/demo/Library/R/4.5/library\"' is not writable";
    expect(sandboxEscalateHint("sandbox-exec", { output: other })).not.toContain("renv");
  });

  it("reads one line that repeats the Store folder in linear time", () => {
    const start = performance.now();
    storePlaceholderNote("\\\\Microsoft\\\\WindowsApps\\\\".repeat(10_000));
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
