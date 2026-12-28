/**
 * The one owner of the EFFECTIVE shell sandbox for a runtime process.
 *
 * Persisted settings (`ctx.settings`) say what the user chose in the GUI; a
 * headless run (`mokun exec`) may override that for its own lifetime only —
 * never by writing the settings. Every place that (re)syncs the process-wide
 * sandbox config before a tool call goes through `applyEffectiveShellSandbox`,
 * so a run-level `--dangerously-skip-sandbox` survives those re-applies.
 */

import {
  applyShellSandboxSettings,
  configuredModelEndpointUrls,
  projectSettingsFor,
  protectSandboxLoopbackUrl,
  type AppSettings
} from "@mokun/runtime";

/** Run-level policy of a headless runtime (set once at boot, never persisted). */
export interface HeadlessRunPolicy {
  /** `--dangerously-skip-sandbox`: no OS sandbox, every ask accepted. */
  dangerouslySkipSandbox: boolean;
}

type SandboxSettings = Pick<
  AppSettings,
  | "shellOsSandboxMode"
  | "shellSandboxFullNetwork"
  | "shellSandboxLocalServers"
  | "shellSandboxDockerAccess"
  | "shellSandboxFilesystem"
>;

/** Settings → effective sandbox settings under the run's policy. */
export function effectiveShellSandboxSettings(
  settings: SandboxSettings,
  headlessRun: HeadlessRunPolicy | undefined
): SandboxSettings {
  if (headlessRun?.dangerouslySkipSandbox) return { ...settings, shellOsSandboxMode: "off" };
  return settings;
}

/**
 * Sync the process-wide sandbox config (call before tool execution / asks).
 * A code runtime serves one project, whose own choice counts; a chat runtime
 * serves several with this one config, so there the app's does.
 * `modelEndpointUrl`: where the session's model is served, and every model
 * endpoint the settings configure — a local model server is a loopback
 * service the sandboxed shell must not reach. No port is guessed: only the
 * endpoints this wiring knows.
 */
export function applyEffectiveShellSandbox(
  ctx: Parameters<typeof projectSettingsFor>[0] & {
    headlessRun?: HeadlessRunPolicy | undefined;
  },
  modelEndpointUrl?: string
): void {
  const settings = ctx.isChatMode ? ctx.settings : projectSettingsFor(ctx, ctx.workspaceRoot);
  applyShellSandboxSettings(effectiveShellSandboxSettings(settings, ctx.headlessRun));
  for (const url of [modelEndpointUrl, ...configuredModelEndpointUrls(ctx.settings)]) {
    if (url) protectSandboxLoopbackUrl(url);
  }
}

/**
 * GUI `shellAutoApprove` is consent given while a human watches the chat. A
 * headless run has no one watching: there it only covers commands the OS
 * sandbox contains — an unsandboxed command is an ask, and headless refuses
 * asks unless `--dangerously-skip-sandbox`.
 */
export function effectiveShellAutoApprove(
  ctx: {
    settings: Pick<AppSettings, "shellAutoApprove">;
    headlessRun?: HeadlessRunPolicy | undefined;
  },
  osSandboxActive: boolean
): boolean {
  if (ctx.settings.shellAutoApprove !== true) return false;
  return ctx.headlessRun ? osSandboxActive : true;
}
