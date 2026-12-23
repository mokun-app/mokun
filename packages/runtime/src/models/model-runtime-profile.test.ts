import { afterEach, describe, expect, it } from "vitest";

import {
  resetModelIdentityRefs,
  setDeclaredModelOverrides,
  setModelIdentityRefs
} from "./model-identity.js";
import { resetHuggingFaceModelCache } from "./huggingface-model-identity.js";
import { primeModelsDevModel, resetModelsDevCatalogCache } from "./models-dev-catalog.js";
import {
  parseLlamaCppServingProps,
  parseLmStudioServingModels
} from "./serving-model-discovery.js";
import {
  recordServingModelDescriptor,
  resetServingModelDescriptors
} from "./serving-model-registry.js";
import {
  deriveModelAdaptivity,
  resolveModelRuntimeProfile,
  resolveRequestIntentTracing,
  resolveServingModelRuntimeProfile,
  resolveMaxContextMessages,
  HOSTED_MIN_CONTEXT_MESSAGES,
  LOCAL_DEFAULT_MAX_CONTEXT_MESSAGES
} from "./model-runtime-profile.js";

afterEach(() => {
  resetModelIdentityRefs();
  resetHuggingFaceModelCache();
  resetModelsDevCatalogCache();
  resetServingModelDescriptors();
});

function modelAdaptivity(modelId: string) {
  const {
    normalization,
    steering,
    verification,
    resultRendering,
    intentTracing,
    answerChannelDiscipline
  } = resolveModelRuntimeProfile(modelId);
  return {
    normalization,
    steering,
    verification,
    resultRendering,
    intentTracing,
    answerChannelDiscipline
  };
}

describe("resolveServingModelRuntimeProfile", () => {
  it("uses models.dev as static field evidence without overriding live serving facts", async () => {
    const catalog = {
      relay: {
        models: {
          alias: {
            id: "alias",
            tool_call: true,
            reasoning: false,
            structured_output: true,
            modalities: { input: ["text"], output: ["text"] },
            limit: { context: 200_000, output: 8_192 }
          }
        }
      }
    };
    await primeModelsDevModel("alias", "relay", {
      url: "http://localhost/catalog.json",
      fetchImpl: async () => new Response(JSON.stringify(catalog), { status: 200 })
    });
    const live = parseLmStudioServingModels(
      { models: [{ key: "alias", capabilities: { vision: true } }] },
      "alias"
    )!;
    recordServingModelDescriptor("http://localhost:1234/v1", live);

    const profile = resolveServingModelRuntimeProfile("alias", {
      provider: "relay",
      endpointUrl: "http://localhost:1234/v1"
    });
    expect(profile.supportsTools).toBe(true);
    expect(profile.supportsStructuredOutput).toBe(true);
    expect(profile.reasoningMode).toBe("non-thinking");
    expect(profile.maxContextTokens).toBe(200_000);
    expect(profile.toolLoopMaxTokens).toBe(8_192);
    expect(profile.supportsVision).toBe(true);
  });

  it("carries a models.dev input cap below the window and bounds the recommended prompt by it", async () => {
    const catalog = {
      relay: {
        models: {
          capped: {
            id: "capped",
            limit: { context: 400_000, input: 150_000, output: 128_000 }
          },
          uncapped: { id: "uncapped", limit: { context: 200_000, input: 200_000 } }
        }
      }
    };
    for (const id of ["capped", "uncapped"]) {
      await primeModelsDevModel(id, "relay", {
        url: "http://localhost/catalog.json",
        fetchImpl: async () => new Response(JSON.stringify(catalog), { status: 200 })
      });
    }
    const capped = resolveServingModelRuntimeProfile("capped", { provider: "relay" });
    expect(capped.maxContextTokens).toBe(400_000);
    expect(capped.maxInputTokens).toBe(150_000);
    expect(capped.recommendedMaxPromptTokens).toBe(150_000);
    const uncapped = resolveServingModelRuntimeProfile("uncapped", { provider: "relay" });
    expect(uncapped.maxInputTokens).toBeUndefined();
  });

  it("overlays exact live capability evidence only on the matching endpoint", () => {
    const descriptor = parseLmStudioServingModels(
      {
        models: [
          {
            key: "mystery-27b",
            capabilities: { vision: true, trained_for_tool_use: false, reasoning: {} },
            max_context_length: 131_072
          }
        ]
      },
      "mystery-27b"
    )!;
    recordServingModelDescriptor("http://localhost:1234/v1", descriptor);

    const live = resolveServingModelRuntimeProfile("mystery-27b", {
      provider: "lmstudio",
      endpointUrl: "http://localhost:1234/v1"
    });
    const other = resolveServingModelRuntimeProfile("mystery-27b", {
      provider: "lmstudio",
      endpointUrl: "http://localhost:4321/v1"
    });

    expect(live.supportsVision).toBe(true);
    expect(live.supportsTools).toBe(false);
    expect(other.supportsVision).toBe(false);
  });

  it("lets a llama-server's own vision flag open pixels for a model no catalog row names", () => {
    const endpointUrl = "http://127.0.0.1:8080/v1";
    const identity = { provider: "custom", endpointUrl };
    expect(
      resolveServingModelRuntimeProfile("local/mystery-35b-a3b", identity).supportsVision
    ).toBe(false);

    recordServingModelDescriptor(
      endpointUrl,
      parseLlamaCppServingProps(
        { model_alias: "local/mystery-35b-a3b", modalities: { vision: true, audio: false } },
        "local/mystery-35b-a3b"
      )!
    );

    expect(
      resolveServingModelRuntimeProfile("local/mystery-35b-a3b", identity).supportsVision
    ).toBe(true);
  });

  it("sizes the profile from the window the endpoint declares, over the catalog and the default", () => {
    const endpointUrl = "http://127.0.0.1:9090/v1";
    const identity = { provider: "custom", endpointUrl };
    // A family no catalog row names: only the default would answer.
    expect(
      resolveServingModelRuntimeProfile("local/novel-40b-a4b", identity).maxContextTokens
    ).toBe(65_536);
    recordServingModelDescriptor(
      endpointUrl,
      parseLlamaCppServingProps(
        { model_alias: "local/novel-40b-a4b", n_ctx: 160_000, modalities: { vision: false } },
        "local/novel-40b-a4b"
      )!
    );
    const served = resolveServingModelRuntimeProfile("local/novel-40b-a4b", identity);
    expect(served.maxContextTokens).toBe(160_000);
    expect(served.recommendedMaxPromptTokens).toBe(80_000);

    // A catalog row (Qwen3.6-27B: 1M architecture window) loaded smaller.
    recordServingModelDescriptor(
      endpointUrl,
      parseLlamaCppServingProps({ model_alias: "qwen3.6-27b", n_ctx: 98_304 }, "qwen3.6-27b")!
    );
    expect(resolveServingModelRuntimeProfile("qwen3.6-27b", identity).maxContextTokens).toBe(
      98_304
    );
    // Another endpoint reported nothing: the catalog row is the fallback.
    expect(
      resolveServingModelRuntimeProfile("qwen3.6-27b", {
        provider: "custom",
        endpointUrl: "http://127.0.0.1:9191/v1"
      }).maxContextTokens
    ).toBe(1_048_576);
  });

  it("keeps the user's per-model window above what the endpoint declares", () => {
    const endpointUrl = "http://127.0.0.1:9090/v1";
    recordServingModelDescriptor(
      endpointUrl,
      parseLlamaCppServingProps(
        { model_alias: "local/novel-9b", n_ctx: 120_000 },
        "local/novel-9b"
      )!
    );
    setDeclaredModelOverrides("settings", { "local/novel-9b": { contextTokens: 40_000 } });
    const profile = resolveServingModelRuntimeProfile("local/novel-9b", {
      provider: "custom",
      endpointUrl
    });
    expect(profile.maxContextTokens).toBe(40_000);
    expect(profile.recommendedMaxPromptTokens).toBe(20_000);
  });

  it("does not treat a sole loaded candidate as proof of alias identity", () => {
    const descriptor = parseLmStudioServingModels(
      {
        models: [
          {
            key: "qwen3.8-27b",
            capabilities: { vision: true, trained_for_tool_use: false },
            loaded_instances: [{ id: "qwen3.8-27b" }]
          }
        ]
      },
      "qwen-e2e"
    )!;
    recordServingModelDescriptor("http://localhost:1234/v1", descriptor);

    const profile = resolveServingModelRuntimeProfile("qwen-e2e", {
      provider: "lmstudio",
      endpointUrl: "http://localhost:1234/v1"
    });
    expect(profile.label).toBe("qwen-e2e");
    expect(profile.supportsVision).toBe(false);
  });
});

describe("resolveModelRuntimeProfile — small-model adaptations", () => {
  it("uses whole-file edits for a small model without granting tools from the family name", () => {
    const profile = resolveModelRuntimeProfile("llama-3.2-3b-instruct");
    expect(profile.forcedToolMode).toBe(true);
    expect(profile.preferredEditFormat).toBe("whole");
  });

  it("uses whole-file edits for a 7B model without a catalog row", () => {
    const profile = resolveModelRuntimeProfile("mistral-7b-instruct-v0.3");
    expect(profile.forcedToolMode).toBe(true);
    expect(profile.preferredEditFormat).toBe("whole");
  });

  it("reads an NxMb name as N times M billion parameters", () => {
    expect(resolveModelRuntimeProfile("mixtral-8x7b-instruct").forcedToolMode).toBe(false);
    expect(resolveModelRuntimeProfile("mistral-7b-instruct-v0.3").forcedToolMode).toBe(true);
  });

  it("does not force tool mode for large models", () => {
    const profile = resolveModelRuntimeProfile("llama-3.1-70b-instruct");
    expect(profile.forcedToolMode).toBe(false);
    expect(profile.preferredEditFormat).toBe("replace");
  });

  it("uses hashline edit format for MoE names with small active params", () => {
    const profile = resolveModelRuntimeProfile("qwen9-coder-30b-a3b");
    expect(profile.forcedToolMode).toBe(false);
    expect(profile.preferredEditFormat).toBe("hashline");
  });

  it("forces tool mode for a small dense model without native tool support", () => {
    const profile = resolveModelRuntimeProfile("tinything-3b");
    expect(profile.forcedToolMode).toBe(true);
    // Whole-file edits are still the safer default for small models.
    expect(profile.preferredEditFormat).toBe("whole");
  });

  it("assigns hashline to curated Qwen MoE coder profiles", () => {
    const profile = resolveModelRuntimeProfile("qwen3-coder-30b-a3b-instruct");
    expect(profile.label).toBe("Qwen3-Coder-30B-A3B-Instruct");
    expect(profile.forcedToolMode).toBe(false);
    expect(profile.preferredEditFormat).toBe("hashline");
  });

  it("recognizes gpt-oss as a reasoning-native agentic model", () => {
    const profile = resolveModelRuntimeProfile("openai/gpt-oss-20b");
    expect(profile.label).toBe("gpt-oss");
    expect(profile.reasoningMode).toBe("thinking");
    expect(profile.maxContextTokens).toBe(131_072);
  });

  it("recognizes Gemma 4 and Mistral 2026 families as long-context agentic models", () => {
    const gemma = resolveModelRuntimeProfile("google/gemma-4-31B-it");
    const mistral = resolveModelRuntimeProfile("mistral-small-4-0-26-03");
    expect(gemma.maxContextTokens).toBeGreaterThanOrEqual(262_144);
    expect(mistral.maxContextTokens).toBeGreaterThanOrEqual(262_144);
  });

  it("leaves models without a size token on conservative defaults", () => {
    const profile = resolveModelRuntimeProfile("mystery-model");
    expect(profile.forcedToolMode).toBe(false);
    expect(profile.preferredEditFormat).toBe("replace");
    expect(profile.preferStructuredToolCalls).toBe(false);
  });

  it("does not treat 27b as a 7b low-context model", () => {
    // Heuristic must not match the `7b` suffix inside `27b` (Qwen3.8-27B soak).
    const unknown27b = resolveModelRuntimeProfile("acme-coder-27b-instruct");
    expect(unknown27b.maxContextTokens).toBeGreaterThanOrEqual(65_536);
    expect(
      resolveModelRuntimeProfile("llama-3.1-8b-instruct").maxContextTokens
    ).toBeGreaterThanOrEqual(65_536);
    expect(
      resolveModelRuntimeProfile("mistral-7b-instruct").maxContextTokens
    ).toBeGreaterThanOrEqual(65_536);
  });

  it("prefers grammar-constrained tool calls for the A3B MoE family", () => {
    for (const id of ["Qwen/Qwen3.6-35B-A3B", "qwen3-coder-30b-a3b", "qwen3-30b-a3b"]) {
      expect(resolveModelRuntimeProfile(id).preferStructuredToolCalls, id).toBe(true);
    }
    // Replace is the measured happy path for Qwen3.6-35B-A3B; anchors stay on request.
    expect(resolveModelRuntimeProfile("Qwen/Qwen3.6-35B-A3B").preferredEditFormat).toBe("replace");
  });

  it("streams local tool turns for Qwen3.6-35B-A3B so LM Studio tool starts can surface", () => {
    expect(resolveModelRuntimeProfile("Qwen/Qwen3.6-35B-A3B").nonStreamingTools).toBe(false);
  });

  it("uses the evidence-backed leading-only contract for Qwen3.6-27B", () => {
    expect(resolveModelRuntimeProfile("Qwen3.6-27B-8bit").systemPlacement).toBe("leading_only");
    expect(resolveModelRuntimeProfile("Qwen3.6-35B-A3B").systemPlacement).toBe(
      "leading_or_interleaved"
    );
  });

  it("marks Qwen3.8-27B / Max leading_only (HF chat_template raise_exception)", () => {
    expect(resolveModelRuntimeProfile("qwen3.8-27b").systemPlacement).toBe("leading_only");
    expect(resolveModelRuntimeProfile("Qwen/Qwen3.8-2.4T-A95B").systemPlacement).toBe(
      "leading_only"
    );
  });

  it("knows Qwen4-35B-A3B by its served names (1M context, vision, late system rows)", () => {
    for (const id of ["Qwen/Qwen4-35B-A3B", "Qwen4-35B-A3B-UD-Q4_K_M.gguf", "qwen4-35b"]) {
      expect(resolveModelRuntimeProfile(id), id).toMatchObject({
        label: "Qwen4-35B-A3B",
        maxContextTokens: 1_048_576,
        supportsVision: true,
        reasoningMode: "thinking",
        systemPlacement: "leading_or_interleaved",
        normalization: "aggressive"
      });
    }
  });

  it("keeps GLM-5.3 on the GLM-5 catalog row (1M context, thinking)", () => {
    expect(resolveModelRuntimeProfile("glm-5.3").label).toBe("GLM-5/4.7");
    expect(resolveModelRuntimeProfile("glm-5.3").maxContextTokens).toBe(1_048_576);
  });

  it("leaves large models on native tool calling", () => {
    expect(resolveModelRuntimeProfile("qwen3.6-27b").preferStructuredToolCalls).toBe(false);
    // Unknown small models keep the existing forced-tool-mode path, not the grammar.
    expect(resolveModelRuntimeProfile("some-8b-model").preferStructuredToolCalls).toBe(false);
  });

  it("inherits Qwen3.6 catalog from a related local GGUF path for llama.cpp aliases", () => {
    const gguf = "/Users/me/models/Qwen3.6-35B-A3B-Q4_K_M.gguf";
    const alias = resolveModelRuntimeProfile("qwen-e2e");
    expect(alias.label).toBe("qwen-e2e");
    expect(alias.toolLoopMaxTokens).toBe(65_536);
    expect(alias.supportsVision).toBe(false);
    // Unknown alias: the conservative window until live discovery (AGENTS.md).
    expect(alias.maxContextTokens).toBe(65_536);

    const hinted = resolveModelRuntimeProfile("qwen-e2e", [gguf]);
    expect(hinted.label).toBe("Qwen3.6-35B-A3B");
    expect(hinted.preferredEditFormat).toBe("replace");
    expect(hinted.supportsVision).toBe(true);
    expect(hinted.preferStructuredToolCalls).toBe(true);
    expect(hinted.maxContextTokens).toBe(262_144);
  });

  it("does not infer an alias identity from another role's local weight path", () => {
    const coder = resolveModelRuntimeProfile("qwen-e2e");
    const vision = resolveModelRuntimeProfile("/models/Qwen3.6-35B-A3B-Q4_K_M.gguf");

    expect(coder.label).toBe("qwen-e2e");
    expect(coder.preferredEditFormat).toBe("replace");
    expect(vision.label).toBe("Qwen3.6-35B-A3B");
  });

  it("inherits the catalog row an alias refs, including from a bare resolve", () => {
    setModelIdentityRefs({ "qwen-e2e": "Qwen3.6-35B-A3B" });
    const profile = resolveModelRuntimeProfile("qwen-e2e");
    expect(profile.label).toBe("Qwen3.6-35B-A3B");
    expect(profile.toolLoopMaxTokens).toBe(65_536);
    expect(profile.preferredEditFormat).toBe("replace");
    expect(profile.supportsVision).toBe(true);

    setModelIdentityRefs({ "qwen-e2e": "not-a-catalog-model" });
    expect(resolveModelRuntimeProfile("qwen-e2e").label).toBe("qwen-e2e");
  });

  it("does not steal a hosted catalog row from an unrelated relatedId", () => {
    const profile = resolveModelRuntimeProfile("qwen-e2e", ["openai/gpt-4o"]);
    expect(profile.label).toBe("qwen-e2e");
    expect(profile.preferredEditFormat).toBe("replace");
  });
});

describe("resolveModelRuntimeProfile — adaptivity knobs (L9, one source)", () => {
  it("maps a reliability tier to knobs in exactly one place", () => {
    expect(deriveModelAdaptivity("fragile")).toEqual({
      normalization: "aggressive",
      steering: "verbose",
      verification: "eager",
      resultRendering: "compact",
      intentTracing: "on",
      answerChannelDiscipline: "standard"
    });
    expect(deriveModelAdaptivity("capable")).toEqual({
      normalization: "strict",
      steering: "minimal",
      verification: "standard",
      resultRendering: "full",
      intentTracing: "off",
      answerChannelDiscipline: "strict"
    });
    expect(deriveModelAdaptivity("unknown").normalization).toBe("standard");
  });

  it("treats small models as fragile (forgiving input, eager verification)", () => {
    const profile = resolveModelRuntimeProfile("llama-3.2-3b-instruct");
    expect(profile.normalization).toBe("aggressive");
    expect(profile.verification).toBe("eager");
    expect(profile.resultRendering).toBe("compact");
    expect(profile.answerChannelDiscipline).toBe("standard");
  });

  it("treats large capable models as strict with full result rendering", () => {
    const profile = resolveModelRuntimeProfile("llama-3.1-70b-instruct");
    expect(profile.normalization).toBe("strict");
    expect(profile.steering).toBe("minimal");
    expect(profile.resultRendering).toBe("full");
    expect(profile.answerChannelDiscipline).toBe("strict");
  });

  it("does not promote a size-less name to capable from a family token", () => {
    for (const id of ["gpt-4.1", "claude-sonnet-4"]) {
      const profile = resolveModelRuntimeProfile(id);
      expect(profile.answerChannelDiscipline, id).toBe("standard");
    }
  });

  it("keeps a catalog family capable when the id has no size token", () => {
    const profile = resolveModelRuntimeProfile("DeepSeek-V4-Flash");
    expect(profile.label).toBe("DeepSeek-V4");
    expect(profile.answerChannelDiscipline).toBe("strict");
  });

  it("treats the malformed-tool-emitting A3B MoE families as fragile despite large size", () => {
    // Behaviorally fragile (preferStructuredToolCalls) → aggressive normalization
    // even though total parameters are 30-35B.
    const a3b = resolveModelRuntimeProfile("Qwen/Qwen3.6-35B-A3B");
    expect(a3b.preferStructuredToolCalls).toBe(true);
    expect(a3b.normalization).toBe("aggressive");
    expect(a3b.resultRendering).toBe("compact");
  });

  it("keeps a size-less unknown model in the neutral-forgiving middle", () => {
    expect(resolveModelRuntimeProfile("mystery-model").normalization).toBe("standard");
  });

  it("exposes the adaptivity knobs on the resolved profile", () => {
    expect(modelAdaptivity("llama-3.2-3b-instruct")).toEqual({
      normalization: "aggressive",
      steering: "verbose",
      verification: "eager",
      resultRendering: "compact",
      intentTracing: "on",
      answerChannelDiscipline: "standard"
    });
  });
});

describe("unnamed MoE models get the fragile ADAPTIVITY tier (M1)", () => {
  /**
   * The named branch already treats a 3B-active MoE as behaviorally fragile
   * "even though its total parameter count is large". The unnamed branch did
   * not, so an MoE released before anyone curates a profile ran with
   * capable-tier normalization, steering and verification.
   *
   * Scope is deliberate: only the adaptivity knobs. Total params keep deciding
   * forcedToolMode / preferredEditFormat, which is what the curated MoE
   * profiles do and what "uses TOTAL parameter count for MoE names" pins above.
   */
  it("matches a small model's adaptivity, not a large one's", () => {
    const moe = modelAdaptivity("acme-40b-a2b-instruct");
    expect(moe).toEqual(modelAdaptivity("acme-7b-instruct"));
    expect(moe).not.toEqual(modelAdaptivity("acme-70b-instruct"));
  });

  it("prefers hashline over replace for unnamed MoE with small active params", () => {
    const profile = resolveModelRuntimeProfile("acme-40b-a2b-instruct");
    expect(profile.forcedToolMode).toBe(false);
    expect(profile.preferredEditFormat).toBe("hashline");
  });

  it("leaves dense models on capable adaptivity", () => {
    expect(modelAdaptivity("acme-70b-instruct")).not.toEqual(modelAdaptivity("acme-7b-instruct"));
  });

  it("does not read an unrelated token as active params", () => {
    expect(modelAdaptivity("acme-70b-turbo")).toEqual(modelAdaptivity("acme-70b-instruct"));
  });
});

describe("serving-class surface and history caps (L9)", () => {
  it("keeps 30 as the local-fragile message cap and raises hosted off that floor", () => {
    expect(resolveMaxContextMessages(30, "local_fragile")).toBe(LOCAL_DEFAULT_MAX_CONTEXT_MESSAGES);
    expect(resolveMaxContextMessages(30, "hosted")).toBe(HOSTED_MIN_CONTEXT_MESSAGES);
    expect(resolveMaxContextMessages(30, "local_capable")).toBe(HOSTED_MIN_CONTEXT_MESSAGES);
    expect(resolveMaxContextMessages(2_000, "hosted")).toBe(2_000);
  });
});

describe("resolveRequestIntentTracing", () => {
  it("drops the intent field when template thinking plans before the call", () => {
    const fragile = deriveModelAdaptivity("fragile");
    expect(fragile.intentTracing).toBe("on");
    expect(resolveRequestIntentTracing(fragile, false)).toBe("on");
    expect(resolveRequestIntentTracing(fragile, true)).toBe("off");
    expect(resolveRequestIntentTracing(deriveModelAdaptivity("capable"), false)).toBe("off");
  });
});
