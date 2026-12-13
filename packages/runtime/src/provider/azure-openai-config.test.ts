import { describe, expect, it } from "vitest";

import {
  isAzureDeploymentNotFound,
  normalizeAzureOpenAIBaseUrl,
  parseAzureDeploymentIds,
  parseAzureDeploymentRefs
} from "./azure-openai-config.js";

describe("normalizeAzureOpenAIBaseUrl", () => {
  it("appends /openai/v1 to a resource root", () => {
    expect(normalizeAzureOpenAIBaseUrl("https://my-res.openai.azure.com")).toBe(
      "https://my-res.openai.azure.com/openai/v1"
    );
    expect(normalizeAzureOpenAIBaseUrl("https://my-res.openai.azure.com/")).toBe(
      "https://my-res.openai.azure.com/openai/v1"
    );
  });

  it("preserves an already-suffixed v1 base", () => {
    expect(normalizeAzureOpenAIBaseUrl("https://my-res.openai.azure.com/openai/v1")).toBe(
      "https://my-res.openai.azure.com/openai/v1"
    );
    expect(normalizeAzureOpenAIBaseUrl("https://my-res.openai.azure.com/openai/v1/")).toBe(
      "https://my-res.openai.azure.com/openai/v1"
    );
  });

  it("accepts Foundry services.ai hosts", () => {
    expect(normalizeAzureOpenAIBaseUrl("https://my-res.services.ai.azure.com")).toBe(
      "https://my-res.services.ai.azure.com/openai/v1"
    );
  });

  it("strips chat/completions Target URI paths down to /openai/v1", () => {
    expect(
      normalizeAzureOpenAIBaseUrl("https://my-res.openai.azure.com/openai/v1/chat/completions")
    ).toBe("https://my-res.openai.azure.com/openai/v1");
  });

  it("rewrites classic deployments Target URI to /openai/v1", () => {
    expect(
      normalizeAzureOpenAIBaseUrl(
        "https://my-res.openai.azure.com/openai/deployments/gpt-4o/chat/completions?api-version=2024-10-21"
      )
    ).toBe("https://my-res.openai.azure.com/openai/v1");
  });

  it("returns empty for blank input", () => {
    expect(normalizeAzureOpenAIBaseUrl("")).toBe("");
    expect(normalizeAzureOpenAIBaseUrl("   ")).toBe("");
  });
});

describe("parseAzureDeploymentIds", () => {
  it("splits comma, newline, and whitespace lists with dedupe", () => {
    expect(parseAzureDeploymentIds("gpt-4o, my-coder\nmy-coder  planner")).toEqual([
      "gpt-4o",
      "my-coder",
      "planner"
    ]);
  });

  it("returns empty for blank/null", () => {
    expect(parseAzureDeploymentIds("")).toEqual([]);
    expect(parseAzureDeploymentIds(null)).toEqual([]);
    expect(parseAzureDeploymentIds(undefined)).toEqual([]);
  });
});

describe("deployment=model declarations", () => {
  it("keeps the deployment name as the request id and the model as its ref", () => {
    const raw = "gpt-4o, my-coder=gpt-5.4\nplanner = o4-mini; same=same";
    expect(parseAzureDeploymentIds(raw)).toEqual(["gpt-4o", "my-coder", "planner", "same"]);
    expect(parseAzureDeploymentRefs(raw)).toEqual({ "my-coder": "gpt-5.4", planner: "o4-mini" });
  });
});

describe("isAzureDeploymentNotFound", () => {
  it("matches Azure DeploymentNotFound bodies", () => {
    expect(
      isAzureDeploymentNotFound(
        JSON.stringify({
          error: {
            code: "DeploymentNotFound",
            message: "The API deployment for this resource does not exist."
          }
        })
      )
    ).toBe(true);
    expect(isAzureDeploymentNotFound("404 not deployed")).toBe(true);
    expect(isAzureDeploymentNotFound("model unloaded")).toBe(false);
  });
});
