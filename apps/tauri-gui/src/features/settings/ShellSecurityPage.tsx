/**
 * Shell & security (Swift `ShellSecurityPage`): how commands run, what is always allowed, rules and hooks,
 * and the one exception. The same page for the app and for a project; a project shows what it decides
 * itself and marks it.
 */

import type { JSX } from "react";
import type { DesktopPlatform } from "../../domain/capabilities.js";
import {
  dockerInfo,
  effectiveShellSettings,
  internetAccessInfo,
  type ProjectShellOverrides,
  type ShellSecurityLevel,
  type ShellSettings,
  type WriteReviewMode
} from "../../domain/shell-security.js";
import { formatLocale } from "../../domain/ui-locale.js";
import { uiText } from "../../i18n/ui-text.js";
import { PopupMenuButton } from "../../ui/primitives/PopupMenuButton.js";
import { SettingsPaneCard } from "../../ui/primitives/SettingsPaneCard.js";
import { Spinner } from "../../ui/primitives/Spinner.js";
import { paletteFor, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { NoticeCard } from "../interactions/NoticeCard.js";
import { PermissionRulesRow } from "./PermissionRulesRow.js";
import { ProjectHooksRow } from "./ProjectHooksRow.js";
import { SandboxRow, useSandboxMachine, type SandboxMachine } from "./SandboxRow.js";
import {
  SettingsAppLink,
  SettingsBareNote,
  SettingsDisclosureRow,
  SettingsMarkedRow,
  SettingsMarkedToggleRow
} from "./SettingsMarkedRow.js";
import type { OwnSwitches, ShellSecurityPort } from "./shell-security-port.js";
import { StandingGrantsSection } from "./StandingGrantsSection.js";
import { useProjectShellOverrides } from "./use-project-shell-overrides.js";
import { useShellSettings, type ShellSettingsState } from "./use-shell-settings.js";

export interface ShellSecurityPageProps {
  mode: ThemeMode;
  level: ShellSecurityLevel;
  port: ShellSecurityPort;
  platform: DesktopPlatform;
  homeDir: string;
  /** Measured desktop fact: the sandbox floor forbids lowering `require`. */
  sandboxRequired: boolean;
  /** Changes when a switch was changed elsewhere, in another window or runtime process. */
  version: number;
  /** Only for a code project; a chat project always follows the app. */
  own?: OwnSwitches | undefined;
  onOpenAppSettings: () => void;
}

/** One render of the page: the loaded settings with everything a row needs to change them. */
interface PageModel extends ShellSecurityPageProps {
  settings: ShellSettings;
  state: ShellSettingsState;
  machine: SandboxMachine;
}

type FlagKey = {
  [K in keyof ShellSettings]: ShellSettings[K] extends boolean ? K : never;
}[keyof ShellSettings];

const isOwn = (page: PageModel, key: keyof ShellSettings): boolean =>
  page.level === "code" && page.own?.keys.has(key) === true;

const followApp = (page: PageModel, key: keyof ShellSettings) => (): void => {
  const own = page.own;
  if (own) page.state.run(() => own.followApp(key));
};

function toggleRow(
  page: PageModel,
  key: FlagKey,
  title: string,
  options: { info?: string; needsSandbox?: boolean } = {}
): JSX.Element {
  const sandboxOff = page.settings.shellOsSandboxMode === "off";
  return (
    <SettingsMarkedToggleRow
      mode={page.mode}
      title={title}
      info={options.info}
      checked={page.settings[key]}
      isOwn={isOwn(page, key)}
      onFollowApp={followApp(page, key)}
      disabled={page.level === "chat" || (options.needsSandbox === true && sandboxOff)}
      onChange={(next) => page.state.change({ [key]: next })}
    />
  );
}

/** What only a code project has: Docker, its files, npm. */
function projectOnlyRows(page: PageModel): JSX.Element {
  const docker = dockerInfo(page.platform);
  const sandboxOff = page.settings.shellOsSandboxMode === "off";
  const files = uiText("shellSecurity.files.title");
  return (
    <>
      {docker
        ? toggleRow(page, "shellSandboxDockerAccess", uiText("shellSecurity.docker.title"), {
            info: docker,
            needsSandbox: true
          })
        : null}
      <SettingsMarkedRow mode={page.mode} title={files} disabled={sandboxOff}>
        <PopupMenuButton
          mode={page.mode}
          variant="bezel"
          align="end"
          ariaLabel={files}
          disabled={sandboxOff}
          value={page.settings.shellSandboxFilesystem}
          options={[
            { value: "workspace-write", label: uiText("shellSecurity.files.canChange") },
            { value: "read-only", label: uiText("shellSecurity.files.readOnly") }
          ]}
          onSelect={(next) => page.state.change({ shellSandboxFilesystem: next })}
        />
      </SettingsMarkedRow>
      {toggleRow(page, "npmIgnoreScripts", uiText("shellSecurity.npm.title"), {
        info: uiText("shellSecurity.npm.info")
      })}
    </>
  );
}

function OverridesRow({
  mode,
  projects
}: {
  mode: ThemeMode;
  projects: readonly ProjectShellOverrides[];
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <SettingsDisclosureRow
      mode={mode}
      title={uiText("shellSecurity.overrides.title")}
      value={projects.length.toLocaleString(formatLocale)}
    >
      {projects.map((project) => (
        <div
          key={project.workspaceRoot}
          style={{
            display: "flex",
            justifyContent: "space-between",
            gap: 16,
            ...sizeStyle("bodySmall")
          }}
        >
          <span title={project.workspaceRoot} style={{ color: palette.ink }}>
            {project.name}
          </span>
          <span style={{ color: palette.inkMuted, textAlign: "end" }}>{project.summary}</span>
        </div>
      ))}
    </SettingsDisclosureRow>
  );
}

function commandsSection(
  page: PageModel,
  overrides: readonly ProjectShellOverrides[]
): JSX.Element {
  const { mode, level } = page;
  return (
    <SettingsPaneCard
      mode={mode}
      title={uiText("shellSecurity.title")}
      accessory={
        level === "app" ? undefined : (
          <SettingsAppLink mode={mode} onClick={page.onOpenAppSettings} />
        )
      }
    >
      <SandboxRow
        mode={mode}
        platform={page.platform}
        settings={page.settings}
        machine={page.machine}
        enforced={page.sandboxRequired}
        locked={level === "chat"}
        isOwn={isOwn(page, "shellOsSandboxMode")}
        onFollowApp={followApp(page, "shellOsSandboxMode")}
        onChange={(next) => page.state.change({ shellOsSandboxMode: next })}
      />
      {toggleRow(page, "shellSandboxFullNetwork", uiText("shellSecurity.internet.title"), {
        info: internetAccessInfo(page.platform),
        needsSandbox: true
      })}
      {/* Only the macOS profile has a local-servers rule; the other sandboxes ignore it. */}
      {page.platform === "macos"
        ? toggleRow(page, "shellSandboxLocalServers", uiText("shellSecurity.localServers.title"), {
            info: uiText("shellSecurity.localServers.info"),
            needsSandbox: true
          })
        : null}
      {level === "code" ? projectOnlyRows(page) : null}
      {overrides.length > 0 ? <OverridesRow mode={mode} projects={overrides} /> : null}
      {level === "chat" ? (
        <SettingsBareNote mode={mode}>{uiText("shellSecurity.chatNote")}</SettingsBareNote>
      ) : null}
    </SettingsPaneCard>
  );
}

const WRITE_REVIEW: ReadonlyArray<{ value: WriteReviewMode; label: string }> = [
  { value: "off", label: uiText("settings.project.writes.never") },
  { value: "risky", label: uiText("settings.project.writes.risky") },
  { value: "all", label: uiText("settings.project.writes.every") }
];

/** Desktop extra (no Swift row): the runtime's per-project write review. */
function writeReviewRow(page: PageModel): JSX.Element {
  const title = uiText("settings.project.writes.ask");
  return (
    <SettingsMarkedRow
      mode={page.mode}
      title={title}
      info={uiText("settings.project.writes.askHelp")}
    >
      <PopupMenuButton
        mode={page.mode}
        variant="bezel"
        align="end"
        ariaLabel={title}
        value={page.settings.writeReviewMode}
        options={WRITE_REVIEW}
        onSelect={(next) => page.state.change({ writeReviewMode: next })}
      />
    </SettingsMarkedRow>
  );
}

function rulesSection(page: PageModel, level: "app" | "code"): JSX.Element {
  const rules = <PermissionRulesRow mode={page.mode} level={level} actions={page.port.rules} />;
  if (level === "app") {
    return (
      <SettingsPaneCard mode={page.mode} title={uiText("shellSecurity.rules.section")}>
        {rules}
      </SettingsPaneCard>
    );
  }
  return (
    <SettingsPaneCard mode={page.mode} title={uiText("shellSecurity.rules.sectionWithHooks")}>
      {writeReviewRow(page)}
      {rules}
      <ProjectHooksRow mode={page.mode} actions={page.port.hooks} />
    </SettingsPaneCard>
  );
}

function exceptionSection(page: PageModel): JSX.Element {
  return (
    <SettingsPaneCard mode={page.mode} title={uiText("shellSecurity.autoApprove.section")}>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {toggleRow(page, "shellAutoApprove", uiText("shellSecurity.autoApprove.title"))}
        {page.settings.shellAutoApprove ? (
          <NoticeCard mode={page.mode} tone="warning" role="status" margin="0">
            {uiText(
              page.level === "app"
                ? "shellSecurity.autoApprove.warningApp"
                : "shellSecurity.autoApprove.warningProject"
            )}
          </NoticeCard>
        ) : null}
      </div>
    </SettingsPaneCard>
  );
}

export function ShellSecurityPage(props: ShellSecurityPageProps): JSX.Element {
  const { mode, level, port, version } = props;
  const state = useShellSettings(port.settings, version);
  const machine = useSandboxMachine(port.sandbox);
  const overrides = useProjectShellOverrides(level === "app" ? port.loadOverrides : null, version);
  const settings = state.settings
    ? effectiveShellSettings(state.settings, props.sandboxRequired)
    : null;
  const page: PageModel | null = settings ? { ...props, settings, state, machine } : null;
  return (
    <>
      {page ? (
        <>
          {commandsSection(page, overrides)}
          <StandingGrantsSection
            mode={mode}
            level={level}
            actions={port.grants}
            version={version}
            homeDir={props.homeDir}
            sandboxIsActive={
              page.settings.shellOsSandboxMode !== "off" && machine.status?.ready === true
            }
            onOpenAppSettings={props.onOpenAppSettings}
          />
          {level === "chat" ? null : rulesSection(page, level)}
          {level === "chat" ? null : exceptionSection(page)}
        </>
      ) : state.failure === null ? (
        <Spinner />
      ) : null}
      {state.failure !== null ? (
        <NoticeCard mode={mode} tone="danger" role="alert" margin="0">
          {state.failure}
        </NoticeCard>
      ) : null}
    </>
  );
}
