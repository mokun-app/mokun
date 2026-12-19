/**
 * skills.sh registry browse (Swift `SkillRegistryBrowseView`): search with
 * debounce, paginated skill cards (the most installed skills while the query
 * is empty), and the two-step detail/security install sheet. Extracted from
 * `SkillsView` to keep each module under the structural-debt trigger.
 */

import { Spinner } from "../../ui/primitives/Spinner.js";
import { SearchField } from "../../ui/primitives/TextField.js";
import type { JSX } from "react";
import { useEffect, useState } from "react";
import {
  paletteFor,
  withAlpha,
  type ThemeMode,
  type ThemePalette,
  radii,
  iconSizes,
  sizeStyle,
  inkStyle
} from "../../ui/theme/tokens.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import { SkillRegistryDetailSheet } from "./SkillRegistryDetailSheet.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";
import { formatLocale } from "../../domain/ui-locale.js";

/** One skill of the skills.sh directory: `namespace` is its source, `slug` its id there. */
export interface RegistrySkillSummary {
  id: string;
  namespace: string;
  slug: string;
  displayName: string;
  installs: number | null;
  gitUrl: string | null;
  webUrl: string;
}

/** One outside scanner's verdict on a registry skill. */
export interface RegistrySkillAudit {
  provider: string;
  status: "pass" | "warn" | "fail";
  summary: string;
}

export interface RegistrySkillDetail {
  description: string | null;
  audits: RegistrySkillAudit[];
}

export interface RegistryPagination {
  currentPage: number;
  pageSize: number;
  totalPages: number;
  totalCount: number;
}

export interface SkillInstallReviewFinding {
  severity: "info" | "warning" | "danger";
  code: string;
  message: string;
  path?: string | undefined;
}

export interface SkillInstallReview {
  findings: SkillInstallReviewFinding[];
  hasScripts: boolean;
  hasDangerousPatterns: boolean;
  fileCount: number;
}

export interface RegistryInstallResult {
  success: boolean;
  skillId?: string;
  skillName?: string;
  review?: SkillInstallReview;
  error?: string;
}

export type SkillInstallScope = "global" | "project";

export interface RegistryActions {
  search: (params: {
    query?: string;
    page?: number;
  }) => Promise<{ skills: RegistrySkillSummary[]; pagination: RegistryPagination }>;
  getDetail: (params: { namespace: string; slug: string }) => Promise<RegistrySkillDetail | null>;
  install: (params: {
    namespace: string;
    slug: string;
    scope: SkillInstallScope;
    acknowledgedRisks: boolean;
  }) => Promise<RegistryInstallResult>;
}

function readRegistrySkill(value: unknown): RegistrySkillSummary | null {
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  if (typeof record.id !== "string" || typeof record.namespace !== "string") return null;
  if (typeof record.slug !== "string" || typeof record.displayName !== "string") return null;
  return {
    id: record.id,
    namespace: record.namespace,
    slug: record.slug,
    displayName: record.displayName,
    installs: typeof record.installs === "number" ? record.installs : null,
    gitUrl: typeof record.gitUrl === "string" ? record.gitUrl : null,
    webUrl: typeof record.webUrl === "string" ? record.webUrl : ""
  };
}

function readRegistryAudit(value: unknown): RegistrySkillAudit | null {
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  const status = record.status;
  if (typeof record.provider !== "string") return null;
  if (status !== "pass" && status !== "warn" && status !== "fail") return null;
  return {
    provider: record.provider,
    status,
    summary: typeof record.summary === "string" ? record.summary : ""
  };
}

/** The `skill` of a `getRegistrySkill` answer; null when the runtime sent none. */
export function readRegistrySkillDetail(value: unknown): RegistrySkillDetail | null {
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  return {
    description:
      typeof record.description === "string" && record.description.trim()
        ? record.description
        : null,
    audits: Array.isArray(record.audits)
      ? record.audits
          .map((entry) => readRegistryAudit(entry))
          .filter((entry): entry is RegistrySkillAudit => entry !== null)
      : []
  };
}

/** How often the skills.sh CLI installed a skill; nothing when skills.sh counts none. */
export function RegistryInstallCount({
  installs,
  color
}: {
  installs: number | null;
  color: string;
}): JSX.Element | null {
  if (installs === null || installs <= 0) return null;
  return (
    <span
      aria-label={uiText("skills.registry.installs", { count: installs })}
      style={{ display: "inline-flex", alignItems: "center", gap: 4, color }}
    >
      <PhosphorGlyph id="download-simple" size={iconSizes.caption} />
      <span aria-hidden="true">{new Intl.NumberFormat(formatLocale).format(installs)}</span>
    </span>
  );
}

export function readRegistrySearchResult(value: unknown): {
  skills: RegistrySkillSummary[];
  pagination: RegistryPagination;
} {
  const record = (typeof value === "object" && value !== null ? value : {}) as Record<
    string,
    unknown
  >;
  const pagination = (record.pagination ?? {}) as Record<string, unknown>;
  return {
    skills: Array.isArray(record.skills)
      ? record.skills
          .map((entry) => readRegistrySkill(entry))
          .filter((entry): entry is RegistrySkillSummary => entry !== null)
      : [],
    pagination: {
      currentPage: typeof pagination.currentPage === "number" ? pagination.currentPage : 1,
      pageSize: typeof pagination.pageSize === "number" ? pagination.pageSize : 20,
      totalPages: typeof pagination.totalPages === "number" ? pagination.totalPages : 1,
      totalCount: typeof pagination.totalCount === "number" ? pagination.totalCount : 0
    }
  };
}

/** Registry header (Swift `registryHeader`). */
function RegistryHeader({
  palette,
  totalCount
}: {
  palette: ThemePalette;
  totalCount: number;
}): JSX.Element {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 6,
        padding: 14,
        borderRadius: radii.card,
        background: palette.panelBackground,
        border: `1px solid ${withAlpha(palette.borderSoft, 0.88)}`
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span style={{ color: palette.accent, display: "inline-flex" }}>
          <PhosphorGlyph id="storefront" size={iconSizes.toolbar} />
        </span>
        <span style={inkStyle(palette.ink, "sectionTitle", "semibold")}>
          {uiText("skills.registry.title")}
        </span>
        <span style={{ flex: 1 }} />
        {totalCount > 0 ? (
          <span style={inkStyle(palette.inkMuted, "body")}>
            {uiText("skills.registry.count", { count: totalCount })}
          </span>
        ) : null}
      </div>
      <span style={{ ...sizeStyle("body"), color: palette.inkSecondary, lineHeight: 1.4 }}>
        {uiText("skills.registry.intro")}
      </span>
    </div>
  );
}

export function SkillRegistryBrowse({
  mode,
  actions,
  installScope,
  onInstallScopeChange,
  onInstalled
}: {
  mode: ThemeMode;
  actions: RegistryActions;
  installScope: SkillInstallScope;
  onInstallScopeChange: (scope: SkillInstallScope) => void;
  onInstalled: (skillId: string | null) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const [searchText, setSearchText] = useState("");
  const [skills, setSkills] = useState<RegistrySkillSummary[]>([]);
  const [pagination, setPagination] = useState<RegistryPagination>({
    currentPage: 1,
    pageSize: 20,
    totalPages: 1,
    totalCount: 0
  });
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedSkill, setSelectedSkill] = useState<RegistrySkillSummary | null>(null);
  const [searchDebounce, setSearchDebounce] = useState<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (searchDebounce !== null) clearTimeout(searchDebounce);
    const timer = setTimeout(() => {
      void load(1);
    }, 300);
    setSearchDebounce(timer);
    return () => clearTimeout(timer);
    // The load callback identity is stable per view.
  }, [searchText]);

  const load = async (page: number): Promise<void> => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const result = await actions.search({ query: searchText, page });
      setSkills(result.skills);
      setPagination(result.pagination);
    } catch (error) {
      setLoadError(unknownErrorMessage(error));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, flex: 1, minHeight: 0 }}>
      <RegistryHeader palette={palette} totalCount={pagination.totalCount} />

      {/* Search bar. */}
      <SearchField
        mode={mode}
        size="large"
        fluid
        aria-label={uiText("skills.registry.search")}
        value={searchText}
        placeholder={uiText("skills.registry.search")}
        onChange={(event) => setSearchText(event.target.value)}
        onClear={() => setSearchText("")}
        clearLabel={uiText("skills.registry.clearSearch")}
        trailing={
          isLoading ? <Spinner size="mini" label={uiText("skills.registry.loading")} /> : null
        }
      />

      {isLoading && skills.length === 0 ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 10, padding: "16px 0" }}>
          {[0, 1, 2, 3, 4].map((row) => (
            <div
              key={row}
              aria-hidden="true"
              className="cx-skeleton cx-fade-in"
              style={{
                height: 88,
                borderRadius: radii.panel,
                background: withAlpha(palette.panelMuted, 0.6)
              }}
            />
          ))}
        </div>
      ) : loadError && skills.length === 0 ? (
        <EmptyState mode={mode}>
          {uiText("skills.registry.unavailable", { error: loadError })}
        </EmptyState>
      ) : skills.length === 0 ? (
        <EmptyState mode={mode}>{uiText("skills.registry.empty")}</EmptyState>
      ) : (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 10,
            flex: 1,
            minHeight: 0,
            overflowY: "auto"
          }}
        >
          {skills.map((skill) => (
            <SkillRegistryCard
              key={skill.id}
              mode={mode}
              skill={skill}
              onSelect={() => setSelectedSkill(skill)}
            />
          ))}
          {pagination.totalPages > 1 ? (
            <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "4px 0" }}>
              <button
                type="button"
                disabled={pagination.currentPage <= 1 || isLoading}
                onClick={() => void load(pagination.currentPage - 1)}
                style={inkStyle(palette.inkSecondary, "bodySmall")}
              >
                {uiText("skills.registry.previous")}
              </button>
              <span
                style={{
                  flex: 1,
                  textAlign: "center",
                  ...sizeStyle("body"),
                  color: palette.inkMuted
                }}
              >
                {uiText("skills.registry.page", {
                  current: pagination.currentPage,
                  total: pagination.totalPages
                })}
              </span>
              <button
                type="button"
                disabled={pagination.currentPage >= pagination.totalPages || isLoading}
                onClick={() => void load(pagination.currentPage + 1)}
                style={inkStyle(palette.inkSecondary, "bodySmall")}
              >
                {uiText("skills.registry.next")}
              </button>
            </div>
          ) : null}
        </div>
      )}

      {selectedSkill ? (
        <SkillRegistryDetailSheet
          mode={mode}
          skill={selectedSkill}
          actions={actions}
          installScope={installScope}
          onInstallScopeChange={onInstallScopeChange}
          onClose={() => setSelectedSkill(null)}
          onInstalled={(skillId) => {
            setSelectedSkill(null);
            onInstalled(skillId);
          }}
        />
      ) : null}
    </div>
  );
}

function SkillRegistryCard({
  mode,
  skill,
  onSelect
}: {
  mode: ThemeMode;
  skill: RegistrySkillSummary;
  onSelect: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <button
      type="button"
      onClick={onSelect}
      className="cx-hover-row"
      aria-label={uiText("skills.registry.cardLabel", { name: skill.displayName })}
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "flex-start",
        gap: 6,
        padding: 12,
        borderRadius: radii.panel,
        background: palette.panelBackground,
        border: `1px solid ${withAlpha(palette.borderSoft, 0.85)}`,
        textAlign: "start",
        cursor: "default"
      }}
    >
      <span
        style={{
          ...sizeStyle("sectionTitle", "semibold"),
          color: palette.ink,
          maxWidth: "100%",
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap"
        }}
      >
        {skill.displayName}
      </span>
      <span
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          ...sizeStyle("body"),
          color: palette.inkMuted
        }}
      >
        <code style={inkStyle(palette.inkMuted, "caption")}>{skill.namespace}</code>
        <RegistryInstallCount installs={skill.installs} color={palette.inkMuted} />
      </span>
    </button>
  );
}
