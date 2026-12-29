/**
 * Pieces of the start page (`DesignOverview.tsx`) with their own inputs: the
 * chosen system's preview, files dropped on the composer card, the page
 * header and the remove-system confirmation.
 */

import {
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type JSX,
  type RefObject,
  type SetStateAction
} from "react";
import type { DesignSystemPreviewView, DesignSystemView } from "../../domain/design-catalog.js";
import type { DesignFolderView } from "../../domain/design-folder.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { AlertDialog } from "../../ui/primitives/AlertDialog.js";
import {
  paletteFor,
  type ThemeMode,
  iconSizes,
  roleStyle,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { useChatFileDrop } from "../chat/use-chat-file-drop.js";
import { DesignChoiceChip } from "./DesignChoiceChip.js";
import type { DesignComposerCard } from "./DesignComposerCard.js";
import type { BriefFile } from "./DesignOverview.js";

/** The chosen system's preview; a stale answer never replaces a newer pick. */
export function useSystemPreview(
  designSystem: string | null,
  load: ((id: string) => Promise<DesignSystemPreviewView | null>) | undefined
): DesignSystemPreviewView | null {
  const [preview, setPreview] = useState<DesignSystemPreviewView | null>(null);
  useEffect(() => {
    if (!designSystem || !load) {
      setPreview(null);
      return;
    }
    let cancelled = false;
    void load(designSystem)
      .then((next) => {
        if (!cancelled) setPreview(next);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [designSystem, load]);
  return preview;
}

/**
 * Files dropped on the composer card are native grants, like the picker's;
 * folders are refused with a reason (shown as `notice`).
 */
export function useBriefFileDrop(
  canAttach: boolean,
  setFiles: Dispatch<SetStateAction<BriefFile[]>>
): {
  notice: string | null;
  clearNotice: () => void;
  drop: Parameters<typeof DesignComposerCard>[0]["drop"] | undefined;
} {
  const cardRef = useRef<HTMLElement | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const fileDrop = useChatFileDrop(cardRef, canAttach, {
    onFiles: () => undefined,
    onReject: (name, reason) =>
      setNotice(uiText("app.design.failureReason", { failure: name, reason })),
    onGrants: canAttach
      ? (grants) => {
          setNotice(null);
          setFiles((files) => [
            ...files,
            ...grants
              .filter((grant) => !files.some((file) => file.grantId === grant.grantId))
              .map(({ grantId, name }) => ({ grantId, name }))
          ]);
        }
      : undefined
  });
  return {
    notice,
    clearNotice: () => setNotice(null),
    drop: canAttach
      ? { ref: cardRef, dragActive: fileDrop.dragActive, handlers: fileDrop.dropProps }
      : undefined
  };
}

export function DesignOverviewHeader(props: { mode: ThemeMode }): JSX.Element {
  const palette = paletteFor(props.mode);
  return (
    <header style={{ display: "grid", gap: 6, justifyItems: "center", textAlign: "center" }}>
      <h1 style={{ margin: 0, ...roleStyle("displayTitle"), color: palette.ink }}>
        {uiText("design.overview.title")}
      </h1>
      <p style={{ margin: 0, ...sizeStyle("body"), color: palette.inkMuted }}>
        {uiText("design.overview.subtitle")}
      </p>
    </header>
  );
}

/** Removing a library system asks first. */
export function DesignSystemRemoveDialog(props: {
  mode: ThemeMode;
  system: DesignSystemView;
  onCancel: () => void;
  onConfirm: (id: string) => void;
}): JSX.Element {
  return (
    <AlertDialog
      mode={props.mode}
      title={uiText("design.systemCard.removeTitle", { name: props.system.title })}
      message={uiText("design.systemCard.removeMessage")}
      onDismiss={props.onCancel}
      actions={[
        { label: uiText("design.common.cancel"), role: "cancel", onSelect: props.onCancel },
        {
          label: uiText("design.systemCard.removeButton"),
          role: "destructive",
          actionId: "design.system.remove",
          onSelect: () => props.onConfirm(props.system.id)
        }
      ]}
    />
  );
}

/**
 * The brief takes focus when the start page appears and whenever the sidebar
 * asks for a new design (the request counter rises), so a first visit can type
 * at once (Mac `DesignComposerCard` `onAppear`). A page left scrolled down
 * returns to its top, where the brief is.
 */
export function useBriefFocus(page: RefObject<HTMLElement | null>, request: number): void {
  useEffect(() => {
    page.current?.scrollTo?.({ top: 0 });
    page.current?.querySelector("textarea")?.focus({ preventScroll: true });
  }, [page, request]);
}

/** The start page's inbound requests: focus from the sidebar, a draft from another surface. */
export function useBriefInbox(
  page: RefObject<HTMLElement | null>,
  inbox: {
    focusRequest?: number | undefined;
    briefSeed?: { text: string; nonce: number } | null | undefined;
    onBriefSeedTaken?: (() => void) | undefined;
  },
  setBrief: (text: string) => void
): void {
  useBriefFocus(page, inbox.focusRequest ?? 0);
  useBriefSeed(inbox.briefSeed, inbox.onBriefSeedTaken, setBrief);
}

/** A draft handed over from another surface (onboarding's "Try one") fills the brief once. */
export function useBriefSeed(
  seed: { text: string; nonce: number } | null | undefined,
  taken: (() => void) | undefined,
  setBrief: (text: string) => void
): void {
  const takenRef = useRef(taken);
  takenRef.current = taken;
  useEffect(() => {
    if (!seed) return;
    setBrief(seed.text);
    takenRef.current?.();
  }, [seed, setBrief]);
}

/** The folder "New design here" preselected: a removable chip beside the system picker. */
export function StartFolderChip(props: {
  mode: ThemeMode;
  folder: Pick<DesignFolderView, "name">;
  onClear: () => void;
}): JSX.Element {
  const label = uiText("designFolders.startPage.inProject", { name: props.folder.name });
  return (
    <DesignChoiceChip
      mode={props.mode}
      role="none"
      selected
      title={label}
      onRemove={props.onClear}
      removeLabel={uiText("designFolders.startPage.removeChip", { name: props.folder.name })}
    >
      <PhosphorGlyph id="folder" size={iconSizes.tiny} />
      {label}
    </DesignChoiceChip>
  );
}

/** Pick and import a library system, then choose it; absent without an importer, ignored while one runs. */
export function importAction(
  props: {
    onImportDesignSystem?: ((directory: boolean) => Promise<string | null>) | undefined;
    importing?: boolean | undefined;
  },
  choose: (id: string) => void
): ((directory: boolean) => void) | undefined {
  const { onImportDesignSystem, importing } = props;
  if (!onImportDesignSystem) return undefined;
  return (directory) => {
    if (importing) return;
    void onImportDesignSystem(directory)
      .then((id) => {
        if (id) choose(id);
      })
      .catch(() => undefined);
  };
}

/** Removing a library system asks first; a removed system that was the pick is dropped from it. */
export function useSystemRemoval(
  remove: ((id: string) => void) | undefined,
  picked: string | null,
  setPicked: (id: string | null) => void
): {
  /** The system being asked about. */
  asking: string | null;
  /** Absent where the page cannot remove. */
  ask: ((id: string) => void) | undefined;
  cancel: () => void;
  confirm: (id: string) => void;
} {
  const [asking, setAsking] = useState<string | null>(null);
  return {
    asking,
    ask: remove ? setAsking : undefined,
    cancel: () => setAsking(null),
    confirm: (id) => {
      setAsking(null);
      if (picked === id) setPicked(null);
      remove?.(id);
    }
  };
}

/** The picked system when the pack still has it, else null. */
export function knownSystemId(
  pack: { designSystems: ReadonlyArray<{ id: string }> },
  id: string | null
): string | null {
  return pack.designSystems.some((system) => system.id === id) ? id : null;
}
