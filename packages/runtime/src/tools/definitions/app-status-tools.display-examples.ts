import type { ToolDisplayExamples } from "../tool-display-examples.js";

export const DISPLAY_EXAMPLES: ToolDisplayExamples = {
  mokun_app_status: {
    success: JSON.stringify({
      success: true,
      app: { version: "1.4.0", platform: "macOS" },
      surface: "chat",
      model: { id: "sample-model-7b", provider: "lmstudio", local: true },
      approvalMode: "ask",
      memory: true,
      skills: { enabled: true, installed: 3, turnedOff: 0 },
      connectors: { enabled: true, servers: [{ name: "notes", state: "connected" }] },
      notifications: "important"
    }),
    shows: [],
    failure: JSON.stringify({
      success: false,
      error: "This Mokun host does not report its settings."
    })
  }
};
