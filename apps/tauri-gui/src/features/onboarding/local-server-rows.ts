/** What one found-server row says and offers, from the runtime's status alone. */

import { uiText } from "../../i18n/ui-text.js";
import type { LocalServer } from "../providers/local-servers.js";

/**
 * `ready`: models to choose from ("Use"); `needs-model`: running with nothing
 * loaded; `down`: listed because it always is, but not answering.
 */
export type LocalRowState = "ready" | "needs-model" | "down";

export interface LocalRowView {
  state: LocalRowState;
  detail: string;
  /** The dot before the detail: green while it answers with models, amber when it needs one. */
  dot: "success" | "warning" | null;
}

/** "Running · <model | N models> · Nk context". */
function runningDetail(server: LocalServer): string {
  const parts: string[] = [uiText("onboarding.model.status.running")];
  const [only] = server.models;
  if (server.models.length === 1 && only) parts.push(only);
  else if (server.models.length > 1) {
    parts.push(uiText("providers.badge.models", { count: server.models.length }));
  }
  if (server.contextTokens) {
    parts.push(
      uiText("onboarding.model.status.context", { count: Math.floor(server.contextTokens / 1000) })
    );
  }
  return parts.join(" · ");
}

export function localRowView(server: LocalServer): LocalRowView {
  switch (server.status) {
    case "running":
      return { state: "ready", detail: runningDetail(server), dot: "success" };
    case "running-no-models":
      return {
        state: "needs-model",
        detail: uiText("onboarding.model.status.loadModel", { name: server.name }),
        dot: "warning"
      };
    case "not-running":
      return { state: "down", detail: uiText("onboarding.model.status.notRunning"), dot: null };
  }
}

const FEATURED_LOCAL_KINDS = ["lmstudio", "ollama"];

/** LM Studio, then Ollama, then the rest in the order the runtime found them. */
export function orderLocalServers(servers: readonly LocalServer[]): LocalServer[] {
  const rank = (server: LocalServer): number => {
    const at = FEATURED_LOCAL_KINDS.indexOf(server.kind);
    return at < 0 ? FEATURED_LOCAL_KINDS.length : at;
  };
  return servers
    .map((server, index) => ({ server, index }))
    .sort((a, b) => rank(a.server) - rank(b.server) || a.index - b.index)
    .map((entry) => entry.server);
}

/** The server worth a hero card: the first, in `orderLocalServers` order, that runs with models. */
export function foundServer(servers: readonly LocalServer[]): LocalServer | null {
  return orderLocalServers(servers).find((server) => server.status === "running") ?? null;
}
