/**
 * Swift `RegistrySkillDetailSheet` replica: detail → security acknowledgement
 * → install, with the install-scope picker on the detail footer (Swift) and the
 * honest dangerous-patterns warning. Extracted from `SkillsView` to keep each
 * module under the structural-debt trigger. Rendered on the shared `Dialog`
 * (focus trap, Escape, `aria-modal`, refined surface).
 */

import type { JSX } from "react";
import { useEffect, useState } from "react";
import {
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  lineHeights,
  iconSizes,
  sizeStyle,
  roleStyle
} from "../../ui/theme/tokens.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { Dialog } from "../../ui/primitives/Dialog.js";
import { Switch } from "../../ui/primitives/Switch.js";
import {
  RegistryInstallCount,
  type RegistryActions,
  type RegistrySkillAudit,
  type RegistrySkillDetail,
  type RegistrySkillSummary,
  type SkillInstallScope
} from "./SkillRegistryBrowse.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";
import { InlineError } from "../../ui/primitives/InlineError.js";

export function SkillRegistryDetailSheet({
  mode,
  skill,
  actions,
  installScope,
  onInstallScopeChange,
  onClose,
  onInstalled
}: {
  mode: ThemeMode;
  skill: RegistrySkillSummary;
  actions: RegistryActions;
  installScope: SkillInstallScope;
  onInstallScopeChange: (scope: SkillInstallScope) => void;
  onClose: () => void;
  onInstalled: (skillId: string | null) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const [step, setStep] = useState<"detail" | "security">("detail");
  const [acknowledged, setAcknowledged] = useState(false);
  const [isInstalling, setIsInstalling] = useState(false);
  const [installError, setInstallError] = useState<string | null>(null);
  const [detail, setDetail] = useState<RegistrySkillDetail | null>(null);

  useEffect(() => {
    let cancelled = false;
    void actions
      .getDetail({ namespace: skill.namespace, slug: skill.slug })
      .then((loaded) => {
        if (!cancelled) setDetail(loaded);
      })
      .catch(() => {
        if (!cancelled) setDetail(null);
      });
    return () => {
      cancelled = true;
    };
  }, [actions, skill.namespace, skill.slug]);

  const install = async (): Promise<void> => {
    setIsInstalling(true);
    setInstallError(null);
    try {
      const result = await actions.install({
        namespace: skill.namespace,
        slug: skill.slug,
        scope: installScope,
        acknowledgedRisks: true
      });
      if (result.success) {
        if (result.review?.hasDangerousPatterns === true) {
          setInstallError(uiText("skills.sheet.securityWarnings"));
          onInstalled(result.skillId ?? null);
          return;
        }
        onInstalled(result.skillId ?? null);
        return;
      }
      setInstallError(result.error ?? uiText("skills.list.installFailed"));
    } catch (error) {
      setInstallError(unknownErrorMessage(error));
    } finally {
      setIsInstalling(false);
    }
  };

  const scopeLabel = uiText(
    installScope === "global" ? "skills.sheet.scopeGlobal" : "skills.sheet.scopeProject"
  );
  const prose = { ...roleStyle("body", "inherit"), color: palette.inkSecondary };
  const caption = { ...sizeStyle("bodySmall"), color: palette.inkMuted };
  const alert = (text: string): JSX.Element => (
    <InlineError mode={mode} size="body">
      {text}
    </InlineError>
  );

  const footer =
    step === "detail" ? (
      <>
        <span
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            ...sizeStyle("bodySmall", "medium"),
            color: palette.inkSecondary
          }}
        >
          <PhosphorGlyph id="folder" size={iconSizes.control} />
          {uiText("skills.sheet.installTo")}
        </span>
        <button
          type="button"
          className="cx-press"
          aria-label={uiText("skills.sheet.scopeToggle", { scope: scopeLabel })}
          disabled={isInstalling}
          onClick={() => onInstallScopeChange(installScope === "global" ? "project" : "global")}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            height: 32,
            padding: "0 10px",
            borderRadius: radii.row,
            border: `1px solid ${withAlpha(palette.borderSoft, 0.8)}`,
            background: withAlpha(palette.accent, 0.12),
            color: palette.accent,
            ...sizeStyle("label", "semibold")
          }}
        >
          {scopeLabel}
          <PhosphorGlyph id="caret-up-down" size={iconSizes.chevron} />
        </button>
        <span style={{ flex: 1 }} />
        {skill.webUrl ? (
          <a
            href={skill.webUrl}
            target="_blank"
            rel="noreferrer noopener"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              ...sizeStyle("bodySmall", "medium"),
              color: palette.inkSecondary
            }}
          >
            <PhosphorGlyph id="arrow-square-out" size={iconSizes.inline} />
            {uiText("skills.sheet.openSkillsSh")}
          </a>
        ) : null}
        <Button
          mode={mode}
          variant="primary"
          aria-label={uiText("skills.sheet.installLabel")}
          disabled={skill.gitUrl === null || isInstalling}
          onClick={() => {
            setInstallError(null);
            setAcknowledged(false);
            setStep("security");
          }}
          style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
        >
          <PhosphorGlyph id="download-simple" size={iconSizes.inline} />
          {uiText("skills.sheet.install")}
        </Button>
      </>
    ) : (
      <>
        <Button
          mode={mode}
          variant="secondary"
          aria-label={uiText("skills.sheet.backLabel")}
          disabled={isInstalling}
          onClick={() => {
            setInstallError(null);
            setAcknowledged(false);
            setStep("detail");
          }}
        >
          {uiText("skills.sheet.back")}
        </Button>
        <span style={{ flex: 1 }} />
        <Button
          mode={mode}
          variant="primary"
          aria-label={uiText("skills.sheet.confirmLabel")}
          disabled={!acknowledged || isInstalling}
          onClick={() => void install()}
        >
          {uiText(isInstalling ? "skills.sheet.installing" : "skills.sheet.installSkill")}
        </Button>
      </>
    );

  return (
    <Dialog
      mode={mode}
      title={skill.displayName}
      subtitle={skill.namespace}
      glyph="puzzle-piece"
      onClose={onClose}
      dismissible={!isInstalling}
      footer={footer}
    >
      <div
        aria-label={uiText("skills.sheet.dialogLabel", { name: skill.displayName })}
        style={{ display: "flex", flexDirection: "column", gap: 14 }}
      >
        {step === "detail" ? (
          <>
            {detail?.description ? <span style={prose}>{detail.description}</span> : null}
            <span style={caption}>
              <RegistryInstallCount installs={skill.installs} color={palette.inkMuted} />
            </span>
            {detail && detail.audits.length > 0 ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <span
                  style={{ ...sizeStyle("bodySmall", "semibold"), color: palette.inkSecondary }}
                >
                  {uiText("skills.sheet.audits")}
                </span>
                {detail.audits.map((audit, index) => (
                  <RegistryAuditRow key={`${index}-${audit.provider}`} mode={mode} audit={audit} />
                ))}
              </div>
            ) : null}
            {skill.gitUrl === null ? alert(uiText("skills.sheet.noSource")) : null}
            {installError ? alert(installError) : null}
          </>
        ) : (
          <>
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 8,
                ...sizeStyle("body", "semibold"),
                color: palette.ink
              }}
            >
              <span style={{ color: palette.accent, display: "inline-flex" }}>
                <PhosphorGlyph id="shield" size={iconSizes.title} />
              </span>
              {uiText("skills.sheet.reviewTitle")}
            </span>
            <span style={prose}>{uiText("skills.sheet.reviewBody")}</span>
            <div
              style={{
                padding: 12,
                borderRadius: radii.control,
                background: withAlpha(palette.panelMuted, 0.55),
                display: "flex",
                flexDirection: "column",
                gap: 6
              }}
            >
              <span style={{ ...sizeStyle("body", "medium"), color: palette.ink }}>
                {uiText("skills.sheet.readFirst")}
              </span>
              <span style={{ ...caption, lineHeight: lineHeights.bodySmall }}>
                {uiText("skills.sheet.scanNote")}
              </span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <span style={{ flex: 1, ...sizeStyle("bodySmall", "medium"), color: palette.ink }}>
                {uiText("skills.sheet.acknowledge")}
              </span>
              <Switch
                mode={mode}
                checked={acknowledged}
                disabled={isInstalling}
                label={uiText("skills.sheet.acknowledge")}
                onToggle={() => setAcknowledged((current) => !current)}
              />
            </div>
            {installError ? alert(installError) : null}
          </>
        )}
      </div>
    </Dialog>
  );
}

const AUDIT_TONES = {
  pass: { glyph: "check-circle", label: "skills.sheet.auditPass" },
  warn: { glyph: "warning", label: "skills.sheet.auditWarn" },
  fail: { glyph: "x-circle", label: "skills.sheet.auditFail" }
} as const;

/** One scanner's verdict: its name, the verdict in its tone, and the scanner's own summary. */
function RegistryAuditRow({
  mode,
  audit
}: {
  mode: ThemeMode;
  audit: RegistrySkillAudit;
}): JSX.Element {
  const palette = paletteFor(mode);
  const tone = AUDIT_TONES[audit.status];
  const tint =
    audit.status === "fail"
      ? palette.danger
      : audit.status === "warn"
        ? palette.warning
        : palette.success;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
      <span
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 6,
          ...sizeStyle("bodySmall", "medium")
        }}
      >
        <span style={{ color: tint, display: "inline-flex" }}>
          <PhosphorGlyph id={tone.glyph} size={iconSizes.inline} />
        </span>
        <span style={{ color: palette.ink }}>{audit.provider}</span>
        <span style={{ color: tint }}>{uiText(tone.label)}</span>
      </span>
      {audit.summary ? (
        <span
          style={{
            ...sizeStyle("bodySmall"),
            color: palette.inkMuted,
            display: "-webkit-box",
            WebkitLineClamp: 3,
            WebkitBoxOrient: "vertical",
            overflow: "hidden"
          }}
        >
          {audit.summary}
        </span>
      ) : null}
    </div>
  );
}
