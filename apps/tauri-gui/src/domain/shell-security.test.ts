import { describe, expect, it } from "vitest";
import {
  dockerInfo,
  effectiveShellSettings,
  internetAccessInfo,
  readProjectShellOverrides,
  readShellSettings,
  sandboxStatusLine
} from "./shell-security.js";

const shell = (record: Record<string, unknown>) => readShellSettings(record);

describe("sandboxStatusLine", () => {
  it("says what the mode means on this computer", () => {
    const off = shell({ shellOsSandboxMode: "off" });
    expect(sandboxStatusLine(off, null)).toEqual({
      text: "Commands have full access. Mokun asks before new commands.",
      tone: "warning"
    });
    expect(sandboxStatusLine({ ...off, shellAutoApprove: true }, null)?.text).toBe(
      "Commands have full access."
    );
    const always = shell({ shellOsSandboxMode: "require" });
    expect(sandboxStatusLine(always, { ready: true })?.tone).toBe("good");
    expect(sandboxStatusLine(always, { ready: false })?.text).toMatch(/runs no commands/);
    const prefer = shell({ shellOsSandboxMode: "prefer" });
    expect(sandboxStatusLine(prefer, { ready: false })?.text).toMatch(/asks before new commands/);
  });

  it("claims nothing until the runtime has measured", () => {
    expect(sandboxStatusLine(shell({ shellOsSandboxMode: "require" }), null)).toBeNull();
  });
});

describe("shell settings", () => {
  it("shows the enforced mode whatever is stored", () => {
    const stored = shell({ shellOsSandboxMode: "off" });
    expect(effectiveShellSettings(stored, true).shellOsSandboxMode).toBe("require");
    expect(effectiveShellSettings(stored, false)).toBe(stored);
  });

  it("claims reachable registries only where the sandbox lets them through", () => {
    expect(internetAccessInfo("macos")).toContain("so do services on this computer");
    expect(internetAccessInfo("linux")).toContain("including services on this computer");
    expect(internetAccessInfo("windows")).toContain("including package registries");
  });

  it("offers no Docker access on Windows", () => {
    expect(dockerInfo("windows")).toBeNull();
    expect(dockerInfo("linux")).not.toBe(dockerInfo("macos"));
  });
});

describe("readProjectShellOverrides", () => {
  it("names what each project decided and leaves out projects without a shell switch", () => {
    expect(
      readProjectShellOverrides({
        projects: [
          {
            name: "Lantern",
            workspaceRoot: "/work/lantern",
            switches: { shellOsSandboxMode: "off", shellSandboxFullNetwork: true }
          },
          { name: "Harbor", workspaceRoot: "/work/harbor", switches: { skillsEnabled: false } },
          { name: "Broken" }
        ]
      })
    ).toEqual([
      {
        name: "Lantern",
        workspaceRoot: "/work/lantern",
        summary: "Sandbox off · Internet access on"
      }
    ]);
    expect(readProjectShellOverrides(null)).toEqual([]);
  });
});
