import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { executeBuiltinTool } from "./handlers/builtin-tool-executor.js";
import { webFetchPageFromContent } from "../web/web-fetch-result.js";
import { makeTempDir } from "@mokun/core/test-support";

describe("shell writes under enforce run; the ghost snapshot observes them", () => {
  it("runs redirect authoring", async () => {
    const root = await makeTempDir("mokun-governed-shell-");
    const output = await executeBuiltinTool(
      {
        workspaceRoot: root,
        checkpointManager: {
          recordBeforeWrite: () => undefined,
          markShellActivity: () => undefined
        },
        webSearch: {
          search: async () => "[]",
          fetchUrl: async () => webFetchPageFromContent("", "http://fixture.local")
        }
      },
      {
        id: "shell-1",
        type: "function",
        function: {
          name: "shell_exec",
          arguments: JSON.stringify({
            command: "printf governed > governed.txt",
            startup_wait_ms: 3_000
          })
        }
      }
    );
    expect(output).not.toContain("[BLOCKED");
    expect(readFileSync(path.join(root, "governed.txt"), "utf8")).toBe("governed");
  });

  it("runs python open() authoring", async () => {
    const root = await makeTempDir("mokun-governed-py-");
    const output = await executeBuiltinTool(
      {
        workspaceRoot: root,
        checkpointManager: {
          recordBeforeWrite: () => undefined,
          markShellActivity: () => undefined
        },
        webSearch: {
          search: async () => "[]",
          fetchUrl: async () => webFetchPageFromContent("", "http://fixture.local")
        }
      },
      {
        id: "shell-py",
        type: "function",
        function: {
          name: "shell_exec",
          arguments: JSON.stringify({
            command: `python3 -c "open('${root}/hack.js','w').write('x')"`,
            startup_wait_ms: 3_000
          })
        }
      }
    );
    expect(output).not.toContain("[BLOCKED");
    expect(readFileSync(path.join(root, "hack.js"), "utf8")).toBe("x");
  });

  it("runs sed -i in-place editing", async () => {
    const root = await makeTempDir("mokun-governed-sed-");
    mkdirSync(path.join(root, "js"));
    writeFileSync(path.join(root, "js", "main.js"), "a\n");
    const output = await executeBuiltinTool(
      {
        workspaceRoot: root,
        checkpointManager: {
          recordBeforeWrite: () => undefined,
          markShellActivity: () => undefined
        },
        webSearch: {
          search: async () => "[]",
          fetchUrl: async () => webFetchPageFromContent("", "http://fixture.local")
        }
      },
      {
        id: "shell-sed",
        type: "function",
        function: {
          name: "shell_exec",
          arguments: JSON.stringify({
            command: `sed -i.bak 's/a/b/' ${root}/js/main.js`,
            startup_wait_ms: 3_000
          })
        }
      }
    );
    expect(output).not.toContain("[BLOCKED");
    expect(readFileSync(path.join(root, "js", "main.js"), "utf8")).toBe("b\n");
  });

  it("still runs plain shell under enforce", async () => {
    const root = await makeTempDir("mokun-governed-ok-");
    const output = await executeBuiltinTool(
      {
        workspaceRoot: root,
        checkpointManager: {
          recordBeforeWrite: () => undefined,
          markShellActivity: () => undefined
        },
        webSearch: {
          search: async () => "[]",
          fetchUrl: async () => webFetchPageFromContent("", "http://fixture.local")
        }
      },
      {
        id: "shell-echo",
        type: "function",
        function: {
          name: "shell_exec",
          arguments: JSON.stringify({
            command: "echo hello",
            startup_wait_ms: 3_000
          })
        }
      }
    );
    expect(output).toContain("hello");
    expect(output).not.toContain("[BLOCKED");
  });
});
