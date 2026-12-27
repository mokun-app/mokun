/**
 * "Set up your design system", the pure half: the form's typed
 * fields, repository links as typed, and the runtime's answer
 * (`createDesignSystemSetupProject` → the project and its warnings). The
 * runtime clones, parses `.fig` files and words the brief; this only collects
 * and validates shape. Mirrors Mac `DesignSystemSetupForm`.
 */

import { isRecord } from "./is-record.js";

/** The output type a set-up design system becomes (runtime catalog id). */
export const DESIGN_SYSTEM_OUTPUT_TYPE = "design_system";

export interface DesignSetupForm {
  name: string;
  blurb: string;
  notes: string;
  githubUrls: string[];
  /** Website addresses (https), each captured once by the runtime. */
  websiteUrls: string[];
}

export const EMPTY_DESIGN_SETUP: DesignSetupForm = {
  name: "",
  blurb: "",
  notes: "",
  githubUrls: [],
  websiteUrls: []
};

export function canContinueSetup(form: DesignSetupForm): boolean {
  return form.name.trim().length > 0;
}

/**
 * A repository link as typed: a full URL with a host and an owner/repo path,
 * an scp-style `git@host:owner/repo`, or `owner/repo` (read as GitHub).
 * Null for anything else — the runtime's URL guard decides the rest.
 */
export function normalizedRepositoryUrl(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed || /\s/u.test(trimmed)) return null;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed);
      const scheme = url.protocol.replace(/:$/, "").toLowerCase();
      if (!["https", "http", "ssh", "git"].includes(scheme) || !url.host) return null;
      return url.pathname.split("/").filter(Boolean).length >= 2 ? trimmed : null;
    } catch {
      // Not a URL after all: not a repository link.
      return null;
    }
  }
  if (trimmed.startsWith("git@") && trimmed.includes(":")) return trimmed;
  const parts = trimmed.split("/");
  return parts.length === 2 && parts.every((part) => part && !part.startsWith("."))
    ? `https://github.com/${trimmed}`
    : null;
}

/** The form with the link added once; null when it is not a repository link. */
export function withRepository(form: DesignSetupForm, text: string): DesignSetupForm | null {
  const url = normalizedRepositoryUrl(text);
  if (!url) return null;
  return form.githubUrls.includes(url) ? form : { ...form, githubUrls: [...form.githubUrls, url] };
}

const GITHUB_HOST = /(^|\.)github\.com$/i;

/**
 * A website address as typed: an https URL with a host, or a bare host name
 * (`example.com/pricing`, read as https). Null for anything else — a plain
 * http address, a path, another scheme; the runtime's address guard decides
 * which hosts it may open. A GitHub address is a repository, never a site.
 */
export function normalizedWebsiteUrl(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed || /\s/u.test(trimmed)) return null;
  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed);
  if (!hasScheme && !/^[^/?#:@]+\.[^/?#:@]{2,}(?:[/?#].*)?$/u.test(trimmed)) return null;
  try {
    const url = new URL(hasScheme ? trimmed : `https://${trimmed}`);
    if (url.protocol !== "https:" || !url.hostname.includes(".") || url.username || url.password) {
      return null;
    }
    return GITHUB_HOST.test(url.hostname) ? null : url.href;
  } catch {
    // Not a URL after all: not a website address.
    return null;
  }
}

/** The form with the website added once; null when it is not an https address. */
export function withWebsite(form: DesignSetupForm, text: string): DesignSetupForm | null {
  const url = normalizedWebsiteUrl(text);
  if (!url) return null;
  return form.websiteUrls.includes(url)
    ? form
    : { ...form, websiteUrls: [...form.websiteUrls, url] };
}

/**
 * What a "Link a repository or website" field accepts: a repository link, or
 * an https website (the runtime fetches a GitHub address as a repository and
 * captures any other once). Null for anything else.
 */
export function normalizedSourceUrl(
  text: string
): { kind: "repository" | "website"; url: string } | null {
  const website = normalizedWebsiteUrl(text);
  if (website) return { kind: "website", url: website };
  const repository = normalizedRepositoryUrl(text);
  return repository ? { kind: "repository", url: repository } : null;
}

/** The typed fields for `prepareDesignSystemSetup`; empty parts left out. */
export function setupFields(form: DesignSetupForm): {
  name: string;
  blurb?: string;
  notes?: string;
  githubUrls?: string[];
  urls?: string[];
} {
  const blurb = form.blurb.trim();
  const notes = form.notes.trim();
  return {
    name: form.name.trim(),
    ...(blurb ? { blurb } : {}),
    ...(notes ? { notes } : {}),
    ...(form.githubUrls.length > 0 ? { githubUrls: [...form.githubUrls] } : {}),
    ...(form.websiteUrls.length > 0 ? { urls: [...form.websiteUrls] } : {})
  };
}

/** A design-system project the host created (`createDesignSystemSetupProject`). */
export interface CreatedDesignSetup {
  projectId: string;
  warnings: string[];
}

/** The host's answer; null unless `success` with a project id. */
export function readCreatedSetup(value: unknown): CreatedDesignSetup | null {
  if (!isRecord(value) || value.success !== true || !isRecord(value.project)) return null;
  const { id } = value.project;
  if (typeof id !== "string" || !id) return null;
  return {
    projectId: id,
    warnings: Array.isArray(value.warnings)
      ? value.warnings.filter((entry): entry is string => typeof entry === "string" && !!entry)
      : []
  };
}

/**
 * The router's own refusal of a method it does not know (an older runtime): its
 * `reason`, or the text of a runtime that sends none.
 */
export function isUnknownMethod(answer: { error?: unknown; reason?: unknown }): boolean {
  if (typeof answer.reason === "string") return answer.reason === "unknown_action";
  return typeof answer.error === "string" && answer.error.startsWith("Unknown action");
}
