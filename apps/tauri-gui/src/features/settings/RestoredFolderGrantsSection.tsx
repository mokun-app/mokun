/**
 * Settings › Backup: folder access a restore brought back and that is still off (Swift
 * `RestoredFolderGrantsSection` + `RestoredFolderGrantsModel`). The section exists only
 * while something waits. Allow and "Don't allow" name the shown ids; a refused entry
 * stays with the runtime's reason.
 */

import { Fragment, useCallback, useEffect, useState, type JSX } from "react";
import {
  restoredGrantGroups,
  type RestoredFolderGrant,
  type RestoredGrantFailure,
  type RestoredGrantGroup,
  type RestoredGrantsReply
} from "../../domain/restored-grants.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { SettingsPaneCard } from "../../ui/primitives/SettingsPaneCard.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { abbreviateHome } from "../project-home/project-home-model.js";
import { SettingsButton, SettingsRow } from "./settings-controls.js";

export interface RestoredGrantsPort {
  list: () => Promise<RestoredGrantsReply>;
  confirm: (ids: string[]) => Promise<RestoredGrantsReply>;
  drop: (ids: string[]) => Promise<RestoredGrantsReply>;
  /** Reloads what the new access changed: the project list and project settings. */
  afterAllow: () => Promise<void>;
}

export interface RestoredGrants {
  grants: RestoredFolderGrant[];
  /** Why an entry could not be allowed, by grant id. */
  errors: Readonly<Record<string, RestoredGrantFailure>>;
  /** A call that did not get through at all. */
  failure: string | null;
  busy: boolean;
  /** What a restore just answered with. */
  show: (grants: RestoredFolderGrant[]) => void;
  allow: (ids: string[]) => void;
  drop: (ids: string[]) => void;
}

export function useRestoredGrants(port: RestoredGrantsPort | null): RestoredGrants {
  const [grants, setGrants] = useState<RestoredFolderGrant[]>([]);
  const [errors, setErrors] = useState<Readonly<Record<string, RestoredGrantFailure>>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const list = port?.list;

  // Loaded when the page opens; a runtime that cannot answer leaves what is shown.
  useEffect(() => {
    if (!list) return;
    let current = true;
    void list().then(
      (reply) => {
        if (current) setGrants(reply.grants);
      },
      () => undefined
    );
    return () => {
      current = false;
    };
  }, [list]);

  const show = useCallback((next: RestoredFolderGrant[]) => {
    setGrants(next);
    setErrors({});
    setFailure(null);
  }, []);

  const send = (
    ids: string[],
    call: (ids: string[]) => Promise<RestoredGrantsReply>,
    after: (reply: RestoredGrantsReply) => Promise<void>
  ): void => {
    if (busy) return;
    setBusy(true);
    setFailure(null);
    void call(ids)
      .then(async (reply) => {
        setGrants(reply.grants);
        setErrors((previous) => {
          const next = { ...previous };
          for (const id of ids) delete next[id];
          for (const entry of reply.failed) next[entry.id] = entry;
          return next;
        });
        await after(reply);
      })
      .catch((error: unknown) => setFailure(unknownErrorMessage(error)))
      .finally(() => setBusy(false));
  };

  return {
    grants,
    errors,
    failure,
    busy,
    show,
    allow: (ids) => {
      if (!port) return;
      send(ids, port.confirm, async (reply) => {
        if (ids.length > reply.failed.length) await port.afterAllow();
      });
    },
    drop: (ids) => {
      if (port) send(ids, port.drop, async () => undefined);
    }
  };
}

function ownerKind(ownerType: string): string | null {
  if (ownerType === "project") return uiText("restoredGrants.project");
  if (ownerType === "design-folder") return uiText("restoredGrants.design");
  if (ownerType === "chat") return uiText("restoredGrants.chat");
  return null;
}

/** The owner's name and what it is; no kind line when the title already says it. */
function groupHeading(group: RestoredGrantGroup): { title: string; kind: string | null } {
  const kind = ownerKind(group.ownerType);
  if (group.ownerName) return { title: group.ownerName, kind };
  if (group.ownerType === "chat") return { title: uiText("restoredGrants.untitledChat"), kind };
  const unnamed = group.rules
    ? uiText("restoredGrants.permissionRules")
    : uiText("restoredGrants.remembered");
  return { title: kind ?? unnamed, kind: null };
}

function folderText(grant: RestoredFolderGrant, homeDir: string): string {
  if (grant.kind === "permission-rule") return grant.path;
  if (grant.kind === "memory-link" && grant.linkName) return grant.linkName;
  return abbreviateHome(grant.path, homeDir);
}

const KIND_NAMES = {
  "memory-link": "restoredGrants.memory",
  worktree: "restoredGrants.worktree",
  document: "restoredGrants.document"
} as const;

/** Null for a permission rule: its group names it, and the rule itself says what it allows. */
function accessText(grant: RestoredFolderGrant): string | null {
  if (grant.kind === "permission-rule") return null;
  const rights = uiText(
    grant.access === "write" ? "restoredGrants.readWrite" : "restoredGrants.readOnly"
  );
  const kind = KIND_NAMES[grant.kind as keyof typeof KIND_NAMES];
  return kind ? `${uiText(kind)} · ${rights}` : rights;
}

const FAILURE_TEXT = {
  folder_changed: "restoredGrants.folderChanged",
  path_missing: "restoredGrants.pathMissing",
  not_allowed: "restoredGrants.notAllowed",
  owner_gone: "restoredGrants.ownerGone",
  unavailable: "restoredGrants.unavailable",
  failed: "restoredGrants.failed"
} as const;

/** What happened and what the user can do; the runtime's text for a code not known here. */
function failureText(failure: RestoredGrantFailure, device: string): string {
  const key = FAILURE_TEXT[failure.code as keyof typeof FAILURE_TEXT];
  return key ? uiText(key, { device }) : failure.error;
}

export function RestoredFolderGrantsSection({
  mode,
  model,
  device,
  homeDir
}: {
  mode: ThemeMode;
  model: RestoredGrants;
  /** Names this machine ("this PC"). */
  device: string;
  homeDir: string;
}): JSX.Element | null {
  if (model.grants.length === 0) return null;
  const groups = restoredGrantGroups(model.grants);
  const allow = (label: string, ids: string[]): JSX.Element => (
    <SettingsButton mode={mode} disabled={model.busy} onClick={() => model.allow(ids)}>
      {label}
    </SettingsButton>
  );
  return (
    <SettingsPaneCard
      mode={mode}
      title={uiText("restoredGrants.title")}
      subtitle={uiText("restoredGrants.subtitle", { device })}
      // One group has its own "Allow all"; a second button would repeat it.
      accessory={
        groups.length > 1
          ? allow(
              uiText("restoredGrants.allowAll"),
              model.grants.map((grant) => grant.id)
            )
          : undefined
      }
    >
      {groups.map((group) => {
        const heading = groupHeading(group);
        return (
          <Fragment key={group.key}>
            <SettingsRow mode={mode} title={heading.title} detail={heading.kind}>
              {group.grants.length > 1
                ? allow(
                    uiText("restoredGrants.allowAll"),
                    group.grants.map((grant) => grant.id)
                  )
                : null}
            </SettingsRow>
            {group.grants.map((grant) => (
              <div key={grant.id} style={{ paddingInlineStart: 16 }}>
                <SettingsRow
                  mode={mode}
                  title={folderText(grant, homeDir)}
                  detail={accessText(grant)}
                >
                  <SettingsButton
                    mode={mode}
                    disabled={model.busy}
                    onClick={() => model.drop([grant.id])}
                  >
                    {uiText("restoredGrants.dontAllow")}
                  </SettingsButton>
                  {allow(uiText("restoredGrants.allow"), [grant.id])}
                </SettingsRow>
                {model.errors[grant.id] ? (
                  <InlineError mode={mode} size="body">
                    {failureText(model.errors[grant.id]!, device)}
                  </InlineError>
                ) : null}
              </div>
            ))}
          </Fragment>
        );
      })}
      {model.failure !== null ? (
        <InlineError mode={mode} size="body">
          {model.failure}
        </InlineError>
      ) : null}
    </SettingsPaneCard>
  );
}
