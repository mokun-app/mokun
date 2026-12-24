import { describe, expect, it } from "vitest";
import {
  isLocalServingProviderUrl,
  isLoopbackProviderUrl,
  isSelfHostedProviderUrl,
  normalizeProviderBaseUrl
} from "./provider-url-utils.js";

describe("isLoopbackProviderUrl", () => {
  it("detects localhost variants", () => {
    expect(isLoopbackProviderUrl("http://localhost:1234/v1")).toBe(true);
    expect(isLoopbackProviderUrl("http://127.0.0.1:1234/v1")).toBe(true);
    expect(isLoopbackProviderUrl("http://[::1]:1234/v1")).toBe(true);
  });

  it("covers the whole 127/8 block and the listen address a local server prints", () => {
    expect(isLoopbackProviderUrl("http://127.0.0.2:8080/v1")).toBe(true);
    expect(isLoopbackProviderUrl("http://127.255.255.254:1234")).toBe(true);
    expect(isLoopbackProviderUrl("http://0.0.0.0:8080/v1")).toBe(true);
    expect(isLoopbackProviderUrl("http://[::1]:8080/v1")).toBe(true);
    expect(isLoopbackProviderUrl("http://127.example.com/v1")).toBe(false);
    expect(isLoopbackProviderUrl("http://12.7.0.1/v1")).toBe(false);
    expect(isLocalServingProviderUrl("http://0.0.0.0:8080/v1", "openai")).toBe(true);
  });

  it("treats LAN and VPN hosts as remote", () => {
    expect(isLoopbackProviderUrl("http://192.168.1.42:1234/v1")).toBe(false);
    expect(isLoopbackProviderUrl("http://10.0.0.5:1234/v1")).toBe(false);
    expect(isLoopbackProviderUrl("http://mac-mini.tailnet.ts.net:1234/v1")).toBe(false);
  });

  it("recognizes private LM Studio/Ollama endpoints without treating LAN as loopback", () => {
    expect(isLocalServingProviderUrl("http://192.168.1.20:1234/v1", "lmstudio")).toBe(true);
    expect(isLocalServingProviderUrl("http://10.0.0.4:11434/v1", "ollama")).toBe(true);
    expect(isLocalServingProviderUrl("http://172.20.0.4:1234/v1", "lmstudio")).toBe(true);
    expect(isLoopbackProviderUrl("http://192.168.1.20:1234/v1")).toBe(false);
    expect(isLocalServingProviderUrl("http://192.168.1.20:1234/v1", "openai")).toBe(false);
  });

  it("covers the whole IPv6 private range and ignores host names that merely start with fc", () => {
    for (const host of ["[fd12:3456:789a::2]", "[fc00::5]", "[fe80::1]"]) {
      expect(isLocalServingProviderUrl(`http://${host}:1234/v1`, "lmstudio")).toBe(true);
      expect(isSelfHostedProviderUrl(`http://${host}:1234/v1`)).toBe(true);
    }
    expect(isLocalServingProviderUrl("https://fcdn.example.com/v1", "lmstudio")).toBe(false);
    expect(isSelfHostedProviderUrl("https://fcdn.example.com/v1")).toBe(false);
  });
});

describe("isSelfHostedProviderUrl", () => {
  it("treats loopback, LAN, link-local, tailnet and .local hosts as self-hosted", () => {
    for (const url of [
      "http://localhost:1234/v1",
      "http://10.0.0.5:8080/v1",
      "http://192.168.1.42:1234/v1",
      "http://100.101.102.103:1235/v1",
      "http://[fd7a:115c:a1e0::1]:1234/v1",
      "http://studio.local:1234/v1"
    ]) {
      expect(isSelfHostedProviderUrl(url)).toBe(true);
    }
  });

  it("treats public APIs as hosted, including names that merely look private", () => {
    for (const url of [
      "https://api.openai.com/v1",
      "https://res.openai.azure.com/openai/v1",
      "https://fdroid.example.com/v1",
      "https://100.64.example.com/v1",
      "http://100.200.1.1/v1"
    ]) {
      expect(isSelfHostedProviderUrl(url)).toBe(false);
    }
  });
});

describe("normalizeProviderBaseUrl", () => {
  it("adds http to a scheme-less address of a local serving stack or a self-hosted host", () => {
    expect(normalizeProviderBaseUrl("127.0.0.1:1234/v1", "llamacpp")).toBe(
      "http://127.0.0.1:1234/v1"
    );
    expect(normalizeProviderBaseUrl(" localhost:11434/v1 ", "ollama")).toBe(
      "http://localhost:11434/v1"
    );
    expect(normalizeProviderBaseUrl("studio-box:8080/v1", "lmstudio")).toBe(
      "http://studio-box:8080/v1"
    );
    expect(normalizeProviderBaseUrl("192.168.1.20:8080/v1", "custom")).toBe(
      "http://192.168.1.20:8080/v1"
    );
  });

  it("adds https to a scheme-less hosted address", () => {
    expect(normalizeProviderBaseUrl("llm.example.com/v1", "custom")).toBe(
      "https://llm.example.com/v1"
    );
    expect(normalizeProviderBaseUrl("//llm.example.com/v1")).toBe("https://llm.example.com/v1");
  });

  it("keeps an address that names its scheme, and an empty one", () => {
    expect(normalizeProviderBaseUrl("https://127.0.0.1:8443/v1", "llamacpp")).toBe(
      "https://127.0.0.1:8443/v1"
    );
    expect(normalizeProviderBaseUrl("http://llm.example.com/v1", "custom")).toBe(
      "http://llm.example.com/v1"
    );
    expect(normalizeProviderBaseUrl("   ", "llamacpp")).toBe("");
  });

  it("yields an address fetch can parse", () => {
    for (const typed of ["127.0.0.1:1234/v1", "localhost:1234/v1", "llm.example.com/v1"]) {
      const url = new URL(`${normalizeProviderBaseUrl(typed, "llamacpp")}/models`);
      expect(["http:", "https:"]).toContain(url.protocol);
      expect(url.host).not.toBe("");
    }
  });
});
