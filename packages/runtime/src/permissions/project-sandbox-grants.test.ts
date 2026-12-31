import { mkdirSync, realpathSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { PACKAGE_DOWNLOADS } from "../sandbox/network-policy.js";
import {
  loadProjectSandboxGrants,
  removeProjectSandboxGrants,
  saveProjectSandboxGrants
} from "./project-sandbox-grants.js";
import { createSessionShellGrants } from "./session-shell-grants.js";
import { wideningRule } from "./session-shell-rules.js";

function project() {
  const configDir = makeTempDirSync("mokun-sandbox-grants-config-");
  const root = realpathSync(makeTempDirSync("mokun-sandbox-grants-project-"));
  writeFileSync(path.join(root, ".env"), "DEMO_KEY=placeholder\n");
  writeFileSync(path.join(root, ".env.example"), "DEMO_KEY=\n");
  return { configDir, root, env: path.join(root, ".env") };
}

describe("project sandbox grants", () => {
  it("keeps the package downloads and takes them back", () => {
    const { configDir, root } = project();
    const downloads = { credentialFiles: [], hosts: [PACKAGE_DOWNLOADS] };
    saveProjectSandboxGrants(configDir, root, downloads);
    expect(loadProjectSandboxGrants(configDir, root)).toEqual(downloads);
    removeProjectSandboxGrants(configDir, root, downloads);
    expect(loadProjectSandboxGrants(configDir, root).hosts).toEqual([]);
  });

  it("keeps a widening for its project only, merged with what it held", () => {
    const { configDir, root, env } = project();
    const other = realpathSync(makeTempDirSync("mokun-sandbox-grants-other-"));
    saveProjectSandboxGrants(configDir, root, { credentialFiles: [env], hosts: [] });
    saveProjectSandboxGrants(configDir, root, {
      credentialFiles: [],
      hosts: ["Events.Example.org"]
    });
    expect(loadProjectSandboxGrants(configDir, root)).toEqual({
      credentialFiles: [env],
      hosts: ["events.example.org"]
    });
    expect(loadProjectSandboxGrants(configDir, other)).toEqual({ credentialFiles: [], hosts: [] });
  });

  it("drops what may not open: a file outside the project, a template, a gone file, a bad host", () => {
    const { configDir, root, env } = project();
    const outside = makeTempDirSync("mokun-sandbox-grants-outside-");
    writeFileSync(path.join(outside, ".env"), "DEMO_KEY=placeholder\n");
    mkdirSync(path.join(root, "api"));
    saveProjectSandboxGrants(configDir, root, {
      credentialFiles: [
        env,
        path.join(outside, ".env"),
        path.join(root, ".env.example"),
        path.join(root, "api", ".env")
      ],
      hosts: [
        "events.example.org",
        "evil.example/x",
        "-bad.example",
        "",
        "localhost",
        "10.0.0.1",
        "169.254.169.254",
        "printer.local",
        "github.io"
      ]
    });
    expect(loadProjectSandboxGrants(configDir, root)).toEqual({
      credentialFiles: [env],
      hosts: ["events.example.org"]
    });
  });

  it("drops a granted file whose link now points at another credential file", () => {
    const { configDir, root, env } = project();
    saveProjectSandboxGrants(configDir, root, { credentialFiles: [env], hosts: [] });
    writeFileSync(path.join(root, ".env.production"), "DEMO_KEY=other\n");
    unlinkSync(env);
    symlinkSync(path.join(root, ".env.production"), env);
    expect(loadProjectSandboxGrants(configDir, root).credentialFiles).toEqual([]);
  });

  it("starts a chat widened by its project and reports each yes that grows it", () => {
    const { env } = project();
    const kept: string[][] = [];
    const grants = createSessionShellGrants({
      projectWidening: { credentialFiles: [env], hosts: [] },
      onWidened: (widening) => kept.push([...widening.credentialFiles, ...widening.hosts])
    });
    expect(grants.widened()).toBe(true);
    expect(grants.granted()).toEqual({ credentialFiles: [env], hosts: [] });
    grants.noteDenied(
      { credentialFiles: [], hosts: ["events.example.org"] },
      "curl -s https://events.example.org"
    );
    grants.remember(wideningRule({ credentialFiles: [], hosts: ["events.example.org"] })!.rule);
    expect(kept).toEqual([[env, "events.example.org"]]);
    // A host no denial of this chat named is not taken from a rule, so nothing is kept for it.
    grants.remember(wideningRule({ credentialFiles: [], hosts: ["other.example.org"] })!.rule);
    expect(kept).toHaveLength(1);
  });
});
