import { createFrameWrites } from "../domain/design-frame-writes.js";
import { vi } from "vitest";
import type { DesignEdit } from "../app/use-design-edit.js";
import type { DesignEditTargetView } from "../domain/design-edit.js";

/** A `DesignEdit` that reads its style from `target` and records every call; override what a test cares about. */
export function fakeDesignEdit(overrides: Partial<DesignEdit> = {}): DesignEdit {
  const target: DesignEditTargetView | null =
    overrides.target === undefined ? null : overrides.target;
  return {
    mode: target ? "editing" : "off",
    hasDrafts: false,
    target,
    tokens: [],
    tweaks: [],
    hasTokens: true,
    tokensLoading: false,
    error: null,
    dismissError: vi.fn(),
    previewCss: null,
    previewAttributes: null,
    draftText: target?.text ?? "",
    draftRuns: null,
    typingEnded: false,
    typing: false,
    textDone: vi.fn(),
    beganTyping: vi.fn(),
    writes: createFrameWrites(),
    alike: null,
    adoptInlineText: vi.fn(),
    styleValue: (name) => target?.style[name] ?? "",
    setStyle: vi.fn(),
    tokenValue: (token) => token.value,
    setToken: vi.fn(),
    tweakDraft: () => undefined,
    setTweak: vi.fn(),
    beginEdit: vi.fn(),
    retarget: vi.fn(),
    startTweaks: vi.fn(),
    flush: vi.fn(async () => true),
    end: vi.fn(async () => true),
    endEditing: vi.fn(async () => true),
    dropDrafts: vi.fn(),
    directEdit: vi.fn(async () => ({ css: null })),
    rebase: vi.fn(),
    patchImage: vi.fn(),
    ...overrides
  };
}
