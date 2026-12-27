import { createServer, request as httpRequest, type Server } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import { executeIpcActionBody, handleIpcActionRequest } from "./ipc-http.js";
import { throwIfIpcActionAborted } from "./ipc-action-deadline.js";
import { IpcRequestError } from "./ipc-request-error.js";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("IPC action envelope sessionId", () => {
  it("passes the envelope's conversation to the executor", async () => {
    const execute = vi.fn(async () => ({ success: true }));
    await executeIpcActionBody(
      JSON.stringify({ id: "req-1", method: "sendMessage", params: {}, sessionId: "chat-b" }),
      execute
    );
    expect(execute).toHaveBeenCalledWith("sendMessage", {}, "chat-b", expect.any(AbortSignal));
  });

  it("rejects a non-string sessionId as a bad request", async () => {
    const execute = vi.fn(async () => ({ success: true }));
    const result = await executeIpcActionBody(
      JSON.stringify({ id: "req-1", method: "sendMessage", sessionId: 7 }),
      execute
    );
    expect(result.status).toBe(400);
    expect(execute).not.toHaveBeenCalled();
  });
});

describe("IPC HTTP action handling", () => {
  it("executes a valid action request and wraps the result", async () => {
    const execute = vi.fn(async () => ({ success: true }));

    const result = await executeIpcActionBody(
      JSON.stringify({ id: "req-1", method: "doThing", params: { value: 1 } }),
      execute
    );

    expect(execute).toHaveBeenCalledWith(
      "doThing",
      { value: 1 },
      undefined,
      expect.any(AbortSignal)
    );
    expect(result).toEqual({
      status: 200,
      response: { id: "req-1", result: { success: true } }
    });
  });

  it("returns an error response with the request id when action execution fails", async () => {
    const result = await executeIpcActionBody(
      JSON.stringify({ id: "req-2", method: "doThing" }),
      vi.fn(async () => {
        throw new Error("boom");
      })
    );

    expect(result).toEqual({
      status: 500,
      response: {
        id: "req-2",
        error: { code: 500, message: "boom" }
      }
    });
  });

  it("keeps the regex-extracted request id when JSON parsing fails", async () => {
    const result = await executeIpcActionBody('{"id":"req-3",', vi.fn());

    expect(result.status).toBe(400);
    expect(result.response.id).toBe("req-3");
    expect(result.response.error?.message).toContain("not valid JSON");
  });

  it("uses unknown when malformed JSON has no request id", async () => {
    const result = await executeIpcActionBody("{", vi.fn());

    expect(result.status).toBe(400);
    expect(result.response.id).toBe("unknown");
  });

  it("rejects malformed envelopes before invoking the action", async () => {
    const execute = vi.fn();
    const result = await executeIpcActionBody(
      JSON.stringify({ id: 7, method: "doThing" }),
      execute
    );
    expect(result.status).toBe(400);
    expect(result.response.error?.message).toContain("id");
    expect(execute).not.toHaveBeenCalled();
  });

  it("rejects array envelopes before invoking the action", async () => {
    const execute = vi.fn();
    const result = await executeIpcActionBody("[]", execute);
    expect(result.status).toBe(400);
    expect(execute).not.toHaveBeenCalled();
  });
});

describe("IPC action deadline and caller abort (no late mutation)", () => {
  /** An action that awaits slow work, then mutates — guarded at its point of no return. */
  function slowMutatingAction() {
    let release!: () => void;
    const slowWork = new Promise<void>((resolve) => (release = resolve));
    const mutate = vi.fn();
    const execute = vi.fn(
      async (method: string, _params: unknown, _sessionId?: string, signal?: AbortSignal) => {
        await slowWork;
        throwIfIpcActionAborted(signal, method);
        mutate();
        return { success: true };
      }
    );
    return { execute, mutate, release };
  }

  it("answers 504 at the server deadline and the action never mutates afterwards", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { execute, mutate, release } = slowMutatingAction();
    const settled = vi.fn();
    const pending = executeIpcActionBody(
      JSON.stringify({ id: "req-d", method: "archiveThing" }),
      execute,
      { deadlineMs: () => 1_000 }
    ).then((result) => {
      settled(result);
      return result;
    });

    await vi.advanceTimersByTimeAsync(999);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    const result = await pending;
    expect(result.status).toBe(504);
    expect(result.response.id).toBe("req-d");
    expect(result.response.error?.message).toContain("outcome unknown");

    // The slow work finishes after the caller was answered: no mutation.
    release();
    await vi.runAllTimersAsync();
    expect(mutate).not.toHaveBeenCalled();
  });

  it("an action that settles inside its deadline answers normally", async () => {
    const { execute, mutate, release } = slowMutatingAction();
    release();
    const result = await executeIpcActionBody(
      JSON.stringify({ id: "req-ok", method: "archiveThing" }),
      execute,
      { deadlineMs: () => 1_000 }
    );
    expect(result).toEqual({ status: 200, response: { id: "req-ok", result: { success: true } } });
    expect(mutate).toHaveBeenCalledOnce();
  });

  it("a caller that already gave up never starts the action's mutation", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { execute, mutate, release } = slowMutatingAction();
    const gone = new AbortController();
    gone.abort();
    release();
    const result = await executeIpcActionBody(
      JSON.stringify({ id: "req-gone", method: "sendMessage" }),
      execute,
      { signal: gone.signal }
    );
    expect(result.status).toBe(499);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(mutate).not.toHaveBeenCalled();
  });

  it("a client that disconnects over HTTP aborts the running action", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { execute, mutate, release } = slowMutatingAction();
    let seen: AbortSignal | undefined;
    const server: Server = createServer((req, res) => {
      void handleIpcActionRequest(req, res, (method, params, sessionId, signal) => {
        seen = signal;
        return execute(method, params, sessionId, signal);
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    try {
      const client = new AbortController();
      const request = fetch(`http://127.0.0.1:${port}/api/action`, {
        method: "POST",
        body: JSON.stringify({ id: "req-http", method: "archiveThing" }),
        signal: client.signal
      });
      for (let i = 0; i < 200 && !seen; i++) await new Promise((r) => setTimeout(r, 5));
      expect(seen?.aborted).toBe(false);
      client.abort();
      await expect(request).rejects.toThrow();
      for (let i = 0; i < 200 && !seen?.aborted; i++) await new Promise((r) => setTimeout(r, 5));
      expect(seen?.aborted).toBe(true);
      release();
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(mutate).not.toHaveBeenCalled();
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe("IPC request errors", () => {
  it("answers a refused request with its own status and the bare message", async () => {
    const refusal = async (error: Error) =>
      executeIpcActionBody(
        JSON.stringify({ id: "req-e", method: "doThing" }),
        vi.fn(async () => {
          throw error;
        })
      );
    const forbidden = await refusal(new IpcRequestError(403, "Method not allowed: doThing"));
    expect(forbidden).toEqual({
      status: 403,
      response: { id: "req-e", error: { code: 403, message: "Method not allowed: doThing" } }
    });
    expect((await refusal(new IpcRequestError(404, "Unknown action: doThing"))).status).toBe(404);
    expect((await refusal(new Error("handler fault"))).status).toBe(500);
  });

  it("names a refusal a client acts on beside the code", async () => {
    const answer = await executeIpcActionBody(
      JSON.stringify({ id: "req-r", method: "doThing" }),
      vi.fn(async () => {
        throw new IpcRequestError(404, "Unknown action: doThing", "unknown_action");
      })
    );
    expect(answer.response.error).toEqual({
      code: 404,
      message: "Unknown action: doThing",
      reason: "unknown_action"
    });
  });

  it("flushes the 413 for an oversized body before it closes the socket", async () => {
    const server: Server = createServer((req, res) => {
      void handleIpcActionRequest(req, res, vi.fn());
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as { port: number };
    try {
      const reply = await new Promise<{ status: number; body: string } | null>((resolve) => {
        const request = httpRequest({ port, host: "127.0.0.1", method: "POST", path: "/" });
        request.on("response", (response) => {
          let body = "";
          response.on("data", (chunk: Buffer) => (body += chunk.toString()));
          response.on("end", () => resolve({ status: response.statusCode ?? 0, body }));
        });
        // The server hangs up on the upload once it has answered.
        request.on("error", () => undefined);
        const chunk = Buffer.alloc(1024 * 1024, 0x61);
        let sent = 0;
        const pump = (): void => {
          while (sent < 52 && !request.destroyed) {
            sent += 1;
            if (!request.write(chunk)) {
              request.once("drain", pump);
              return;
            }
          }
          request.end();
        };
        pump();
        setTimeout(() => resolve(null), 8_000).unref();
      });
      expect(reply?.status).toBe(413);
      expect(reply?.body).toContain("Payload too large");
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
