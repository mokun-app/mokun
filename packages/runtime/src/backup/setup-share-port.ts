/**
 * What the IPC layer needs from its host for setup sharing and Claude plugin
 * installs. The host (CLI `gui/setup-share-wiring.ts`) knows the discovered
 * skills, the MCP config writer and the post-install refresh; the behavior
 * lives in `setup-bundle-*.ts` and `skills/registry/claude-plugin-installer.ts`.
 */

import type {
  ClaudeCodePluginListEntry,
  ClaudePluginInstallInput,
  ClaudePluginInstallResult,
  ClaudePluginPreviewAnswer,
  MokunPluginListEntry
} from "../skills/registry/claude-plugin-installer.js";
import type { ClaudeMarketplaceList } from "../skills/registry/claude-marketplaces.js";
import type { ClaudePluginRequest } from "../skills/registry/claude-plugin-stage.js";
import type { ClaudePluginUpdates } from "../skills/registry/claude-plugin-updates.js";
import type {
  ExportSetupBundleResult,
  SetupExportCandidates,
  SetupExportSelection
} from "./setup-bundle-export.js";
import type { ImportSetupBundleResult } from "./setup-bundle-import.js";
import type { SetupBundlePreview } from "./setup-bundle-preview.js";
import type { SetupSecretDecision } from "./setup-bundle-secrets.js";

export interface SetupSharePort {
  listCandidates(): SetupExportCandidates | Promise<SetupExportCandidates>;
  exportBundle(input: {
    /** Omitted = check only (findings), nothing written. */
    destinationPath?: string;
    name?: string;
    selection: SetupExportSelection;
    decisions?: Record<string, SetupSecretDecision>;
  }): ExportSetupBundleResult | Promise<ExportSetupBundleResult>;
  previewBundle(archivePath: string): Promise<SetupBundlePreview>;
  importBundle(input: {
    archivePath: string;
    expectedDigest: string;
    skip?: string[];
    replace?: string[];
  }): Promise<ImportSetupBundleResult>;
}

export interface ClaudePluginPort {
  preview(request: ClaudePluginRequest): Promise<ClaudePluginPreviewAnswer>;
  install(input: ClaudePluginInstallInput): Promise<ClaudePluginInstallResult>;
  list(): { plugins: MokunPluginListEntry[]; claudeCode: ClaudeCodePluginListEntry[] };
  setHooks(name: string, allowed: boolean): { success: boolean; error?: string };
  checkUpdates(refresh: boolean): Promise<ClaudePluginUpdates>;
  marketplaces(): ClaudeMarketplaceList;
  addMarketplace(url: string): Promise<{ name: string }>;
  removeMarketplace(name: string): { success: boolean; error?: string };
  uninstall(name: string): Promise<{ success: boolean; error?: string }>;
}
