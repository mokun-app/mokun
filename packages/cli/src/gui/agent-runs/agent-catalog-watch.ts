// ── Agent folder watch ──────────────────────────────────────────────────────
// Definitions are plain files: a hand edit in `<project>/.mokun/agents` or
// `<configDir>/agents` must reach the scheduler and the status without an IPC
// write. One change-feed subscription per agent folder; a burst settles into
// one `onChange`.
import path from "node:path";
import { workspaceChangeFeed } from "@mokun/runtime";

import { readChatProjectIndex } from "../chat-project-index.js";
import type { GuiRuntimeContext } from "../gui-runtime-context.js";
import { servesProjectAgents, sharedAgentProject } from "./agent-catalog.js";

export interface CatalogWatchDeps {
  dirs(): string[];
  onChange(): void;
  /** Test seam — production uses `workspaceChangeFeed`. */
  feedFor?(dir: string): { onSettled(listener: () => void): () => void };
}

/** Every folder an agent definition can live in, for the projects this runtime serves triggers for. */
export function agentDefinitionDirs(
  ctx: Pick<GuiRuntimeContext, "configDir" | "workspaceRoot" | "isChatMode">
): string[] {
  if (!ctx.isChatMode) {
    return [path.join(ctx.configDir, "agents"), path.join(ctx.workspaceRoot, ".mokun", "agents")];
  }
  const roots = [sharedAgentProject(ctx).root];
  for (const record of readChatProjectIndex(ctx.configDir).projects) {
    if (servesProjectAgents(record)) roots.push(record.rootPath);
  }
  return [
    path.join(ctx.configDir, "agents"),
    ...roots.map((r) => path.join(r, ".mokun", "agents"))
  ];
}

export class AgentCatalogWatch {
  private readonly subscriptions = new Map<string, () => void>();

  constructor(private readonly deps: CatalogWatchDeps) {}

  /** Follow the current set of folders (a new chat project adds one); true when the set changed. */
  sync(): boolean {
    let added = false;
    const wanted = new Set(this.deps.dirs().map((dir) => path.resolve(dir)));
    for (const [dir, stop] of this.subscriptions) {
      if (wanted.has(dir)) continue;
      stop();
      this.subscriptions.delete(dir);
      added = true;
    }
    for (const dir of wanted) {
      if (this.subscriptions.has(dir)) continue;
      added = true;
      const feed = (this.deps.feedFor ?? workspaceChangeFeed)(dir);
      this.subscriptions.set(
        dir,
        feed.onSettled(() => this.deps.onChange())
      );
    }
    return added;
  }

  stop(): void {
    for (const stop of this.subscriptions.values()) stop();
    this.subscriptions.clear();
  }
}
