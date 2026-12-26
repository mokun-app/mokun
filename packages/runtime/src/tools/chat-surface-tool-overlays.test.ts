import { describe, expect, it } from "vitest";
import type { ProviderToolDefinition } from "../provider/openai-compatible-gateway.js";
import {
  applyChatSurfaceControllerOverlays,
  applyChatSurfaceToolOverlays
} from "./chat-surface-tool-overlays.js";

function tool(name: string, description: string): ProviderToolDefinition {
  return {
    type: "function",
    function: { name, description, parameters: { type: "object", properties: {} } }
  };
}

describe("chat-surface-tool-overlays", () => {
  it("front-loads artifacts/ and run_analysis constraints on chat tools", () => {
    const overlaid = applyChatSurfaceToolOverlays([
      tool("workspace_create", "Create a file."),
      tool("run_analysis", "Run data analysis."),
      tool("shell_exec", "Run a command."),
      tool("workspace_read", "Read a file.")
    ]);
    expect(overlaid[0]!.function.description).toContain("artifacts/");
    expect(overlaid[1]!.function.description).toContain("several attachments");
    expect(overlaid[1]!.function.description).toContain("python -c");
    expect(overlaid[2]!.function.description).toContain("run_analysis");
    expect(overlaid[3]!.function.description).toBe("Read a file.");
  });

  it("states the durable-target rule once, on workspace_create", () => {
    const text = applyChatSurfaceToolOverlays([
      tool("workspace_create", "Create a file."),
      tool("workspace_append", "Append."),
      tool("shell_exec", "Run a command.")
    ])
      .map((t) => t.function.description)
      .join("\n");
    expect(text.match(/working folder when one is attached/g)).toHaveLength(1);
  });

  it("overlays controller-shaped tools the same way", () => {
    const [create] = applyChatSurfaceControllerOverlays([
      { name: "workspace_create", description: "Create a file." }
    ]);
    expect(create?.description).toContain("artifacts/");
  });

  it("names the chat download folders only on the chat surface", () => {
    const shared = "Download a file. If `path` is omitted, the file keeps the basename of the URL.";
    const [download] = applyChatSurfaceToolOverlays([tool("download_file", shared)]);
    expect(download!.function.description).toContain("artifacts/assets/<basename>");
    expect(download!.function.description).toContain("uploads/<basename>");
    expect(shared).not.toMatch(/artifacts\/|uploads\//);
  });

  it("points standing rules at update_project_instructions only where it is offered", () => {
    const memory = tool("extract_memory", "Save facts. Not for standing project rules.");
    const [withTool] = applyChatSurfaceToolOverlays([
      memory,
      tool("update_project_instructions", "Set the project rules.")
    ]);
    expect(withTool!.function.description).toContain("`update_project_instructions`");
    const [without] = applyChatSurfaceToolOverlays([memory]);
    expect(without!.function.description).toBe(memory.function.description);
  });
});
