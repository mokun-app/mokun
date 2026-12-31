import { writeFile } from "node:fs/promises";
import path from "node:path";
import { makeTempDir } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";
import type { MessageContent } from "../../../provider/openai-provider-types.js";
import type { ProviderMessage } from "../../../provider/openai-compatible-gateway.js";
import { AgentEventEmitter } from "../../events.js";
import { ageServedImages } from "./history-image-aging.js";
import { estimatePromptTokens } from "../../turn/provider-limits/provider-payload-policy.js";
import { HistoryManager } from "./history-manager.js";
import {
  createServedUserContentState,
  noteServedUserContent
} from "./history-served-user-content.js";

const LIMITS = { wireChars: 24_000_000 };
const urlOf = (chars: number): string => `data:image/png;base64,${"A".repeat(chars)}`;
const shot = (name: string, chars: number): MessageContent[] => [
  {
    type: "text",
    text: `[Browser vision]\n- .mokun/attachments/s1/.tool-images/${name}.png`
  },
  { type: "image_url", image_url: { url: urlOf(chars) } }
];

function imagesIn(history: readonly ProviderMessage[]): number {
  return history.filter(
    (m) => Array.isArray(m.content) && m.content.some((p) => p.type === "image_url")
  ).length;
}

/** `count` screenshot turns: user rows (frozen with an image) at even indices. */
function servedHistory(count: number, chars: number) {
  const state = createServedUserContentState();
  const history: ProviderMessage[] = [];
  for (let i = 0; i < count; i++) {
    const content = shot(`verify-${i}`, chars);
    noteServedUserContent(state, history.length, content);
    history.push({ role: "user", content }, { role: "assistant", content: `looked at ${i}` });
  }
  return { history, state };
}

function chars(history: readonly ProviderMessage[]): number {
  return history.reduce(
    (sum, m) =>
      sum +
      (Array.isArray(m.content)
        ? m.content.reduce((n, p) => n + (p.type === "image_url" ? p.image_url.url.length : 0), 0)
        : 0),
    0
  );
}

describe("ageServedImages", () => {
  const notify = () => undefined;
  it("keeps every image of a long screenshot run while it stays under the ceiling", () => {
    const { history, state } = servedHistory(24, 900_000);
    expect(chars(history)).toBeLessThanOrEqual(LIMITS.wireChars);
    const before = JSON.stringify(history);
    expect(ageServedImages(history, state, [46], notify, LIMITS)).toBe(0);
    expect(JSON.stringify(history)).toBe(before);
    expect(state.imageAgingEpoch).toBe(0);
  });

  it("counts images too on a host that takes only a few", () => {
    const { history, state } = servedHistory(12, 1_000);
    const limits = { wireChars: LIMITS.wireChars, maxImages: 10 };
    expect(ageServedImages(history, state, [22], notify, limits)).toBe(7);
    expect(imagesIn(history)).toBe(5);
    expect(ageServedImages(history, state, [22], notify, limits)).toBe(0);
  });

  it("elides the oldest images in one batch past the ceiling, newest kept, notices name paths", () => {
    const { history, state } = servedHistory(10, 3_000_000);
    const notices: string[] = [];
    expect(
      ageServedImages(history, state, [18], (_kind, reason) => notices.push(reason), LIMITS)
    ).toBe(7);
    expect(chars(history)).toBeLessThanOrEqual(LIMITS.wireChars / 2);
    expect(imagesIn([history[18]!])).toBe(1);
    const oldest = JSON.stringify(history[0]!.content);
    expect(oldest).toContain("[Image omitted:");
    expect(oldest).toContain(".mokun/attachments/s1/.tool-images/verify-0.png");
    expect(state.imageAgingEpoch).toBe(1);
    expect(notices).toHaveLength(1);
    expect(JSON.stringify(state.servedUserContentByIndex.get(0))).toContain("[Image omitted:");
  });

  it("is byte-stable when run again without new images", () => {
    const { history, state } = servedHistory(10, 3_000_000);
    ageServedImages(history, state, [18], notify, LIMITS);
    const before = JSON.stringify(history);
    expect(ageServedImages(history, state, [18], notify, LIMITS)).toBe(0);
    expect(JSON.stringify(history)).toBe(before);
    expect(state.imageAgingEpoch).toBe(1);
  });

  it("never elides a user photo that names no path", () => {
    const state = createServedUserContentState();
    const photo: MessageContent[] = [
      { type: "text", text: "what is on the left side?" },
      { type: "image_url", image_url: { url: urlOf(LIMITS.wireChars + 1) } }
    ];
    const history: ProviderMessage[] = [
      { role: "user", content: photo },
      { role: "assistant", content: "a lamp" },
      { role: "user", content: "and the right side?" }
    ];
    noteServedUserContent(state, 0, photo);
    const before = JSON.stringify(history);
    expect(ageServedImages(history, state, [2], notify, LIMITS)).toBe(0);
    expect(JSON.stringify(history)).toBe(before);
    expect(state.imageAgingEpoch).toBe(0);
  });

  it("charges a photo against the allowance and elides only path-backed screenshots", () => {
    const { history, state } = servedHistory(10, 3_000_000);
    const photo: MessageContent[] = [
      { type: "text", text: "my photo" },
      { type: "image_url", image_url: { url: urlOf(4_000_000) } }
    ];
    history.unshift({ role: "user", content: photo }, { role: "assistant", content: "ok" });
    const shifted = createServedUserContentState();
    for (const [i, c] of state.servedUserContentByIndex) noteServedUserContent(shifted, i + 2, c);
    noteServedUserContent(shifted, 0, photo);
    expect(ageServedImages(history, shifted, [20], notify, LIMITS)).toBeGreaterThan(0);
    expect(JSON.stringify(history[0]!.content)).toContain("image_url");
    expect(chars(history)).toBeLessThanOrEqual(LIMITS.wireChars / 2);
    expect(imagesIn(history.slice(2))).toBeGreaterThan(0);
  });

  it("never elides a protected message even when it alone exceeds the allowance", () => {
    const { history, state } = servedHistory(2, LIMITS.wireChars);
    ageServedImages(history, state, [2], notify, LIMITS);
    expect(imagesIn([history[2]!])).toBe(1);
    expect(imagesIn([history[0]!])).toBe(0);
  });
});

describe("HistoryManager served images", () => {
  async function attachment(index: number, bytes: number) {
    const dir = await makeTempDir("mokun-image-aging-");
    const file = path.join(dir, `verify-${index}.png`);
    await writeFile(file, Buffer.alloc(bytes, index + 1));
    return {
      id: `att-${index}`,
      sessionId: "s1",
      originalPath: `.mokun/attachments/s1/.tool-images/verify-${index}.png`,
      tempPath: file,
      mimeType: "image/png" as const,
      extension: ".png" as const,
      sizeBytes: bytes,
      width: 1,
      height: 1,
      createdAt: 0
    };
  }

  function makeHistory() {
    return new HistoryManager(
      "test",
      new AgentEventEmitter(),
      { async *streamChatCompletion() {} } as never,
      async (role) => ({ role, modelId: "test-model", source: "default" as const }),
      10_000
    );
  }

  /** One screenshot turn: its user row with the image, then the build the model is served. */
  async function shotTurn(history: HistoryManager, i: number, bytes: number) {
    history.addMessage({
      role: "user",
      content: `[Browser vision]\n- .mokun/attachments/s1/.tool-images/verify-${i}.png`
    });
    history.addAttachments([await attachment(i, bytes)]);
    const served = (await history.buildRequestMessages("sys")).map((m) => JSON.stringify(m));
    history.addMessage({ role: "assistant", content: `seen ${i}` });
    return served;
  }

  it("keeps every earlier message byte-identical across many screenshots under the ceiling", async () => {
    const history = makeHistory();
    const divergences: unknown[] = [];
    history.onPrefixDivergence = (d) => divergences.push(d);
    let previous: string[] = [];
    let last: ProviderMessage[] = [];
    for (let i = 0; i < 10; i++) {
      const served = await shotTurn(history, i, 600_000);
      expect(served.slice(0, previous.length)).toEqual(previous);
      last = await history.buildRequestMessages("sys");
      previous = last.map((m) => JSON.stringify(m));
    }
    expect(imagesIn(last)).toBe(10);
    expect(JSON.stringify(last)).not.toContain("[Image omitted:");
    expect(divergences).toEqual([]);
  });

  it("breaks the prefix once, sanctioned, when the ceiling is crossed", async () => {
    const history = makeHistory();
    const divergences: unknown[] = [];
    history.onPrefixDivergence = (d) => divergences.push(d);
    let previous: string[] = [];
    let breaks = 0;
    for (let i = 0; i < 6; i++) {
      const served = await shotTurn(history, i, 3_800_000);
      if (!previous.every((message, index) => served[index] === message)) breaks++;
      previous = (await history.buildRequestMessages("sys")).map((m) => JSON.stringify(m));
    }
    expect(breaks).toBe(1);
    expect(previous.join("")).toContain("[Image omitted:");
    expect(divergences).toEqual([]);
  });

  it("drops the served images of older turns at compaction and keeps the pending one", async () => {
    const history = makeHistory();
    for (let i = 0; i < 12; i++) await shotTurn(history, i, 600_000);
    history.addMessage({
      role: "user",
      content: "[Browser vision]\n- .mokun/attachments/s1/.tool-images/verify-12.png"
    });
    history.addAttachments([await attachment(12, 600_000)]);
    expect(imagesIn(await history.buildRequestMessages("sys"))).toBe(13);

    const result = await history.maybeCompactHistory("main", 1, { estimatedTokens: 70_000 });
    expect(result.compacted).toBe(true);
    const after = await history.buildRequestMessages("sys");
    expect(imagesIn(after)).toBe(1);
    expect(JSON.stringify(after.at(-1))).toContain("verify-12.png");
  });

  it("counts retained images in the prompt estimate at a flat charge", async () => {
    const history = makeHistory();
    let last: ProviderMessage[] = [];
    for (let i = 0; i < 10; i++) {
      await shotTurn(history, i, 600_000);
      last = await history.buildRequestMessages("sys");
    }
    const textOnly = last.map((m) => ({
      ...m,
      content: Array.isArray(m.content) ? m.content.filter((p) => p.type === "text") : m.content
    })) as ProviderMessage[];
    expect(estimatePromptTokens(last, undefined) - estimatePromptTokens(textOnly, undefined)).toBe(
      10 * 1_500
    );
  });
});
