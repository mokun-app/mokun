/**
 * Smithery skill registry browse (Swift `SkillRegistryBrowseView`): search
 * with debounce, category chips, paginated skill cards, and the two-step
 * detail/security install sheet. Extracted from `SkillsView` to keep each
 * module under the structural-debt trigger.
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
  inkStyle,
  weights
} from "../../ui/theme/tokens.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import { SkillRegistryDetailSheet } from "./SkillRegistryDetailSheet.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";
import { HorizontalStrip } from "../../ui/primitives/HorizontalStrip.js";

export interface RegistrySkillSummary {
  id: string;
  namespace: string;
  slug: string;
  qualifiedName: string;
  displayName: string;
  description: string;
  categories: string[];
  servers: string[];
  gitUrl: string | null;
  verified: boolean;
  externalStars: number | null;
  totalActivations: number | null;
  webUrl: string;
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

export const SKILL_REGISTRY_CATEGORIES = ["Coding", "Design", "Data", "Web"] as const;

/** Display label of a registry category; the English value stays the query. */
const CATEGORY_LABEL_KEYS = {
  Coding: "skills.registry.categoryCoding",
  Design: "skills.registry.categoryDesign",
  Data: "skills.registry.categoryData",
  Web: "skills.registry.categoryWeb"
} as const;

export interface RegistryActions {
  search: (params: {
    query?: string;
    category?: string;
    page?: number;
    pageSize?: number;
  }) => Promise<{ skills: RegistrySkillSummary[]; pagination: RegistryPagination }>;
  getDetail: (params: { namespace: string; slug: string }) => Promise<{
    servers: string[];
  } | null>;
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
    qualifiedName:
      typeof record.qualifiedName === "string"
        ? record.qualifiedName
        : `${record.namespace}/${record.slug}`,
    displayName: typeof record.displayName === "string" ? record.displayName : record.slug,
    description: typeof record.description === "string" ? record.description : "",
    categories: Array.isArray(record.categories)
      ? record.categories.filter((entry): entry is string => typeof entry === "string")
      : [],
    servers: Array.isArray(record.servers)
      ? record.servers.filter((entry): entry is string => typeof entry === "string")
      : [],
    gitUrl: typeof record.gitUrl === "string" ? record.gitUrl : null,
    verified: record.verified === true,
    externalStars: typeof record.externalStars === "number" ? record.externalStars : null,
    totalActivations: typeof record.totalActivations === "number" ? record.totalActivations : null,
    webUrl: typeof record.webUrl === "string" ? record.webUrl : ""
  };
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
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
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
  }, [searchText, selectedCategory]);

  const load = async (page: number): Promise<void> => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const result = await actions.search({
        query: searchText,
        ...(selectedCategory ? { category: selectedCategory } : {}),
        page
      });
      setSkills(result.skills);
      setPagination(result.pagination);
    } catch (error) {
      setLoadError(unknownErrorMessage(error));
    } finally {
      setIsLoading(false);
    }
  };

  const chip = (title: string, value: string | null): JSX.Element => {
    const selected = selectedCategory === value;
    return (
      <button
        key={title}
        type="button"
        aria-pressed={selected}
        onClick={() => setSelectedCategory(value)}
        style={{
          ...sizeStyle("body"),
          fontWeight: selected ? weights.semibold : weights.medium,
          color: selected ? palette.ink : palette.inkSecondary,
          padding: "6px 10px",
          borderRadius: radii.pill,
          background: selected
            ? withAlpha(palette.accent, 0.14)
            : withAlpha(palette.panelMuted, 0.7),
          border: `1px solid ${selected ? withAlpha(palette.accentFill, 0.45) : withAlpha(palette.borderSoft, 0.7)}`
        }}
      >
        {title}
      </button>
    );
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

      {/* Category chips (Swift `categoryChips`). */}
      <HorizontalStrip gap={8} style={{ padding: "2px 0" }}>
        {chip(uiText("skills.registry.all"), null)}
        {SKILL_REGISTRY_CATEGORIES.map((category) =>
          chip(uiText(CATEGORY_LABEL_KEYS[category]), category)
        )}
      </HorizontalStrip>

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
        <div style={{ display: "flex", flexDirection: "column", gap: 10, flex: 1, minHeight: 0 }}>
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
      <span style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
        <span
          style={{
            ...sizeStyle("sectionTitle", "semibold"),
            color: palette.ink,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap"
          }}
        >
          {skill.displayName}
        </span>
        {skill.verified ? (
          <span
            style={{
              ...sizeStyle("badge", "semibold"),
              color: palette.accent,
              display: "inline-flex",
              alignItems: "center",
              gap: 4
            }}
          >
            <PhosphorGlyph id="seal-check" size={iconSizes.caption} />{" "}
            {uiText("skills.registry.verified")}
          </span>
        ) : null}
      </span>
      <code style={inkStyle(palette.inkMuted, "caption")}>{skill.qualifiedName}</code>
      <span
        style={{
          ...sizeStyle("body"),
          color: palette.inkSecondary,
          display: "-webkit-box",
          WebkitLineClamp: 2,
          WebkitBoxOrient: "vertical",
          overflow: "hidden"
        }}
      >
        {skill.description}
      </span>
      <span style={{ display: "flex", gap: 10, ...sizeStyle("body"), color: palette.inkMuted }}>
        {skill.externalStars !== null && skill.externalStars > 0 ? (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
            <PhosphorGlyph id="star" size={iconSizes.caption} /> {skill.externalStars}
          </span>
        ) : null}
        {skill.totalActivations !== null && skill.totalActivations > 0 ? (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
            <PhosphorGlyph id="lightning" size={iconSizes.caption} /> {skill.totalActivations}
          </span>
        ) : null}
        {skill.categories.slice(0, 2).join(", ")}
      </span>
    </button>
  );
}
