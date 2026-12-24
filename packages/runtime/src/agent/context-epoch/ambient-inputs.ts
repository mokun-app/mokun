/**
 * Mutable ambient inputs for ContextSource loaders.
 * Send-composer writes this bag before ensureInitialized / admitAtBoundary.
 */

export type ContextEpochSurface = "chat" | "code";

export interface ContextEpochEnvInput {
  workspaceSummary: string;
  cwd: string;
  surface: ContextEpochSurface;
}

export interface ContextEpochAmbientInputs {
  /** The chat's own folder (`mokun/chat-folder` chat source); absent in code mode. */
  chatFolder?: import("./sources/chat-folder.js").ChatFolderFacts | null;
  /** Chat working folder facts (`mokun/folder` chat source); `{attached:false}` when none. */
  folder?: import("./sources/folder.js").FolderSourceValue | null;
  /** E-mail cards the user edited (`mokun/email-drafts` chat source); null when none. */
  emailDrafts?: import("./sources/email-drafts.js").EditedEmailDraft[] | null;
  /** Chat project `DESIGN.md` (`mokun/design-system` history source); null when none. */
  designSystem?: import("../../design/project-design-system.js").ProjectDesignSystem | null;
  /** Answer style + about-you (`mokun/personalization` baseline source); null/absent = not fed. */
  personalization?: import("../../settings/app-settings.js").PersonalizationSettings | null;
  env: ContextEpochEnvInput | null;
  instructions: { version: string; content: string } | null;
  skillCatalog: Array<{ id?: string; name: string; description: string }> | null;
  /** Test clock; production omits and uses `new Date()`. */
  now?: () => Date;
}

export class AmbientInputStore {
  private inputs: ContextEpochAmbientInputs = {
    env: null,
    instructions: null,
    skillCatalog: null
  };

  get(): ContextEpochAmbientInputs {
    return this.inputs;
  }

  set(partial: Partial<ContextEpochAmbientInputs>): void {
    this.inputs = {
      env: partial.env !== undefined ? partial.env : this.inputs.env,
      instructions:
        partial.instructions !== undefined ? partial.instructions : this.inputs.instructions,
      skillCatalog:
        partial.skillCatalog !== undefined ? partial.skillCatalog : this.inputs.skillCatalog,
      ...((partial.chatFolder !== undefined ? partial.chatFolder : this.inputs.chatFolder) !==
      undefined
        ? {
            chatFolder:
              partial.chatFolder !== undefined ? partial.chatFolder : this.inputs.chatFolder
          }
        : {}),
      ...((partial.folder !== undefined ? partial.folder : this.inputs.folder) !== undefined
        ? { folder: partial.folder !== undefined ? partial.folder : this.inputs.folder }
        : {}),
      ...((partial.emailDrafts !== undefined ? partial.emailDrafts : this.inputs.emailDrafts) !==
      undefined
        ? {
            emailDrafts:
              partial.emailDrafts !== undefined ? partial.emailDrafts : this.inputs.emailDrafts
          }
        : {}),
      ...((partial.designSystem !== undefined ? partial.designSystem : this.inputs.designSystem) !==
      undefined
        ? {
            designSystem:
              partial.designSystem !== undefined ? partial.designSystem : this.inputs.designSystem
          }
        : {}),
      ...((partial.personalization !== undefined
        ? partial.personalization
        : this.inputs.personalization) !== undefined
        ? {
            personalization:
              partial.personalization !== undefined
                ? partial.personalization
                : this.inputs.personalization
          }
        : {}),
      ...(partial.now !== undefined
        ? { now: partial.now }
        : this.inputs.now
          ? { now: this.inputs.now }
          : {})
    };
  }

  clear(): void {
    this.inputs = {
      env: null,
      instructions: null,
      skillCatalog: null
    };
  }
}

/** Build the folder ambient input from the host's folder facts and the offered tools. */
export function folderAmbientInput(
  facts: {
    root: string;
    manifest: import("../folder-manifest.js").FolderManifest;
    coverage: import("./sources/folder.js").FolderCoverage | null;
  } | null,
  offeredTools: readonly string[],
  ladderTools: readonly string[]
): import("./sources/folder.js").FolderSourceValue {
  if (!facts) return { attached: false };
  const offered = new Set(offeredTools);
  return {
    attached: true,
    root: facts.root,
    manifest: facts.manifest,
    coverage: facts.coverage,
    tools: ladderTools.filter((name) => offered.has(name)).sort()
  };
}
