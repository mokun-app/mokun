import type { ProviderToolDefinition } from "../../provider/openai-compatible-gateway.js";

import { toolIcons } from "./tool-icons.js";
export const BOOTSTRAP_STACK_TOOLS: ProviderToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "workspace_bootstrap_stack",
      description:
        "Opt-in scaffold catalog (npm/pip/cargo/...). Not a mandate and not vanilla-web by default. How: {action: list|bootstrap|status, stack}. Skip if you will write manifests yourself. Records `.mokun/stack-bootstrap.json`. Stacks include Node (`vite-react`, `next-app`, `next-prisma`, `next-fullstack`), Python (`python-app`, `python-flask`, `django`), Rust (`rust-cli`, `rust-lib`), Go (`go-cli`), Swift (`swiftui-macos-spm`, `swiftui-xcode-macos`, `swift-spm-cli`), Ruby (`rails-api`), static (`vanilla-web`). A call without a stack id only lists this catalog.",
      parameters: {
        type: "object",
        properties: {
          action: {
            type: "string",
            enum: ["bootstrap", "status", "list"],
            description:
              "bootstrap: scaffold + install. status: check bootstrap marker. list: available stacks."
          },
          stack: {
            type: "string",
            description: "Stack id from the catalog; omitted, the call only lists the catalog."
          },
          force: {
            type: "boolean",
            description: "Re-run scaffold/install even when the stack is already bootstrapped."
          }
        },
        required: ["action"]
      }
    }
  }
];

export const BOOTSTRAP_STACK_TOOLS_ICONS = toolIcons({
  write: ["workspace_bootstrap_stack"]
});
