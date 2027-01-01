import type { MokunHookEvent } from "./hooks-config-normalize.js";

export interface MokunCommandHook {
  type: "command";
  command: string;
  timeoutMs?: number;
  /**
   * PreToolUse only: when the hook does not complete (timeout, crash, cut-off
   * output) the call is blocked instead of going ahead unchecked. For hooks
   * that are a security control.
   */
  failClosed?: boolean;
  /** Imported Claude hooks only: started without waiting; its answer is not read. */
  async?: boolean;
  /**
   * Extra environment for the command. Set only on skill groups (the skill's
   * snapshot root); never read from `.mokun/hooks.json`.
   */
  env?: Record<string, string>;
}

export interface MokunHookMatcherGroup {
  matcher?: string;
  /** The matcher as its file spells it, when `matcher` translates it: shown to the user, never matched or hashed. */
  declaredMatcher?: string;
  hooks: MokunCommandHook[];
  /** Written for Claude Code: its script gets Claude's tool names and fields (`claude-hook-io.ts`). */
  dialect?: "claude";
  /**
   * Set on groups contributed by a skill's `hooks:` block. The runner re-checks
   * it through `SkillHookSource.verify` (the user-level skill-hook consent
   * store), so an untagged or unapproved skill group never runs. Never read
   * from `.mokun/hooks.json`.
   */
  skillTrust?: SkillHookTrustTag;
}

export interface SkillHookTrustTag {
  skillId: string;
  /** Trust hash of the approved skill package version (its snapshot) the group runs from. */
  trustHash: string;
}

export interface MokunProjectHooksConfig {
  enabled?: boolean;
  hooks?: Partial<Record<MokunHookEvent, MokunHookMatcherGroup[]>>;
  /** Set when the file exists but could not be read; the hooks in it are off. */
  loadError?: string;
}

/** Hook groups contributed at run time (active project skills' `hooks:`). */
export type MokunHookGroupsByEvent = Partial<Record<MokunHookEvent, MokunHookMatcherGroup[]>>;

/** Where a runner's skill-hook consent is checked: its workspace + Mokun's config dir. */
export interface HookTrustScope {
  workspaceRoot: string;
  configDir: string;
}

/**
 * Skill hooks for the runner (`skills/skill-hook-consent.ts`). Independent of
 * the project hooks file and its consent — the user approves each skill
 * package's hooks separately, in Mokun's own config dir.
 */
export interface SkillHookGroupsOptions {
  /** A skill was just activated: re-check the live packages (and ask) before answering. */
  recheck?: boolean;
}

export interface SkillHookSource {
  /** Groups of active, user-approved skills; may ask the user first. */
  groups(scope: HookTrustScope, options?: SkillHookGroupsOptions): Promise<MokunHookGroupsByEvent>;
  /** Re-check one group's tag against the user's consent store and its snapshot. */
  verify(tag: SkillHookTrustTag, scope: HookTrustScope): boolean;
}
