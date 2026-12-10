import { describe, expect, it } from "vitest";

import {
  MODEL_PRESETS,
  TOKENS,
  attentionScoresAt,
  attentionStep,
  attentionStepWithoutCache,
  buildToyModel,
  cumulativeAttentionScores,
  cumulativeKvProjections,
  formatBytes,
  kvBytesPerToken,
  kvCacheBytes,
  kvProjectionsAt,
  secondLayerKey,
  softmax,
} from "./model";

describe("kv-cache model", () => {
  const model = buildToyModel();

  it("is deterministic for a given seed", () => {
    expect(buildToyModel().keys).toEqual(model.keys);
    expect(buildToyModel(TOKENS, 7).keys).not.toEqual(model.keys);
  });

  it("softmax sums to 1 and is stable for large inputs", () => {
    const w = softmax([1000, 1001, 999]);
    expect(w.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
    expect(w.every(Number.isFinite)).toBe(true);
    expect(softmax([])).toEqual([]);
  });

  it("only attends to positions 1..t (causal)", () => {
    for (let t = 1; t <= TOKENS.length; t++) {
      const s = attentionStep(model, t);
      expect(s.scores).toHaveLength(t);
      expect(s.weights.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
      expect(s.output).toHaveLength(4);
    }
  });

  it("cached and uncached decoding produce identical outputs", () => {
    for (let t = 1; t <= TOKENS.length; t++) {
      const cached = attentionStep(model, t);
      const uncached = attentionStepWithoutCache(model, t);
      cached.output.forEach((v, j) =>
        expect(uncached.output[j]).toBeCloseTo(v, 12),
      );
    }
  });

  it("rejects out-of-range steps", () => {
    expect(() => attentionStep(model, 0)).toThrow(RangeError);
    expect(() => attentionStep(model, TOKENS.length + 1)).toThrow(RangeError);
  });

  it("counts K/V projections: linear with cache, quadratic without", () => {
    expect(kvProjectionsAt(5, true)).toBe(1);
    expect(kvProjectionsAt(5, false)).toBe(5);
    expect(cumulativeKvProjections(8, true)).toBe(8);
    expect(cumulativeKvProjections(8, false)).toBe(36);
  });

  it("counts attention scores: one row with cache, a triangle without", () => {
    expect(attentionScoresAt(4, true)).toBe(4);
    expect(attentionScoresAt(4, false)).toBe(10);
    // Σ t = n(n+1)/2, Σ t(t+1)/2 = n(n+1)(n+2)/6
    expect(cumulativeAttentionScores(8, true)).toBe(36);
    expect(cumulativeAttentionScores(8, false)).toBe(120);
  });

  it("computes KV cache size for known model configs", () => {
    const [llama2, llama3] = MODEL_PRESETS;
    // Llama 2 7B, fp16: 2 * 32 * 32 * 128 * 2 = 512 KiB/token
    expect(kvBytesPerToken({ ...llama2, bytesPerElement: 2 })).toBe(512 * 1024);
    // 4096 tokens -> 2 GiB
    expect(
      kvCacheBytes({ ...llama2, seqLen: 4096, batch: 1, bytesPerElement: 2 }),
    ).toBe(2 * 1024 ** 3);
    // GQA with 8 KV heads is 4x smaller
    expect(kvBytesPerToken({ ...llama3, bytesPerElement: 2 })).toBe(128 * 1024);
  });

  it("formats bytes with binary prefixes", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(512 * 1024)).toBe("512 KiB");
    expect(formatBytes(1.5 * 1024 ** 3)).toBe("1.5 GiB");
    expect(formatBytes(40 * 1024 ** 3)).toBe("40 GiB");
    expect(formatBytes(-1)).toBe("—");
    // rounding must not produce "1024 KiB": 1023.5 KiB rounds up to 1 MiB
    expect(formatBytes(1023.5 * 1024)).toBe("1 MiB");
    expect(formatBytes(1023.5 * 1024 ** 2)).toBe("1 GiB");
  });

  it("keeps earlier second-layer keys only under causal attention", () => {
    for (let i = 1; i <= 4; i++) {
      // causal: adding token 5 leaves k_i^(2) bit-for-bit identical
      expect(secondLayerKey(model, 5, i, true)).toEqual(
        secondLayerKey(model, 4, i, true),
      );
      // bidirectional: every earlier position's k_i^(2) moves
      const before = secondLayerKey(model, 4, i, false);
      const after = secondLayerKey(model, 5, i, false);
      const diff = Math.max(...before.map((v, j) => Math.abs(v - after[j])));
      expect(diff).toBeGreaterThan(1e-3);
    }
  });

  it("rejects an out-of-range position for the second-layer key", () => {
    expect(() => secondLayerKey(model, 4, 5, true)).toThrow(RangeError);
    expect(() => secondLayerKey(model, 4, 1.5, true)).toThrow(RangeError);
    expect(() => secondLayerKey(model, 4.5, 1, true)).toThrow(RangeError);
  });

  // The table in posts/techblog/ja/algorithm/kv-cache.md quotes these values.
  it("matches the second-layer keys quoted in the article", () => {
    const model = buildToyModel();
    const fmt = (v: readonly number[]) => v.map((x) => x.toFixed(2)).join(", ");
    expect(fmt(model.keys[0])).toBe("0.27, -0.49, 0.27, -0.35");
    expect(fmt(secondLayerKey(model, 4, 1, true))).toBe(
      "-0.81, -0.96, 0.08, -0.49",
    );
    expect(fmt(secondLayerKey(model, 5, 1, true))).toBe(
      "-0.81, -0.96, 0.08, -0.49",
    );
    expect(fmt(secondLayerKey(model, 4, 1, false))).toBe(
      "0.43, -0.30, 0.58, -0.58",
    );
    expect(fmt(secondLayerKey(model, 5, 1, false))).toBe(
      "0.64, -0.19, 0.55, -0.52",
    );
  });
});
