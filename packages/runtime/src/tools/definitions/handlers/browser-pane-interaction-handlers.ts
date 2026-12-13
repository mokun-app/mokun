/**
 * The `browser` tool's newer page actions — hover, drag, set_value, find,
 * viewport — mapped onto `BrowserPaneHost.interactions`. A call missing what it
 * needs is answered with what to pass, before the page is touched.
 */

import type { BrowserPaneCall } from "../../browser-pane/browser-pane-call.js";
import type { BrowserPaneHost } from "../../browser-pane/browser-pane-host.js";
import { failure, respond } from "./browser-pane-handler-shared.js";

type InteractionCall = Extract<
  BrowserPaneCall,
  { action: "hover" | "drag" | "set_value" | "find" | "viewport" }
>;

export async function runInteractionAction(
  call: InteractionCall,
  host: BrowserPaneHost
): Promise<string> {
  const { action } = call;
  switch (call.action) {
    case "hover": {
      if (!call.target)
        return failure(action, "hover needs a target: ref, role+name, text, selector, or x+y.");
      return respond(action, await host.interactions.hover(call.target));
    }
    case "drag": {
      if (!call.target || !call.to) {
        return failure(action, "drag needs target (what to pick up) and to (where to drop it).");
      }
      return respond(action, await host.interactions.drag(call.target, call.to));
    }
    case "set_value": {
      if (!call.target || call.value === undefined) {
        return failure(action, "set_value needs a target (the field) and a value.");
      }
      return respond(action, await host.interactions.setValue(call.target, call.value));
    }
    case "find": {
      if (!call.target) return failure(action, "find needs a role, name, text or selector.");
      const found = await host.interactions.find({
        target: call.target,
        ...(call.max !== undefined ? { limit: call.max } : {})
      });
      const state = host.state();
      return JSON.stringify({
        success: true,
        action,
        url: state?.url ?? "",
        title: state?.title ?? "",
        count: found.matches.length,
        matches: found.matches,
        truncated: found.truncated
      });
    }
    case "viewport": {
      if (!call.emulation)
        return failure(
          action,
          call.problem ?? "viewport needs a preset, a size or a color_scheme."
        );
      return respond(action, await host.interactions.emulate(call.emulation));
    }
  }
}
