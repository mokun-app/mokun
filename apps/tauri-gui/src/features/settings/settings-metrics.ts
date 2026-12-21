import { SHELL_MODAL_METRICS } from "../../application/derived/shell-modal-metrics.js";
import { headerMetrics } from "../../ui/theme/tokens.js";

/** Reading width of a settings page (Swift `SettingsMetrics.pageMaxWidth`). @provenance design */
export const SETTINGS_PAGE_MAX_WIDTH = 760;
/**
 * Settings is as wide as its content: sidebar, the reading column and the close
 * button's gutter (Swift `ShellModalMetrics.settingsMaximumWidth`).
 */
export const SETTINGS_DIALOG_MAX_WIDTH =
  SHELL_MODAL_METRICS.sidebarWidth +
  SHELL_MODAL_METRICS.contentInset +
  SETTINGS_PAGE_MAX_WIDTH +
  headerMetrics.pageTrailingInset;
/** Space between sections (Swift `SettingsMetrics.sectionSpacing`). @provenance design */
export const SETTINGS_SECTION_GAP = 32;
