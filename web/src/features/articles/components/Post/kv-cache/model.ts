/**
 * KV キャッシュ可視化のための純粋なモデル層。
 *
 * 描画コンポーネントから計算を切り離し、表示している数値がすべて
 * 実際の（ただし極小次元の）注意計算の結果であることをテストで保証する。
 */

/** アニメーションで使うトークン列。1 ステップに 1 トークンずつ処理する。 */
export const TOKENS = [
  "The",
  "quick",
  "brown",
  "fox",
  "jumps",
  "over",
  "the",
  "dog",
] as const;

/** 玩具モデルの次元（d_model = d_k = d_v）。 */
export const DIM = 4;

export type Vector = readonly number[];
export type Matrix = readonly Vector[];

/** 再現可能な疑似乱数（mulberry32）。 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** [-1, 1] の一様乱数を小数第 1 位に丸めた行列を作る。 */
function randomMatrix(rows: number, cols: number, rand: () => number) {
  return Array.from({ length: rows }, () =>
    Array.from({ length: cols }, () => Math.round((rand() * 2 - 1) * 10) / 10),
  );
}

/** 行ベクトル x と行列 W の積 xW。 */
export function matVec(x: Vector, w: Matrix): number[] {
  const cols = w[0]?.length ?? 0;
  return Array.from({ length: cols }, (_, j) =>
    x.reduce((acc, xi, i) => acc + xi * w[i][j], 0),
  );
}

export function dot(a: Vector, b: Vector): number {
  return a.reduce((acc, ai, i) => acc + ai * b[i], 0);
}

/** 数値的に安定な softmax（最大値を引いてから exp を取る）。 */
export function softmax(xs: Vector): number[] {
  if (xs.length === 0) return [];
  const max = Math.max(...xs);
  const exps = xs.map((x) => Math.exp(x - max));
  const sum = exps.reduce((a, b) => a + b, 0);
  return exps.map((e) => e / sum);
}

export interface ToyModel {
  tokens: readonly string[];
  /** 各トークンの入力表現 x_i。 */
  embeddings: Matrix;
  wq: Matrix;
  wk: Matrix;
  wv: Matrix;
  /** q_i = x_i W_Q */
  queries: Matrix;
  /** k_i = x_i W_K */
  keys: Matrix;
  /** v_i = x_i W_V */
  values: Matrix;
}

/**
 * 1 層・1 ヘッドの玩具モデル。
 *
 * k_i, v_i は x_i だけから決まり、後続トークンが来ても変わらない。
 * これが KV キャッシュが正しく働く理由そのもの。
 */
export function buildToyModel(
  tokens: readonly string[] = TOKENS,
  seed = 42,
): ToyModel {
  const rand = mulberry32(seed);
  const embeddings = randomMatrix(tokens.length, DIM, rand);
  const wq = randomMatrix(DIM, DIM, rand);
  const wk = randomMatrix(DIM, DIM, rand);
  const wv = randomMatrix(DIM, DIM, rand);
  return {
    tokens,
    embeddings,
    wq,
    wk,
    wv,
    queries: embeddings.map((x) => matVec(x, wq)),
    keys: embeddings.map((x) => matVec(x, wk)),
    values: embeddings.map((x) => matVec(x, wv)),
  };
}

export interface AttentionStep {
  /** 1 始まりのステップ番号 t（= 処理中トークンの位置）。 */
  step: number;
  /** s_i = q_t · k_i / sqrt(d)（i = 1..t）。 */
  scores: number[];
  /** a_i = softmax(s)_i */
  weights: number[];
  /** o_t = Σ a_i v_i */
  output: number[];
}

/**
 * ステップ t の注意計算。因果マスクにより参照するのは k_1..k_t, v_1..v_t のみ。
 */
export function attentionStep(model: ToyModel, step: number): AttentionStep {
  if (!Number.isInteger(step) || step < 1 || step > model.tokens.length) {
    throw new RangeError(`step must be in 1..${model.tokens.length}`);
  }
  const q = model.queries[step - 1];
  const keys = model.keys.slice(0, step);
  const values = model.values.slice(0, step);
  const scale = Math.sqrt(q.length);
  const scores = keys.map((k) => dot(q, k) / scale);
  const weights = softmax(scores);
  const output = Array.from({ length: q.length }, (_, j) =>
    values.reduce((acc, v, i) => acc + weights[i] * v[j], 0),
  );
  return { step, scores, weights, output };
}

/**
 * キャッシュなしで「プレフィックス全体を毎回フォワードし直す」場合の
 * ステップ t の出力。最後の行だけを取り出すので attentionStep と一致する。
 */
export function attentionStepWithoutCache(
  model: ToyModel,
  step: number,
): AttentionStep {
  // 毎ステップ x_1..x_t から K, V を作り直す。
  const prefix = model.embeddings.slice(0, step);
  const keys = prefix.map((x) => matVec(x, model.wk));
  const values = prefix.map((x) => matVec(x, model.wv));
  const rebuilt: ToyModel = {
    ...model,
    keys: [...keys, ...model.keys.slice(step)],
    values: [...values, ...model.values.slice(step)],
  };
  return attentionStep(rebuilt, step);
}

/** ステップ t で新たに計算する (k, v) の組の数。 */
export function kvProjectionsAt(step: number, useCache: boolean): number {
  return useCache ? 1 : step;
}

/** ステップ 1..t の (k, v) 計算数の累計。 */
export function cumulativeKvProjections(
  step: number,
  useCache: boolean,
): number {
  return useCache ? step : (step * (step + 1)) / 2;
}

/**
 * ステップ t で計算する注意スコア q_i·k_j の数。
 * キャッシュありは最終行の t 個、なしは下三角全体の t(t+1)/2 個。
 */
export function attentionScoresAt(step: number, useCache: boolean): number {
  return useCache ? step : (step * (step + 1)) / 2;
}

/** ステップ 1..t の注意スコア計算数の累計。 */
export function cumulativeAttentionScores(
  step: number,
  useCache: boolean,
): number {
  let total = 0;
  for (let s = 1; s <= step; s++) total += attentionScoresAt(s, useCache);
  return total;
}

export interface KvCacheConfig {
  layers: number;
  /** KV ヘッド数（MHA ならクエリヘッド数と同じ、GQA/MQA なら少ない）。 */
  kvHeads: number;
  headDim: number;
  seqLen: number;
  batch: number;
  /** 1 要素あたりのバイト数（fp16/bf16 = 2, fp8/int8 = 1）。 */
  bytesPerElement: number;
}

/** 1 トークンあたりの KV キャッシュのバイト数 2·L·H_kv·d_h·b。 */
export function kvBytesPerToken(
  c: Pick<KvCacheConfig, "layers" | "kvHeads" | "headDim" | "bytesPerElement">,
): number {
  return 2 * c.layers * c.kvHeads * c.headDim * c.bytesPerElement;
}

/** KV キャッシュ全体のバイト数 2·L·H_kv·d_h·T·B·b。 */
export function kvCacheBytes(c: KvCacheConfig): number {
  return kvBytesPerToken(c) * c.seqLen * c.batch;
}

export interface ModelPreset {
  id: string;
  label: string;
  layers: number;
  queryHeads: number;
  kvHeads: number;
  headDim: number;
}

/** 公開されているモデル設定（config.json）の値。 */
export const MODEL_PRESETS: readonly ModelPreset[] = [
  {
    id: "llama2-7b",
    label: "Llama 2 7B (MHA)",
    layers: 32,
    queryHeads: 32,
    kvHeads: 32,
    headDim: 128,
  },
  {
    id: "llama3-8b",
    label: "Llama 3.1 8B (GQA)",
    layers: 32,
    queryHeads: 32,
    kvHeads: 8,
    headDim: 128,
  },
  {
    id: "llama3-70b",
    label: "Llama 3.1 70B (GQA)",
    layers: 80,
    queryHeads: 64,
    kvHeads: 8,
    headDim: 128,
  },
];

const UNITS = ["B", "KiB", "MiB", "GiB", "TiB"] as const;

/** 2 進接頭辞で人間向けに整形する（例: 524288 → "512 KiB"）。 */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit++;
  }
  const digits = value >= 100 || unit === 0 ? 0 : value >= 10 ? 1 : 2;
  let rounded = Number(value.toFixed(digits));
  // 丸めで 1024 に繰り上がったら次の単位で表示し直す（"1024 KiB" を防ぐ）。
  if (rounded >= 1024 && unit < UNITS.length - 1) {
    rounded /= 1024;
    unit++;
    const nextDigits =
      rounded >= 100 || unit === 0 ? 0 : rounded >= 10 ? 1 : 2;
    rounded = Number(rounded.toFixed(nextDigits));
  }
  return `${rounded} ${UNITS[unit]}`;
}

/**
 * 1 層分の自己注意（残差接続つき）h_i = x_i + Σ_j a_ij v_j。
 * `causal` なら j ≤ i だけ、そうでなければ全位置 j を参照する（双方向）。
 * 双方向との比較用で、FFN や正規化は省いている。
 */
export function selfAttentionLayer(
  inputs: Matrix,
  wq: Matrix,
  wk: Matrix,
  wv: Matrix,
  causal: boolean,
): number[][] {
  const queries = inputs.map((x) => matVec(x, wq));
  const keys = inputs.map((x) => matVec(x, wk));
  const values = inputs.map((x) => matVec(x, wv));
  return inputs.map((x, i) => {
    const visible = causal ? i + 1 : inputs.length;
    const scale = Math.sqrt(queries[i].length);
    const weights = softmax(
      keys.slice(0, visible).map((k) => dot(queries[i], k) / scale),
    );
    return x.map(
      (xj, j) =>
        xj +
        values
          .slice(0, visible)
          .reduce((acc, v, m) => acc + weights[m] * v[j], 0),
    );
  });
}

/**
 * 先頭 n トークンを入力したときの、位置 i（1 始まり）の第 2 層の Key
 * k_i^(2) = h_i^(1) W_K。第 1 層の出力 h^(1) が因果か双方向かで、
 * 後からトークンが増えたときに変わるかどうかが分かれる。
 */
export function secondLayerKey(
  model: ToyModel,
  n: number,
  i: number,
  causal: boolean,
): number[] {
  if (
    !Number.isInteger(n) ||
    !Number.isInteger(i) ||
    i < 1 ||
    i > n ||
    n > model.tokens.length
  ) {
    throw new RangeError("require 1 <= i <= n <= tokens.length");
  }
  const hidden = selfAttentionLayer(
    model.embeddings.slice(0, n),
    model.wq,
    model.wk,
    model.wv,
    causal,
  );
  return matVec(hidden[i - 1], model.wk);
}
