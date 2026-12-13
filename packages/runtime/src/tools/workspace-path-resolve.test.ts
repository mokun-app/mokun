import path from "node:path";
import { describe, expect, it } from "vitest";

import { resolveWorkspaceToolPath, toWorkspaceRelativePath } from "./workspace-path-resolve.js";

const ROOT = "/Users/dev/project";

describe("resolveWorkspaceToolPath", () => {
  it("relativizes absolute paths under the workspace instead of nesting them", () => {
    const abs = path.join(ROOT, "prisma/schema.prisma");
    expect(resolveWorkspaceToolPath(abs, ROOT)).toEqual({
      kind: "inside",
      relative: "prisma/schema.prisma"
    });
    expect(toWorkspaceRelativePath(abs, ROOT)).toBe("prisma/schema.prisma");
  });

  it("does not strip a leading slash into a Users/… nest", () => {
    const abs = `${ROOT}/prisma/schema-new.prisma`;
    const resolved = resolveWorkspaceToolPath(abs, ROOT);
    expect(resolved.kind).toBe("inside");
    if (resolved.kind === "inside") {
      expect(resolved.relative).toBe("prisma/schema-new.prisma");
      expect(resolved.relative.startsWith("Users/")).toBe(false);
    }
  });

  it("keeps true outside absolutes absolute", () => {
    expect(resolveWorkspaceToolPath("/tmp/outside.txt", ROOT)).toEqual({
      kind: "outside",
      absolute: "/tmp/outside.txt"
    });
    expect(toWorkspaceRelativePath("/etc/hosts", ROOT)).toBe("/etc/hosts");
  });

  it("leaves ordinary relative paths alone", () => {
    expect(resolveWorkspaceToolPath("src/app/page.tsx", ROOT)).toEqual({
      kind: "inside",
      relative: "src/app/page.tsx"
    });
    expect(resolveWorkspaceToolPath("./Plan.MD", ROOT)).toEqual({
      kind: "inside",
      relative: "Plan.MD"
    });
  });

  it("treats the workspace root itself as inside", () => {
    expect(resolveWorkspaceToolPath(ROOT, ROOT)).toEqual({
      kind: "inside",
      relative: "."
    });
  });

  it("normalizes dot segments in relative inputs", () => {
    expect(resolveWorkspaceToolPath("src/../lib//a.ts", ROOT)).toEqual({
      kind: "inside",
      relative: "lib/a.ts"
    });
    expect(resolveWorkspaceToolPath("a/..", ROOT)).toEqual({ kind: "inside", relative: "." });
  });

  it("classifies a relative path that climbs above the root as outside", () => {
    expect(resolveWorkspaceToolPath("../../Documents", ROOT)).toEqual({
      kind: "outside",
      absolute: path.resolve(ROOT, "../../Documents").split(path.sep).join("/")
    });
    expect(resolveWorkspaceToolPath("src/../../secret.txt", ROOT)).toEqual({
      kind: "outside",
      absolute: "/Users/dev/secret.txt"
    });
    expect(resolveWorkspaceToolPath("..", ROOT).kind).toBe("outside");
    expect(toWorkspaceRelativePath("../x", ROOT)).toBe("/Users/dev/x");
  });

  it("keeps names that merely start with two dots inside", () => {
    expect(resolveWorkspaceToolPath("..hidden/a", ROOT)).toEqual({
      kind: "inside",
      relative: "..hidden/a"
    });
  });
});
