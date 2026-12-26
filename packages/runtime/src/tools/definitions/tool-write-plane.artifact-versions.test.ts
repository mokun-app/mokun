import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { webFetchPageFromContent } from "../web/web-fetch-result.js";
import {
  executeBuiltinTool,
  type BuiltinToolExecutorDeps
} from "./handlers/builtin-tool-executor.js";
import { readArtifactManifest } from "../artifact/artifact-manifest.js";
import { makeTempDirSync } from "@mokun/core/test-support";

const PAGE = "artifacts/bakery/bakery.html";
const ORIGINAL = "<!doctype html><html><body><p>June: 13</p></body></html>";

function deps(root: string): BuiltinToolExecutorDeps {
  return {
    workspaceRoot: root,
    webSearch: {
      search: async () => "",
      fetchUrl: async () => webFetchPageFromContent("", "http://fixture.local")
    }
  };
}

function call(name: string, args: unknown): ProviderToolCall {
  return {
    id: "call-1",
    type: "function",
    function: { name, arguments: JSON.stringify(args) }
  } as ProviderToolCall;
}

async function createdArtifact(): Promise<string> {
  const root = makeTempDirSync("mokun-artifact-versions-");
  await executeBuiltinTool(
    deps(root),
    call("artifact", { action: "create", path: PAGE, content: ORIGINAL })
  );
  return root;
}

describe("artifact versions for writes outside the artifact tools", () => {
  it("keeps the replaced content of an artifact a workspace edit changed", async () => {
    const root = await createdArtifact();
    const abs = path.join(root, PAGE);
    const before = (await readArtifactManifest(abs))!.versions.length;

    await executeBuiltinTool(
      deps(root),
      call("workspace_replace", { path: PAGE, old_string: "June: 13", new_string: "June: 15" })
    );

    const manifest = (await readArtifactManifest(abs))!;
    expect(manifest.versions).toHaveLength(before + 1);
    const version = manifest.versions.at(-1)!;
    expect(version.reason).toBe("workspace_replace");
    expect(readFileSync(path.join(root, version.path), "utf8")).toContain("June: 13");
    expect(readFileSync(abs, "utf8")).toContain("June: 15");
    expect(manifest.quality).toBeUndefined();
  });

  it("adds exactly one version when the artifact tool itself patches", async () => {
    const root = await createdArtifact();
    const abs = path.join(root, PAGE);
    const before = (await readArtifactManifest(abs))!.versions.length;

    await executeBuiltinTool(
      deps(root),
      call("artifact", {
        action: "patch",
        path: PAGE,
        replacements: [{ old_string: "June: 13", new_string: "June: 15" }]
      })
    );

    expect((await readArtifactManifest(abs))!.versions).toHaveLength(before + 1);
  });

  it("keeps no version when the edit fails or the file is not an artifact", async () => {
    const root = await createdArtifact();
    const abs = path.join(root, PAGE);
    const before = (await readArtifactManifest(abs))!.versions.length;

    await expect(
      executeBuiltinTool(
        deps(root),
        call("workspace_replace", { path: PAGE, old_string: "July: 99", new_string: "July: 1" })
      )
    ).rejects.toThrow("old_string not found");
    expect((await readArtifactManifest(abs))!.versions).toHaveLength(before);

    writeFileSync(path.join(root, "notes.md"), "draft one\n");
    await executeBuiltinTool(
      deps(root),
      call("workspace_replace", { path: "notes.md", old_string: "one", new_string: "two" })
    );
    expect(readFileSync(path.join(root, "notes.md"), "utf8")).toBe("draft two\n");
    expect(existsSync(path.join(root, ".mokun", "versions"))).toBe(false);
  });
});
