import { isOsShellSandboxActive } from "../../sandbox/index.js";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { executeBuiltinTool } from "./handlers/builtin-tool-executor.js";
import { webFetchPageFromContent } from "../web/web-fetch-result.js";
import { makeTempDir } from "@mokun/core/test-support";

async function call(workspaceRoot: string, name: string, args: Record<string, unknown>) {
  return executeBuiltinTool(
    {
      workspaceRoot,
      webSearch: {
        search: async () => "",
        fetchUrl: async () => webFetchPageFromContent("", "http://fixture.local")
      }
    },
    {
      id: `call_${name}`,
      type: "function",
      function: { name, arguments: JSON.stringify(args) }
    }
  );
}

describe("artifact tools", () => {
  it("returns the dashboard page doctrine through the tool", async () => {
    const workspaceRoot = await makeTempDir("mokun-artifacts-");

    const listed = JSON.parse(await call(workspaceRoot, "get_artifact_craft", {}));
    expect(listed.success).toBe(true);
    expect(listed.families.some((entry: { id: string }) => entry.id === "dashboard")).toBe(true);

    const craft = JSON.parse(
      await call(workspaceRoot, "get_artifact_craft", { family: "dashboard" })
    );
    expect(craft.success).toBe(true);
    expect(craft.family).toBe("dashboard");
    expect(craft.craft).toContain("Answer strip");
    expect(craft.craft).toContain("Anti-patterns");
    expect(craft.craft.match(/<!doctype/g)).toHaveLength(1);
  });

  it("creates a compact inline widget payload for native chat rendering", async () => {
    const workspaceRoot = await makeTempDir("mokun-artifacts-");

    const result = JSON.parse(
      await call(workspaceRoot, "create_inline_widget", {
        kind: "table",
        title: "Capital countryside options",
        subtitle: "Compact comparison for the chat, not a full artifact.",
        columns: [
          { key: "place", label: "Place" },
          { key: "travel", label: "Travel" },
          { key: "fit", label: "Fit" }
        ],
        rows: [
          { place: "Town A", travel: "2h", fit: "Shrines + forest" },
          { place: "Kawagoe", travel: "45m", fit: "Easy day trip" }
        ]
      })
    );

    expect(result.success).toBe(true);
    expect(result.message).toContain("Capital countryside options");
    expect(result.inlineWidget).toMatchObject({
      kind: "table",
      title: "Capital countryside options"
    });
    expect(result.inlineWidget.columns).toHaveLength(3);
    expect(result.inlineWidget.rows).toHaveLength(2);
  });

  it("summarizes large HTML artifacts by default and supports explicit full reads", async () => {
    const workspaceRoot = await makeTempDir("mokun-artifacts-");
    const repeatedCards = Array.from(
      { length: 160 },
      (_, index) =>
        `<details class="trip-card"><summary><strong>Stop ${index + 1}</strong></summary><div>Details ${index + 1}</div></details>`
    ).join("");

    await call(workspaceRoot, "create_artifact", {
      path: "demo/large.html",
      content: `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><title>Large Planner</title></head><body><main class="planner-main"><nav class="nav-tabs"><button class="nav-tab"><i class="ph ph-map-pin"></i>Route</button></nav>${repeatedCards}</main></body></html>`
    });

    const compact = JSON.parse(
      await call(workspaceRoot, "read_artifact", { path: "demo/large.html", max_chars: 4_000 })
    );
    expect(compact.success).toBe(true);
    expect(compact.contentMode).toBe("summary");
    expect(compact.truncated).toBe(true);
    expect(compact.content).toContain("# Artifact Summary");
    expect(compact.content.length).toBeLessThan(compact.totalLength);

    const full = JSON.parse(
      await call(workspaceRoot, "read_artifact", { path: "demo/large.html", mode: "full" })
    );
    expect(full.contentMode).toBe("full");
    expect(full.truncated).toBe(false);
    expect(full.content.length).toBe(full.totalLength);
  });

  it("normalizes extension-less artifact paths from content", async () => {
    const workspaceRoot = await makeTempDir("mokun-artifacts-");

    const htmlCreated = JSON.parse(
      await call(workspaceRoot, "create_artifact", {
        path: "demo/landing-page",
        content:
          "<!doctype html><html><head><title>Landing</title></head><body><h1>Hi</h1></body></html>"
      })
    );
    expect(htmlCreated.success).toBe(true);
    expect(htmlCreated.path).toBe("artifacts/demo/landing-page/landing-page.html");
    expect(htmlCreated.manifest.type).toBe("html");

    const mdCreated = JSON.parse(
      await call(workspaceRoot, "create_artifact", {
        path: "notes/weekly-summary",
        content: "# Weekly summary\n\n- shipped artifact polish\n- fixed titles"
      })
    );
    expect(mdCreated.success).toBe(true);
    expect(mdCreated.path).toBe("artifacts/notes/weekly-summary/weekly-summary.md");
    expect(mdCreated.manifest.type).toBe("md");

    const read = JSON.parse(
      await call(workspaceRoot, "read_artifact", { path: "notes/weekly-summary" })
    );
    expect(read.path).toBe("artifacts/notes/weekly-summary/weekly-summary.md");
    expect(read.content).toContain("# Weekly summary");
  });

  it("create, list, read, and update files only under artifacts", async () => {
    const workspaceRoot = await makeTempDir("mokun-artifacts-");

    const created = JSON.parse(
      await call(workspaceRoot, "create_artifact", {
        path: "demo/demo.html",
        content: "<h1>Hello</h1>"
      })
    );
    expect(created.success).toBe(true);
    expect(created.path).toBe("artifacts/demo/demo.html");
    expect(created.manifest.template).toBe("html");
    expect(created.manifest.localStorageKey).toBe("mokun:demo-demo:state");
    expect(created.quality.score).toBeGreaterThan(0);

    const manifestPath = path.join(workspaceRoot, "artifacts/demo/.mokun/demo.html.artifact.json");
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    expect(manifest.path).toBe("artifacts/demo/demo.html");

    const listed = JSON.parse(await call(workspaceRoot, "list_artifacts", { path: "demo" }));
    expect(listed.entries).toContain("file artifacts/demo/demo.html");
    expect(listed.entries).not.toContain("dir artifacts/demo/.mokun");
    expect(listed.items[0].manifest.title).toBe("Hello");

    const read = JSON.parse(
      await call(workspaceRoot, "read_artifact", { path: "artifacts/demo/index.html" })
    );
    expect(read.content).toContain("<h1>Hello</h1>");
    expect(read.path).toBe("artifacts/demo/demo.html");
    expect(read.manifest.localStorageKey).toBe("mokun:demo-demo:state");

    const updated = JSON.parse(
      await call(workspaceRoot, "update_artifact", {
        path: "demo/index.html",
        content: "<h1>Updated</h1>",
        change_summary: "Make heading clearer"
      })
    );
    expect(updated.mode).toBe("updated");
    expect(updated.path).toBe("artifacts/demo/demo.html");
    expect(updated.versionCreated.path).toMatch(
      /^artifacts\/demo\/\.mokun\/versions\/demo\.html\//
    );
    expect(updated.manifest.versions).toHaveLength(1);

    const versions = await readdir(
      path.join(workspaceRoot, "artifacts/demo/.mokun/versions/demo.html")
    );
    expect(versions).toHaveLength(1);
  });

  it("keeps an existing legacy index entry addressable instead of forking a renamed twin", async () => {
    const workspaceRoot = await makeTempDir("mokun-artifacts-");
    await mkdir(path.join(workspaceRoot, "artifacts/legacy"), { recursive: true });
    await writeFile(path.join(workspaceRoot, "artifacts/legacy/index.html"), "<h1>Old</h1>");

    const updated = JSON.parse(
      await call(workspaceRoot, "update_artifact", {
        path: "legacy/index.html",
        content: "<h1>New</h1>"
      })
    );
    expect(updated.path).toBe("artifacts/legacy/index.html");

    const read = JSON.parse(await call(workspaceRoot, "read_artifact", { path: "legacy" }));
    expect(read.path).toBe("artifacts/legacy/index.html");
    expect(read.content).toContain("<h1>New</h1>");
    await expect(
      readFile(path.join(workspaceRoot, "artifacts/legacy/legacy.html"), "utf8")
    ).rejects.toThrow();
  });

  it("rejects paths outside artifacts", async () => {
    const workspaceRoot = await makeTempDir("mokun-artifacts-");

    await expect(
      call(workspaceRoot, "create_artifact", { path: "../escape.html", content: "nope" })
    ).rejects.toThrow("artifact path must stay under artifacts/");
  });

  it("saves emoji and foreign icon classes as the model wrote them", async () => {
    const workspaceRoot = await makeTempDir("mokun-artifacts-");
    const content =
      '<!doctype html><html><head><meta name="viewport" content="width=device-width"><title>🗾 Trip Plan</title>' +
      '<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@tabler/icons-webfont/dist/tabler-icons.min.css"></head>' +
      '<body><p>Day 3 💪 done</p><i class="ti ti-map-pin"></i><script>const moods = ["😀", "😐"];</script></body></html>';

    const created = JSON.parse(
      await call(workspaceRoot, "create_artifact", { path: "demo/trip.html", content })
    );

    expect(created.success).toBe(true);
    expect(created.autoFixes ?? []).toEqual([]);
    const saved = await readFile(path.join(workspaceRoot, "artifacts/demo/trip.html"), "utf8");
    expect(saved).toBe(content);
  });

  it("repairs invalid Phosphor icon names before saving", async () => {
    const workspaceRoot = await makeTempDir("mokun-artifacts-");

    const created = JSON.parse(
      await call(workspaceRoot, "create_artifact", {
        path: "demo/icons2.html",
        content:
          "<!doctype html><html><head><title>Icons</title></head><body>" +
          '<i class="ph ph-home"></i>' + // alias → ph-house
          '<i class="ph ph-hearrt"></i>' + // typo → ph-heart
          '<i class="ph ph-house"></i>' + // already valid, untouched
          "</body></html>"
      })
    );

    expect(created.success).toBe(true);
    expect(created.autoFixes).toContain("corrected 2 invalid Phosphor icon names");
    const saved = await readFile(path.join(workspaceRoot, "artifacts/demo/icons2.html"), "utf8");
    expect(saved).toContain('class="ph ph-house"');
    expect(saved).toContain('class="ph ph-heart"');
    expect(saved).not.toContain("ph-home");
    expect(saved).not.toContain("ph-hearrt");
  });

  it("leaves legacy Boxicons artifacts alone instead of double-injecting", async () => {
    const workspaceRoot = await makeTempDir("mokun-artifacts-");

    await call(workspaceRoot, "create_artifact", {
      path: "demo/legacy.html",
      content:
        '<!doctype html><html><head><link href="https://unpkg.com/boxicons@2.1.4/css/boxicons.min.css" rel="stylesheet"></head><body><i class="bx bx-map"></i></body></html>'
    });

    const saved = await readFile(path.join(workspaceRoot, "artifacts/demo/legacy.html"), "utf8");
    expect(saved).toContain("boxicons.min.css");
    expect(saved).not.toContain("tabler-icons.min.css");
  });

  it("flags accent strips and placeholder data in the quality report", async () => {
    const workspaceRoot = await makeTempDir("mokun-artifacts-");

    const created = JSON.parse(
      await call(workspaceRoot, "create_artifact", {
        path: "demo/sloppy.html",
        content:
          '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>.day{border-left:3px solid var(--accent);}</style></head><body><div class="stat-num">~</div></body></html>'
      })
    );

    const checks = created.quality.checks as Array<{ id: string; status: string }>;
    expect(checks.find((c) => c.id === "accent-strips")?.status).toBe("warn");
    expect(checks.find((c) => c.id === "realistic-data")?.status).toBe("warn");
  });

  it("flags dead placeholder sidebar controls in the quality report", async () => {
    const workspaceRoot = await makeTempDir("mokun-artifacts-");

    const created = JSON.parse(
      await call(workspaceRoot, "create_artifact", {
        path: "demo/dead-controls.html",
        content:
          '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><nav><a href="#">Settings</a></nav></body></html>'
      })
    );

    const checks = created.quality.checks as Array<{ id: string; status: string }>;
    expect(checks.find((c) => c.id === "dead-controls")?.status).toBe("warn");
  });

  it("tells the model auto-fixes are already applied", async () => {
    const workspaceRoot = await makeTempDir("mokun-artifacts-");

    const created = JSON.parse(
      await call(workspaceRoot, "create_artifact", {
        path: "demo/autofix.html",
        content: "<!doctype html><html><body><span>⚡</span></body></html>"
      })
    );

    expect(created.autoFixes?.length).toBeGreaterThan(0);
    expect(created.autoFixNote).toContain("ALREADY APPLIED");
  });

  it("patches artifacts with exact replacements and keeps version history", async () => {
    const workspaceRoot = await makeTempDir("mokun-artifacts-");
    await call(workspaceRoot, "create_artifact", {
      path: "demo/dashboard.html",
      content: "<!doctype html><html><body><h1>Trip Paln</h1></body></html>"
    });

    const patched = JSON.parse(
      await call(workspaceRoot, "patch_artifact", {
        path: "demo/dashboard.html",
        replacements: [{ old_string: "Trip Paln", new_string: "Trip Plan" }],
        change_summary: "Fix title typo"
      })
    );

    expect(patched.success).toBe(true);
    expect(patched.mode).toBe("patched");
    expect(patched.applied).toEqual([{ index: 1, count: 1 }]);
    expect(patched.versionCreated.path).toMatch(
      /^artifacts\/demo\/\.mokun\/versions\/dashboard\.html\//
    );
    const saved = await readFile(path.join(workspaceRoot, "artifacts/demo/dashboard.html"), "utf8");
    expect(saved).toContain("Trip Plan");
    expect(saved).not.toContain("Trip Paln");
  });

  it("patches past an empty entry and tolerates re-indented old text", async () => {
    const workspaceRoot = await makeTempDir("mokun-artifacts-");
    await call(workspaceRoot, "create_artifact", {
      path: "demo/notes.html",
      content: "<!doctype html><html><body>\n    <h1>Reading list</h1>\n</body></html>"
    });

    const patched = JSON.parse(
      await call(workspaceRoot, "patch_artifact", {
        path: "demo/notes.html",
        replacements: [
          { old_string: "  <h1>Reading list</h1>", new_string: "  <h1>Reading plan</h1>" },
          { old_string: "", new_string: "" }
        ]
      })
    );

    expect(patched.success).toBe(true);
    expect(patched.applied).toHaveLength(1);
    const saved = await readFile(path.join(workspaceRoot, "artifacts/demo/notes.html"), "utf8");
    expect(saved).toContain("Reading plan");
  });

  it("names the lines of an ambiguous patch and changes nothing", async () => {
    const workspaceRoot = await makeTempDir("mokun-artifacts-");
    const content = "<!doctype html><html><body>\n<p>Note</p>\n<p>Note</p>\n</body></html>";
    await call(workspaceRoot, "create_artifact", { path: "demo/twice.html", content });

    const output = await call(workspaceRoot, "patch_artifact", {
      path: "demo/twice.html",
      replacements: [{ old_string: "<p>Note</p>", new_string: "<p>Memo</p>" }]
    }).catch((error: Error) => error.message);

    expect(output).toContain('"class":"ambiguous_match"');
    expect(output).toMatch(/lines 2, 3/);
    expect(output).not.toContain("workspace_edit_anchored");
    const saved = await readFile(path.join(workspaceRoot, "artifacts/demo/twice.html"), "utf8");
    expect(saved).not.toContain("Memo");
  });

  it("names the pages beside a patch target that does not exist", async () => {
    const workspaceRoot = await makeTempDir("mokun-artifacts-");
    await call(workspaceRoot, "create_artifact", {
      path: "trip/trip-plan-lisbon.html",
      content: "<!doctype html><html><body><h1>Lisbon</h1></body></html>"
    });

    const output = await call(workspaceRoot, "patch_artifact", {
      path: "trip/trip-plan.html",
      replacements: [{ old_string: "Lisbon", new_string: "Porto" }]
    }).catch((error: Error) => error.message);

    expect(output).toContain("no artifact at artifacts/trip/trip-plan.html");
    expect(output).toContain("trip-plan-lisbon.html");
  });

  it("does not read data-*-id attributes as duplicate element ids", async () => {
    const workspaceRoot = await makeTempDir("mokun-artifacts-");
    const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><section id="matrix"><table data-section-id="matrix"></table></section></body></html>`;
    const created = JSON.parse(
      await call(workspaceRoot, "create_artifact", { path: "demo/ids.html", content: html })
    );
    expect(
      created.quality.checks.find((check: { id: string }) => check.id === "duplicate-ids")?.status
    ).toBe("pass");
  });

  it("validates HTML artifacts without rewriting them", async () => {
    const workspaceRoot = await makeTempDir("mokun-artifacts-");
    await call(workspaceRoot, "create_artifact", {
      path: "demo/broken.html",
      content:
        '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><link href="https://unpkg.com/boxicons@2.1.4/css/boxicons.min.css" rel="stylesheet"></head><body><section id="x"></section><section id="x"></section><div class="wide"></div></span broken=""></body></html>'
    });

    const result = JSON.parse(
      await call(workspaceRoot, "validate_artifact", { path: "demo/broken.html" })
    );

    expect(result.success).toBe(true);
    expect(result.valid).toBe(false);
    expect(result.needsFixes).toBe(true);
    expect(result.quality.checks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "duplicate-ids", status: "warn" }),
        expect.objectContaining({ id: "malformed-tags", status: "warn" })
      ])
    );
  });

  it("rejects validate_artifact on a workspace HTML file outside artifacts/", async () => {
    const workspaceRoot = await makeTempDir("mokun-artifacts-");
    await writeFile(
      path.join(workspaceRoot, "index.html"),
      "<!doctype html><html><head><meta charset='utf-8'><meta name='viewport' content='width=device-width'></head><body><p>ok</p></body></html>",
      "utf8"
    );
    const result = JSON.parse(
      await call(workspaceRoot, "validate_artifact", { path: "index.html" })
    );
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/artifacts\//);
    expect(result.error).toContain("workspace_browser_verify");
  });
});

describe("request_user_input tool", () => {
  it("pauses through the injected user-input bridge and returns the selected answer", async () => {
    const workspaceRoot = await makeTempDir("mokun-user-input-");
    const result = JSON.parse(
      await executeBuiltinTool(
        {
          workspaceRoot,
          webSearch: {
            search: async () => "",
            fetchUrl: async () => webFetchPageFromContent("", "http://fixture.local")
          },
          requestUserInput: async (request) => {
            expect(request.steps).toHaveLength(1);
            expect(request.steps[0]?.question).toBe("Choose a database");
            expect(request.steps[0]?.options.map((option) => option.label)).toEqual([
              "SQLite",
              "Postgres"
            ]);
            expect(request.steps[0]?.allowFreeform).toBe(false);
            return {
              answers: [{ stepId: request.steps[0]!.id, answer: "SQLite", optionId: "sqlite" }]
            };
          }
        },
        {
          id: "call_user_input",
          type: "function",
          function: {
            name: "request_user_input",
            arguments: JSON.stringify({
              question: "Choose a database",
              options: [
                { id: "sqlite", label: "SQLite" },
                { id: "postgres", label: "Postgres" }
              ],
              allow_freeform: false
            })
          }
        }
      )
    );

    expect(result).toEqual({
      success: true,
      answers: [{ step_id: "step_1", answer: "SQLite", option_id: "sqlite" }],
      answer: "SQLite",
      option_id: "sqlite"
    });
  });

  it("returns an explicit cancellation instead of assuming yes or no", async () => {
    const workspaceRoot = await makeTempDir("mokun-user-input-");
    const result = JSON.parse(
      await executeBuiltinTool(
        {
          workspaceRoot,
          webSearch: {
            search: async () => "",
            fetchUrl: async () => webFetchPageFromContent("", "http://fixture.local")
          },
          requestUserInput: async () => null
        },
        {
          id: "call_user_input",
          type: "function",
          function: {
            name: "request_user_input",
            arguments: JSON.stringify({ question: "Proceed with destructive migration?" })
          }
        }
      )
    );

    expect(result.success).toBe(false);
    expect(result.cancelled).toBe(true);
    expect(result.message).toContain("Do not assume yes or no");
  });

  it("accepts a questions array and returns all answers from one pause", async () => {
    const workspaceRoot = await makeTempDir("mokun-user-input-");
    const result = JSON.parse(
      await executeBuiltinTool(
        {
          workspaceRoot,
          webSearch: {
            search: async () => "",
            fetchUrl: async () => webFetchPageFromContent("", "http://fixture.local")
          },
          requestUserInput: async (request) => {
            expect(request.steps.map((s) => s.id)).toEqual(["route", "deck_type"]);
            return {
              answers: [
                { stepId: "route", answer: "Route B", optionId: "b" },
                { stepId: "deck_type", answer: "Knowledge", optionId: "knowledge" }
              ]
            };
          }
        },
        {
          id: "call_user_input_batch",
          type: "function",
          function: {
            name: "request_user_input",
            arguments: JSON.stringify({
              questions: [
                {
                  id: "route",
                  question: "Which visual route?",
                  options: [
                    { id: "a", label: "Route A" },
                    { id: "b", label: "Route B" }
                  ]
                },
                {
                  id: "deck_type",
                  question: "Which deck type?",
                  options: [
                    { id: "knowledge", label: "Knowledge" },
                    { id: "sales", label: "Sales" }
                  ]
                }
              ]
            })
          }
        }
      )
    );

    expect(result.success).toBe(true);
    expect(result.answers).toEqual([
      { step_id: "route", answer: "Route B", option_id: "b" },
      { step_id: "deck_type", answer: "Knowledge", option_id: "knowledge" }
    ]);
    expect(result.answer).toBe("Route B");
  });
});

describe("workspace_consistency_check", () => {
  it("detects named import/export drift across changed files", async () => {
    const workspaceRoot = await makeTempDir("mokun-consistency-");
    await mkdir(path.join(workspaceRoot, "src"), { recursive: true });
    await writeFile(
      path.join(workspaceRoot, "src/provider.ts"),
      "export function createProvider() { return 'ok'; }\n",
      "utf8"
    );
    await writeFile(
      path.join(workspaceRoot, "src/app.ts"),
      "import { createPeovider } from './provider';\nconsole.log(createPeovider());\n",
      "utf8"
    );

    const report = JSON.parse(
      await call(workspaceRoot, "workspace_consistency_check", {
        paths: ["src/app.ts", "src/provider.ts"]
      })
    );

    expect(report.success).toBe(false);
    expect(report.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          severity: "error",
          file: "src/app.ts",
          message: expect.stringContaining("createPeovider")
        })
      ])
    );
  });

  it("ignores import-looking text inside string literals", async () => {
    const workspaceRoot = await makeTempDir("mokun-consistency-strings-");
    await mkdir(path.join(workspaceRoot, "src"), { recursive: true });
    await writeFile(
      path.join(workspaceRoot, "src/example.test.ts"),
      "const fixture = \"import { Missing } from './provider';\";\nexpect(fixture).toContain('import');\n",
      "utf8"
    );

    const report = JSON.parse(
      await call(workspaceRoot, "workspace_consistency_check", {
        paths: ["src/example.test.ts"]
      })
    );

    expect(report.success).toBe(true);
  });
});

describe("shell tools", () => {
  it("runs a simple command through the GUI-safe shell environment", async () => {
    const workspaceRoot = await makeTempDir("mokun-shell-");
    const previousFd = process.env.NODE_CHANNEL_FD;
    process.env.NODE_CHANNEL_FD = "9999";
    let output = "";
    try {
      output = await call(workspaceRoot, "shell_exec", {
        command: "echo shell-ok",
        startup_wait_ms: 1_000
      });
    } finally {
      if (previousFd === undefined) {
        delete process.env.NODE_CHANNEL_FD;
      } else {
        process.env.NODE_CHANNEL_FD = previousFd;
      }
    }

    expect(output).toContain("shell-ok");
    expect(output).not.toContain("EBADF");
  });

  it("runs shell commands through the GUI file-backed fallback", async () => {
    const workspaceRoot = await makeTempDir("mokun-shell-file-backed-");
    const previous = process.env.MOKUN_FORCE_FILE_BACKED_SHELL;
    process.env.MOKUN_FORCE_FILE_BACKED_SHELL = "1";
    let output = "";
    try {
      output = await call(workspaceRoot, "shell_exec", {
        command: "pwd && echo file-backed-shell-ok",
        startup_wait_ms: 2_000
      });
    } finally {
      if (previous === undefined) {
        delete process.env.MOKUN_FORCE_FILE_BACKED_SHELL;
      } else {
        process.env.MOKUN_FORCE_FILE_BACKED_SHELL = previous;
      }
    }

    expect(output).toContain(workspaceRoot);
    expect(output).toContain("file-backed-shell-ok");
    expect(output).not.toContain("command exited with code");
    expect(output).not.toContain("EBADF");
  });

  it("can send input to a running background shell task", async () => {
    const workspaceRoot = await makeTempDir("mokun-shell-stdin-");
    const started = JSON.parse(
      await call(workspaceRoot, "shell_start", {
        command:
          "node -e \"process.stdout.write('Ready? '); process.stdin.once('data', d => { console.log('answer=' + d.toString().trim()); process.exit(0); });\"",
        timeout_ms: 5_000
      })
    );

    expect(started.success).toBe(true);
    expect(started.accepts_stdin).toBe(true);

    const written = JSON.parse(
      await call(workspaceRoot, "shell_stdin", {
        task_id: started.task_id,
        input: "yes"
      })
    );
    expect(written.success).toBe(true);

    const waited = JSON.parse(
      await call(workspaceRoot, "shell_wait", {
        task_id: started.task_id,
        timeout_ms: 5_000
      })
    );

    expect(waited.status).toBe("completed");
    expect(waited.output_tail).toContain("answer=yes");
  });

  it("runs a workspace content search inside the sandbox and refuses it without one", async () => {
    const workspaceRoot = await makeTempDir("mokun-shell-semantics-");

    const output = await call(workspaceRoot, "shell_exec", {
      command: "grep -rn definitely-not-present src",
      startup_wait_ms: 1_000
    });

    // The OS sandbox is the boundary: inside it the search just runs. Without
    // containment and without a permission channel the airlock is the only gate.
    expect(output.includes("[BLOCKED: Workspace file search via shell]")).toBe(
      !isOsShellSandboxActive()
    );
  });

  it("does not treat a meaningful non-zero exit as a shell failure", async () => {
    const workspaceRoot = await makeTempDir("mokun-shell-semantics-");

    // `diff` exits 1 when files differ — an answer, not an error.
    await writeFile(path.join(workspaceRoot, "a.txt"), "one\n", "utf8");
    await writeFile(path.join(workspaceRoot, "b.txt"), "two\n", "utf8");
    const output = await call(workspaceRoot, "shell_exec", {
      command: "diff a.txt b.txt",
      startup_wait_ms: 1_000
    });

    expect(output).toContain("files differ");
    expect(output).not.toContain("Error: command exited with code");
  });
});
