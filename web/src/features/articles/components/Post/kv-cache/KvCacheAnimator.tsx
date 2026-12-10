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
  type ToyModel,
  attentionStep,
  buildToyModel,
  cumulativeKvProjections,
  kvProjectionsAt,
} from "./model";

/**
 * KvCacheAnimator — 自己回帰デコードを 1 トークンずつ再生する。
 *
 * 主役は Q / K / V をトークンごとの行で横に並べた 1 枚の表。ステップが
 * 進むたびに Q は「その行だけ」が光って前の行は捨てられ、K と V は行が
 * 積み上がって残り続ける。この対比で「K, V は保存して使い回し、Q は毎回
 * 入れ替わる」ことを見せる。
 *
 * 表の中央には注意の範囲（行 i が読む列 j）を 8×8 の行列で置く。因果マスクで
 * 塞がれた上三角は ×。「双方向」に切り替えると × が外れ、新しい行が来るたびに
 * 上の行もそれを読んで出力 h_i が変わる様子を見せる。1 層の k, v は入力 x_i
 * だけで決まるのでどちらでも変わらないが、h_i を入力にする次の層の k, v は
 * 変わってしまう。マスクが効いているのはこの h_i のところ。
 *
 * 表示している数値はすべて `model.ts` の玩具モデル（1 層・1 ヘッド・d = 4）の
 * 実際の計算結果。描画は素の HTML + PandaCSS で、依存は増やさない。
 */

export const PHASES = [
  { id: "project", label: "q, k, v を作る" },
  { id: "append", label: "k, v を保存" },
  { id: "score", label: "q · k" },
  { id: "softmax", label: "softmax" },
  { id: "output", label: "加重和" },
] as const;

const PHASE_COUNT = PHASES.length;

/** 1 フェーズあたりの再生時間（ms、速度 1x のとき）。 */
const BASE_INTERVAL = 1600;

const SPEEDS = [0.5, 1, 2] as const;

export type RowState = "future" | "pending" | "new" | "cached" | "recompute";

/** K/V 列の行 i（1 始まり）の状態。 */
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

export type QueryState =
  "future" | "current" | "leaving" | "discarded" | "reused" | "recompute";

/**
 * Q 列の行 i の状態。Q は現在のトークンの 1 行しか使わない。
 * キャッシュありでは過去の q は捨てられ（直前の 1 行は消えていく様子を
 * 見せる）、キャッシュなしでは使わないのに作り直される。
 * 双方向では上の行も新しい行を読むので、過去の q も捨てられない。
 */
export function queryState(
  i: number,
  step: number,
  phase: number,
  useCache: boolean,
  causal = true,
): QueryState {
  if (i > step) return "future";
  if (i === step) return "current";
  if (!useCache) return "recompute";
  if (!causal) return "reused";
  return i === step - 1 && phase === 0 ? "leaving" : "discarded";
}

export type MaskCellState =
  "none" | "pending" | "read" | "active" | "masked" | "blocked" | "leak";

/**
 * 注意の範囲を表す行列のセル（行 i が列 j の k を読むか）。
 * - none: まだトークンがない
 * - pending: 新しい行・列だが、まだ読んでいない（q·k より前のフェーズ）
 * - read: 以前のステップで読んだ
 * - active: 今のステップで q_t が読んでいる
 * - masked: 因果マスクで塞がれている（上三角の ×）
 * - blocked: 上の行から新しい行への読み込みを、マスクが今まさに塞いでいる
 * - leak: 双方向で、上の行が新しい行を読んでしまう
 */
export function maskCellState(
  i: number,
  j: number,
  step: number,
  phase: number,
  causal: boolean,
): MaskCellState {
  if (i > step || j > step) return "none";
  const scored = phase >= 2;
  if (i === step) return scored ? "active" : "pending";
  if (j <= i) return "read";
  if (causal) return j === step && scored ? "blocked" : "masked";
  if (j < step) return "read";
  return scored ? "leak" : "pending";
}

export type OutputState = "future" | "pending" | "new" | "kept" | "changed";

/**
 * 行 i の出力 h_i（次の層の入力）の状態。因果なら一度作った h_i はそのまま。
 * 双方向では新しい行を読むたびに、上の行の h_i も作り直しになる。
 */
export function outputState(
  i: number,
  step: number,
  phase: number,
  causal: boolean,
): OutputState {
  if (i > step) return "future";
  if (i === step) return phase >= 4 ? "new" : "pending";
  return !causal && phase >= 4 ? "changed" : "kept";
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

// 記事の本文カラムに埋め込むので、レイアウトは画面幅ではなく
// アニメーション自身の幅（コンテナクエリ）で切り替える。
//   ~34rem: q, k, v を 1 ブロックずつ + 注意の範囲 + h
//   34rem~: 入力 → 矢印と「なぜ？」列を足す
//   62rem~: q, k, v を 4 次元のセルに分けて数値を出す
const MID = "@container (min-width: 34rem)";
const WIDE = "@container (min-width: 62rem)";
const BELOW_MID = "@container (width < 34rem)";
const BELOW_WIDE = "@container (width < 62rem)";

const panel = css({
  bg: "bg.surface",
  borderWidth: 1,
  borderColor: "border.default",
  rounded: "xl",
  py: 2,
  px: 1.5,
  [MID]: { px: 3 },
  [WIDE]: { py: 4, px: 4 },
  minW: 0,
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

const primaryButton = css({
  bg: "accent.primary",
  borderColor: "accent.primary",
  color: "bg.surface",
  fontWeight: "bold",
  _hover: { bg: "accent.hover", color: "bg.surface" },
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
  // 幅が足りないときはベクトル 1 本を 1 ブロックで表し、Q / K / V を一度に見せる。
  w: "1.4rem",
  h: 5,
  [MID]: { w: "1.8rem", h: 6 },
  [WIDE]: { w: "2.2rem", h: 7 },
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  fontFamily: "mono",
  fontSize: "2xs",
  rounded: "sm",
  borderWidth: 1,
  color: "text.primary",
  transition: "background, border-color, opacity",
  transitionDuration: "normal",
  fontVariantNumeric: "tabular-nums",
});

const roleCell = {
  q: css({ borderColor: "kvCache.q", bg: "kvCache.q/12" }),
  k: css({ borderColor: "kvCache.k", bg: "kvCache.k/12" }),
  v: css({ borderColor: "kvCache.v", bg: "kvCache.v/12" }),
  x: css({ borderColor: "text.tertiary", bg: "bg.elevated" }),
};

const roleSwatch = {
  q: css({ bg: "kvCache.q" }),
  k: css({ bg: "kvCache.k" }),
  v: css({ bg: "kvCache.v" }),
};

const ghostCell = css({
  borderStyle: "dashed",
  borderColor: "border.default",
  bg: "transparent",
  color: "transparent",
});

const recomputeCell = css({
  borderColor: "kvCache.recompute",
  bg: "kvCache.recompute/15",
});

const noMotion = { _motionReduce: { animation: "none" } } as const;

/** 新しい q が現れる。 */
const qEnter = css({
  animation: "kvCacheQEnter 0.6s ease-out",
  borderWidth: 2,
  ...noMotion,
});

/** 直前の q が消えていく。 */
const qLeave = css({
  animation: "kvCacheQLeave 1s ease-in forwards",
  textDecoration: "line-through",
  ...noMotion,
});

/** k, v がキャッシュに滑り込む。 */
const kvEnter = css({
  animation: "kvCacheKvEnter 0.7s cubic-bezier(0.2, 0.8, 0.2, 1)",
  borderWidth: 2,
  ...noMotion,
});

/** 幅が狭いときは省く列（矢印・「なぜ？」）。 */
const wideOnly = css({ [BELOW_MID]: { display: "none" } });

const badge = css({
  display: "inline-flex",
  alignItems: "center",
  px: 1.5,
  py: 0.5,
  fontSize: "2xs",
  lineHeight: "1.3",
  rounded: "md",
  [WIDE]: { whiteSpace: "nowrap", rounded: "full" },
  borderWidth: 1,
});

const maskCellBase = css({
  w: "0.6rem",
  h: 5,
  [MID]: { w: "0.7rem", h: 6 },
  [WIDE]: { w: "1.1rem", h: 7 },
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  fontSize: "2xs",
  lineHeight: 1,
  overflow: "hidden",
  rounded: "xs",
  transition: "background, border-color, color",
  transitionDuration: "normal",
});

const maskCell: Record<MaskCellState, string> = {
  none: css({}),
  pending: css({
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: "kvCache.q/50",
  }),
  read: css({ bg: "text.tertiary/25" }),
  active: css({ bg: "kvCache.q" }),
  masked: css({ color: "text.tertiary/60", bg: "bg.elevated" }),
  blocked: css({
    color: "kvCache.q",
    fontWeight: "bold",
    borderWidth: 1,
    borderColor: "kvCache.q",
    bg: "bg.surface",
  }),
  leak: css({ bg: "kvCache.recompute" }),
};

const outputChipBase = css({
  w: "1.8rem",
  h: 5,
  [MID]: { h: 6 },
  [WIDE]: { w: "2.2rem", h: 7 },
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  fontSize: "2xs",
  rounded: "sm",
  borderWidth: 1,
  color: "text.primary",
  transition: "background, border-color",
  transitionDuration: "normal",
});

const outputChip: Record<OutputState, string> = {
  future: ghostCell,
  pending: ghostCell,
  new: css({
    borderColor: "accent.primary",
    bg: "accent.muted",
    borderWidth: 2,
  }),
  kept: css({ borderColor: "border.default", bg: "bg.elevated" }),
  changed: recomputeCell,
};

// ---------------------------------------------------------------- parts

/** 注意の範囲の 1 行分（行 i が読む列 j = 1 … n）。 */
function MaskRow({
  i,
  n,
  step,
  phase,
  causal,
  weights,
}: {
  i: number;
  n: number;
  step: number;
  phase: number;
  causal: boolean;
  weights: readonly number[];
}) {
  return (
    <span
      data-mask-row={i}
      className={css({ display: "inline-flex", gap: "1px" })}
    >
      {Array.from({ length: n }, (_, jdx) => {
        const j = jdx + 1;
        const state = maskCellState(i, j, step, phase, causal);
        // softmax 以降は、今読んでいる行の濃さを重みにする
        const opacity =
          state === "active" && phase >= 3
            ? 0.25 + 0.75 * Math.min(1, weights[jdx] * 2)
            : undefined;
        return (
          <span
            key={j}
            data-mask={state}
            className={cx(maskCellBase, maskCell[state])}
            style={opacity === undefined ? undefined : { opacity }}
          >
            {state === "masked" || state === "blocked" ? "×" : ""}
          </span>
        );
      })}
    </span>
  );
}

function Cells({
  values,
  className,
  show = true,
}: {
  values: readonly number[];
  className: string;
  show?: boolean;
}) {
  return (
    <span className={css({ display: "inline-flex", gap: 1 })}>
      {values.map((v, j) => (
        <span
          key={j}
          className={cx(
            cellBase,
            className,
            j > 0 && css({ [BELOW_WIDE]: { display: "none" } }),
          )}
        >
          <span className={css({ [BELOW_WIDE]: { display: "none" } })}>
            {show ? fmt(v, 1) : ""}
          </span>
        </span>
      ))}
    </span>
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
    <div
      role="list"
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
          <div role="listitem" key={tok + i}>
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
          </div>
        );
      })}
    </div>
  );
}

function PhaseIndicator({ phase }: { phase: number }) {
  return (
    <div
      role="list"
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
        <div
          role="listitem"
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
        </div>
      ))}
    </div>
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
  causal: boolean,
): ReactNode {
  const t = step;
  const tri = (t * (t + 1)) / 2;
  if (!causal && t > 1 && phase >= 2) return bidirectionalCaption(t, phase);
  switch (phase) {
    case 0:
      if (!useCache) {
        return (
          <>
            {"キャッシュがないので、"}
            <Sym base="x" sub={1} /> … <Sym base="x" sub={t} />
            {` の ${t} 行すべてから q, k, v を作り直す（オレンジ）。でも上の行の入力は前のステップと同じなので、作り直した k, v も前と同じ値になる。`}
          </>
        );
      }
      if (t === 1) {
        return (
          <>
            {"最初のトークン "}
            <Sym base="x" sub={1} />
            {" から "}
            <Sym base="q" sub={1} />, <Sym base="k" sub={1} />,{" "}
            <Sym base="v" sub={1} />
            {" を作る。どの行の q, k, v も、同じ行の入力 x だけから作られる。"}
          </>
        );
      }
      return (
        <>
          {"新しいトークン "}
          <Sym base="x" sub={t} />
          {" が下に 1 行増え、その行の q, k, v だけを作る。上の行の入力 "}
          <Sym base="x" sub={1} /> … <Sym base="x" sub={t - 1} />
          {
            " は何も変わっていないので、そこから作った k, v も変わらない。だから前のステップの値をそのまま使ってよい。"
          }
          {causal
            ? ""
            : "この層の k, v は入力だけで決まるので、双方向でもここまでは同じ。"}
        </>
      );
    case 1:
      if (!useCache) {
        return `作り直した ${t} 行の K, V を一時的に使う。このステップが終わると捨てられ、次のステップでまた同じ値を作り直す。`;
      }
      return (
        <>
          <Sym base="k" sub={t} />, <Sym base="v" sub={t} />
          {
            " を保存する。この先トークンが何個増えても、この行の入力は変わらないので値も変わらない。"
          }
          <Sym base="q" sub={t} />
          {
            " は保存しない。q を使うのは自分の行の出力を作るときだけで、それはこのステップで終わるから。"
          }
        </>
      );
    case 2:
      if (!useCache) {
        return `プレフィックス全体をフォワードし直すので、過去の q も含めて注意行列の下三角 ${tri} 個を全部計算する。使うのは最終行だけ。`;
      }
      return (
        <>
          <Sym base="q" sub={t} />
          {` が k₁ … k${toSub(t)} を読む（注意の範囲の行 ${t}）。上の行から新しい行 ${t} への読み込みは、因果マスクが × で塞いでいる。上の行が読む範囲は前のステップと同じままになる。`}
        </>
      );
    case 3:
      return (
        <>
          {"スコアに softmax をかけて重み "}
          <Sym base="a" sub="i" />
          {` にする（合計 1）。行 ${t} の色の濃さが重み。上の行は新しい列を読まないので、その重みも前のステップのまま。`}
        </>
      );
    default:
      return (
        <>
          {"保存済みの V を重みで足し合わせて出力 "}
          <Sym base="h" sub={t} /> = Σ <Sym base="a" sub="i" />
          <Sym base="v" sub="i" />
          {
            " を得る。h は次の層の入力で、次の層の k, v はここから作られる。上の行の h は変わらないので、次の層の k, v も保存しておける。"
          }
        </>
      );
  }
}

/** 双方向の注意で、上の行が新しい行を読んでしまうときの説明。 */
function bidirectionalCaption(t: number, phase: number): ReactNode {
  switch (phase) {
    case 2:
      return (
        <>
          <Sym base="q" sub={t} />
          {` が k₁ … k${toSub(t)} を読むだけでなく、マスクがないので上の行の q₁ … q${toSub(t - 1)} も新しい行の `}
          <Sym base="k" sub={t} />
          {" を読む（オレンジ）。だから過去の q も捨てられない。"}
        </>
      );
    case 3:
      return "どの行の softmax にも新しい列の項が加わり、分母が増える。上の行の重みも全部変わる。";
    default:
      return (
        <>
          {"上の行の出力 "}
          <Sym base="h" sub={1} /> … <Sym base="h" sub={t - 1} />
          {
            " も変わる（オレンジ）。この層の k, v は入力 x から作るので変わらないが、h を入力にする次の層の k, v は全部作り直しになる。"
          }
        </>
      );
  }
}

const SUBSCRIPTS = "₀₁₂₃₄₅₆₇₈₉";
function toSub(n: number): string {
  return String(n)
    .split("")
    .map((d) => SUBSCRIPTS[Number(d)])
    .join("");
}

function ColumnHeader({
  role,
  title,
  note,
}: {
  role: "q" | "k" | "v";
  title: string;
  note: string;
}) {
  return (
    <span className={css({ display: "grid", gap: 0.5, pb: 1 })}>
      <span
        className={css({
          display: "inline-flex",
          alignItems: "center",
          gap: 1,
          fontSize: "xs",
          [WIDE]: { gap: 1.5, fontSize: "sm" },
          fontWeight: "bold",
          color: "text.primary",
          whiteSpace: "nowrap",
        })}
      >
        <span
          aria-hidden="true"
          className={cx(
            css({ w: 2.5, h: 2.5, rounded: "sm" }),
            roleSwatch[role],
          )}
        />
        {/* 狭いときは列幅を食わないよう Q / K / V の 1 文字だけにする */}
        <span className={css({ [BELOW_MID]: { display: "none" } })}>
          {title}
        </span>
        <span className={css({ [MID]: { display: "none" } })}>
          {role.toUpperCase()}
        </span>
      </span>
      <span
        className={css({
          fontSize: "2xs",
          color: "text.secondary",
          maxW: "4.5rem",
          lineHeight: "1.3",
          [BELOW_MID]: { display: "none" },
          [WIDE]: { whiteSpace: "nowrap", maxW: "none" },
        })}
      >
        {note}
      </span>
    </span>
  );
}

/**
 * Q / K / V をトークンごとの行で横に並べた表。この可視化の主役。
 *
 * 「なぜ保存してよいか」を形で見せるため、行頭に入力 x_i を置き、そこから
 * 同じ行の q, k, v へ横向きの矢印を引く。行 i の値は行 i の入力だけで
 * 決まる。中央の「注意の範囲」は行 i が読む列 j を示し、因果マスクで
 * 塞がれた上三角に × を置く。右の h_i は行 i の出力（次の層の入力）。
 */
function QkvTable({
  model,
  step,
  phase,
  useCache,
  causal,
  attention,
}: {
  model: ToyModel;
  step: number;
  phase: number;
  useCache: boolean;
  causal: boolean;
  attention: AttentionStep;
}) {
  const n = model.tokens.length;
  const storedRows = phase === 0 ? step - 1 : step;
  const headerNote = css({
    fontSize: "2xs",
    color: "text.secondary",
    whiteSpace: "nowrap",
  });

  return (
    <section
      className={panel}
      aria-label="Q, K, V の表"
      data-testid="qkv-table"
    >
      <div
        className={css({
          fontSize: "xs",
          color: "text.secondary",
          mb: 2,
          px: 1,
        })}
      >
        {"行 i の q, k, v は、同じ行の入力 x"}
        <sub>i</sub>
        {" だけから作られる。"}
        {causal
          ? "注意の範囲は下三角だけで、上の行が下の行を読むことはない（× が因果マスク）。"
          : "双方向では注意の範囲が全体に広がり、上の行も下の行を読む。"}
      </div>
      <div className={css({ overflowX: "auto", pb: 1 })}>
        <div
          className={css({
            display: "grid",
            gridTemplateColumns: "repeat(6, auto)",
            alignItems: "center",
            columnGap: 1,
            rowGap: 0.5,
            [MID]: {
              gridTemplateColumns: "repeat(7, auto) minmax(5rem, 1fr)",
              rowGap: 1,
            },
            [WIDE]: {
              gridTemplateColumns: "repeat(7, auto) minmax(9rem, 1fr)",
              columnGap: 2,
            },
            minW: "min-content",
          })}
        >
          {/* header */}
          <span className={headerNote}>入力 x</span>
          <span className={cx(wideOnly, headerNote)}>× W</span>
          <ColumnHeader
            role="q"
            title="Q"
            note={
              !useCache
                ? "毎回全部作り直す"
                : causal
                  ? "毎ステップ入れ替わる"
                  : "上の行の q も使う"
            }
          />
          <ColumnHeader
            role="k"
            title={useCache ? "K キャッシュ" : "K（作り直し）"}
            note={
              useCache
                ? `保存して再利用（${storedRows} 行）`
                : "毎回全部作り直す"
            }
          />
          <span className={css({ display: "grid", gap: 0.5, pb: 1 })}>
            <span
              className={css({
                fontSize: "xs",
                fontWeight: "bold",
                color: "text.primary",
                whiteSpace: "nowrap",
                [WIDE]: { fontSize: "sm" },
              })}
            >
              注意の範囲
            </span>
            <span
              className={css({
                display: "inline-flex",
                gap: "1px",
                fontSize: "2xs",
                color: "text.tertiary",
              })}
            >
              {Array.from({ length: n }, (_, jdx) => (
                <span
                  key={jdx}
                  className={cx(
                    maskCellBase,
                    css({
                      h: "auto",
                      [MID]: { h: "auto" },
                      [WIDE]: { h: "auto" },
                    }),
                  )}
                >
                  {jdx + 1}
                </span>
              ))}
            </span>
          </span>
          <ColumnHeader
            role="v"
            title={useCache ? "V キャッシュ" : "V（作り直し）"}
            note={
              useCache
                ? `保存して再利用（${storedRows} 行）`
                : "毎回全部作り直す"
            }
          />
          <span
            className={css({
              fontSize: "xs",
              fontWeight: "bold",
              color: "text.primary",
              pb: 1,
              [WIDE]: { fontSize: "sm" },
            })}
          >
            出力
          </span>
          <span className={cx(wideOnly, headerNote)}>なぜ？</span>

          {model.tokens.map((tok, idx) => {
            const i = idx + 1;
            const qs = queryState(i, step, phase, useCache, causal);
            const hs = outputState(i, step, phase, causal);
            const kv = rowState(i, step, phase, useCache);
            const kvVisible = kv !== "future" && kv !== "pending";
            const isCurrent = i === step;
            const arrived = i <= step;

            const qClass =
              qs === "current"
                ? cx(roleCell.q, phase === 0 && qEnter)
                : qs === "leaving"
                  ? cx(roleCell.q, qLeave)
                  : qs === "reused"
                    ? roleCell.q
                    : qs === "recompute"
                      ? recomputeCell
                      : ghostCell;
            const kvClass = (kind: "k" | "v") =>
              kv === "new"
                ? cx(roleCell[kind], phase === 1 && kvEnter)
                : kv === "cached"
                  ? roleCell[kind]
                  : kv === "recompute"
                    ? recomputeCell
                    : ghostCell;

            // 行頭の矢印: このステップで計算しているか
            const arrowActive =
              phase === 0 && (isCurrent || (!useCache && i < step));

            return (
              <div
                key={tok + i}
                data-row={i}
                className={css({ display: "contents" })}
              >
                {/* 入力 x_i（トークン）。一度来たら変わらない */}
                <span
                  key={`x-${i}-${isCurrent && phase === 0}`}
                  className={cx(
                    css({
                      display: "inline-flex",
                      alignItems: "baseline",
                      justifyContent: "flex-end",
                      gap: 1,
                      fontFamily: "mono",
                      fontSize: "2xs",
                      [MID]: { fontSize: "xs" },
                      whiteSpace: "nowrap",
                      px: 1.5,
                      py: 0.5,
                      rounded: "md",
                      borderWidth: 1,
                    }),
                    !arrived
                      ? css({
                          borderStyle: "dashed",
                          borderColor: "border.default",
                          color: "text.tertiary",
                        })
                      : isCurrent
                        ? css({
                            borderColor: "accent.primary",
                            bg: "accent.muted",
                            fontWeight: "bold",
                            color: "text.primary",
                          })
                        : css({
                            borderColor: "border.default",
                            bg: "bg.elevated",
                            color: "text.primary",
                          }),
                    isCurrent &&
                      phase === 0 &&
                      css({ animation: "kvCacheKvEnter 0.6s", ...noMotion }),
                  )}
                >
                  <span
                    className={css({
                      color: "text.tertiary",
                      [BELOW_MID]: { display: "none" },
                    })}
                  >
                    x<sub>{i}</sub>
                  </span>
                  {tok}
                </span>

                {/* x_i → q_i, k_i, v_i */}
                <span
                  aria-hidden="true"
                  className={cx(
                    wideOnly,
                    css({
                      fontFamily: "mono",
                      fontSize: "sm",
                      transition: "color, opacity",
                      transitionDuration: "normal",
                    }),
                    !arrived
                      ? css({ opacity: 0 })
                      : arrowActive
                        ? useCache || isCurrent
                          ? css({
                              color: "accent.primary",
                              fontWeight: "bold",
                            })
                          : css({
                              color: "kvCache.recompute",
                              fontWeight: "bold",
                            })
                        : css({ color: "text.tertiary", opacity: 0.5 }),
                  )}
                >
                  ─▶
                </span>

                {/* Q: key に step を含めて、入れ替わるたびにアニメーションし直す */}
                <span
                  key={`q-${step}-${qs}`}
                  data-q-state={qs}
                  className={cx(
                    css({
                      display: "inline-flex",
                      justifySelf: "start",
                      rounded: "md",
                      p: "2px",
                      transition: "box-shadow",
                      transitionDuration: "normal",
                    }),
                    qs === "current" &&
                      phase === 2 &&
                      css({ boxShadow: "0 0 0 2px var(--colors-kv-cache-q)" }),
                  )}
                >
                  <Cells
                    values={model.queries[idx]}
                    className={qClass}
                    show={qs !== "future" && qs !== "discarded"}
                  />
                </span>

                <span
                  key={`k-${i}-${kv}`}
                  data-kv-state={kv}
                  className={css({
                    display: "inline-flex",
                    justifySelf: "start",
                    p: "2px",
                  })}
                >
                  <Cells
                    values={model.keys[idx]}
                    className={kvClass("k")}
                    show={kvVisible}
                  />
                </span>

                {/* 注意の範囲: 行 i が読む列。上三角の × が因果マスク */}
                <MaskRow
                  i={i}
                  n={n}
                  step={step}
                  phase={phase}
                  causal={causal}
                  weights={attention.weights}
                />

                <span
                  key={`v-${i}-${kv}`}
                  className={css({
                    display: "inline-flex",
                    justifySelf: "start",
                    p: "2px",
                  })}
                >
                  <Cells
                    values={model.values[idx]}
                    className={kvClass("v")}
                    show={kvVisible}
                  />
                </span>

                {/* 出力 h_i: 次の層の入力 */}
                <span
                  key={`h-${i}-${hs}`}
                  data-h-state={hs}
                  className={cx(
                    outputChipBase,
                    outputChip[hs],
                    (hs === "new" || hs === "changed") &&
                      css({
                        animation: "kvCacheQEnter 0.6s ease-out",
                        ...noMotion,
                      }),
                  )}
                >
                  <Sym base="h" sub={i} />
                </span>

                <span className={wideOnly}>
                  <RowNote
                    i={i}
                    step={step}
                    phase={phase}
                    useCache={useCache}
                    causal={causal}
                  />
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

/**
 * 行 i の右端に出す一言。その行の値が「なぜ保存してよいか / なぜ捨てるか」。
 */
export function rowNote(
  i: number,
  step: number,
  phase: number,
  useCache: boolean,
  causal = true,
): string | null {
  if (i > step) return null;
  if (i === step) return useCache && phase >= 1 ? "＋ k, v を保存" : null;
  if (!causal && phase >= 2) {
    return phase >= 4
      ? "h が変わる → 次の層の k, v は作り直し"
      : "新しい行も読む → 重みが変わる";
  }
  if (!useCache) return "作り直しても前回と同じ値";
  switch (phase) {
    case 0:
      return causal && i === step - 1
        ? "入力は同じ → k, v 不変 ／ q は役目終了"
        : "入力は同じ → k, v 不変";
    case 1:
      return `step ${i} で保存したまま`;
    case 2:
    case 3:
      return "新しい行は × で読まない";
    default:
      return "h も前のまま";
  }
}

function RowNote({
  i,
  step,
  phase,
  useCache,
  causal,
}: {
  i: number;
  step: number;
  phase: number;
  useCache: boolean;
  causal: boolean;
}) {
  const note = rowNote(i, step, phase, useCache, causal);
  if (!note) return null;
  const tone =
    !useCache || (!causal && i < step && phase >= 2)
      ? css({ borderColor: "kvCache.recompute", color: "text.secondary" })
      : i === step
        ? css({ borderColor: "kvCache.k", color: "text.primary" })
        : phase === 0
          ? css({ borderColor: "accent.primary", color: "text.primary" })
          : css({ borderColor: "border.default", color: "text.tertiary" });
  return (
    <span
      key={note}
      className={cx(
        badge,
        tone,
        (phase <= 1 || !useCache || !causal) &&
          css({ animation: "fadeIn 0.6s", ...noMotion }),
      )}
    >
      {note}
    </span>
  );
}

/** 計算量はグラフにせず 1 行で示す。 */
function CostSummary({ step, useCache }: { step: number; useCache: boolean }) {
  const strong = css({
    fontWeight: "bold",
    color: "text.primary",
  });
  return (
    <div
      className={css({
        fontSize: "xs",
        color: "text.secondary",
        display: "flex",
        flexWrap: "wrap",
        gap: 1,
        [WIDE]: { gap: 4 },
      })}
    >
      <span>
        {"このステップで計算する k, v："}
        <span className={useCache ? strong : undefined}>
          {`キャッシュあり ${kvProjectionsAt(step, true)} 組`}
        </span>
        {" / "}
        <span className={useCache ? undefined : strong}>
          {`なし ${kvProjectionsAt(step, false)} 組`}
        </span>
      </span>
      <span>
        {"ここまでの累計："}
        <span className={useCache ? strong : undefined}>
          {`${cumulativeKvProjections(step, true)} 組`}
        </span>
        {" / "}
        <span className={useCache ? undefined : strong}>
          {`${cumulativeKvProjections(step, false)} 組`}
        </span>
      </span>
    </div>
  );
}

// ---------------------------------------------------------------- main

export function KvCacheAnimator() {
  const model = useMemo(() => buildToyModel(), []);
  const n = model.tokens.length;
  const lastPos = n * PHASE_COUNT - 1;

  const [pos, setPos] = useState(0);
  const [useCache, setUseCache] = useState(true);
  const [causal, setCausal] = useState(true);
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

  return (
    // 下のレイアウトはこの要素の幅で切り替わる（MID / WIDE）
    <div className={css({ containerType: "inline-size" })}>
      <div
        className={css({
          display: "grid",
          gap: 3,
          p: 2,
          [MID]: { p: 3 },
          [WIDE]: { p: 4 },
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
            className={cx(button, primaryButton)}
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
          <div
            role="group"
            aria-label="注意の向き"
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
              aria-pressed={causal}
              onClick={() => setCausal(true)}
            >
              因果マスク
            </button>
            <button
              type="button"
              className={segment}
              aria-pressed={!causal}
              onClick={() => setCausal(false)}
            >
              双方向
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

        <div
          aria-live="polite"
          className={css({
            fontSize: "sm",
            color: "text.primary",
            bg: "bg.surface",
            borderLeftWidth: 4,
            borderLeftColor:
              useCache && causal ? "accent.primary" : "kvCache.recompute",
            px: 3,
            py: 2,
            rounded: "md",
            minH: "4.5rem",
            lineHeight: "1.7",
          })}
        >
          {phaseCaption(step, phase, useCache, causal)}
        </div>

        <QkvTable
          model={model}
          step={step}
          phase={phase}
          useCache={useCache}
          causal={causal}
          attention={attention}
        />

        <CostSummary step={step} useCache={useCache} />
      </div>
    </div>
  );
}
