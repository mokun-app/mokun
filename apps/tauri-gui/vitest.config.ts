import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

const runtimeBrowserProtocol = fileURLToPath(
  new URL("../../packages/runtime/src/ipc/browser.ts", import.meta.url)
);
const runtimeWhiteboardEditor = fileURLToPath(
  new URL("../../packages/runtime/src/whiteboard-editor/index.ts", import.meta.url)
);
const runtimeDesignPreviewAgent = fileURLToPath(
  new URL("../../packages/runtime/src/design-preview-agent/index.ts", import.meta.url)
);

// Two isolated projects so DOM globals never contaminate the pure Node tests:
// - node: reducers/decoders/selectors/layout (`*.test.ts`)
// - jsdom: component behavior and accessibility (`*.test.tsx`)
export default defineConfig({
  test: {
    projects: [
      {
        resolve: {
          alias: {
            "@mokun/runtime/ipc/browser": runtimeBrowserProtocol,
            "@mokun/runtime/whiteboard-editor": runtimeWhiteboardEditor,
            "@mokun/runtime/design-preview-agent": runtimeDesignPreviewAgent
          }
        },
        test: {
          name: "node",
          include: ["src/**/*.test.ts", "scripts/**/*.test.mjs"],
          testTimeout: 10000,
          hookTimeout: 10000,
          environment: "node"
        }
      },
      {
        resolve: {
          alias: {
            "@mokun/runtime/ipc/browser": runtimeBrowserProtocol,
            "@mokun/runtime/whiteboard-editor": runtimeWhiteboardEditor,
            "@mokun/runtime/design-preview-agent": runtimeDesignPreviewAgent
          }
        },
        test: {
          name: "jsdom",
          include: ["src/**/*.test.tsx"],
          testTimeout: 10000,
          hookTimeout: 10000,
          environment: "jsdom",
          setupFiles: ["src/test/jsdom-setup.ts"]
        }
      }
    ]
  }
});
