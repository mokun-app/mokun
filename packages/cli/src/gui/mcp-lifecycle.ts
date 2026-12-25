// ── MCP stacks ────────────────────────────────────────────────────────────
// One stack per project the runtime serves (`mcp-stack.ts`), built lazily and
// released once the project has no live chat. MCP servers are NOT spawned at
// boot — `ensure` launches a project's servers on first real need (a send, an
// MCP settings call) so a warm pooled runtime doesn't pay the startup cost
// until a UI client actually uses it. A server several projects launch the same
// way is one pooled client (`McpClientPool`): global servers run once.
import path from "node:path";

import {
  McpClientPool,
  StdioMcpClient,
  createEnabledMcpClient,
  loadEnabledMcpServers,
  mirrorMcpServerSkills,
  removeMcpSkillMirror,
  elicitViaParkedUserInput,
  parkUserInputAsk,
  noteSuppressedError,
  unknownErrorMessage,
  type McpClientHandlers,
  type McpToolBridge,
  type McpToolFacts
} from "@mokun/runtime";

import { attachToolImage } from "./attachment-wiring.js";
import { grantedFolderRoots } from "./granted-folders.js";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { projectMcpConfigPaths, watchMcpConfig } from "@mokun/runtime";
import { McpStack, type McpStackHost, type McpSurface } from "@mokun/runtime";
import { getCodegraphMcpConfig } from "./codegraph-launch.js";
import { ensureCodegraphReady } from "./codegraph-manager.js";
import { ReleaseGrace } from "@mokun/runtime";
import { McpServerManager } from "@mokun/runtime";
import { noticeMcpOAuth, mcpServerScope } from "./mcp-oauth-notice.js";
import { focusedManagedRoot, mcpProjectRoot } from "./project-context.js";
import { projectDisabled, watchAppSwitches } from "./app-switches.js";
import { projectSettingsFor } from "./provider-bootstrap.js";
import type { SessionScope } from "./session-scope.js";
import { rediscoverProjectSkills } from "./skill-projects.js";
import { seedCodegraphAutoAttach } from "@mokun/runtime";
import type { PendingUserInput } from "./wire-builtin-tool-executor.js";

export class McpStacks implements Pick<McpToolBridge, "conversationsCalling"> {
  private readonly stacks = new Map<string, McpStack>();
  private readonly pool = new McpClientPool<McpStack>();
  private readonly host: McpStackHost;
  private readonly grace = new ReleaseGrace((root) => this.closeStack(root));
  /** The files the stacks read, followed for edits made outside the GUI: the global config, and each project's own. */
  private readonly configWatches = new Map<string, { close: () => void }>();

  constructor(private readonly ctx: GuiRuntimeContext) {
    this.configWatches.set(
      "",
      watchMcpConfig([path.join(ctx.configDir, "mcp.json")], () => void this.applyExternalEdit())
    );
    this.configWatches.set("app-switches", watchAppSwitches(ctx));
    this.host = {
      configDir: ctx.configDir,
      isChatMode: ctx.isChatMode,
      workspaceRoot: ctx.workspaceRoot,
      pool: this.pool,
      mcpEnabled: (root) => projectSettingsFor(ctx, root).mcpEnabled !== false,
      disabledServersOf: (root) => projectDisabled(ctx, root).mcpServers,
      handlersFor: (holders) => this.handlersFor(holders),
      surfaceChanged: (stack) => this.applySurface(stack),
      serverUnavailable: (stack, serverId) => {
        for (const scope of this.scopesOf(stack.root))
          scope.controller.disableMcpServerTools(serverId);
      },
      projectHasStack: (root) => this.stacks.has(root),
      rootsChanged: () => this.notifyRootsChanged(),
      skillsChanged: (root) => rediscoverProjectSkills(ctx, [root]),
      reportError: (source, error) => ctx.reportError(source, error),
      io: {
        loadEnabledServers: (options) => loadEnabledMcpServers(options),
        createClient: (server, options) => createEnabledMcpClient(server, options),
        mirrorSkills: (root, servers) => mirrorMcpServerSkills(root, servers),
        removeSkillMirror: (root) => removeMcpSkillMirror(root)
      },
      ensureCodegraphReady: (root) => ensureCodegraphReady(root),
      createCodegraphClient: (root, id) => new StdioMcpClient(getCodegraphMcpConfig(root, id)),
      imageDepsFor: (sessionId) => ({
        ...(sessionId ? { sessionId } : {}),
        attachImageFromPath: (id, sourcePath) => attachToolImage(ctx, id, sourcePath)
      })
    };
  }

  rootFor(scope: Pick<SessionScope, "workspaceOverride">): string {
    return mcpProjectRoot(this.ctx, scope);
  }

  /** The project the clients show (focus-level: IPC defaults without a named project). */
  focusedRoot(): string {
    return focusedManagedRoot(this.ctx);
  }

  /** The project's stack, created (and its server names read) on first mention. */
  stackFor(root: string): McpStack {
    let stack = this.stacks.get(root);
    if (!stack) {
      stack = new McpStack(root, this.host);
      this.stacks.set(root, stack);
      void stack.prime();
      this.configWatches.set(
        root,
        watchMcpConfig(projectMcpConfigPaths(root), () => void this.applyExternalEdit(root))
      );
    }
    return stack;
  }

  peek(root: string): McpStack | undefined {
    return this.stacks.get(root);
  }

  /** The stack of a conversation's project, if it was ever built. */
  peekFor(scope: Pick<SessionScope, "workspaceOverride">): McpStack | undefined {
    return this.stacks.get(this.rootFor(scope));
  }

  surfaceFor(scope: Pick<SessionScope, "workspaceOverride">): McpSurface | undefined {
    return this.peekFor(scope)?.surface();
  }

  /** The project's servers, launched on first need. */
  async ensure(root: string): Promise<McpStack> {
    this.grace.returned(root);
    const stack = this.stackFor(root);
    await stack.ready();
    return stack;
  }

  roots(): string[] {
    return [...this.stacks.keys()];
  }

  /** Reconnect one project's stack, or every live one; a project with no stack has nothing to reload. */
  async reload(root?: string): Promise<void> {
    await Promise.all(this.liveStacks(root).map((stack) => stack.reload()));
  }

  /** A change every project sees (a global server, a settings toggle): live stacks reload, `root`'s starts. */
  async reloadAll(root?: string): Promise<void> {
    const targets = new Set(this.stacks.keys());
    if (root !== undefined) targets.add(root);
    await Promise.all(
      [...targets].map((target) => {
        const stack = this.stackFor(target);
        return stack.isStarted() ? stack.reload() : stack.ready();
      })
    );
  }

  /** An MCP config file changed on disk: one project's stack, or every live one for the global file. */
  private applyExternalEdit(root?: string): Promise<void> {
    return Promise.all(
      this.liveStacks(root).map((stack) =>
        stack.applyExternalEdit().catch((error: unknown) => this.ctx.reportError("mcp", error))
      )
    ).then(() => undefined);
  }

  private liveStacks(root?: string): McpStack[] {
    if (root === undefined) return [...this.stacks.values()];
    const stack = this.stacks.get(root);
    return stack ? [stack] : [];
  }

  async refreshDisabledTools(): Promise<void> {
    await Promise.all([...this.stacks.values()].map((stack) => stack.refreshDisabledTools()));
  }

  /**
   * Chat: a project with no live chat keeps its stack for a grace period
   * (`mcp-stack-grace.ts`), then closes it (its pooled global servers stay).
   * A stack in grace still counts for `roots()`, roots/list and OAuth references.
   */
  releaseIdle(): void {
    if (!this.ctx.isChatMode) return;
    const live = new Set(this.ctx.sessionHost.liveScopes().map((scope) => this.rootFor(scope)));
    for (const root of live) this.grace.returned(root);
    for (const root of this.stacks.keys()) {
      if (!live.has(root)) this.grace.hold(root);
    }
  }

  private closeStack(root: string): void {
    const stack = this.stacks.get(root);
    if (!stack) return;
    if (this.ctx.sessionHost.liveScopes().some((scope) => this.rootFor(scope) === root)) return;
    this.stacks.delete(root);
    this.configWatches.get(root)?.close();
    this.configWatches.delete(root);
    void stack.release().catch((error: unknown) => {
      noteSuppressedError("mcp-lifecycle.releaseIdle", error, "best-effort");
    });
  }

  /** Conversations with a tool call open on `serverId`, in any project's stack. */
  conversationsCalling(serverId: string): string[] {
    return [
      ...new Set([...this.stacks.values()].flatMap((s) => s.bridge.conversationsCalling(serverId)))
    ];
  }

  /** Who owns a bridged tool for `sessionId`'s project; a session of no live chat asks every stack. */
  serverIdOf(toolName: string, sessionId: string | undefined): string | undefined {
    const scope = sessionId ? this.ctx.sessionHost.get(sessionId) : undefined;
    const stacks = scope ? [this.peekFor(scope)] : [...this.stacks.values()];
    for (const stack of stacks) {
      const owner = stack?.ownership.serverIdOf(toolName);
      if (owner !== undefined) return owner;
    }
    return undefined;
  }

  /** A prompt template a user invoked as a slash command, rendered by the project's own server. */
  renderPrompt(root: string, server: string, prompt: string, words: string[]): Promise<string> {
    const stack = this.stacks.get(root);
    if (!stack) return Promise.reject(new Error(`MCP server ${server} is not connected`));
    return stack.bridge.renderPromptCommand(server, prompt, words);
  }

  unavailableServers(root: string): string[] {
    return this.stacks.get(root)?.bridge.getHealth().listUnavailable() ?? [];
  }

  failedServers(root: string): Array<{ server: string; error: string }> {
    return (this.stacks.get(root)?.bridge.getHealth().listFailures() ?? []).map(
      ({ serverId, error }) => ({ server: serverId, error })
    );
  }

  /** Plan mode runs an MCP tool only when its server declared it read-only. */
  isReadOnly(root: string, toolName: string): boolean {
    return this.stacks.get(root)?.ownership.isReadOnly(toolName) ?? false;
  }

  /** What the owning server declared about a tool, for the approval dialog. */
  factsOf(root: string, toolName: string): McpToolFacts | undefined {
    return this.stacks.get(root)?.ownership.factsOf(toolName);
  }

  /** A chat picked or dropped a working folder: every server re-reads `roots/list`. */
  notifyRootsChanged(): void {
    this.pool.notifyRootsChanged((serverId, error) => {
      console.warn(`[mcp:${serverId}] roots/list_changed not sent: ${unknownErrorMessage(error)}`);
    });
    for (const stack of this.stacks.values()) stack.bridge.notifyRootsChanged();
  }

  /** Stop cancels the servers' children, not only the loop; the next call reconnects them. */
  async disconnectAll(): Promise<void> {
    await this.pool.disconnectAll();
    await Promise.allSettled([...this.stacks.values()].map((stack) => stack.bridge.shutdown()));
  }

  async shutdown(): Promise<void> {
    this.grace.clear();
    for (const watch of this.configWatches.values()) watch.close();
    this.configWatches.clear();
    const stacks = [...this.stacks.values()];
    this.stacks.clear();
    await Promise.allSettled(stacks.map((stack) => stack.release()));
    await this.pool.disconnectAll();
  }

  private scopesOf(root: string): SessionScope[] {
    return this.ctx.sessionHost.liveScopes().filter((scope) => this.rootFor(scope) === root);
  }

  /** Push the stack's surface into its project's chats — and only those. */
  private applySurface(stack: McpStack): void {
    const surface = stack.surface();
    for (const scope of this.scopesOf(stack.root)) {
      scope.controller.updateMcpTools(
        surface.tools,
        surface.pinned,
        surface.configured,
        surface.connected,
        surface.disabledNames,
        surface.disabledTools
      );
      seedCodegraphAutoAttach(this.ctx, surface.connected, scope.controller);
      scope.store.setState((prev) => ({
        ...prev,
        mcpConnected: surface.connected.length,
        mcpTotal: stack.total
      }));
    }
  }

  /** What the GUI host services for every MCP server: roots, MCP Apps, list changes, sign-in notices, elicitation. */
  private handlersFor(holders: () => ReadonlySet<McpStack>): McpClientHandlers {
    const { ctx } = this;
    return {
      // The projects that launch this server, and every folder their live chats were granted.
      roots: () =>
        grantedFolderRoots(
          ctx,
          [...holders()].map((stack) => stack.root)
        ),
      // The GUI clients render MCP Apps views inline (`mcp-app-view.ts`).
      mcpApps: true,
      // A server's skills join the project's catalog, off until the user enables them.
      skills: true,
      // Re-list a server's surface when it announces a change, instead of
      // going stale until a manual reload.
      onListChanged: (serverId, kind) => {
        for (const stack of holders()) stack.notifyListChanged(serverId, kind);
      },
      onOAuthNotice: (serverId, notice) => noticeMcpOAuth(ctx, serverId, notice),
      // Asked in the chat whose tool call it belongs to (a pooled server is
      // shared by several projects' chats); ambiguous → the chat in front.
      elicitation: (params, { serverId }) => {
        const scope = mcpServerScope(ctx, serverId);
        return elicitViaParkedUserInput(
          (request) =>
            parkUserInputAsk(scope.store, {
              id: request.id,
              steps: request.steps as PendingUserInput["steps"]
            }),
          params,
          { serverId }
        );
      }
    };
  }
}

/**
 * Wires `ctx.mcpServerManager` and `ctx.mcpStacks`. Must run after
 * `wireSharedAgentServices` (needs `ctx.permissionPolicy`) and before the
 * session lifecycle builds the first controller.
 */
export function setupMcpLifecycle(ctx: GuiRuntimeContext): void {
  ctx.mcpServerManager = new McpServerManager(ctx.configDir, ctx.workspaceRoot);
  ctx.mcpStacks = new McpStacks(ctx);
  // Permission rules (`mcp__github`) name a server; whose tool list says which
  // server owns a bridged name depends on the chat's project.
  ctx.permissionPolicy.setMcpServerIdResolver((toolName, sessionId) =>
    ctx.mcpStacks.serverIdOf(toolName, sessionId)
  );
  ctx.sessionHost.onActivityChange(() => ctx.mcpStacks.releaseIdle());
  // A focused chat's project shows its server names before its first send.
  ctx.sessionHost.onFocusChange(
    (scope) => void ctx.mcpStacks.stackFor(ctx.mcpStacks.rootFor(scope))
  );
  void ctx.mcpStacks.stackFor(ctx.workspaceRoot);
}
