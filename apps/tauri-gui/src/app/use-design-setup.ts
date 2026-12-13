/**
 * "Set up your design system", the stateful half: the form,
 * the picked sources (native grants — Rust consumes them, the renderer never
 * sees a path), "Continue to generation" and a repository or website linked
 * to an open design ("Start with context" → "Link a repository or website"). The runtime prepares everything and
 * creates the project (`createDesignSystemSetupProject`: shallow clones with
 * the user's own git credentials, `.fig` and PowerPoint template parsing, the brief's wording, the
 * attached files and folders), so no path is ever relayed through here. Mirrors
 * Mac `DesignSystemSetupStore`.
 */

import { useCallback, useRef, useState } from "react";
import {
  canContinueSetup,
  EMPTY_DESIGN_SETUP,
  isUnknownMethod,
  normalizedSourceUrl,
  readCreatedSetup,
  setupFields,
  withRepository,
  withWebsite,
  type DesignSetupForm
} from "../domain/design-setup.js";
import { unknownErrorMessage } from "../domain/unknown-error.js";
import { uiText } from "../i18n/ui-text.js";

export type DesignSourceKind = "folder" | "fig" | "office" | "asset";

export interface DesignSource {
  grantId: string;
  name: string;
  kind: DesignSourceKind;
}

/** The native half (Tauri: picker grants + the commands that consume them). */
export interface DesignSetupPort {
  pick: (kind: DesignSourceKind) => Promise<DesignSource | null>;
  /** The host reads the sources, creates the project and attaches them. */
  prepare: (
    connectionId: string,
    fields: ReturnType<typeof setupFields>,
    sources: readonly DesignSource[]
  ) => Promise<Record<string, unknown>>;
  /**
   * The host fetches a repository (or captures a website) and attaches it to
   * an open design as read-only context; absent without a desktop bridge.
   */
  linkRepository?:
    | ((
        connectionId: string,
        projectId: string,
        url: string
      ) => Promise<{ success: boolean; error?: string }>)
    | undefined;
}

export interface DesignSetup {
  open: boolean;
  form: DesignSetupForm;
  repositoryDraft: string;
  websiteDraft: string;
  sources: DesignSource[];
  preparing: boolean;
  error: string | null;
  canContinue: boolean;
  start: () => void;
  close: () => void;
  setForm: (change: Partial<Omit<DesignSetupForm, "githubUrls" | "websiteUrls">>) => void;
  setRepositoryDraft: (text: string) => void;
  setWebsiteDraft: (text: string) => void;
  /** Adds the typed website; false (with `error`) when it is not an https address. */
  addWebsite: () => boolean;
  removeWebsite: (url: string) => void;
  /** Adds the typed link; false (with `error`) when it is not one. */
  addRepository: () => boolean;
  removeRepository: (url: string) => void;
  pick: (kind: DesignSourceKind) => void;
  removeSource: (grantId: string) => void;
  continueToGeneration: () => Promise<void>;
  /** A repository or website as read-only context of an open design; resolves to the reason it failed. */
  linkRepository: (projectId: string, url: string) => Promise<string | null>;
}

export function useDesignSetup(input: {
  connectionId: string | null;
  port?: DesignSetupPort | undefined;
  /** A project the host created: its notes, then open it. */
  adopt: (projectId: string, notes: readonly string[]) => Promise<void>;
  refreshProjects: () => Promise<void>;
}): DesignSetup {
  const { connectionId, port, adopt, refreshProjects } = input;
  const [open, setOpen] = useState(false);
  const [form, setFormState] = useState<DesignSetupForm>(EMPTY_DESIGN_SETUP);
  const [repositoryDraft, setRepositoryDraft] = useState("");
  const [websiteDraft, setWebsiteDraft] = useState("");
  const [sources, setSources] = useState<DesignSource[]>([]);
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // One number per opened form: a pick or an answer that arrives after the form
  // was left or restarted belongs to the old one and changes nothing here.
  const formRun = useRef(0);
  const preparingRef = useRef(false);

  const reset = (): void => {
    setFormState(EMPTY_DESIGN_SETUP);
    setRepositoryDraft("");
    setWebsiteDraft("");
    setSources([]);
    setError(null);
  };

  const addRepository = (): boolean => {
    if (!repositoryDraft.trim()) return true;
    const next = withRepository(form, repositoryDraft);
    if (!next) {
      setError(uiText("app.design.notRepositoryHint", { url: repositoryDraft.trim() }));
      return false;
    }
    setFormState(next);
    setRepositoryDraft("");
    setError(null);
    return true;
  };

  const addWebsite = (): boolean => {
    if (!websiteDraft.trim()) return true;
    const next = withWebsite(form, websiteDraft);
    if (!next) {
      setError(uiText("design.website.notWebsiteHint", { url: websiteDraft.trim() }));
      return false;
    }
    setFormState(next);
    setWebsiteDraft("");
    setError(null);
    return true;
  };

  const continueToGeneration = async (): Promise<void> => {
    if (preparingRef.current || !canContinueSetup(form)) return;
    // A link typed but not added yet still counts.
    const withLink = repositoryDraft.trim() ? withRepository(form, repositoryDraft) : form;
    if (!withLink) {
      addRepository();
      return;
    }
    const draft = websiteDraft.trim() ? withWebsite(withLink, websiteDraft) : withLink;
    if (!draft) {
      addWebsite();
      return;
    }
    const run = formRun.current;
    const current = (): boolean => run === formRun.current;
    // Rust consumes exactly these grants, whatever happens next.
    const consumed = sources;
    preparingRef.current = true;
    setPreparing(true);
    setError(null);
    try {
      if (!port || !connectionId) throw new Error(uiText("app.design.sourcesNeedDesktop"));
      const result = await port.prepare(connectionId, setupFields(draft), consumed);
      const created = readCreatedSetup(result);
      if (!created) {
        if (!current()) return;
        const reason = isUnknownMethod(result.error)
          ? uiText("design.setup.runtimeOlder")
          : typeof result.error === "string" && result.error
            ? result.error
            : uiText("app.design.systemNotCreated");
        // The attempt consumed the picks: a retry needs them picked again.
        setError(consumed.length > 0 ? uiText("app.design.pickAgain", { reason }) : reason);
        setSources((prev) => prev.filter((source) => !consumed.includes(source)));
        return;
      }
      if (!current()) {
        // The project exists, but the user is somewhere else now: list it, don't navigate.
        await refreshProjects();
        return;
      }
      await adopt(created.projectId, created.warnings);
      if (!current()) return;
      reset();
      setOpen(false);
    } catch (cause) {
      if (current()) setError(unknownErrorMessage(cause));
    } finally {
      if (current()) {
        preparingRef.current = false;
        setPreparing(false);
      }
    }
  };

  // One repository or website for an open design: the host has the runtime
  // fetch it (a repository shallow with the user's own git sign-in, a website
  // captured once; again = refresh) and attaches the folder as read-only
  // project context. The link is all the renderer sends.
  const linkRepository = useCallback(
    async (projectId: string, url: string): Promise<string | null> => {
      const link = normalizedSourceUrl(url);
      if (!link) return uiText("design.context.notSource", { url: url.trim() });
      if (!port?.linkRepository || !connectionId) return uiText("app.design.sourcesNeedDesktop");
      try {
        const linked = await port.linkRepository(connectionId, projectId, link.url);
        if (!linked.success) {
          if (!linked.error) {
            return link.kind === "website"
              ? uiText("design.website.notRead")
              : uiText("app.design.repositoryNotRead");
          }
          return isUnknownMethod(linked.error)
            ? uiText("app.design.cannotFetchRepos")
            : linked.error;
        }
        await refreshProjects();
        return null;
      } catch (cause) {
        return unknownErrorMessage(cause);
      }
    },
    [port, connectionId, refreshProjects]
  );

  return {
    open,
    form,
    repositoryDraft,
    websiteDraft,
    sources,
    preparing,
    error,
    canContinue: canContinueSetup(form) && !preparing,
    start: () => {
      formRun.current += 1;
      preparingRef.current = false;
      setPreparing(false);
      reset();
      setOpen(true);
    },
    // Leaving while the sources are read would lose the answer (and a failure).
    close: () => {
      if (preparingRef.current) return;
      formRun.current += 1;
      setOpen(false);
    },
    setForm: (change) => setFormState((prev) => ({ ...prev, ...change })),
    setRepositoryDraft,
    setWebsiteDraft,
    addWebsite,
    removeWebsite: (url) =>
      setFormState((prev) => ({ ...prev, websiteUrls: prev.websiteUrls.filter((u) => u !== url) })),
    addRepository,
    removeRepository: (url) =>
      setFormState((prev) => ({ ...prev, githubUrls: prev.githubUrls.filter((u) => u !== url) })),
    pick: (kind) => {
      if (!port || preparingRef.current) return;
      const run = formRun.current;
      void port
        .pick(kind)
        .then((picked) => {
          if (picked && run === formRun.current) setSources((prev) => [...prev, picked]);
        })
        .catch((cause: unknown) => {
          if (run === formRun.current) setError(unknownErrorMessage(cause));
        });
    },
    removeSource: (grantId) => {
      if (preparingRef.current) return;
      setSources((prev) => prev.filter((source) => source.grantId !== grantId));
    },
    continueToGeneration,
    linkRepository
  };
}
