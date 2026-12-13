import { describe, expect, it } from "vitest";
import {
  compactToolDefinitions,
  PARAMETER_DESCRIPTION_MAX_CHARS,
  shortenParameterDescription
} from "./compact-tool-schemas.js";

describe("compactToolDefinitions", () => {
  it("keeps a routing card on always-on workspace tools and short parameter descriptions", () => {
    const specs = compactToolDefinitions([
      {
        type: "function",
        function: {
          name: "workspace_read",
          description: "Read files in the workspace with pagination support.",
          parameters: {
            type: "object",
            properties: {
              path: { type: "string", description: "Relative path to read" }
            }
          }
        }
      }
    ]);
    expect(specs[0]?.function.description).toContain("Read");
    expect(specs[0]?.function.description).toContain("view=skeleton");
    const props = specs[0]?.function.parameters as {
      properties?: { path?: { description?: string } };
    };
    expect(props.properties?.path?.description).toBe("Relative path to read");
  });

  it("keeps final_answer minimal description", () => {
    const specs = compactToolDefinitions([
      {
        type: "function",
        function: {
          name: "final_answer",
          description: "Long explanation of when to use final answer.",
          parameters: { type: "object", properties: {} }
        }
      }
    ]);
    expect(specs[0]?.function.description).toContain("End the turn");
  });

  it("compacts heavy create_* schemas to a one-line router description", () => {
    const specs = compactToolDefinitions([
      {
        type: "function",
        function: {
          name: "create_presentation",
          description: "A very long description with LAYOUTS and LOOK & FEEL prose.".repeat(20),
          parameters: {
            type: "object",
            properties: {
              title: { type: "string", description: "Deck title" },
              themePreset: { type: "string", enum: ["modern", "aurora"] }
            }
          }
        }
      }
    ]);
    const fn = specs[0]?.function;
    expect(fn?.description?.length).toBeLessThan(250);
    expect(fn?.description).toContain("pptx");
    expect(fn?.description).toContain("pptxgenjs");
    const props = fn?.parameters as {
      properties?: { title?: { description?: string; type?: string } };
    };
    expect(props.properties?.title?.description).toBe("Deck title");
    expect(props.properties?.title?.type).toBe("string");
  });

  it("compacts web_search and shell_start to short routing copy", () => {
    const specs = compactToolDefinitions([
      {
        type: "function",
        function: {
          name: "web_search",
          description: "Very long web search doctrine.".repeat(30),
          parameters: {
            type: "object",
            properties: { query: { type: "string", description: "search query" } }
          }
        }
      },
      {
        type: "function",
        function: {
          name: "shell_start",
          description: "Very long shell_start doctrine.".repeat(20),
          parameters: {
            type: "object",
            properties: { command: { type: "string", description: "cmd" } }
          }
        }
      }
    ]);
    expect(specs[0]?.function.description).toContain("Search the web");
    expect(specs[0]?.function.description).not.toContain("WebSearch");
    expect(specs[0]?.function.description?.length).toBeLessThan(160);
    expect(
      (specs[0]?.function.parameters as { properties?: { query?: { description?: string } } })
        .properties?.query?.description
    ).toBe("search query");
    expect(specs[1]?.function.description).toContain("background");
  });

  it("routes the canonical shell_task frontdoor (not legacy shell_wait) with its per-action args", () => {
    const [spec] = compactToolDefinitions([
      {
        type: "function",
        function: {
          name: "shell_task",
          description: "Operate a background shell task through one frontdoor.",
          parameters: {
            type: "object",
            properties: {
              action: { type: "string", enum: ["read", "wait", "stdin", "kill", "list"] },
              timeout_ms: { type: "number", description: "Wait timeout for action wait." }
            }
          }
        }
      }
    ]);
    const description = spec?.function.description ?? "";
    for (const token of [
      "wait",
      "read",
      "stdin",
      "kill",
      "list",
      "task_id",
      "timeout_ms",
      "input"
    ]) {
      expect(description).toContain(token);
    }
    expect(description).not.toMatch(/shell_(?:wait|read|kill|list|stdin)\b/);
    expect(
      (spec?.function.parameters as { properties?: { timeout_ms?: { description?: string } } })
        .properties?.timeout_ms?.description
    ).toBe("Wait timeout for action wait.");
  });

  it("separates workspace_replace from anchored recovery on the wire", () => {
    const specs = compactToolDefinitions([
      {
        type: "function",
        function: {
          name: "workspace_replace",
          description: "long replace doctrine".repeat(20),
          parameters: { type: "object", properties: {} }
        }
      },
      {
        type: "function",
        function: {
          name: "workspace_edit_anchored",
          description: "long anchored doctrine".repeat(20),
          parameters: { type: "object", properties: {} }
        }
      }
    ]);
    expect(specs[0]?.function.description).toContain("targeted edit");
    expect(specs[0]?.function.description).toContain("old_string");
    expect(specs[0]?.function.description).not.toContain("Claude");
    expect(specs[1]?.function.description).toContain("RECOVERY");
    expect(specs[1]?.function.description).toContain("after workspace_replace failed");
    expect(specs[1]?.function.description).not.toContain("Claude");
    expect(specs[0]?.function.description).toContain("Hash-line");
    expect(specs[0]?.function.description).toContain("whole-file rewrite use workspace_create");
    expect(specs[0]?.function.description).toContain("failed_index");
    expect(specs[0]?.function.description).toMatch(/all batches are atomic/i);
    expect(specs[0]?.function.description).toContain("a miss writes nothing");
    expect(specs[0]?.function.description).not.toContain("commits the prefix");
  });

  it("reconciles hashline reads with replace and names whole-file Write", () => {
    const specs = compactToolDefinitions([
      {
        type: "function",
        function: { name: "workspace_read", description: "x".repeat(40), parameters: {} }
      },
      {
        type: "function",
        function: { name: "workspace_create", description: "x".repeat(40), parameters: {} }
      }
    ]);
    expect(specs[0]?.function.description).toContain("Hashline");
    expect(specs[0]?.function.description).toContain("workspace_replace");
    expect(specs[0]?.function.description).toContain("include_anchors=true only");
    expect(specs[1]?.function.description).toContain("whole file");
    expect(specs[1]?.function.description).toContain("FULL file");
  });

  it("puts Mokun-only Symbol/Plan/QA tools on the same routing raster", () => {
    const specs = compactToolDefinitions([
      {
        type: "function",
        function: { name: "workspace_read_symbol", description: "x".repeat(40), parameters: {} }
      },
      {
        type: "function",
        function: { name: "workspace_perf_scan", description: "x".repeat(40), parameters: {} }
      },
      {
        type: "function",
        function: { name: "workplan", description: "x".repeat(40), parameters: {} }
      },
      {
        type: "function",
        function: {
          name: "workspace_verify_project",
          description: "x".repeat(40),
          parameters: {}
        }
      }
    ]);
    expect(specs[0]?.function.description).toContain("Not a text search");
    expect(specs[0]?.function.description).toContain("{path, symbol}");
    expect(specs[1]?.function.description).toContain("Not a benchmark");
    expect(specs[2]?.function.description).not.toContain("scope=todos");
    expect(specs[2]?.function.description).toContain("scope=project_map");
    expect(specs[2]?.function.description).not.toContain("update_todo_list");
    expect(specs[3]?.function.description).toContain("Not a single test runner");
  });

  it("keeps the run_analysis sandbox API on the compact routing line", () => {
    const specs = compactToolDefinitions([
      {
        type: "function",
        function: {
          name: "run_analysis",
          description: "Very long analysis doctrine with examples.".repeat(40),
          parameters: {
            type: "object",
            properties: {
              code: { type: "string", description: "JS body" },
              path: { type: "string", description: "data path" }
            }
          }
        }
      }
    ]);
    const description = specs[0]?.function.description ?? "";
    expect(description).toContain("df");
    expect(description).toContain("rows");
    expect(description).toContain("columns");
    expect(description).toContain("file_text");
    // Text-only inputs (invoice PDFs) have no frame: their shape is texts[name].
    expect(description).toContain("texts[name]");
    expect(description).toContain("dir/");
    expect(description).toContain("not a path");
    expect(description).toContain("path is a tool argument only");
    // The program reads files itself and documents through the host bridge.
    expect(description).toMatch(/pd\.read_\*, open, glob/);
    expect(description).toContain("read_document(ref)");
    expect(description).toContain("OUT_DIR");
    expect(description).toMatch(/assign result/i);
    expect(description).toMatch(/state persists per session/i);
    expect(description).toContain("no network/pip");
    expect(description.length).toBeLessThan(340);
    expect(
      (specs[0]?.function.parameters as { properties?: { code?: { description?: string } } })
        .properties?.code?.description
    ).toBe("JS body");
  });
});

describe("shortenParameterDescription", () => {
  it("keeps the first sentence and caps at a word boundary", () => {
    expect(shortenParameterDescription("Relative path. Extra detail here.")).toBe("Relative path.");
    const long = "word ".repeat(40).trim();
    const short = shortenParameterDescription(long);
    expect(short.length).toBeLessThanOrEqual(PARAMETER_DESCRIPTION_MAX_CHARS);
    expect(short.endsWith("…")).toBe(true);
    expect(short).not.toMatch(/\s…$/);
  });
});
