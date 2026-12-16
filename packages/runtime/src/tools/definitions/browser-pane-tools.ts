import type { ProviderToolDefinition } from "../../provider/openai-compatible-gateway.js";
import { TOOL_CALL_PURPOSE_ARGUMENT, TOOL_CALL_PURPOSE_PARAMETER } from "../tool-call-purpose.js";

import { toolIcons } from "./tool-icons.js";
export const BROWSER_PANE_ACTIONS = [
  "navigate",
  "snapshot",
  "click",
  "hover",
  "drag",
  "type",
  "set_value",
  "press",
  "scroll",
  "find",
  "read_text",
  "console",
  "network",
  "evaluate",
  "screenshot",
  "viewport",
  "back",
  "forward",
  "reload",
  "wait",
  "batch",
  "tabs",
  "new_tab",
  "switch_tab",
  "close_tab",
  "close",
  "record_start",
  "record_stop",
  "run_workflow",
  "list_workflows",
  "dialog",
  "upload",
  "downloads",
  "pdf"
] as const;

export type BrowserPaneToolAction = (typeof BROWSER_PANE_ACTIONS)[number];

export const BROWSER_PANE_TOOL_NAME = "browser";

/** Actions that work only while the user's "Developer mode" browser setting is on. */
export const BROWSER_PANE_DEVELOPER_ACTIONS: readonly BrowserPaneToolAction[] = [
  "console",
  "network",
  "evaluate"
];

/** Where a `browser` call runs: the pane beside the chat, or the user's own Chromium browser through the Mokun extension. */
export const BROWSER_PANE_ENGINES = ["pane", "chrome"] as const;

export const BROWSER_PANE_VIEWPORT_PRESETS = ["mobile", "tablet", "desktop", "fit"] as const;
export const BROWSER_PANE_COLOR_SCHEMES = ["light", "dark"] as const;
export const BROWSER_PANE_CLICK_BUTTONS = ["left", "right", "middle"] as const;

const num = { type: "number" } as const;
const str = { type: "string" } as const;

/** Keys that name one element (declared in the order a model writes them). */
const TARGET_KEYS = {
  ref: { type: "string", description: "Ref from the latest snapshot, e.g. e12 (preferred)." },
  selector: { type: "string", description: "CSS selector." },
  role: { type: "string", description: "ARIA role (button, link…)." },
  name: { type: "string", description: "Accessible name, partial." },
  text: { type: "string", description: "Visible text." },
  x: { type: "number", description: "Viewport CSS px, with y." },
  y: num,
  nth: { type: "number", description: "0-based, when several match." }
} as const;

/** The destination of a drag: the same keys, described once on `target`. */
const DESTINATION_KEYS = { ref: str, role: str, name: str, text: str, x: num, y: num } as const;

const OPTIONS_KEYS = {
  button: {
    type: "string",
    enum: [...BROWSER_PANE_CLICK_BUTTONS],
    description: "click: mouse button."
  },
  count: { type: "number", description: "click: 1-3 (double, triple)." },
  modifiers: { type: "array", items: str, description: "click: keys held, e.g. Shift, Meta." },
  submit: { type: "boolean", description: "type: press Enter afterwards." },
  depth: { type: "number", description: "snapshot: levels to list." },
  scale: { type: "number", description: "screenshot: size factor, 0.1-1." }
} as const;

const VIEWPORT_KEYS = {
  preset: { type: "string", enum: [...BROWSER_PANE_VIEWPORT_PRESETS] },
  width: num,
  height: num,
  color_scheme: { type: "string", enum: [...BROWSER_PANE_COLOR_SCHEMES] }
} as const;

/** Said on the tool: the wire cuts a parameter's description to one short sentence. */
const OWN_BROWSER_DESCRIPTION =
  ' engine "chrome" works in the user\'s own browser (Chrome, Edge, Brave…) with their sign-ins: only when they ask for it, and then in every call. ' +
  "Start there with tabs: it connects and lists the tabs they shared; value names the browser if they did.";

/**
 * The `browser` definition for one developer-mode state. With it off the
 * console / network / evaluate actions and the `expression` key are absent
 * from schema and card; the handler still refuses them (fail closed). The
 * `engine` key is offered only when the Mokun extension is installed in one of
 * the user's browsers (`chromeEngine`).
 */
export function browserPaneToolDefinition(
  developerMode: boolean,
  chromeEngine = false
): ProviderToolDefinition {
  const actions = BROWSER_PANE_ACTIONS.filter(
    (action) => developerMode || !BROWSER_PANE_DEVELOPER_ACTIONS.includes(action)
  );
  return {
    type: "function",
    function: {
      name: BROWSER_PANE_TOOL_NAME,
      description:
        "The browser pane beside the chat: a persistent browser the user watches live; login persists. " +
        "navigate opens a URL; snapshot lists elements as [ref=eN] to click/hover/type/set_value/drag/scroll with target {ref} (or role+name, text, x+y). " +
        "find lists refs; read_text returns text; screenshot shows the page; viewport emulates a device; batch runs steps in one call. " +
        "tabs/new_tab/switch_tab/close_tab manage tabs; record_start/record_stop/run_workflow/list_workflows save and replay. " +
        "dialog answers a page dialog; upload sends files; downloads lists saved files; pdf prints the page." +
        (chromeEngine ? OWN_BROWSER_DESCRIPTION : ""),
      parameters: {
        type: "object" as const,
        properties: {
          action: {
            type: "string",
            enum: [...actions],
            description: "screenshot: show it in your answer as ![what it shows](screenshot_path)."
          },
          // Declared right after `action`: grammar-constrained serving writes keys in
          // declared order, so a model that writes it last loses only this note.
          [TOOL_CALL_PURPOSE_ARGUMENT]: TOOL_CALL_PURPOSE_PARAMETER,
          ...(chromeEngine
            ? {
                engine: {
                  type: "string",
                  enum: [...BROWSER_PANE_ENGINES],
                  description:
                    "chrome: the user's own browser, via the Mokun extension (default pane)."
                }
              }
            : {}),
          url: {
            type: "string",
            description:
              "navigate: URL, host (localhost:3000) or a local file path in the workspace."
          },
          ...(developerMode
            ? {
                expression: {
                  type: "string",
                  description:
                    "evaluate: the JavaScript expression to run in the page (alias: code)."
                }
              }
            : {}),
          workflow: {
            type: "string",
            description: "record_start/run_workflow: the workflow name."
          },
          target: {
            type: "object",
            description: "The element to act on (also scopes snapshot, filters find).",
            properties: TARGET_KEYS
          },
          files: {
            type: "array",
            items: str,
            description: "upload: paths of the files to send (workspace or granted folders)."
          },
          to: {
            type: "object",
            description: "drag: drop point, like target.",
            properties: DESTINATION_KEYS
          },
          region: {
            type: "object",
            description: "screenshot: zoom area, CSS px.",
            properties: { x: num, y: num, width: num, height: num }
          },
          viewport: {
            type: "object",
            description: "viewport: emulated device; desktop resets.",
            properties: VIEWPORT_KEYS
          },
          options: {
            type: "object",
            description: "Extras for click, type, snapshot and screenshot.",
            properties: OPTIONS_KEYS
          },
          steps: {
            type: "array",
            description: "batch: calls run in order on this tab, stopping at a failure.",
            items: {
              type: "object",
              description: "Like a call; navigate only first, snapshot/find/screenshot only last.",
              properties: { action: str },
              required: ["action"],
              additionalProperties: true
            }
          },
          value: {
            type: "string",
            description:
              "type/set_value: text/option/true; wait: text/ms; tab: id; dialog: accept|dismiss"
          },
          text: { type: "string", description: "dialog: the answer typed into a prompt()." },
          key: { type: "string", description: "press: key or chord, e.g. Enter, Escape, Meta+a." },
          delta_y: {
            type: "number",
            description: "scroll: pixels, negative scrolls up; with target, scrolls it into view."
          }
        },
        required: ["action"]
      }
    }
  };
}

/** The full definition (developer mode on): the registry entry, dispatch and effects key off it. */
export const BROWSER_PANE_TOOLS: ProviderToolDefinition[] = [browserPaneToolDefinition(true)];

/**
 * The surface's `browser` entry for the session's latched settings: `false`
 * developer mode swaps in the definition without console / network / evaluate,
 * `chromeEngine` adds the `engine` key; `undefined` developer mode (eval,
 * tests) keeps the full one.
 */
export function withBrowserSurface<T extends ProviderToolDefinition>(
  tools: T[],
  surface: { developerMode?: boolean | undefined; chromeEngine?: boolean | undefined }
): Array<T | ProviderToolDefinition> {
  const { developerMode, chromeEngine } = surface;
  if (developerMode !== false && chromeEngine !== true) return tools;
  return tools.map((tool) =>
    tool.function.name === BROWSER_PANE_TOOL_NAME
      ? browserPaneToolDefinition(developerMode !== false, chromeEngine === true)
      : tool
  );
}

export const BROWSER_PANE_TOOLS_ICONS = toolIcons({
  browser: ["browser"]
});
