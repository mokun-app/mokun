/**
 * Code before a folder is open: the prompt box with a folder chip whose menu lists the
 * recently used folders. Nothing here needs a runtime — the chip's
 * folder opens only when the first message is sent. Full-window, so the title
 * screen shows it in place of itself and a mounted shell shows it above
 * itself (the shell stays untouched underneath).
 */

import { useEffect, useRef, useState, type CSSProperties, type JSX } from "react";
import type { ClientSurface } from "../../application/design-shell.js";
import type { DesktopPlatform } from "../../domain/capabilities.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Chip, chipStyle } from "../../ui/primitives/Chip.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { PopupMenuButton } from "../../ui/primitives/PopupMenuButton.js";
import {
  iconSizes,
  groundBackdrop,
  layers,
  paletteFor,
  roleStyle,
  sizeStyle,
  typeScale,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { SHELL_METRICS } from "../../application/derived/shell-layout.js";
import type { StartRequest } from "../../application/start-chat.js";
import { StartComposer, type StartComposerPort } from "../chat/StartComposer.js";
import { StandaloneWindowChrome } from "../shell/StandaloneWindowChrome.js";
import { SurfaceModeSwitcher } from "../shell/SurfaceModeSwitcher.js";
import { useStartGreeting } from "../welcome/use-start-greeting.js";
import type { WelcomeRecentSpace } from "../welcome/WelcomeRecentSpaceRow.js";

/** The menu entry that asks for the native dialog; leases are UUIDs, so it cannot collide. */
const CHOOSE = "choose-folder";
/** How many recent folders the chip's menu lists. @provenance design */
const LIST_LIMIT = 6;

/** The block's distance from the window's top edge. @provenance design (Swift `CodeStartPage` top padding) */
const TOP_OFFSET = 120;

export interface CodeStartScreenProps {
  mode: ThemeMode;
  platform: DesktopPlatform;
  /** Code folders, newest first. */
  folders: ReadonlyArray<WelcomeRecentSpace>;
  /** The chip's first folder. */
  initialFolder: WelcomeRecentSpace | null;
  /** A prompt handed over from onboarding. */
  seed?: string | undefined;
  /** The model and thinking pick and the native file picker; the last catalog a runtime gave. */
  composer?: StartComposerPort | undefined;
  /** Opens the native folder dialog; resolves the picked folder, null when cancelled. */
  onPickFolder: () => Promise<WelcomeRecentSpace | null>;
  /** Opens the folder and starts a chat there from this request; rejects to keep the text and files. */
  onStart: (folder: WelcomeRecentSpace, request: StartRequest) => Promise<void>;
  onSelectSurface: (surface: ClientSurface) => void;
  /** Unused here: a folder is removed from the sidebar's tree. */
  onRemoveRecent?: ((folder: WelcomeRecentSpace) => void) | undefined;
  /** Present when a shell is mounted underneath: Escape returns to it. */
  onDismiss?: (() => void) | undefined;
}

/** The folder chip is the bar's one flexible item: a long name ellipsizes instead of pushing send out of the card. */
const FOLDER_CHIP_FIT: CSSProperties = {
  flex: "0 1 auto",
  minWidth: 0,
  maxWidth: "100%",
  overflow: "hidden"
};
const FOLDER_LABEL_STYLE: CSSProperties = {
  minWidth: 0,
  overflow: "hidden",
  textOverflow: "ellipsis"
};

function FolderChip(props: {
  mode: ThemeMode;
  folder: WelcomeRecentSpace | null;
  recents: ReadonlyArray<WelcomeRecentSpace>;
  onSelect: (folder: WelcomeRecentSpace) => void;
  onChoose: () => void;
}): JSX.Element {
  const { mode, folder, recents } = props;
  const label = folder?.name ?? uiText("welcome.codeStart.chooseFolder");
  const titleProps = folder?.path ? { title: folder.path } : {};
  const body = (
    <>
      <PhosphorGlyph id="folder" size={iconSizes.inline} />
      <span style={FOLDER_LABEL_STYLE}>{label}</span>
      <PhosphorGlyph id="caret-down" size={iconSizes.chevron} />
    </>
  );
  // Without recents there is nothing to pick from: the chip is the dialog.
  if (recents.length === 0) {
    return (
      <Chip
        mode={mode}
        glyph="folder"
        onClick={props.onChoose}
        style={FOLDER_CHIP_FIT}
        {...titleProps}
      >
        <span style={FOLDER_LABEL_STYLE}>{label}</span>
      </Chip>
    );
  }
  const options = [
    ...recents.map((entry) => ({ value: entry.id, label: entry.name })),
    { value: CHOOSE, label: uiText("welcome.codeStart.chooseFolder") }
  ];
  return (
    <PopupMenuButton
      mode={mode}
      variant="plain"
      ariaLabel={uiText("welcome.codeStart.folderChip", { name: label })}
      {...titleProps}
      options={options}
      value={folder?.id ?? null}
      trigger={body}
      onSelect={(value) => {
        const chosen = recents.find((entry) => entry.id === value);
        if (chosen) props.onSelect(chosen);
        else props.onChoose();
      }}
      style={{ ...chipStyle(mode), ...FOLDER_CHIP_FIT }}
    />
  );
}

export function CodeStartScreen(props: CodeStartScreenProps): JSX.Element {
  const { mode, folders } = props;
  const palette = paletteFor(mode);
  const [folder, setFolder] = useState<WelcomeRecentSpace | null>(props.initialFolder);
  const greeting = useStartGreeting(uiText("welcome.codeStart.title"));
  const [pickError, setPickError] = useState<string | null>(null);
  // The chip fills once the recents have been read, unless the user already chose.
  const touched = useRef(false);
  useEffect(() => {
    if (!touched.current) setFolder(props.initialFolder);
  }, [props.initialFolder]);
  const choose = (next: WelcomeRecentSpace): void => {
    touched.current = true;
    setFolder(next);
  };
  const pick = (): void => {
    setPickError(null);
    props.onPickFolder().then(
      (picked) => {
        if (picked) choose(picked);
      },
      (cause: unknown) => setPickError(unknownErrorMessage(cause))
    );
  };
  const recents = folders.slice(0, LIST_LIMIT);

  return (
    <main
      aria-label={uiText("welcome.spaces.code.label")}
      onKeyDown={(event) => {
        if (event.key === "Escape" && props.onDismiss) props.onDismiss();
      }}
      style={{
        position: "fixed",
        top: 0,
        right: 0,
        bottom: 0,
        left: 0,
        zIndex: layers.overlay,
        overflow: "auto",
        display: "flex",
        alignItems: "flex-start",
        justifyContent: "center",
        boxSizing: "border-box",
        padding: `${TOP_OFFSET}px 32px 48px`,
        ...groundBackdrop(mode),
        color: palette.ink
      }}
    >
      <StandaloneWindowChrome mode={mode} platform={props.platform} />
      <div
        style={{
          position: "fixed",
          top: 0,
          left: 0,
          right: 0,
          height: SHELL_METRICS.titlebarHeight,
          zIndex: layers.chrome,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          pointerEvents: "none"
        }}
      >
        <div style={{ pointerEvents: "auto" }}>
          <SurfaceModeSwitcher mode={mode} selected="code" onSelect={props.onSelectSurface} />
        </div>
      </div>
      <div
        style={{
          width: "100%",
          // The composer keeps its own 24px gutters inside this width; the rest lines up with it.
          maxWidth: typeScale.composerMaxWidth + 48,
          display: "flex",
          flexDirection: "column",
          gap: 16
        }}
      >
        <h1 style={{ margin: 0, textAlign: "center", ...roleStyle("pageTitle") }}>{greeting}</h1>
        <StartComposer
          mode={mode}
          surface="code"
          port={props.composer}
          seed={props.seed}
          placeholder={
            folder
              ? uiText("projectHome.startIn", { name: folder.name })
              : uiText("welcome.codeStart.placeholder")
          }
          blocked={!folder}
          onStart={(request) => (folder ? props.onStart(folder, request) : Promise.resolve())}
          barSlot={
            <FolderChip
              mode={mode}
              folder={folder}
              recents={recents}
              onSelect={choose}
              onChoose={pick}
            />
          }
        />
        {folder ? null : (
          <p
            style={{
              margin: 0,
              padding: "0 24px",
              color: palette.inkMuted,
              ...sizeStyle("caption")
            }}
          >
            {uiText("welcome.codeStart.needsFolder")}
          </p>
        )}
        {pickError ? (
          <div style={{ padding: "0 24px" }}>
            <InlineError mode={mode}>{pickError}</InlineError>
          </div>
        ) : null}
      </div>
    </main>
  );
}
