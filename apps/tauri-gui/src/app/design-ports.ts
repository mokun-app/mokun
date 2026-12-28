/**
 * The Design tab's native hand-offs on the desktop bridge (Tauri): a picker
 * grant is consumed in Rust and only the runtime ever sees the path; the
 * preview frame's page is staged in Rust (`mokun-design:`); Present takes
 * the window full screen. Without a bridge (browser dev host) the tab offers
 * none of them.
 */

import {
  attachBriefFileFromGrant,
  importDesignSystemFromGrant,
  linkDesignRepository,
  pickDesignSource,
  pickDesignSystem,
  prepareDesignHandoffInto,
  prepareDesignSystemSetupFromGrants,
  releaseDesignPreview,
  stageDesignPreview
} from "../infrastructure/tauri/design-bridge.js";
import {
  desktopBridgeAvailable,
  listRecentWorkspaces,
  pickChatAttachments,
  pickDirectory
} from "../infrastructure/tauri/desktop-bridge.js";
import { getDesktopCapabilities } from "../infrastructure/tauri/native-capabilities.js";
import { windowFullscreen } from "../infrastructure/tauri/window-chrome.js";
import type { DesignFramePort } from "./use-design-frame.js";
import type { DesignHandoffPort } from "./use-design-handoff.js";
import type { DesignSetupPort } from "./use-design-setup.js";
import type { BriefFilesPort, DesignSystemImportPort } from "./use-design-tab.js";
import { uiText } from "../i18n/ui-text.js";

/** Design-system import: native picker grant → runtime `importDesignSystem`. */
const DESIGN_SYSTEM_IMPORT: DesignSystemImportPort = {
  pick: pickDesignSystem,
  run: importDesignSystemFromGrant
};

/** Files for a new design's brief: chat attachment picker grants → runtime `addChatProjectBriefFile`. */
const BRIEF_FILES: BriefFilesPort = {
  pick: async () => (await pickChatAttachments()).map(({ grantId, name }) => ({ grantId, name })),
  attach: attachBriefFileFromGrant
};

/** Design-system setup: designSource picker grants → Rust → runtime `createDesignSystemSetupProject`; a linked repository is fetched and attached in Rust. */
const DESIGN_SETUP: DesignSetupPort = {
  pick: pickDesignSource,
  prepare: prepareDesignSystemSetupFromGrants,
  linkRepository: linkDesignRepository
};

/** The preview frame's page: staged in Rust, served by `mokun-design:`. */
const FRAME: DesignFramePort = { stage: stageDesignPreview, release: releaseDesignPreview };

/**
 * Continue in Code: the recent code folders (and the home directory to shorten
 * them), the folder picker (a `workspace` grant, so a new folder is a recent
 * too), and the Rust hand-off that consumes the grant or lease.
 */
const HANDOFF: DesignHandoffPort = {
  list: async () => {
    const [recents, capabilities] = await Promise.all([
      listRecentWorkspaces(),
      getDesktopCapabilities().catch(() => null)
    ]);
    return { recents, homeDir: capabilities?.homeDir ?? "" };
  },
  pickFolder: () =>
    pickDirectory({ title: uiText("app.pickers.designCodeProject"), purpose: "workspace" }),
  prepare: prepareDesignHandoffInto
};

export function desktopDesignPorts(): {
  designSystemImport?: DesignSystemImportPort;
  briefFiles?: BriefFilesPort;
  framePort?: DesignFramePort;
  fullscreen?: (on: boolean) => void;
  designSetup?: DesignSetupPort;
  handoff?: DesignHandoffPort;
} {
  const fullscreen = windowFullscreen();
  return desktopBridgeAvailable()
    ? {
        designSystemImport: DESIGN_SYSTEM_IMPORT,
        briefFiles: BRIEF_FILES,
        framePort: FRAME,
        ...(fullscreen ? { fullscreen } : {}),
        designSetup: DESIGN_SETUP,
        handoff: HANDOFF
      }
    : {};
}
