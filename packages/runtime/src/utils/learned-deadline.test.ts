import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import {
  LatencyModel,
  describeCut,
  opClass,
  recordDuration,
  resolveDeadline,
  startLearnedDeadline
} from "./learned-deadline.js";

const BOUNDS = { floorMs: 500, ceilingMs: 20_000, priorMs: 4_000 };
const KEY = opClass("lsp", "textDocument/hover", "demo-server");

function feed(model: LatencyModel, durations: number[]): void {
  for (const ms of durations) model.record(KEY, ms, "ok");
}

describe("opClass", () => {
  it("joins segments and keeps free text out of the key", () => {
    expect(opClass("mcp-call", "my server: v2")).toBe("mcp-call:my_server_v2");
    expect(opClass("lsp", "", "x")).toBe("lsp:_:x");
  });
});

describe("startLearnedDeadline", () => {
  it("applies the prior before samples, then follows recorded durations and timeouts", () => {
    const spec = {
      key: opClass("probe", "start-handle"),
      priorMs: 1_000,
      ceilingMs: 8_000
    };
    const first = startLearnedDeadline(spec);
    expect(first.deadline).toMatchObject({ ms: 1_000, basis: "prior" });
    first.settle("timeout");
    first.settle("ok"); // only the first settle counts
    expect(startLearnedDeadline(spec).deadline).toMatchObject({ ms: 2_000, backoff: 1 });

    for (let i = 0; i < 25; i++) recordDuration(spec.key, 3_000, "ok");
    expect(
      resolveDeadline(spec.key, { floorMs: 1_000, ceilingMs: 8_000, priorMs: 1_000 })
    ).toMatchObject({ ms: 6_000, basis: "learned", backoff: 0 });
  });

  it("never goes below the floor that defaults to the prior", () => {
    const spec = { key: opClass("probe", "start-floor"), priorMs: 5_000, ceilingMs: 20_000 };
    for (let i = 0; i < 25; i++) recordDuration(spec.key, 10, "ok");
    expect(startLearnedDeadline(spec).deadline.ms).toBe(5_000);
  });
});

describe("LatencyModel", () => {
  it("answers with the prior until enough samples exist", () => {
    const model = new LatencyModel();
    expect(model.resolve(KEY, BOUNDS)).toMatchObject({ ms: 4_000, basis: "prior", samples: 0 });
    feed(
      model,
      Array.from({ length: 19 }, () => 100)
    );
    expect(model.resolve(KEY, BOUNDS)).toMatchObject({ ms: 4_000, basis: "prior", samples: 19 });
    feed(model, [100]);
    expect(model.resolve(KEY, BOUNDS).basis).toBe("learned");
  });

  it("converges on twice the p95 of a stable distribution", () => {
    const model = new LatencyModel();
    // 60 samples uniformly spread over 400..990 ms.
    feed(
      model,
      Array.from({ length: 60 }, (_, i) => 400 + i * 10)
    );
    const deadline = model.resolve(KEY, BOUNDS);
    expect(deadline.basis).toBe("learned");
    expect(deadline.ms).toBe(2 * 960);
    expect(describeCut(deadline)).toBe("cut at 1920 ms (learned)");
  });

  it("follows drift: old samples leave the window", () => {
    const model = new LatencyModel();
    feed(
      model,
      Array.from({ length: 64 }, () => 3_000)
    );
    expect(model.resolve(KEY, BOUNDS).ms).toBe(6_000);
    feed(
      model,
      Array.from({ length: 64 }, () => 600)
    );
    expect(model.resolve(KEY, BOUNDS).ms).toBe(1_200);
  });

  it("clamps a learned deadline to floor and ceiling", () => {
    const model = new LatencyModel();
    feed(
      model,
      Array.from({ length: 30 }, () => 5)
    );
    expect(model.resolve(KEY, BOUNDS).ms).toBe(500);
    feed(
      model,
      Array.from({ length: 64 }, () => 60_000)
    );
    expect(model.resolve(KEY, BOUNDS).ms).toBe(20_000);
  });

  it("grows the deadline on repeated timeouts and resets on success", () => {
    const model = new LatencyModel();
    model.record(KEY, 4_000, "timeout");
    expect(model.resolve(KEY, BOUNDS)).toMatchObject({ ms: 8_000, backoff: 1 });
    model.record(KEY, 8_000, "timeout");
    const second = model.resolve(KEY, BOUNDS);
    expect(second.ms).toBe(16_000);
    expect(describeCut(second)).toBe("cut at 16000 ms (prior, backed off ×4)");
    model.record(KEY, 20_000, "timeout");
    expect(model.resolve(KEY, BOUNDS).ms).toBe(20_000);
    model.record(KEY, 9_000, "ok");
    expect(model.resolve(KEY, BOUNDS).backoff).toBe(0);
  });

  it("neither samples nor moves the backoff on a stall", () => {
    const fresh = new LatencyModel();
    fresh.record(KEY, 4_000, "stalled");
    expect(fresh.size).toBe(0);
    expect(fresh.resolve(KEY, BOUNDS)).toMatchObject({ ms: 4_000, basis: "prior", backoff: 0 });

    const model = new LatencyModel();
    model.record(KEY, 4_000, "timeout");
    model.record(KEY, 8_000, "timeout");
    model.record(KEY, 16_000, "stalled");
    expect(model.resolve(KEY, BOUNDS)).toMatchObject({ backoff: 2, samples: 2 });
  });

  it("names the silence in the cut text", () => {
    const deadline = new LatencyModel().resolve(KEY, BOUNDS);
    expect(describeCut(deadline, 171_000)).toBe(
      "cut at 4000 ms (prior); no output for the last 171 s"
    );
    expect(describeCut(deadline, 300)).toBe(
      "cut at 4000 ms (prior); no output for the last 300 ms"
    );
  });

  it("lets a class that always times out earn more time once samples exist", () => {
    const model = new LatencyModel();
    let deadline = model.resolve(KEY, BOUNDS);
    for (let call = 0; call < 40; call++) {
      model.record(KEY, deadline.ms, "timeout");
      deadline = model.resolve(KEY, BOUNDS);
    }
    expect(deadline.basis).toBe("learned");
    expect(deadline.ms).toBe(20_000);
  });

  it("raises the quantile for intermittent timeouts", () => {
    const model = new LatencyModel();
    for (let i = 0; i < 60; i++)
      model.record(KEY, i % 6 === 5 ? 3_000 : 300, i % 6 === 5 ? "timeout" : "ok");
    model.record(KEY, 300, "ok");
    expect(model.resolve(KEY, BOUNDS).ms).toBe(6_000);
  });

  it("ignores errors and invalid durations", () => {
    const model = new LatencyModel();
    model.record(KEY, 50, "error");
    model.record(KEY, Number.NaN, "ok");
    model.record(KEY, -5, "ok");
    expect(model.size).toBe(0);
  });

  it("keeps at most 256 classes and evicts the least recently used", () => {
    const model = new LatencyModel();
    const first = opClass("probe", "first");
    model.record(first, 100, "ok");
    for (let i = 0; i < 255; i++) model.record(opClass("probe", `t${i}`), 100, "ok");
    expect(model.size).toBe(256);
    model.resolve(first, BOUNDS); // first becomes most recent
    model.record(opClass("probe", "overflow"), 100, "ok");
    expect(model.size).toBe(256);
    expect(model.resolve(first, BOUNDS).samples).toBe(1);
    expect(model.resolve(opClass("probe", "t0"), BOUNDS).samples).toBe(0);
  });

  describe("persistence", () => {
    it("restores samples after a restart", () => {
      const file = path.join(makeTempDirSync("learned-deadline-"), "latency-model.json");
      const writer = new LatencyModel();
      writer.attachStore(file);
      feed(
        writer,
        Array.from({ length: 30 }, () => 700)
      );
      writer.flush();

      const reader = new LatencyModel();
      reader.attachStore(file);
      expect(reader.resolve(KEY, BOUNDS)).toMatchObject({ ms: 1_400, basis: "learned" });
    });

    it("starts empty from an unreadable or newer-version file and never overwrites a newer one", () => {
      const dir = makeTempDirSync("learned-deadline-");
      const broken = path.join(dir, "broken.json");
      writeFileSync(broken, "{not json");
      const fromBroken = new LatencyModel();
      fromBroken.attachStore(broken);
      expect(fromBroken.size).toBe(0);

      const newer = path.join(dir, "newer.json");
      const original = JSON.stringify({
        schemaVersion: 99,
        classes: [{ key: KEY, samples: [900] }]
      });
      writeFileSync(newer, original);
      const model = new LatencyModel();
      model.attachStore(newer);
      model.record(KEY, 100, "ok");
      model.flush();
      expect(readFileSync(newer, "utf8")).toBe(original);
    });

    it("drops malformed entries instead of failing", () => {
      const file = path.join(makeTempDirSync("learned-deadline-"), "latency-model.json");
      writeFileSync(
        file,
        JSON.stringify({
          schemaVersion: 1,
          classes: [null, { key: 3 }, { key: KEY, samples: ["x", -1, 250, 260] }]
        })
      );
      const model = new LatencyModel();
      model.attachStore(file);
      expect(model.resolve(KEY, BOUNDS).samples).toBe(2);
    });
  });
});
