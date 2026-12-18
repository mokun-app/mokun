import { describe, expect, it } from "vitest";
import {
  parseLmStudioServingModels,
  parseLlamaCppServingProps,
  parseOllamaServingShow,
  parseOpenAIModelServingCatalog
} from "./serving-model-discovery.js";

describe("serving model descriptor normalization", () => {
  it("normalizes LM Studio metadata and prefers an exact requested ID", () => {
    const descriptor = parseLmStudioServingModels(
      {
        data: [
          {
            key: "org/model-q4",
            id: "model-q4",
            display_name: "Model Q4",
            architecture: "qwen3",
            quantization: { name: "Q4_K_M" },
            params_string: "35B",
            capabilities: {
              vision: true,
              trained_for_tool_use: false,
              reasoning: { allowed_options: ["on"] }
            },
            max_context_length: 131072,
            loaded_instances: [{ id: "instance-1", config: { context_length: 32768 } }]
          },
          { key: "another", loaded_instances: [{ id: "instance-2" }] }
        ]
      },
      "org/model-q4"
    );

    expect(descriptor?.requestedModelId).toBe("org/model-q4");
    expect(descriptor?.observedModelId).toBe("org/model-q4");
    expect(descriptor?.identity.status).toBe("exact-match");
    expect(descriptor?.architecture.value).toBe("qwen3");
    expect(descriptor?.quantization.value).toBe("Q4_K_M");
    expect(descriptor?.parameterCount.value).toBe("35B");
    expect(descriptor?.contextTokens.value).toBe(32768);
    expect(descriptor?.capabilities.vision.value).toBe(true);
    expect(descriptor?.capabilities.toolUse.value).toBe(false);
    expect(descriptor?.capabilities.reasoning.value).toBe(true);
    expect(descriptor?.activeInstanceId.value).toBe("instance-1");
  });

  it("marks the sole loaded LM Studio instance as a conflicting candidate when the requested ID is absent", () => {
    const descriptor = parseLmStudioServingModels(
      {
        models: [
          {
            key: "loaded-model",
            loaded_instances: [{ id: "loaded-1", config: { context_length: 8192 } }]
          },
          { key: "unloaded-model", loaded_instances: [] }
        ]
      },
      "requested-model"
    );

    expect(descriptor?.requestedModelId).toBe("requested-model");
    expect(descriptor?.observedModelId).toBe("loaded-model");
    expect(descriptor?.identity.status).toBe("active-candidate-conflict");
    expect(descriptor?.identity.confidence).toBe("low");
    expect(descriptor?.contextTokens.value).toBe(8192);
  });

  it("preserves an explicit false LM Studio reasoning capability", () => {
    const descriptor = parseLmStudioServingModels(
      {
        models: [
          {
            key: "plain-model",
            capabilities: { reasoning: false }
          }
        ]
      },
      "plain-model"
    );

    expect(descriptor?.capabilities.reasoning).toMatchObject({
      status: "reported",
      value: false
    });
  });

  it("normalizes llama.cpp props while keeping local paths out of the descriptor", () => {
    const descriptor = parseLlamaCppServingProps(
      {
        model_path: "/Users/alice/Models/llama-vision.gguf",
        model_alias: "llama-vision",
        chat_template: "{{ messages }}",
        chat_template_caps: { tool_use: true, reasoning: false },
        modalities: { vision: true, audio: false },
        default_generation_settings: { n_ctx: 16384 }
      },
      "llama-vision"
    );

    expect(descriptor?.identity.status).toBe("exact-match");
    expect(descriptor?.contextTokens.value).toBe(16384);
    expect(descriptor?.capabilities.vision.value).toBe(true);
    expect(descriptor?.capabilities.toolUse.value).toBe(true);
    expect(descriptor?.capabilities.reasoning.value).toBe(false);
    expect(descriptor?.modelPathHint.value).toBe("llama-vision.gguf");
    expect(JSON.stringify(descriptor)).not.toContain("/Users/alice");
  });

  it("reads llama.cpp modalities in the flag-object and the list form", () => {
    const read = (modalities: unknown) =>
      parseLlamaCppServingProps({ model_alias: "m", modalities }, "m")?.capabilities.vision;

    expect(read({ vision: false, audio: true })).toMatchObject({
      status: "reported",
      value: false
    });
    expect(read(["text", "image"])).toMatchObject({ status: "reported", value: true });
    expect(read({})?.status).toBe("not-reported");
    expect(read(undefined)?.status).toBe("not-reported");
  });

  it("normalizes Ollama metadata and only reports capabilities the server names", () => {
    const descriptor = parseOllamaServingShow(
      {
        name: "qwen:latest",
        digest: "sha256:abcd",
        model_info: { "qwen.context_length": 65536, architecture: "qwen3" },
        template: "{{ .Prompt }}",
        capabilities: ["completion", "tools", "thinking"],
        details: { family: "qwen3", parameter_size: "14B", quantization_level: "Q5_K_M" }
      },
      "qwen:latest"
    );

    expect(descriptor?.identity.status).toBe("exact-match");
    expect(descriptor?.contextTokens.value).toBe(65536);
    expect(descriptor?.architecture.value).toBe("qwen3");
    expect(descriptor?.quantization.value).toBe("Q5_K_M");
    expect(descriptor?.parameterCount.value).toBe("14B");
    expect(descriptor?.capabilities.toolUse.value).toBe(true);
    expect(descriptor?.capabilities.vision.value).toBe(false);
    expect(descriptor?.templateFingerprint.value).toMatch(/^[a-f0-9]{64}$/);
    expect(JSON.stringify(descriptor)).not.toContain("Prompt");
  });

  it("reads the in-band call syntax from a served template, and only from one", () => {
    const qwen = parseLlamaCppServingProps(
      {
        model_alias: "my-coder",
        chat_template:
          "{{- '<tool_call>\\n<function=' + tool_call.name + '>\\n' }}{{- '<parameter=' + k + '>' }}"
      },
      "my-coder"
    );
    expect(qwen?.toolCallDialect).toMatchObject({
      status: "reported",
      source: "llama-cpp",
      value: "qwen_xml"
    });

    const ollama = parseOllamaServingShow(
      { name: "glm:latest", template: "<tool_call>{{ .Name }}<arg_key>{{ $k }}</arg_key>" },
      "glm:latest"
    );
    expect(ollama?.toolCallDialect?.value).toBe("glm");

    const silent = parseLlamaCppServingProps(
      { model_alias: "x", chat_template: "{{ messages }}" },
      "x"
    );
    expect(silent?.toolCallDialect).toBeUndefined();
  });

  it("keeps generic OpenAI catalog capability evidence explicitly unreported", () => {
    const body = { data: [{ id: "local-model", aliases: ["alias"], meta: { n_ctx: 4096 } }] };
    const descriptor = parseOpenAIModelServingCatalog(body, "alias");
    const same = parseOpenAIModelServingCatalog(body, "alias");

    expect(descriptor?.identity.status).toBe("exact-match");
    expect(descriptor?.contextTokens.value).toBe(4096);
    expect(descriptor?.capabilities.vision.status).toBe("not-reported");
    expect(descriptor?.capabilities.toolUse.status).toBe("not-reported");
    expect(descriptor?.capabilities.reasoning.status).toBe("not-reported");
    expect(descriptor?.fingerprint.fingerprint).toBe(same?.fingerprint.fingerprint);
    expect(descriptor?.fingerprint.fingerprint).toMatch(/^[a-f0-9]{64}$/);
  });

  it("takes a listing row's own vision claim, never one inferred from the id", () => {
    const vision = (row: Record<string, unknown>) =>
      parseOpenAIModelServingCatalog({ data: [{ id: "m", ...row }] }, "m")?.capabilities.vision;

    expect(vision({ vision: true })).toMatchObject({ status: "reported", value: true });
    expect(vision({ input_modalities: ["text", "image"] })).toMatchObject({
      status: "reported",
      value: true
    });
    expect(vision({ input_modalities: ["text"] })).toMatchObject({
      status: "reported",
      value: false
    });
    expect(vision({ id: "some-vl-vision-model" })?.status).toBe("not-reported");
  });
});

describe("parseLlamaCppServingProps model path", () => {
  it("takes the basename of a path with trailing slashes, also 100 KB of them", () => {
    const observed = (p: string) =>
      parseLlamaCppServingProps({ model_path: p }, "x")?.observedModelId;
    expect(observed("/m/llama.gguf")).toBe("llama.gguf");
    expect(observed(`/m/llama.gguf${"/".repeat(100_000)}`)).toBe("llama.gguf");
  });
});
