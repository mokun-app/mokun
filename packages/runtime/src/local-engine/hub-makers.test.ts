import { makeTempDir } from "@mokun/core/test-support";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { configureHuggingFaceModelStore } from "../models/huggingface-model-store.js";
import { hubMakers } from "./hub-makers.js";

const PICTURE = "https://cdn-avatars.huggingface.co/v1/production/uploads/finch.png";
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

const answers = (over: Record<string, () => Response> = {}) => {
  const known: Record<string, () => Response> = {
    "https://huggingface.co/api/organizations/finch-ai/overview": () =>
      Response.json({ fullname: "Finch AI", avatarUrl: PICTURE }),
    "https://huggingface.co/api/users/ada/overview": () => Response.json({ fullname: "Ada" }),
    [PICTURE]: () => new Response(PNG),
    ...over
  };
  return vi.fn((url: string) =>
    Promise.resolve(known[url]?.() ?? new Response(null, { status: 404 }))
  );
};

beforeEach(async () => configureHuggingFaceModelStore(await makeTempDir("hub-makers-")));

describe("hubMakers", () => {
  it("gives organizations and people their names, and a logo where there is one", async () => {
    expect(await hubMakers(["finch-ai", "ada", "finch-ai"], answers())).toEqual([
      {
        id: "finch-ai",
        name: "Finch AI",
        logo: `data:image/png;base64,${Buffer.from(PNG).toString("base64")}`
      },
      { id: "ada", name: "Ada" }
    ]);
  });

  it("asks once", async () => {
    await hubMakers(["finch-ai"], answers());
    const again = answers();
    expect(await hubMakers(["finch-ai"], again)).toHaveLength(1);
    expect(again).not.toHaveBeenCalled();
  });

  it("loads pictures from the hub only, and only pictures", async () => {
    const elsewhere = "https://example.com/finch.png";
    const profile = (avatarUrl: string) => ({
      "https://huggingface.co/api/organizations/finch-ai/overview": () =>
        Response.json({ fullname: "Finch AI", avatarUrl })
    });
    const fetch = answers(profile(elsewhere));
    expect(await hubMakers(["finch-ai"], fetch)).toEqual([{ id: "finch-ai", name: "Finch AI" }]);
    expect(fetch).not.toHaveBeenCalledWith(elsewhere, expect.anything());

    configureHuggingFaceModelStore(await makeTempDir("hub-makers-"));
    const page = { ...profile(PICTURE), [PICTURE]: () => new Response("<html></html>") };
    expect(await hubMakers(["finch-ai"], answers(page))).toEqual([
      { id: "finch-ai", name: "Finch AI" }
    ]);
  });

  it("leaves out what does not answer and asks again next time", async () => {
    const down = () => Promise.reject(new TypeError("fetch failed"));
    expect(await hubMakers(["finch-ai", "../etc"], down)).toEqual([]);
    expect(await hubMakers(["finch-ai"], answers())).toHaveLength(1);
  });
});
