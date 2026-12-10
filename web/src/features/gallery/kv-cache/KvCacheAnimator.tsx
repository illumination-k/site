import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";

import { css, cx } from "@/styled-system/css";

import {
  type AttentionStep,
  DIM,
  type ToyModel,
  attentionScoresAt,
  attentionStep,
  buildToyModel,
  cumulativeAttentionScores,
  cumulativeKvProjections,
  kvProjectionsAt,
} from "./model";

/**
 * KvCacheAnimator — 自己回帰デコードを 1 トークンずつ再生し、
 * K/V キャッシュがどう伸びるか・キャッシュがないと何を作り直すことになるかを
 * 並べて見せる。
 *
 * 表示している数値はすべて `model.ts` の玩具モデル（1 層・1 ヘッド・d = 4）の
 * 実際の計算結果。描画は素の HTML + PandaCSS で、依存は増やさない。
 */

export const PHASES = [
  { id: "project", label: "射影" },
  { id: "append", label: "キャッシュに追加" },
  { id: "score", label: "スコア" },
  { id: "softmax", label: "softmax" },
  { id: "output", label: "加重和" },
] as const;

const PHASE_COUNT = PHASES.length;

/** 1 フェーズあたりの再生時間（ms、速度 1x のとき）。 */
const BASE_INTERVAL = 1500;

const SPEEDS = [0.5, 1, 2] as const;

export type RowState = "future" | "pending" | "new" | "cached" | "recompute";

/** K/V テーブルの行 i（1 始まり）の状態。 */
export function rowState(
  i: number,
  step: number,
  phase: number,
  useCache: boolean,
): RowState {
  if (i > step) return "future";
  if (i === step) return phase === 0 ? "pending" : "new";
  return useCache ? "cached" : "recompute";
}

export type MatrixCellState =
  "masked" | "future" | "past" | "current" | "recompute";

/** 注意行列のセル (クエリ i, キー j) の状態。 */
export function matrixCellState(
  i: number,
  j: number,
  step: number,
  phase: number,
  useCache: boolean,
): MatrixCellState {
  if (j > i) return "masked";
  if (i > step) return "future";
  const computedThisStep = phase >= 2;
  if (i === step) return computedThisStep ? "current" : "future";
  if (!useCache && computedThisStep) return "recompute";
  return "past";
}

function fmt(x: number, digits = 2): string {
  const s = x.toFixed(digits);
  // -0.00 は 0.00 と表示する
  return Number(s) === 0 ? (0).toFixed(digits) : s.replace("-", "−");
}

/** 斜体の記号に下付き添字を付けた数式風の表記。 */
function Sym({ base, sub }: { base: string; sub?: ReactNode }) {
  return (
    <span className={css({ fontFamily: "serif", whiteSpace: "nowrap" })}>
      <i>{base}</i>
      {sub !== undefined && <sub>{sub}</sub>}
    </span>
  );
}

// ---------------------------------------------------------------- styles

const panel = css({
  bg: "bg.surface",
  borderWidth: 1,
  borderColor: "border.default",
  rounded: "xl",
  p: { base: 3, md: 4 },
  minW: 0,
});

const panelTitle = css({
  fontSize: "sm",
  fontWeight: "bold",
  color: "text.primary",
  mb: 2,
  display: "flex",
  alignItems: "center",
  gap: 2,
  flexWrap: "wrap",
});

const button = css({
  display: "inline-flex",
  alignItems: "center",
  gap: 1,
  px: 3,
  py: 1.5,
  rounded: "md",
  fontSize: "sm",
  borderWidth: 1,
  borderColor: "border.default",
  bg: "bg.surface",
  color: "text.primary",
  cursor: "pointer",
  transition: "colors",
  transitionDuration: "fast",
  _hover: { borderColor: "accent.primary", color: "accent.primary" },
  _disabled: {
    opacity: 0.4,
    cursor: "not-allowed",
    _hover: { borderColor: "border.default", color: "text.primary" },
  },
  _focusVisible: { outline: "2px solid", outlineColor: "accent.primary" },
});

const segment = css({
  px: 3,
  py: 1.5,
  fontSize: "sm",
  cursor: "pointer",
  color: "text.secondary",
  bg: "bg.surface",
  _focusVisible: { outline: "2px solid", outlineColor: "accent.primary" },
  "&[aria-pressed=true]": {
    bg: "accent.primary",
    color: "bg.surface",
    fontWeight: "bold",
  },
});

const cellBase = css({
  w: { base: "2.6rem", md: "2.9rem" },
  h: 7,
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  fontFamily: "mono",
  fontSize: "2xs",
  rounded: "sm",
  borderWidth: 1,
  color: "text.primary",
  transition: "all",
  transitionDuration: "normal",
  fontVariantNumeric: "tabular-nums",
});

const roleCell = {
  q: css({ borderColor: "gallery.q", bg: "gallery.q/12" }),
  k: css({ borderColor: "gallery.k", bg: "gallery.k/12" }),
  v: css({ borderColor: "gallery.v", bg: "gallery.v/12" }),
  x: css({ borderColor: "text.tertiary", bg: "bg.elevated" }),
};

const roleSwatch = {
  q: css({ bg: "gallery.q" }),
  k: css({ bg: "gallery.k" }),
  v: css({ bg: "gallery.v" }),
  x: css({ bg: "text.tertiary" }),
};

const rowStyles: Record<RowState, string> = {
  future: css({
    opacity: 0.25,
    "& [data-cell]": {
      borderStyle: "dashed",
      bg: "transparent",
      color: "transparent",
    },
  }),
  pending: css({
    opacity: 0.5,
    "& [data-cell]": {
      borderStyle: "dashed",
      bg: "transparent",
      color: "transparent",
    },
  }),
  new: css({
    animation: "fadeInUp 0.4s ease-out",
    _motionReduce: { animation: "none" },
    "& [data-cell]": { borderWidth: 2 },
  }),
  cached: css({ "& [data-cell]": { opacity: 0.75 } }),
  recompute: css({
    "& [data-cell]": {
      borderColor: "gallery.recompute",
      bg: "gallery.recompute/15",
    },
  }),
};

const matrixCellStyles: Record<MatrixCellState, string> = {
  masked: css({
    bg: "bg.elevated",
    backgroundImage:
      "repeating-linear-gradient(45deg, transparent 0 3px, rgba(148,163,184,0.35) 3px 4px)",
  }),
  future: css({
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: "border.default",
  }),
  past: css({ bg: "text.tertiary/30" }),
  current: css({ bg: "gallery.q" }),
  recompute: css({ bg: "gallery.recompute" }),
};

// ---------------------------------------------------------------- parts

function VectorRow({
  values,
  role,
}: {
  values: readonly number[];
  role: keyof typeof roleCell;
}) {
  return (
    <span className={css({ display: "inline-flex", gap: 1 })}>
      {values.map((v, j) => (
        <span key={j} data-cell className={cx(cellBase, roleCell[role])}>
          {fmt(v, 1)}
        </span>
      ))}
    </span>
  );
}

function LabeledVector({
  label,
  values,
  role,
  dimmed = false,
}: {
  label: ReactNode;
  values: readonly number[];
  role: keyof typeof roleCell;
  dimmed?: boolean;
}) {
  return (
    <div
      className={css({
        display: "flex",
        alignItems: "center",
        gap: 2,
        transition: "opacity",
        transitionDuration: "normal",
      })}
      style={{ opacity: dimmed ? 0.3 : 1 }}
    >
      <span
        className={css({
          w: 9,
          textAlign: "right",
          fontSize: "sm",
          color: "text.primary",
          flexShrink: 0,
        })}
      >
        {label}
      </span>
      <VectorRow values={values} role={role} />
    </div>
  );
}

function TokenStrip({
  tokens,
  step,
  onSelect,
}: {
  tokens: readonly string[];
  step: number;
  onSelect: (step: number) => void;
}) {
  return (
    <ol
      aria-label="トークン列"
      className={css({
        display: "flex",
        flexWrap: "wrap",
        gap: 1.5,
        listStyle: "none",
        p: 0,
        m: 0,
      })}
    >
      {tokens.map((tok, idx) => {
        const i = idx + 1;
        const state = i < step ? "done" : i === step ? "current" : "future";
        return (
          <li key={tok + i}>
            <button
              type="button"
              onClick={() => onSelect(i)}
              aria-current={state === "current" ? "step" : undefined}
              className={cx(
                css({
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  px: 2.5,
                  py: 1,
                  rounded: "md",
                  borderWidth: 1,
                  fontFamily: "mono",
                  fontSize: "sm",
                  cursor: "pointer",
                  transition: "all",
                  transitionDuration: "normal",
                  _focusVisible: {
                    outline: "2px solid",
                    outlineColor: "accent.primary",
                  },
                }),
                state === "done" &&
                  css({
                    borderColor: "border.default",
                    bg: "bg.elevated",
                    color: "text.primary",
                  }),
                state === "current" &&
                  css({
                    borderColor: "accent.primary",
                    borderWidth: 2,
                    bg: "accent.muted",
                    color: "text.primary",
                    fontWeight: "bold",
                  }),
                state === "future" &&
                  css({
                    borderStyle: "dashed",
                    borderColor: "border.default",
                    color: "text.tertiary",
                  }),
              )}
            >
              <span>{tok}</span>
              <span
                className={css({ fontSize: "2xs", color: "text.tertiary" })}
              >
                {i}
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

function PhaseIndicator({ phase }: { phase: number }) {
  return (
    <ol
      aria-label="ステップ内のフェーズ"
      className={css({
        display: "flex",
        flexWrap: "wrap",
        gap: 1,
        listStyle: "none",
        p: 0,
        m: 0,
        fontSize: "xs",
      })}
    >
      {PHASES.map((p, idx) => (
        <li
          key={p.id}
          aria-current={idx === phase ? "step" : undefined}
          className={cx(
            css({
              px: 2,
              py: 0.5,
              rounded: "full",
              borderWidth: 1,
              transition: "all",
              transitionDuration: "normal",
            }),
            idx === phase
              ? css({
                  bg: "accent.primary",
                  borderColor: "accent.primary",
                  color: "bg.surface",
                  fontWeight: "bold",
                })
              : idx < phase
                ? css({
                    borderColor: "accent.primary",
                    color: "accent.primary",
                  })
                : css({
                    borderColor: "border.default",
                    color: "text.tertiary",
                  }),
          )}
        >
          {idx + 1}. {p.label}
        </li>
      ))}
    </ol>
  );
}

/*
 * 日本語の地の文は JSX テキストではなく文字列リテラルで書く。JSX テキストを
 * 整形ツールが折り返すと、改行が半角スペースとして描画されてしまうため。
 */
function phaseCaption(
  step: number,
  phase: number,
  useCache: boolean,
): ReactNode {
  const t = step;
  const tri = (t * (t + 1)) / 2;
  switch (phase) {
    case 0:
      if (useCache) {
        return (
          <>
            {"新しいトークン "}
            <Sym base="x" sub={t} />
            {" だけに "}
            <Sym base="W" sub="Q" />, <Sym base="W" sub="K" />,{" "}
            <Sym base="W" sub="V" />
            {" を掛けて "}
            <Sym base="q" sub={t} />, <Sym base="k" sub={t} />,{" "}
            <Sym base="v" sub={t} />
            {t === 1
              ? " を作る。最初のトークンなのでキャッシュはまだ空。"
              : ` を作る。過去 ${t - 1} トークン分の k, v はキャッシュにあるので計算しない。`}
          </>
        );
      }
      return (
        <>
          {"キャッシュがないので、"}
          <Sym base="x" sub={1} /> … <Sym base="x" sub={t} />
          {` の ${t} トークンすべてについて k, v を作り直す（オレンジの行）。前のステップと同じ値をもう一度計算している。`}
        </>
      );
    case 1:
      if (useCache) {
        return (
          <>
            <Sym base="k" sub={t} />, <Sym base="v" sub={t} />
            {` をキャッシュの末尾に追加する。キャッシュは ${t} 行になり、以後この行は二度と計算しない。`}
          </>
        );
      }
      return `作り直した ${t} 行の K, V を一時的に保持する。このステップが終わると捨てられ、次のステップでまた作り直す。`;
    case 2:
      if (useCache) {
        return (
          <>
            {"スコア "}
            <Sym base="s" sub="i" /> = <Sym base="q" sub={t} />·
            <Sym base="k" sub="i" /> / √<i>d</i>
            {` を ${t} 個計算する。注意行列のうち計算するのは最終行（紫）だけ。`}
          </>
        );
      }
      return `プレフィックス全体をフォワードし直すので、注意行列の下三角 ${tri} 個を全部計算する。使うのは最終行だけで、オレンジの行は捨てられる。`;
    case 3:
      return (
        <>
          {"スコアに softmax をかけて重み "}
          <Sym base="a" sub="i" />
          {" にする（合計 1）。因果マスクにより "}
          <Sym base="i" />
          {` ≤ ${t} の位置だけが対象。`}
        </>
      );
    default:
      return (
        <>
          {"出力 "}
          <Sym base="o" sub={t} /> = Σ <Sym base="a" sub="i" />
          <Sym base="v" sub="i" />
          {" を求めて次の層へ渡す。最終層ならここから次トークンを予測する。"}
          {useCache
            ? "キャッシュあり・なしで出力は完全に一致する。"
            : "結果はキャッシュありと同じだが、計算量が違う。"}
        </>
      );
  }
}

function KvTable({
  kind,
  model,
  step,
  phase,
  useCache,
  attention,
}: {
  kind: "k" | "v";
  model: ToyModel;
  step: number;
  phase: number;
  useCache: boolean;
  attention: AttentionStep;
}) {
  const rows = kind === "k" ? model.keys : model.values;
  const title =
    kind === "k"
      ? useCache
        ? "K キャッシュ"
        : "K（毎ステップ作り直す）"
      : useCache
        ? "V キャッシュ"
        : "V（毎ステップ作り直す）";
  const extraHeader = kind === "k" ? "スコア s" : "重み a";

  return (
    <section className={panel} data-area={kind} aria-label={title}>
      <h4 className={panelTitle}>
        <span
          aria-hidden="true"
          className={cx(
            css({ w: 2.5, h: 2.5, rounded: "sm" }),
            roleSwatch[kind],
          )}
        />
        {title}
        <span
          className={css({
            fontWeight: "normal",
            color: "text.tertiary",
            fontSize: "xs",
          })}
        >
          {Math.min(step, rows.length) - (phase === 0 ? 1 : 0)} × {DIM}
        </span>
      </h4>
      <div className={css({ overflowX: "auto" })}>
        <div
          className={css({
            display: "grid",
            gridTemplateColumns: "auto auto minmax(4.5rem, 1fr)",
            alignItems: "center",
            columnGap: 2,
            rowGap: 1,
            minW: "max-content",
          })}
        >
          <span />
          <span className={css({ fontSize: "2xs", color: "text.tertiary" })}>
            {kind === "k" ? <Sym base="k" sub="i" /> : <Sym base="v" sub="i" />}
          </span>
          <span className={css({ fontSize: "2xs", color: "text.tertiary" })}>
            {extraHeader}
          </span>
          {rows.map((vec, idx) => {
            const i = idx + 1;
            const state = rowState(i, step, phase, useCache);
            const visible = state !== "future" && state !== "pending";
            const weight = attention.weights[idx];
            const showScore = kind === "k" && phase >= 2 && i <= step;
            const showWeight = kind === "v" && phase >= 3 && i <= step;
            return (
              <div
                key={model.tokens[idx] + i}
                className={cx(css({ display: "contents" }), rowStyles[state])}
              >
                <span
                  className={css({
                    fontFamily: "mono",
                    fontSize: "xs",
                    color: "text.secondary",
                    textAlign: "right",
                    whiteSpace: "nowrap",
                  })}
                >
                  {i}:{model.tokens[idx]}
                </span>
                <span className={css({ display: "inline-flex", gap: 1 })}>
                  {vec.map((v, j) => (
                    <span
                      key={j}
                      data-cell
                      className={cx(cellBase, roleCell[kind])}
                    >
                      {visible ? fmt(v, 1) : ""}
                    </span>
                  ))}
                </span>
                <span
                  className={css({
                    fontFamily: "mono",
                    fontSize: "2xs",
                    color: "text.primary",
                    display: "flex",
                    alignItems: "center",
                    gap: 1.5,
                    fontVariantNumeric: "tabular-nums",
                  })}
                >
                  {showScore && fmt(attention.scores[idx])}
                  {showWeight && (
                    <>
                      <span
                        aria-hidden="true"
                        className={css({
                          h: 2,
                          rounded: "full",
                          bg: "gallery.v",
                          transition: "width",
                          transitionDuration: "slow",
                        })}
                        style={{ width: `${Math.max(weight * 4, 0.15)}rem` }}
                      />
                      {fmt(weight)}
                    </>
                  )}
                  {state === "recompute" && phase === 0 && (
                    <span
                      className={css({
                        color: "text.secondary",
                        fontFamily: "sans",
                      })}
                    >
                      再計算
                    </span>
                  )}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function AttentionMatrix({
  n,
  step,
  phase,
  useCache,
}: {
  n: number;
  step: number;
  phase: number;
  useCache: boolean;
}) {
  const legend: { state: MatrixCellState; label: string }[] = [
    { state: "current", label: "このステップで計算・使用" },
    ...(useCache
      ? [
          {
            state: "past" as const,
            label: "過去のステップで計算済み（再計算しない）",
          },
        ]
      : [
          { state: "recompute" as const, label: "再計算されるが捨てられる" },
          { state: "past" as const, label: "過去のステップで計算" },
        ]),
    { state: "masked", label: "因果マスク（−∞）" },
  ];
  return (
    <section className={panel} data-area="mat" aria-label="注意行列">
      <h4 className={panelTitle}>注意行列 QKᵀ（行 = クエリ, 列 = キー）</h4>
      <div
        className={css({
          display: "flex",
          gap: 4,
          flexWrap: "wrap",
          alignItems: "flex-start",
        })}
      >
        <div
          role="img"
          aria-label={`${n}×${n} の注意行列。ステップ ${step} で計算されるスコアは ${attentionScoresAt(step, useCache)} 個`}
          className={css({ display: "grid", gap: "2px" })}
          style={{ gridTemplateColumns: `repeat(${n}, 1.1rem)` }}
        >
          {Array.from({ length: n * n }, (_, k) => {
            const i = Math.floor(k / n) + 1;
            const j = (k % n) + 1;
            return (
              <span
                key={k}
                className={cx(
                  css({
                    w: "1.1rem",
                    h: "1.1rem",
                    rounded: "2px",
                    transition: "all",
                    transitionDuration: "normal",
                  }),
                  matrixCellStyles[
                    matrixCellState(i, j, step, phase, useCache)
                  ],
                )}
              />
            );
          })}
        </div>
        <ul
          className={css({
            listStyle: "none",
            p: 0,
            m: 0,
            fontSize: "xs",
            color: "text.secondary",
            display: "grid",
            gap: 1,
          })}
        >
          {legend.map(({ state, label }) => (
            <li
              key={state}
              className={css({ display: "flex", alignItems: "center", gap: 2 })}
            >
              <span
                aria-hidden="true"
                className={cx(
                  css({ w: 3, h: 3, rounded: "2px", flexShrink: 0 }),
                  matrixCellStyles[state],
                )}
              />
              {label}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function CostBar({
  label,
  value,
  max,
  tone,
  active,
}: {
  label: string;
  value: number;
  max: number;
  tone: "cache" | "nocache";
  active: boolean;
}) {
  return (
    <div
      className={css({
        display: "grid",
        gridTemplateColumns: "6.5rem 1fr 2.5rem",
        alignItems: "center",
        gap: 2,
        fontSize: "xs",
        transition: "opacity",
        transitionDuration: "normal",
      })}
      style={{ opacity: active ? 1 : 0.55 }}
    >
      <span className={css({ color: "text.secondary" })}>{label}</span>
      <span
        className={css({
          h: 2,
          bg: "bg.elevated",
          rounded: "full",
          overflow: "hidden",
        })}
      >
        <span
          className={cx(
            css({
              display: "block",
              h: "full",
              rounded: "full",
              transition: "width",
              transitionDuration: "slow",
            }),
            tone === "cache"
              ? css({ bg: "accent.primary" })
              : css({ bg: "gallery.recompute" }),
          )}
          style={{ width: `${(value / max) * 100}%` }}
        />
      </span>
      <span
        className={css({
          fontFamily: "mono",
          textAlign: "right",
          color: "text.primary",
          fontVariantNumeric: "tabular-nums",
        })}
      >
        {value}
      </span>
    </div>
  );
}

function CostPanel({
  n,
  step,
  useCache,
}: {
  n: number;
  step: number;
  useCache: boolean;
}) {
  const metrics = [
    {
      title: `ステップ ${step} で計算する (k, v)`,
      cache: kvProjectionsAt(step, true),
      nocache: kvProjectionsAt(step, false),
      max: kvProjectionsAt(n, false),
    },
    {
      title: `ステップ 1–${step} の (k, v) 計算の累計`,
      cache: cumulativeKvProjections(step, true),
      nocache: cumulativeKvProjections(step, false),
      max: cumulativeKvProjections(n, false),
    },
    {
      title: `ステップ 1–${step} の注意スコア計算の累計`,
      cache: cumulativeAttentionScores(step, true),
      nocache: cumulativeAttentionScores(step, false),
      max: cumulativeAttentionScores(n, false),
    },
  ];
  return (
    <section className={panel} data-area="cost" aria-label="計算量の比較">
      <h4 className={panelTitle}>計算量（1 層・1 ヘッドあたりの回数）</h4>
      <div className={css({ display: "grid", gap: 3 })}>
        {metrics.map((m) => (
          <div key={m.title}>
            <p
              className={css({ fontSize: "xs", color: "text.primary", mb: 1 })}
            >
              {m.title}
            </p>
            <div className={css({ display: "grid", gap: 1 })}>
              <CostBar
                label="キャッシュあり"
                value={m.cache}
                max={m.max}
                tone="cache"
                active={useCache}
              />
              <CostBar
                label="キャッシュなし"
                value={m.nocache}
                max={m.max}
                tone="nocache"
                active={!useCache}
              />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- main

export function KvCacheAnimator() {
  const model = useMemo(() => buildToyModel(), []);
  const n = model.tokens.length;
  const lastPos = n * PHASE_COUNT - 1;

  const [pos, setPos] = useState(0);
  const [useCache, setUseCache] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);

  const step = Math.floor(pos / PHASE_COUNT) + 1;
  const phase = pos % PHASE_COUNT;
  const attention = useMemo(() => attentionStep(model, step), [model, step]);

  const forward = useCallback(
    () => setPos((p) => Math.min(p + 1, lastPos)),
    [lastPos],
  );
  const backward = useCallback(() => setPos((p) => Math.max(p - 1, 0)), []);

  // 末尾に達したら再生は自然に止まる（state は変えずに派生させる）。
  const isPlaying = playing && pos < lastPos;

  useEffect(() => {
    if (!isPlaying) return;
    const id = window.setTimeout(forward, BASE_INTERVAL / speed);
    return () => window.clearTimeout(id);
  }, [isPlaying, pos, speed, forward]);

  const togglePlay = () => {
    if (isPlaying) {
      setPlaying(false);
      return;
    }
    if (pos >= lastPos) setPos(0);
    setPlaying(true);
  };

  const x = model.embeddings[step - 1];

  return (
    <div
      className={css({
        display: "grid",
        gap: 3,
        my: 6,
        p: { base: 3, md: 4 },
        rounded: "2xl",
        bg: "bg.page",
        borderWidth: 1,
        borderColor: "border.default",
      })}
    >
      {/* controls */}
      <div
        className={css({
          display: "flex",
          flexWrap: "wrap",
          gap: 2,
          alignItems: "center",
        })}
      >
        <button
          type="button"
          className={button}
          onClick={togglePlay}
          aria-pressed={isPlaying}
        >
          {isPlaying ? "⏸ 一時停止" : "▶ 再生"}
        </button>
        <button
          type="button"
          className={button}
          onClick={backward}
          disabled={pos === 0}
          aria-label="1 フェーズ戻る"
        >
          ◀
        </button>
        <button
          type="button"
          className={button}
          onClick={forward}
          disabled={pos === lastPos}
          aria-label="1 フェーズ進む"
        >
          ▶|
        </button>
        <button
          type="button"
          className={button}
          onClick={() => {
            setPlaying(false);
            setPos(0);
          }}
        >
          ⟲ リセット
        </button>
        <div
          role="group"
          aria-label="モード"
          className={css({
            display: "inline-flex",
            rounded: "md",
            overflow: "hidden",
            borderWidth: 1,
            borderColor: "border.default",
          })}
        >
          <button
            type="button"
            className={segment}
            aria-pressed={useCache}
            onClick={() => setUseCache(true)}
          >
            KV キャッシュあり
          </button>
          <button
            type="button"
            className={segment}
            aria-pressed={!useCache}
            onClick={() => setUseCache(false)}
          >
            キャッシュなし
          </button>
        </div>
        <label
          className={css({
            display: "inline-flex",
            alignItems: "center",
            gap: 1,
            fontSize: "sm",
            color: "text.secondary",
          })}
        >
          速度
          <select
            value={speed}
            onChange={(e) =>
              setSpeed(Number(e.target.value) as (typeof SPEEDS)[number])
            }
            className={css({
              borderWidth: 1,
              borderColor: "border.default",
              rounded: "md",
              bg: "bg.input",
              color: "text.primary",
              px: 1,
              py: 1,
            })}
          >
            {SPEEDS.map((s) => (
              <option key={s} value={s}>
                {s}x
              </option>
            ))}
          </select>
        </label>
      </div>

      <input
        type="range"
        min={0}
        max={lastPos}
        value={pos}
        onChange={(e) => {
          setPlaying(false);
          setPos(Number(e.target.value));
        }}
        aria-label="再生位置"
        aria-valuetext={`ステップ ${step}、フェーズ ${phase + 1}（${PHASES[phase].label}）`}
        className={css({ w: "full", accentColor: "accent.primary" })}
      />

      <TokenStrip
        tokens={model.tokens}
        step={step}
        onSelect={(s) => {
          setPlaying(false);
          setPos((s - 1) * PHASE_COUNT);
        }}
      />

      <div
        className={css({
          display: "flex",
          flexWrap: "wrap",
          gap: 2,
          alignItems: "center",
        })}
      >
        <span
          className={css({
            fontSize: "sm",
            fontWeight: "bold",
            color: "text.primary",
          })}
        >
          ステップ {step} / {n}
        </span>
        <PhaseIndicator phase={phase} />
      </div>

      <p
        aria-live="polite"
        className={css({
          fontSize: "sm",
          color: "text.primary",
          bg: "bg.surface",
          borderLeftWidth: 4,
          borderLeftColor: useCache ? "accent.primary" : "gallery.recompute",
          px: 3,
          py: 2,
          rounded: "md",
          minH: "4.5rem",
          lineHeight: "1.7",
        })}
      >
        {phaseCaption(step, phase, useCache)}
      </p>

      <div
        className={css({
          display: "grid",
          gap: 3,
          gridTemplateColumns: { base: "minmax(0, 1fr)", md: "1fr 1fr" },
          gridTemplateAreas: {
            base: `"proj" "k" "v" "mat" "cost"`,
            md: `"proj mat" "k v" "cost cost"`,
          },
          alignItems: "stretch",
          "& > [data-area=proj]": { gridArea: "proj" },
          "& > [data-area=k]": { gridArea: "k" },
          "& > [data-area=v]": { gridArea: "v" },
          "& > [data-area=mat]": { gridArea: "mat" },
          "& > [data-area=cost]": { gridArea: "cost" },
        })}
      >
        <section
          className={panel}
          data-area="proj"
          aria-label="新しいトークンの射影"
        >
          <h4 className={panelTitle}>
            新しいトークン <Sym base="x" sub={step} /> = “
            {model.tokens[step - 1]}”
          </h4>
          <div className={css({ display: "grid", gap: 1.5 })}>
            <LabeledVector
              label={<Sym base="x" sub={step} />}
              values={x}
              role="x"
            />
            <p
              className={css({
                fontSize: "2xs",
                color: "text.tertiary",
                pl: 11,
              })}
            >
              × <Sym base="W" sub="Q" />, <Sym base="W" sub="K" />,{" "}
              <Sym base="W" sub="V" />
            </p>
            <LabeledVector
              label={<Sym base="q" sub={step} />}
              values={model.queries[step - 1]}
              role="q"
            />
            <LabeledVector
              label={<Sym base="k" sub={step} />}
              values={model.keys[step - 1]}
              role="k"
              dimmed={phase >= 1}
            />
            <LabeledVector
              label={<Sym base="v" sub={step} />}
              values={model.values[step - 1]}
              role="v"
              dimmed={phase >= 1}
            />
          </div>
          <div
            className={css({
              mt: 3,
              pt: 3,
              borderTopWidth: 1,
              borderTopColor: "border.default",
              transition: "opacity",
              transitionDuration: "normal",
            })}
            style={{ opacity: phase >= 4 ? 1 : 0.25 }}
          >
            <LabeledVector
              label={<Sym base="o" sub={step} />}
              values={phase >= 4 ? attention.output : Array(DIM).fill(0)}
              role="v"
            />
            <p
              className={css({
                fontSize: "2xs",
                color: "text.tertiary",
                mt: 1,
                pl: 11,
              })}
            >
              出力 = Σ <Sym base="a" sub="i" /> <Sym base="v" sub="i" />
            </p>
          </div>
        </section>

        <KvTable
          kind="k"
          model={model}
          step={step}
          phase={phase}
          useCache={useCache}
          attention={attention}
        />
        <KvTable
          kind="v"
          model={model}
          step={step}
          phase={phase}
          useCache={useCache}
          attention={attention}
        />
        <AttentionMatrix n={n} step={step} phase={phase} useCache={useCache} />
        <CostPanel n={n} step={step} useCache={useCache} />
      </div>
    </div>
  );
}
