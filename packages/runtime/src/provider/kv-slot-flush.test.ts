import { describe, expect, it, vi } from "vitest";

import {
  eraseLlamaCppKvSlot,
  expandHomePath,
  hasLlamaSlotSaveFile,
  isKvSlotExpectedSoftFail,
  isKvSlotFlushEnabled,
  isKvSlotPersistEnabled,
  resolveLlamaSlotSaveDir,
  sessionSlotFilename,
  transitionLlamaCppKvSlot
} from "./kv-slot-flush.js";
import {
  buildLlamaSlotActionUrl,
  parseLlamaSlotStates
} from "../local-engine/llama-slot-client.js";

describe("kv-slot-flush", () => {
  it("builds erase URL from a /v1 base", () => {
    expect(buildLlamaSlotActionUrl("http://127.0.0.1:1234/v1", "erase")).toBe(
      "http://127.0.0.1:1234/slots/0?action=erase"
    );
    expect(buildLlamaSlotActionUrl("http://127.0.0.1:1234/v1", "save")).toBe(
      "http://127.0.0.1:1234/slots/0?action=save"
    );
  });

  it("sanitizes session filenames and resolves ~/llama-slots", () => {
    expect(sessionSlotFilename("abc/../def")).toMatch(/^mokun-abc___def-[0-9a-f]{8}\.bin$/);
    expect(sessionSlotFilename("abc-def.1")).toBe("mokun-abc-def.1.bin");
    expect(sessionSlotFilename("a/b")).not.toBe(sessionSlotFilename("a_b"));
    expect(sessionSlotFilename("a..b")).not.toBe(sessionSlotFilename("a_b"));
    expect(expandHomePath("~/llama-slots", "/Users/x")).toBe("/Users/x/llama-slots");
    expect(resolveLlamaSlotSaveDir({}, "/Users/x")).toBe("/Users/x/llama-slots");
    expect(resolveLlamaSlotSaveDir({ MOKUN_LLAMA_SLOT_SAVE_PATH: "~/custom" }, "/Users/x")).toBe(
      "/Users/x/custom"
    );
  });

  it("parses slot processing state", () => {
    expect(
      parseLlamaSlotStates([
        { id: 0, is_processing: false },
        { id: 1, is_processing: true }
      ])
    ).toEqual([
      { id: 0, is_processing: false },
      { id: 1, is_processing: true }
    ]);
  });

  it("waits for idle slots then posts erase", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => [{ id: 0, is_processing: true }]
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => [{ id: 0, is_processing: false }]
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ id_slot: 0, n_erased: 42 })
      });

    const result = await eraseLlamaCppKvSlot("http://127.0.0.1:1234/v1", {
      fetchImpl,
      waitForIdle: true
    });

    expect(result).toEqual({ ok: true, nErased: 42 });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(fetchImpl.mock.calls[2]?.[0]).toBe("http://127.0.0.1:1234/slots/0?action=erase");
    expect(fetchImpl.mock.calls[2]?.[1]).toMatchObject({ method: "POST" });
  });

  it("sends the configured bearer credential on slot status and action requests", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => [{ id: 0, is_processing: false }]
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ id_slot: 0, n_erased: 1 })
      });

    await eraseLlamaCppKvSlot("http://127.0.0.1:1234/v1", {
      apiKey: "local-secret",
      fetchImpl,
      waitForIdle: true
    });

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(fetchImpl.mock.calls[0]?.[1]?.headers).toMatchObject({
      Authorization: "Bearer local-secret"
    });
    expect(fetchImpl.mock.calls[1]?.[1]?.headers).toMatchObject({
      Authorization: "Bearer local-secret",
      "Content-Type": "application/json"
    });
  });

  it("transitions with save → restore when a slot file exists", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => [{ id: 0, is_processing: false }]
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ id_slot: 0, n_saved: 100, n_written: 1 })
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ id_slot: 0, n_restored: 80, n_read: 1 })
      });

    const result = await transitionLlamaCppKvSlot(
      "http://127.0.0.1:1234/v1",
      { fromSessionId: "sess-a", toSessionId: "sess-b" },
      {
        fetchImpl,
        existsSyncImpl: () => true,
        env: {}
      }
    );

    expect(result).toEqual({ ok: true, outcome: "restored", saved: true });
    expect(fetchImpl.mock.calls[1]?.[0]).toContain("action=save");
    expect(JSON.parse(String(fetchImpl.mock.calls[1]?.[1]?.body))).toEqual({
      filename: "mokun-sess-a.bin"
    });
    expect(fetchImpl.mock.calls[2]?.[0]).toContain("action=restore");
    expect(JSON.parse(String(fetchImpl.mock.calls[2]?.[1]?.body))).toEqual({
      filename: "mokun-sess-b.bin"
    });
  });

  it("transitions with save → erase when no slot file exists", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => [{ id: 0, is_processing: false }]
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ id_slot: 0, n_saved: 10 })
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ id_slot: 0, n_erased: 10 })
      });

    const result = await transitionLlamaCppKvSlot(
      "http://127.0.0.1:1234/v1",
      { fromSessionId: "sess-a", toSessionId: "sess-new" },
      {
        fetchImpl,
        existsSyncImpl: () => false,
        env: {}
      }
    );

    expect(result).toEqual({ ok: true, outcome: "erased", saved: true });
    expect(fetchImpl.mock.calls[2]?.[0]).toContain("action=erase");
  });

  it("falls back to erase when restore fails", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => [{ id: 0, is_processing: false }]
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ id_slot: 0, n_saved: 1 })
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 500,
        json: async () => ({})
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ id_slot: 0, n_erased: 1 })
      });

    const result = await transitionLlamaCppKvSlot(
      "http://127.0.0.1:1234/v1",
      { fromSessionId: "a", toSessionId: "b" },
      { fetchImpl, existsSyncImpl: () => true, env: {} }
    );

    expect(result.outcome).toBe("erased");
    expect(fetchImpl.mock.calls[3]?.[0]).toContain("action=erase");
  });

  it("erase-only when persist is disabled", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => [{ id: 0, is_processing: false }]
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ id_slot: 0, n_erased: 5 })
      });

    const result = await transitionLlamaCppKvSlot(
      "http://127.0.0.1:1234/v1",
      { fromSessionId: "a", toSessionId: "b" },
      {
        fetchImpl,
        persist: false,
        existsSyncImpl: () => true,
        env: { MOKUN_KV_SLOT_PERSIST: "0" }
      }
    );

    expect(result).toEqual({ ok: true, outcome: "erased", saved: false });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("soft-fails for remote providers", async () => {
    const fetchImpl = vi.fn();
    const result = await eraseLlamaCppKvSlot("https://api.openai.com/v1", { fetchImpl });
    expect(result.ok).toBe(false);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("soft-fails when erase is unsupported", async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 404,
      json: async () => ({})
    });
    const result = await eraseLlamaCppKvSlot("http://127.0.0.1:1234/v1", {
      fetchImpl,
      waitForIdle: false
    });
    expect(result).toEqual({ ok: false, error: "unsupported (404)" });
  });

  it("reports local save-file presence", () => {
    expect(
      hasLlamaSlotSaveFile("s1", {
        home: "/tmp",
        existsSyncImpl: (p) => p.endsWith("mokun-s1.bin")
      })
    ).toBe(true);
  });

  it("is enabled by default and can be disabled", () => {
    expect(isKvSlotFlushEnabled({})).toBe(true);
    expect(isKvSlotFlushEnabled({ MOKUN_KV_SLOT_FLUSH: "0" })).toBe(false);
    expect(isKvSlotPersistEnabled({})).toBe(true);
    expect(isKvSlotPersistEnabled({ MOKUN_KV_SLOT_PERSIST: "0" })).toBe(false);
  });

  it("treats n_written / n_read as informational, not errors", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => [{ id: 0, is_processing: false }]
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ id_slot: 0, n_saved: 100, n_written: 12_345_678 })
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ id_slot: 0, n_restored: 80, n_read: 12_345_678 })
      });

    const result = await transitionLlamaCppKvSlot(
      "http://127.0.0.1:1234/v1",
      { fromSessionId: "sess-a", toSessionId: "sess-b" },
      { fetchImpl, existsSyncImpl: () => true, env: {} }
    );

    expect(result).toEqual({ ok: true, outcome: "restored", saved: true });
  });

  it("501 multimodal save falls back to erase and never reports restored", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "debug").mockImplementation(() => {});
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => [{ id: 0, is_processing: false }]
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 501,
        json: async () => ({ error: { message: "This feature is not supported by multimodal" } })
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ id_slot: 0, n_erased: 0 })
      });

    const result = await transitionLlamaCppKvSlot(
      "http://127.0.0.1:1234/v1",
      { fromSessionId: "sess-a", toSessionId: "sess-b" },
      { fetchImpl, existsSyncImpl: () => true, env: {} }
    );

    expect(result.outcome).not.toBe("restored");
    expect(["erased", "noop"]).toContain(result.outcome);
    expect(result.saved).toBe(false);
    expect(fetchImpl.mock.calls.some((call) => String(call[0]).includes("action=restore"))).toBe(
      false
    );
    expect(fetchImpl.mock.calls.some((call) => String(call[0]).includes("action=erase"))).toBe(
      true
    );
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it("501 restore on first bind falls back to erase without throwing", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "debug").mockImplementation(() => {});
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => [{ id: 0, is_processing: false }]
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 501,
        json: async () => ({ error: { message: "This feature is not supported by multimodal" } })
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ id_slot: 0, n_erased: 1 })
      });

    const result = await transitionLlamaCppKvSlot(
      "http://127.0.0.1:1234/v1",
      { fromSessionId: null, toSessionId: "sess-boot" },
      { fetchImpl, existsSyncImpl: () => true, env: {} }
    );

    expect(result.outcome).toBe("erased");
    expect(fetchImpl.mock.calls.some((call) => String(call[0]).includes("action=restore"))).toBe(
      true
    );
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it("classifies unsupported slot persistence as an expected soft fail", () => {
    expect(isKvSlotExpectedSoftFail("unsupported (501)")).toBe(true);
    expect(isKvSlotExpectedSoftFail("HTTP 500")).toBe(false);
  });

  it("marks a transport failure by its error name or code, not by its message text", async () => {
    const refused = Object.assign(new TypeError("fetch failed"), {
      cause: Object.assign(new Error("connect"), { code: "ECONNREFUSED" })
    });
    const result = await eraseLlamaCppKvSlot("http://127.0.0.1:1234/v1", {
      fetchImpl: vi.fn().mockRejectedValue(refused)
    });
    expect(isKvSlotExpectedSoftFail(result.error)).toBe(true);
    const odd = await eraseLlamaCppKvSlot("http://127.0.0.1:1234/v1", {
      fetchImpl: vi.fn().mockRejectedValue(new Error("network timeout while parsing"))
    });
    expect(isKvSlotExpectedSoftFail(odd.error)).toBe(false);
  });

  it("an HTTP 500 whose body mentions a timeout stays a hard failure", async () => {
    const result = await eraseLlamaCppKvSlot("http://127.0.0.1:1234/v1", {
      fetchImpl: vi.fn().mockResolvedValue({
        ok: false,
        status: 500,
        json: async () => ({ error: { message: "upstream network timeout" } })
      })
    });
    expect(result.error).toBe("HTTP 500");
    expect(isKvSlotExpectedSoftFail(result.error)).toBe(false);
  });
});
