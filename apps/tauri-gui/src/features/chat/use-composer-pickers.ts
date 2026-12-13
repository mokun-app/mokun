/**
 * Composer picker state — which toolbar popover is open (Swift
 * `presentedPopover`, one at a time), lazily loaded skill / MCP catalogs, and
 * the session MCP pin toggle. Pins are session-scoped runtime state (a new
 * chat has none); this hook only projects them and forwards edits through
 * `onPatchPins`. A skill is not pinned: picking one invokes it
 * (`Composer.invokeSkill`). Chat builtin tools are always offered, so there
 * are no tool-group pins.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { PickerMenu } from "./ComposerPinPickers.js";
import type { SessionPinsPatch } from "../../domain/composer-tool-surface.js";
import type { McpServerEntry, SkillCatalogEntry } from "./composer-types.js";

export interface ComposerPickersInput {
  sessionChatMcpServers: ReadonlyArray<string>;
  onPatchPins?: ((patch: SessionPinsPatch) => void) | undefined;
  /** A picked skill leads the draft like a typed `/skill-name` (`useComposerDraft.invokeSkill`). */
  onInvokeSkill?: ((skillId: string) => void) | undefined;
  onLoadSkills?: (() => Promise<SkillCatalogEntry[]>) | undefined;
  onLoadMcpServers?: (() => Promise<McpServerEntry[]>) | undefined;
}

export interface ComposerPickers {
  open: PickerMenu | null;
  toggle: (menu: PickerMenu) => void;
  close: () => void;
  skills: SkillCatalogEntry[] | null;
  mcpServers: McpServerEntry[] | null;
  pinnedMcpServers: ReadonlySet<string>;
  toggleMcpServer: (name: string) => void;
  /** Closes the popover and invokes the skill. */
  invokeSkill: (skill: SkillCatalogEntry) => void;
}

export function useComposerPickers(input: ComposerPickersInput): ComposerPickers {
  const [open, setOpen] = useState<PickerMenu | null>(null);
  const [skills, setSkills] = useState<SkillCatalogEntry[] | null>(null);
  const [mcpServers, setMcpServers] = useState<McpServerEntry[] | null>(null);
  const { onLoadSkills, onLoadMcpServers } = input;
  const loadSkillsRef = useRef(onLoadSkills);
  loadSkillsRef.current = onLoadSkills;

  // Swift `loadComposerSkills()` on appear: the skill list is ready before
  // the popover is ever opened.
  useEffect(() => {
    let live = true;
    loadSkillsRef.current?.().then(
      (entries) => {
        if (live) setSkills((current) => current ?? entries);
      },
      () => {
        if (live) setSkills((current) => current ?? []);
      }
    );
    return () => {
      live = false;
    };
  }, []);

  const pinnedMcpServers = new Set<string>(input.sessionChatMcpServers);

  const toggle = useCallback(
    (menu: PickerMenu): void => {
      setOpen((current) => (current === menu ? null : menu));
      // Refresh on every open: skills and servers change in their utility views.
      if ((menu === "skills" || menu === "add-skills") && onLoadSkills) {
        onLoadSkills().then(setSkills, () => setSkills((current) => current ?? []));
      }
      if ((menu === "mcp" || menu === "add-mcp") && onLoadMcpServers) {
        onLoadMcpServers().then(setMcpServers, () => setMcpServers((current) => current ?? []));
      }
    },
    [onLoadSkills, onLoadMcpServers]
  );

  const toggleMcpServer = (name: string): void => {
    const next = pinnedMcpServers.has(name)
      ? [...input.sessionChatMcpServers].filter((entry) => entry !== name)
      : [...input.sessionChatMcpServers, name];
    input.onPatchPins?.({ chatMcpServers: next });
  };

  const invokeSkill = (skill: SkillCatalogEntry): void => {
    setOpen(null);
    input.onInvokeSkill?.(skill.id);
  };

  return {
    open,
    toggle,
    close: () => setOpen(null),
    skills,
    mcpServers,
    pinnedMcpServers,
    toggleMcpServer,
    invokeSkill
  };
}
