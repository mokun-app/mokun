import { describe, expect, it } from "vitest";
import { fieldProblem, fieldProblemText } from "./provider-field-validation.js";

describe("fieldProblem", () => {
  it("accepts an empty address (the default) and a valid one", () => {
    expect(fieldProblem("slot:custom:baseUrl", "")).toBeNull();
    expect(fieldProblem("slot:custom:baseUrl", "http://127.0.0.1:8080/v1")).toBeNull();
    expect(fieldProblem("map:providerBaseUrls:zai", "https://api.example.test/v4")).toBeNull();
    expect(fieldProblem("azureEndpoint", "https://res.openai.azure.com")).toBeNull();
  });

  it("names a port outside 1 to 65535 before the generic address problem", () => {
    expect(fieldProblem("lmStudioBaseUrl", "http://127.0.0.1:99999/v1")).toBe("port");
    expect(fieldProblem("lmStudioBaseUrl", "http://localhost:0")).toBe("port");
  });

  it("rejects something that is not an http(s) address", () => {
    expect(fieldProblem("ollamaBaseUrl", "localhost:11434")).toBe("url");
    expect(fieldProblem("ollamaBaseUrl", "ftp://host/")).toBe("url");
    expect(fieldProblem("anthropicBaseUrl", "not a url")).toBe("url");
  });

  it("requires a name for a custom provider and leaves free text alone", () => {
    expect(fieldProblem("slotName", "  ")).toBe("name");
    expect(fieldProblem("slotName", "Team gateway")).toBeNull();
    expect(fieldProblem("openRouterProviderOrder", "anthropic, google-vertex")).toBeNull();
    expect(fieldProblem("azureDeployments", "my-coder=gpt-5.4")).toBeNull();
  });

  it("words every problem", () => {
    for (const problem of ["url", "port", "name"] as const) {
      expect(fieldProblemText(problem).length).toBeGreaterThan(0);
    }
  });
});
