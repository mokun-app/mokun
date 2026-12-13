import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { setModelIdentityRefs } from "./model-identity.js";
import type { ModelRole, ModelRoleOverrides, PersistedModelSelection } from "./types.js";
import { quarantineFile } from "../utils/json-store.js";
import { noteSuppressedError, unknownErrorMessage } from "../utils/unknown-error.js";

const EMPTY_OVERRIDES: ModelRoleOverrides = {
  subagent: null
};

export class ModelSelectionStore {
  private cache: PersistedModelSelection | null = null;
  private mutationQueue: Promise<void> = Promise.resolve();
  private readFailure: unknown = null;

  constructor(
    private readonly filePath: string,
    private readonly fallbackDefaultModel: string
  ) {}

  async load(): Promise<PersistedModelSelection> {
    if (this.cache !== null) {
      return this.cache;
    }

    let raw: string;
    try {
      raw = await readFile(this.filePath, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return this.adoptInitial();
      // Unreadable is not absent: keep the file, refuse to overwrite it, retry on the next load.
      this.readFailure = error;
      noteSuppressedError("model-selection-store.load", error);
      setModelIdentityRefs(undefined);
      return createInitialSelection(this.fallbackDefaultModel);
    }
    this.readFailure = null;
    try {
      const parsed = JSON.parse(raw) as PersistedModelSelection;
      this.cache = normalizeSelection(parsed, this.fallbackDefaultModel);
      setModelIdentityRefs(this.cache.modelRefs);
      return this.cache;
    } catch (error) {
      noteSuppressedError("model-selection-store.load", error);
      quarantineFile(this.filePath, (message) =>
        noteSuppressedError("model-selection-store.quarantine", message)
      );
      return this.adoptInitial();
    }
  }

  private adoptInitial(): PersistedModelSelection {
    this.cache = createInitialSelection(this.fallbackDefaultModel);
    setModelIdentityRefs(undefined);
    return this.cache;
  }

  /**
   * Synchronous default model for seeding a new chat's pick when the settings
   * carry none (loaded at boot; before that, the fallback).
   */
  peekDefaultModel(): string {
    return this.cache?.defaultModel || this.fallbackDefaultModel;
  }

  async setDefaultModel(modelId: string): Promise<PersistedModelSelection> {
    return this.enqueueMutation(async () => {
      const current = await this.load();
      // Treat empty string as "use fallback" — never persist an empty modelId
      // because getModelForRole would return "" which breaks LLM calls.
      const effectiveId = modelId || this.fallbackDefaultModel;
      const next: PersistedModelSelection = {
        ...current,
        selectedAt: Date.now(),
        // `main` has no override, so the composer pick always wins; the
        // sub-agent override is settings-owned and survives it.
        defaultModel: effectiveId
      };
      await this.persist(next);
      return next;
    });
  }

  async setRoleOverride(
    role: keyof ModelRoleOverrides,
    modelId: string | null
  ): Promise<PersistedModelSelection> {
    return this.enqueueMutation(async () => {
      const current = await this.load();
      const next: PersistedModelSelection = {
        ...current,
        selectedAt: Date.now(),
        roleOverrides: {
          ...current.roleOverrides,
          [role]: modelId
        }
      };
      await this.persist(next);
      return next;
    });
  }

  /** Replace every settings-owned role override at once (settings apply). */
  async setRoleOverrides(overrides: ModelRoleOverrides): Promise<PersistedModelSelection> {
    return this.enqueueMutation(async () => {
      const current = await this.load();
      const next: PersistedModelSelection = {
        ...current,
        selectedAt: Date.now(),
        roleOverrides: { ...overrides }
      };
      await this.persist(next);
      return next;
    });
  }

  async setModelRef(servedId: string, catalogId: string | null): Promise<PersistedModelSelection> {
    return this.enqueueMutation(async () => {
      const current = await this.load();
      const modelRefs = { ...(current.modelRefs ?? {}) };
      const alias = servedId.trim();
      const target = catalogId?.trim() ?? "";
      if (!alias || !target) delete modelRefs[alias];
      else modelRefs[alias] = target;
      // Rebuild without spreading `current`: an empty map must be omitted.
      const next: PersistedModelSelection = {
        schemaVersion: current.schemaVersion,
        selectedAt: Date.now(),
        defaultModel: current.defaultModel,
        roleOverrides: current.roleOverrides,
        ...(Object.keys(modelRefs).length > 0 ? { modelRefs } : {})
      };
      await this.persist(next);
      return next;
    });
  }

  /**
   * Model for a role. `sessionMainModel` is the session's composer pick: it
   * serves `main`, and every role without a settings override inherits it
   * (the override would otherwise lose to whatever the chat picked).
   */
  async getModelForRole(
    role: ModelRole,
    sessionMainModel?: string | null
  ): Promise<{ role: ModelRole; modelId: string; source: "session" | "role" | "default" }> {
    const current = await this.load();
    const roleModel = role === "main" ? null : (current.roleOverrides[role] ?? null);
    if (roleModel !== null) {
      return {
        role,
        modelId: roleModel,
        source: "role"
      };
    }

    const sessionModel = sessionMainModel?.trim();
    if (sessionModel) {
      return { role, modelId: sessionModel, source: "session" };
    }

    return {
      role,
      modelId: current.defaultModel || this.fallbackDefaultModel,
      source: "default"
    };
  }

  private async persist(value: PersistedModelSelection): Promise<void> {
    if (this.readFailure !== null) {
      throw new Error(
        `model selection file ${this.filePath} could not be read; not overwriting it: ${unknownErrorMessage(this.readFailure)}`
      );
    }
    await mkdir(path.dirname(this.filePath), { recursive: true });
    const temporaryPath = `${this.filePath}.tmp.${process.pid}.${randomUUID()}`;
    try {
      await writeFile(temporaryPath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
      await rename(temporaryPath, this.filePath);
      this.cache = value;
      setModelIdentityRefs(value.modelRefs);
    } catch (error) {
      await rm(temporaryPath, { force: true }).catch((error: unknown) => {
        noteSuppressedError("model-selection-store.persist", error, "best-effort");
        return undefined;
      });
      throw error;
    }
  }

  private async enqueueMutation<T>(mutation: () => Promise<T>): Promise<T> {
    const run = this.mutationQueue.then(mutation, mutation);
    this.mutationQueue = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }
}

function createInitialSelection(defaultModel: string): PersistedModelSelection {
  return {
    schemaVersion: "1.0.0",
    selectedAt: Date.now(),
    defaultModel,
    roleOverrides: EMPTY_OVERRIDES
  };
}

function normalizeSelection(
  value: PersistedModelSelection,
  fallbackDefaultModel: string
): PersistedModelSelection {
  const modelRefs = normalizeModelRefs(value.modelRefs);
  return {
    schemaVersion: "1.0.0",
    selectedAt: value.selectedAt ?? Date.now(),
    defaultModel: value.defaultModel || fallbackDefaultModel,
    // Only the current roles survive: legacy router / planner / coder /
    // vision keys from older files are dropped instead of shadowing the
    // composer pick.
    roleOverrides: {
      subagent: value.roleOverrides?.subagent ?? null
    },
    ...(modelRefs ? { modelRefs } : {})
  };
}

function normalizeModelRefs(
  refs: PersistedModelSelection["modelRefs"]
): Record<string, string> | undefined {
  if (!refs) return undefined;
  const out: Record<string, string> = {};
  for (const [alias, target] of Object.entries(refs)) {
    const servedId = alias.trim();
    const catalogId = typeof target === "string" ? target.trim() : "";
    if (!servedId || !catalogId || servedId === catalogId) continue;
    out[servedId] = catalogId;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}
