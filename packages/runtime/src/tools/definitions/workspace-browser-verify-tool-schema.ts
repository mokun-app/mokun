/** The schema of `workspace_browser_verify`, listed by the workspace QA schemas. */

import type { ProviderToolDefinition } from "../../provider/openai-compatible-gateway.js";

export const WORKSPACE_BROWSER_VERIFY_TOOL_SCHEMA: ProviderToolDefinition = {
  type: "function",
  function: {
    name: "workspace_browser_verify",
    description:
      "Headless browser verify/inspect. One call opens the page, can click/fill/type, assert, screenshot (auto-vision), and return a compact a11y snapshot.\n\n" +
      "Modes: mode=verify (default) for evidence/done-gate — thin structural recipe merge when shallow, screenshot on fail. " +
      "mode=inspect for visual/layout debugging — screenshot+a11y snapshot on by default, no recipe merge, vision auto-attached.\n\n" +
      "For static HTML: omit url (ephemeral server). For dev servers: pass url.\n\n" +
      "Chromium is Mokun infrastructure — do NOT install a browser driver into the user project.",
    parameters: {
      type: "object",
      properties: {
        mode: {
          type: "string",
          enum: ["verify", "inspect"],
          description:
            "verify = evidence defaults; inspect = visual debug (screenshot+snapshot, vision attach, no auto recipe)."
        },
        url: {
          type: "string",
          description:
            "Full http(s) URL to verify. Use for Vite/Next/dev servers. Omit when verifying static HTML (uses ephemeral server)."
        },
        html_path: {
          type: "string",
          description:
            "Relative path to index.html when Mokun should serve static files locally. Auto-detected when omitted."
        },
        compare_to: {
          type: "string",
          description:
            "Second page (http(s) URL or html path) loaded at the same device size as the target. Adds `compare`: where colors, font families / sizes / weights, spacing and radii differ, plus both pictures. Report only. For a mockup of a screen that already exists: target = the mockup, compare_to = its running route."
        },
        no_console_errors: {
          type: "boolean",
          description: "Fail when console/page errors are present. Default true."
        },
        evaluate: {
          type: "array",
          description:
            "Load-phase JS expressions (before clicks) — each must be truthy. Prefer structural checks (presence, mount, text). Put interaction outcomes in post_click_evaluate. For empty initial states, seed with seed_evaluate first.",
          items: {
            oneOf: [
              { type: "string" },
              {
                type: "object",
                properties: {
                  expression: { type: "string" },
                  label: { type: "string" }
                },
                required: ["expression"]
              }
            ]
          }
        },
        seed_evaluate: {
          type: "array",
          description:
            "Soft seed expressions after load, before load asserts. Use to plant sample state on empty pages. Failures are reported but do not fail the run.",
          items: {
            oneOf: [
              { type: "string" },
              {
                type: "object",
                properties: {
                  expression: { type: "string" },
                  label: { type: "string" }
                },
                required: ["expression"]
              }
            ]
          }
        },
        click: {
          type: "array",
          description: "Optional click actions after load.",
          items: {
            type: "object",
            properties: {
              selector: { type: "string" },
              description: { type: "string" },
              wait_after_ms: { type: "integer" }
            },
            required: ["selector"]
          }
        },
        fill: {
          type: "array",
          description:
            "Type/fill into inputs (selector + text). Runs after clicks. Prefer this over keyboard for forms/modals.",
          items: {
            type: "object",
            properties: {
              selector: { type: "string" },
              text: { type: "string" },
              description: { type: "string" },
              wait_after_ms: { type: "integer" },
              clear: { type: "boolean" }
            },
            required: ["selector", "text"]
          }
        },
        post_click_evaluate: {
          type: "array",
          description:
            "Post-interaction JS assertions after clicks/keyboard. Use for the behavior under test (modal open, state change, content appeared).",
          items: {
            oneOf: [
              { type: "string" },
              {
                type: "object",
                properties: {
                  expression: { type: "string" },
                  label: { type: "string" }
                },
                required: ["expression"]
              }
            ]
          }
        },
        keyboard: {
          type: "array",
          description:
            "Optional keyboard actions after load/clicks. Hold a key with hold_ms and attach truthy JS assertions with evaluate_after.",
          items: {
            type: "object",
            properties: {
              key: { type: "string" },
              description: { type: "string" },
              hold_ms: { type: "integer" },
              wait_after_ms: { type: "integer" },
              evaluate_after: {
                type: "array",
                items: {
                  oneOf: [
                    { type: "string" },
                    {
                      type: "object",
                      properties: {
                        expression: { type: "string" },
                        label: { type: "string" }
                      },
                      required: ["expression"]
                    }
                  ]
                }
              }
            },
            required: ["key"]
          }
        },
        wait_after_load_ms: {
          type: "integer",
          description: "Milliseconds to wait after DOMContentLoaded before assertions. Default 500."
        },
        timeout_ms: {
          type: "integer",
          description: "Navigation/click timeout in ms. Default 15000."
        },
        screenshot: {
          type: "boolean",
          description:
            "Capture full-page PNG under .mokun/verify-screenshots/ and auto-attach for vision. Default on for mode:inspect; on failure for mode:verify. A deck page ([data-deck] of [data-slide]) gives numbered contact sheets of ALL its slides (12 per sheet) in this one call."
        },
        slide: {
          type: "integer",
          description:
            "Deck page only: open it at slide N (1-based) once the deck stage is ready, before seed_evaluate and the checks; the screenshot is then that slide, not the contact sheets."
        },
        snapshot: {
          type: "boolean",
          description:
            "Include a compact a11y/DOM interactive-element tree in the result. Default on for mode:inspect."
        },
        auto_behavioral_recipe: {
          type: "boolean",
          description:
            "When true (default in mode:verify), merge a thin structural recipe if the call is shallow. Default false in mode:inspect. Never injects canvas pixel or keyboard-physics asserts."
        },
        device: {
          type: "string",
          enum: ["phone", "tablet", "desktop"],
          description:
            "Viewport to load the page at: phone 390px (touch), tablet 820px, desktop 1280px. Default: the browser window. Re-run per device to check a responsive page."
        },
        color_scheme: {
          type: "string",
          enum: ["light", "dark"],
          description:
            "Load the page with this prefers-color-scheme (light or dark). Default: the browser's."
        },
        camera: {
          type: "string",
          description:
            "Webcam for the page: a picture's path, test_pattern, or denied. Without it the page finds no camera; it is never the user's own. A picture (a face, a QR code) becomes a clip that holds still, then moves; the result says when."
        },
        storage_state: {
          type: "string",
          enum: ["session", "none"],
          description:
            'Default: a blank profile. "session" starts the verify context from this conversation\'s browser-pane sign-in state for local dev servers (localhost) only — sign-ins for other sites are never shared. Incognito chats share nothing.'
        }
      },
      required: []
    }
  }
};
