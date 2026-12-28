import type { ProviderToolDefinition } from "../../provider/openai-compatible-gateway.js";

import { toolIcons } from "./tool-icons.js";

/** A real debugger (code mode; handler `handlers/debug-tool-handlers.ts`). */
export const DEBUG_TOOLS: ProviderToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "debug_program",
      description:
        "Run a program in a real debugger: breakpoints, stepping, variables. For Python (a .py file or module=pytest; needs debugpy), Go (a .go file or package folder, test=true for its tests; needs dlv) and compiled binaries with debug information such as C, C++, Rust, Swift (lldb). One program at a time. How: launch {program|module, args?, breakpoints?, test?, working_directory?} runs to the first stop and reports where, the locals, the stack and new output; then continue, step {step: over|into|out}, variables {frame?}, evaluate {expression, frame?}, breakpoints {breakpoints} (replaces all), pause, stop. A program that has not stopped after wait_seconds (default 10) keeps running: continue waits on, pause interrupts it. Go and compiled programs run outside the sandbox after the user approved the start. Stop it when you are done.",
      parameters: {
        type: "object" as const,
        properties: {
          action: {
            type: "string",
            enum: [
              "launch",
              "breakpoints",
              "continue",
              "step",
              "pause",
              "variables",
              "evaluate",
              "stop"
            ]
          },
          program: { type: "string", description: "Relative path of what to run." },
          module: { type: "string", description: "Python module to run in place of a file." },
          args: { type: "array", items: { type: "string" } },
          test: { type: "boolean", description: "Go: debug the package's tests." },
          working_directory: { type: "string" },
          breakpoints: {
            type: "array",
            items: {
              type: "object",
              properties: {
                file: { type: "string" },
                line: { type: "integer" },
                condition: { type: "string", description: "Stop only when this is true." }
              },
              required: ["file", "line"]
            }
          },
          step: { type: "string", enum: ["over", "into", "out"] },
          expression: { type: "string" },
          frame: { type: "integer", description: "Position in the stack; 0 is where it stopped." },
          wait_seconds: { type: "number" }
        },
        required: ["action"]
      }
    }
  }
];

export const DEBUG_TOOLS_ICONS = toolIcons({
  terminal: ["debug_program"]
});
