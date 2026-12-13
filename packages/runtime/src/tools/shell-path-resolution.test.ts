import { describe, expect, it } from "vitest";
import os from "node:os";
import path from "node:path";

import {
  buildShellPathContext,
  classifyShellPathLocation,
  collectShellAssignments,
  expandShellPathValue,
  isOutsideOnlyShellCommand,
  looksLikeShellVarReference
} from "./shell-path-resolution.js";

const WORKSPACE = "/Users/me/proj";

describe("shell-path-resolution", () => {
  it("collects chain and leading assignments", () => {
    const env = collectShellAssignments('ENV="$HOME/.config/last30days/.env"\ngrep -q X "$ENV"', {
      HOME: "/Users/me"
    });
    expect(env.ENV).toBe("$HOME/.config/last30days/.env");
    expect(env.HOME).toBe("/Users/me");
  });

  it("expands ~, $HOME, and assignment-indirect $ENV", () => {
    const ctx = buildShellPathContext(
      'ENV="$HOME/.config/last30days/.env"\ncat "$ENV"',
      WORKSPACE,
      { HOME: "/Users/me" }
    );
    expect(expandShellPathValue("~/.config/x", ctx)).toBe(path.join("/Users/me", ".config/x"));
    expect(expandShellPathValue("$ENV", ctx)).toBe("/Users/me/.config/last30days/.env");
    expect(classifyShellPathLocation("$ENV", ctx)).toBe("outside");
  });

  it("resolves a relative path against the cd in effect for its segment", () => {
    const command = "cat a.txt && cd /tmp/fixture-proj && cat b.txt && cd src && cat c.txt";
    const ctx = buildShellPathContext(command, WORKSPACE, { HOME: os.homedir() });
    expect(classifyShellPathLocation("a.txt", ctx, "cat a.txt")).toBe("inside");
    expect(classifyShellPathLocation("b.txt", ctx, "cat b.txt")).toBe("outside");
    expect(classifyShellPathLocation("c.txt", ctx, "cat c.txt")).toBe("outside");
    expect(classifyShellPathLocation("b.txt", ctx)).toBe("inside");
  });

  it("falls back to the workspace when a segment runs in two directories or after an unknown cd", () => {
    const twice = buildShellPathContext("cd /tmp && cat x.txt && cd ~ && cat x.txt", WORKSPACE, {
      HOME: "/Users/me"
    });
    expect(classifyShellPathLocation("x.txt", twice, "cat x.txt")).toBe("inside");
    const unknown = buildShellPathContext("cd /tmp && cd $UNSET && cat y.txt", WORKSPACE);
    expect(classifyShellPathLocation("y.txt", unknown, "cat y.txt")).toBe("inside");
  });

  it("classifies relative paths as inside the workspace", () => {
    const ctx = buildShellPathContext("cat src/foo.ts", WORKSPACE, { HOME: os.homedir() });
    expect(classifyShellPathLocation("src/foo.ts", ctx)).toBe("inside");
    expect(classifyShellPathLocation("/tmp/plan.json", ctx)).toBe("outside");
  });

  it("returns unknown for missing vars and dynamic substitution", () => {
    const ctx = buildShellPathContext('grep X "$NOPE"', WORKSPACE, { HOME: "/Users/me" });
    expect(classifyShellPathLocation("$NOPE", ctx)).toBe("unknown");
    expect(expandShellPathValue("$(pwd)/x", ctx)).toBeNull();
  });

  it("recognizes bare var references as path indirection", () => {
    expect(looksLikeShellVarReference("$ENV")).toBe(true);
    expect(looksLikeShellVarReference("${HOME}")).toBe(true);
    expect(looksLikeShellVarReference("src/foo.ts")).toBe(false);
  });
});

describe("isOutsideOnlyShellCommand", () => {
  const root = "/Users/dev/project";

  it("treats /tmp redirects and /tmp scripts as outside-only", () => {
    expect(isOutsideOnlyShellCommand("cat > /tmp/test.js <<'EOF'\nconsole.log(1)\nEOF", root)).toBe(
      true
    );
    expect(isOutsideOnlyShellCommand("node /tmp/test.js", root)).toBe(true);
  });

  it("rejects in-workspace writes and unknown dynamic paths", () => {
    expect(isOutsideOnlyShellCommand("cat > index.html <<'EOF'\nx\nEOF", root)).toBe(false);
    expect(isOutsideOnlyShellCommand("cat > $(mktemp) <<'EOF'\nx\nEOF", root)).toBe(false);
  });

  it("rejects commands with no classifiable file touch", () => {
    expect(isOutsideOnlyShellCommand("npm test", root)).toBe(false);
    expect(isOutsideOnlyShellCommand("", root)).toBe(false);
  });
});
