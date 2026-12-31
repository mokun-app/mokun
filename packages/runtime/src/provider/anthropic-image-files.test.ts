import { existsSync } from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mokunConfigDir } from "../utils/config-dir.js";
import type { AnthropicRequest } from "./anthropic-content-wire.js";
import {
  AnthropicImageFiles,
  deleteChatImagesAtAnthropic,
  type MultipartBody
} from "./anthropic-image-files.js";
import { makeProviderHttpError } from "./openai-error-mapping.js";

const picture = (letter: string): string => letter.repeat(120_000);

function request(...pictures: string[]): AnthropicRequest {
  return {
    model: "claude-sonnet-5-6",
    max_tokens: 1000,
    messages: pictures.map((data) => ({
      role: "user",
      content: [{ type: "image", source: { type: "base64", media_type: "image/png", data } }]
    }))
  };
}

function sources(body: AnthropicRequest): unknown[] {
  return body.messages.flatMap(({ content }) =>
    Array.isArray(content) ? content.map((block) => "source" in block && block.source) : []
  );
}

/** An account whose uploads get the ids file_1, file_2, … */
function account(key: string, refuse = false) {
  const uploads: MultipartBody[] = [];
  const removed: string[] = [];
  const files = new AnthropicImageFiles(key, async (method, url, form) => {
    if (refuse) throw new Error("storage is full");
    if (method === "DELETE") removed.push(url.replace("/v1/files/", ""));
    if (form) uploads.push(form);
    return { id: `file_${uploads.length}` };
  });
  return { files, uploads, removed };
}

const chat = (sessionId: string) => ({ sessionId, mayUpload: true });
const file = (n: number) => ({ type: "file", file_id: `file_${n}` });

describe("AnthropicImageFiles", () => {
  let configDir: string;
  beforeEach(() => {
    configDir = makeTempDirSync("anthropic-files-");
    vi.stubEnv("HOME", configDir);
    vi.stubEnv("APPDATA", configDir);
  });
  afterEach(() => void vi.unstubAllEnvs());

  it("uploads an image once and names the same file in every later request", async () => {
    const { files, uploads } = account("key-a");
    const first = request(picture("A"));
    await files.reference(first, chat("s1"));
    const second = request(picture("A"), picture("B"));
    await files.reference(second, chat("s1"));
    expect(sources(first)).toEqual([file(1)]);
    expect(sources(second)).toEqual([file(1), file(2)]);
    expect(uploads).toHaveLength(2);
    expect(uploads[0]?.body.toString("latin1")).toContain('name="expires_in_seconds"');

    // After a restart the chat still names the stored file.
    const restarted = account("key-a");
    const third = request(picture("A"));
    await restarted.files.reference(third, chat("s1"));
    expect(sources(third)).toEqual([file(1)]);
    expect(restarted.uploads).toHaveLength(0);
  });

  it("only a chat's own turn uploads; a small image stays inline", async () => {
    const { files, uploads } = account("key-b");
    const body = request(picture("A"));
    await files.reference(body, { sessionId: "s1", mayUpload: false });
    await files.reference(body, { mayUpload: true });
    await files.reference(request("QUJD"), chat("s1"));
    expect(sources(body)).toEqual([expect.objectContaining({ type: "base64" })]);
    expect(uploads).toHaveLength(0);
  });

  it("keeps an image inline once its upload failed", async () => {
    const { files } = account("key-c", true);
    const body = request(picture("A"));
    await files.reference(body, chat("s1"));
    expect(sources(body)).toEqual([expect.objectContaining({ type: "base64" })]);
  });

  it("deletes a chat's files with the chat, except those another chat uses", async () => {
    const { files, removed } = account("key-d");
    await files.reference(request(picture("A"), picture("B")), chat("s1"));
    await files.reference(request(picture("A")), chat("fork"));
    deleteChatImagesAtAnthropic("s1");
    await vi.waitFor(() => expect(removed).toEqual(["file_2"]));
    deleteChatImagesAtAnthropic("fork");
    await vi.waitFor(() => expect(removed).toEqual(["file_2", "file_1"]));
  });

  it("catches up on a chat deleted while the account was not in use", async () => {
    const before = account("key-e");
    await before.files.reference(request(picture("A")), chat("s1"));
    const failing = new AnthropicImageFiles("key-e", async () =>
      Promise.reject(new Error("offline"))
    );
    deleteChatImagesAtAnthropic("s1");
    await failing.deleteReleased();
    const after = account("key-e");
    await after.files.reference(request("QUJD"), chat("s2"));
    await vi.waitFor(() => expect(after.removed).toEqual(["file_1"]));
    expect(existsSync(path.join(mokunConfigDir(), "anthropic-files"))).toBe(true);
    expect(mokunConfigDir().startsWith(configDir)).toBe(true);
  });

  it("uploads again when Anthropic no longer has the file", async () => {
    const { files, uploads } = account("key-f");
    const body = request(picture("A"));
    await files.reference(body, chat("s1"));
    const missing = makeProviderHttpError(404, "File `file_1` not found.", undefined);
    expect(files.forgetMissing(new Error("other"), body)).toBe(false);
    expect(files.forgetMissing(missing, body)).toBe(true);
    const again = request(picture("A"));
    await files.reference(again, chat("s1"));
    expect(sources(again)).toEqual([file(2)]);
    expect(uploads).toHaveLength(2);
  });
});
