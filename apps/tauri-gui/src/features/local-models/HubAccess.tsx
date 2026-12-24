/**
 * The sign-in at Hugging Face and what else a model needs whose publisher asks
 * for an agreement: the two steps in "Find models" and the row in Settings.
 */

import type { JSX, ReactNode } from "react";
import type { HubAccountStatus } from "@mokun/runtime/ipc/browser";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { Divider } from "../../ui/primitives/Divider.js";
import { SettingsPaneCard, SettingsRow } from "../../ui/primitives/SettingsPaneCard.js";
import { Spinner } from "../../ui/primitives/Spinner.js";
import { iconSizes, paletteFor, radii, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { MODEL_HUB_NAME } from "./local-model-actions.js";
import type { LocalModels } from "./use-local-models.js";

function failureText(account: HubAccountStatus | undefined): string | null {
  switch (account?.failure) {
    case undefined:
      return null;
    case "declined":
      return uiText("localModels.hub.declined");
    case "timed-out":
      return uiText("localModels.hub.timedOut");
    case "expired":
      return uiText("localModels.hub.expired");
    case "no-safe-place":
      return uiText("localModels.hub.noSafePlace", {
        setting: uiText("secretStore.settingLabel"),
        page: uiText("settings.categories.general.label")
      });
    case "unreachable":
      return uiText("localModels.failure.unreachable");
  }
}

/** A button that leads to the browser. */
function OutwardButton({
  mode,
  label,
  next,
  disabled = false,
  onClick
}: {
  mode: ThemeMode;
  label: string;
  /** What there is to do now. */
  next: boolean;
  disabled?: boolean;
  onClick: () => void;
}): JSX.Element {
  return (
    <Button
      mode={mode}
      size="compact"
      variant={next ? "primary" : "secondary"}
      disabled={disabled}
      onClick={onClick}
    >
      {label}
      <PhosphorGlyph id="arrow-up-right" size={iconSizes.caption} />
    </Button>
  );
}

/** Opens the browser; until it comes back, the way out of waiting. */
function SignIn({
  mode,
  local,
  repo,
  next
}: {
  mode: ThemeMode;
  local: LocalModels;
  repo?: string;
  next: boolean;
}): JSX.Element {
  if (local.status?.account.state !== "signing-in") {
    return (
      <OutwardButton
        mode={mode}
        label={uiText("onboarding.model.signIn")}
        next={next}
        disabled={local.busyId !== null}
        onClick={() => local.changeHubAccount("signIn", repo)}
      />
    );
  }
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, whiteSpace: "nowrap" }}>
      <Spinner />
      <span
        role="status"
        style={{ ...sizeStyle("bodySmall"), color: paletteFor(mode).inkSecondary }}
      >
        {uiText("providers.chatgpt.waiting")}
      </span>
      <Button mode={mode} size="compact" onClick={() => local.changeHubAccount("cancel", repo)}>
        {uiText("providers.chatgpt.cancel")}
      </Button>
    </div>
  );
}

/** @provenance design */
const MARK = 22;

function Step({
  mode,
  number,
  done = false,
  title,
  detail,
  problem = false,
  children
}: {
  mode: ThemeMode;
  number: number;
  done?: boolean;
  title: string;
  detail: string | null;
  problem?: boolean;
  children?: ReactNode;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <li
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        padding: "12px 14px"
      }}
    >
      <span
        aria-hidden="true"
        style={{
          width: MARK,
          height: MARK,
          flexShrink: 0,
          boxSizing: "border-box",
          display: "grid",
          placeItems: "center",
          borderRadius: "50%",
          ...sizeStyle("caption", "semibold"),
          color: done ? palette.success : palette.inkSecondary,
          border: done ? undefined : `1px solid ${palette.borderSoft}`
        }}
      >
        {done ? <PhosphorGlyph id="check-circle" size={iconSizes.toolbar} /> : number}
      </span>
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
        <span style={{ ...sizeStyle("bodySmall", "semibold"), color: palette.ink }}>{title}</span>
        {detail ? (
          <span
            role={problem ? "alert" : undefined}
            style={{
              ...sizeStyle("caption"),
              color: problem ? palette.danger : palette.inkSecondary
            }}
          >
            {detail}
          </span>
        ) : null}
      </div>
      {children}
    </li>
  );
}

/** In "Find models", in place of the versions: the two steps to a model that is not open to everyone. */
export function HubAgreementCard({
  mode,
  repo,
  local
}: {
  mode: ThemeMode;
  repo: string;
  local: LocalModels;
}): JSX.Element {
  const palette = paletteFor(mode);
  const account = local.status?.account;
  const signedIn = account?.state === "signed-in";
  const failure = failureText(account);
  return (
    <section
      aria-label={uiText("localModels.hub.heading")}
      style={{
        border: `1px solid ${palette.borderSoft}`,
        borderRadius: radii.card,
        background: palette.panelBackground
      }}
    >
      <h4
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          margin: 0,
          padding: "12px 14px",
          ...sizeStyle("body", "semibold"),
          color: palette.ink
        }}
      >
        <span
          style={{
            width: MARK,
            display: "grid",
            placeItems: "center",
            color: palette.inkSecondary
          }}
        >
          <PhosphorGlyph id="lock" size={iconSizes.control} />
        </span>
        {uiText("localModels.hub.heading")}
      </h4>
      <Divider mode={mode} />
      <ol style={{ listStyle: "none", margin: 0, padding: 0 }}>
        <Step
          mode={mode}
          number={1}
          done={signedIn}
          title={
            signedIn
              ? uiText("localModels.hub.signedInAs", { name: account.name ?? "" })
              : uiText("localModels.hub.signInStep")
          }
          detail={signedIn ? null : (failure ?? uiText("localModels.hub.signInNote"))}
          problem={failure !== null}
        >
          {signedIn ? null : <SignIn mode={mode} local={local} repo={repo} next />}
        </Step>
        <li aria-hidden="true">
          <Divider mode={mode} />
        </li>
        <Step
          mode={mode}
          number={2}
          title={uiText("localModels.hub.agreeStep")}
          detail={uiText(signedIn ? "localModels.hub.approvalNote" : "localModels.hub.agreeNote")}
        >
          <OutwardButton
            mode={mode}
            label={uiText("localModels.hub.openPage")}
            next={signedIn}
            onClick={() => void local.actions.openPage(`https://huggingface.co/${repo}`)}
          />
        </Step>
      </ol>
    </section>
  );
}

/** In Settings, beside the folders and the engine. */
export function HubAccountSection({
  mode,
  local
}: {
  mode: ThemeMode;
  local: LocalModels;
}): JSX.Element | null {
  const account = local.status?.account;
  if (!account) return null;
  const signedIn = account.state === "signed-in";
  return (
    <SettingsPaneCard mode={mode} title={MODEL_HUB_NAME}>
      <SettingsRow
        mode={mode}
        title={
          signedIn
            ? uiText("localModels.hub.signedInAs", { name: account.name ?? "" })
            : uiText("localModels.hub.rowTitle")
        }
        detail={
          signedIn
            ? uiText("localModels.hub.rowSignedIn")
            : (failureText(account) ?? uiText("localModels.hub.rowNote"))
        }
      >
        {signedIn ? (
          <Button
            mode={mode}
            size="compact"
            disabled={local.busyId !== null}
            onClick={() => local.changeHubAccount("signOut")}
          >
            {uiText("providers.chatgpt.signOut")}
          </Button>
        ) : (
          <SignIn mode={mode} local={local} next={false} />
        )}
      </SettingsRow>
    </SettingsPaneCard>
  );
}
