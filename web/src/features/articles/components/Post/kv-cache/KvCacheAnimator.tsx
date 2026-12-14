import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";

import { css, cx } from "@/styled-system/css";

import type { Lang } from "../lang";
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
 * 表は softmax(QKᵀ)V と同じ向きに並べる。行 i は q_i と出力 h_i、列 j は上に
 * 保存した k_j と v_j。交点が q_i · k_j から作る重み a_ij で、行ごとに v の列を
 * 重みで足すと h_i になる。新しいトークンが来ると行が下に 1 本、列が右に
 * 1 本増える。因果マスクは右上の ×（後から来た列を上の行の q は読まない）。
 * 「双方向」に切り替えると × が外れ、新しい列を上の行の q も読んで h_i が
 * 変わる様子を見せる。1 層の k, v は入力 x_j だけで決まるのでどちらでも
 * 変わらないが、h_i を入力にする次の層の k, v は変わってしまう。マスクが
 * 効いているのはこの h_i のところ。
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

/** フェーズ名の多言語表示（ja は PHASES のラベルがそのまま既定）。 */
const PHASE_LABELS: Record<Lang, readonly string[]> = {
  ja: PHASES.map((p) => p.label),
  en: ["Build q, k, v", "Store k, v", "q · k", "softmax", "Weighted sum"],
  es: ["Crear q, k, v", "Guardar k, v", "q · k", "softmax", "Suma ponderada"],
};

/** 1 フェーズあたりの再生時間（ms、速度 1x のとき）。 */
const BASE_INTERVAL = 1600;

const SPEEDS = [0.5, 1, 2] as const;

export type RowState = "future" | "pending" | "new" | "cached" | "recompute";

/** k_i, v_i（i 列目、1 始まり）の状態。 */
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
 * 注意の行列のセル（行 i の q_i が列 j の k_j, v_j を読むか）。
 * - none: まだトークンがない
 * - pending: 新しい行・列だが、まだ読んでいない（q·k より前のフェーズ）
 * - read: 以前のステップで読んだ
 * - active: 今のステップで q_t が読んでいる
 * - masked: 因果マスクで塞がれている（j > i の ×）
 * - blocked: 上の行の q が新しい列の k, v を読むのを、マスクが今まさに塞いでいる
 * - leak: 双方向で、上の行の q が新しい列を読んでしまう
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
//   ~34rem: q, k, v を 1 ブロックずつ
//   34rem~: 入力 → 矢印と「なぜ？」列を足す
//   40rem~: q, k, v を 4 次元のセルに分けて数値を出す
//   54rem~: セルと余白を大きくする
const MID = "@container (min-width: 34rem)";
const WIDE = "@container (min-width: 54rem)";
const BELOW_MID = "@container (width < 34rem)";
// 数値とベクトルの全成分は、セルが小さくなる 40rem から出す。54rem (WIDE) まで
// 隠すと、本文カラムがその幅に届かない一般的なノートPCでは数値が一切見えなかった。
const BELOW_NUMERIC = "@container (width < 40rem)";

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
  w: "1.2rem",
  h: 5,
  [MID]: { w: "1.6rem", h: 6 },
  [WIDE]: { w: "2.3rem", h: 7 },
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

/** q·k / softmax では K を、加重和では V を読む。読む側を枠で強調し、もう一方は薄くする。 */
const readFocus = css({
  outlineWidth: 2,
  outlineStyle: "solid",
  outlineColor: "kvCache.q",
  outlineOffset: 0,
  [WIDE]: { outlineOffset: 1 },
  transition: "opacity 0.3s",
});
const readIdle = css({ opacity: 0.3, transition: "opacity 0.3s" });

/** 今のフェーズが使う式の見出し（a = softmax(…) か h = a·V）。 */
const formulaActive = css({ bg: "kvCache.q/12", rounded: "sm" });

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

/** 注意の行列のセル。幅は上の k, v の列に合わせて伸ばす。 */
const maskCellBase = css({
  h: 5,
  [MID]: { h: 6 },
  [WIDE]: { h: 7 },
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  fontFamily: "mono",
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
  active: css({ bg: "kvCache.q", color: "white" }),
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

/** UI 文字列の多言語辞書。ja が従来の表示そのもの。 */
const STRINGS = {
  ja: {
    tokenAria: "トークン列",
    phaseAria: "ステップ内のフェーズ",
    tableAria: "Q, K, V と注意の表",
    intro:
      "行 i は q と出力 h、列 j は上に保存した k と v。交点は qᵢ · kⱼ から作る重みで、行ごとに上の v を重みで足すと h になる（softmax(QKᵀ/√d)V と同じ向き）。",
    introCausal:
      "右上の × が因果マスクで、上の行の q は後から来た列を読まない。",
    introBidir: "双方向では × がなくなり、上の行の q も後から来た列を読む。",
    inputHeader: "入力 x → k, v",
    cacheTitle: (kind: string) => `${kind} キャッシュ`,
    recomputeTitle: (kind: string) => `${kind}（作り直し）`,
    storedNote: (cols: number) => `保存して再利用（${cols} 列）`,
    recomputeNote: "毎回全部作り直す",
    inputColumn: "入力 x",
    qNoteCausal: "毎ステップ入れ替わる",
    qNoteBidir: "上の行の q も使う",
    weightsHeader: "重み a = softmax(q·k / √d)",
    outputHeader: "出力",
    whyHeader: "なぜ？",
    play: "▶ 再生",
    pause: "⏸ 一時停止",
    prevAria: "1 フェーズ戻る",
    nextAria: "1 フェーズ進む",
    reset: "⟲ リセット",
    modeAria: "モード",
    withCache: "KV キャッシュあり",
    withoutCache: "キャッシュなし",
    directionAria: "注意の向き",
    causalLabel: "因果マスク",
    bidirLabel: "双方向",
    speed: "速度",
    positionAria: "再生位置",
    positionValue: (step: number, phaseIndex: number, label: string) =>
      `ステップ ${step}、フェーズ ${phaseIndex}（${label}）`,
    stepLabel: (step: number, n: number) => `ステップ ${step} / ${n}`,
    costThis: "このステップで計算する k, v：",
    costCumulative: "ここまでの累計：",
    costWith: (n: number) => `キャッシュあり ${n} 組`,
    costWithout: (n: number) => `なし ${n} 組`,
    count: (n: number) => `${n} 組`,
  },
  en: {
    tokenAria: "Token sequence",
    phaseAria: "Phases within a step",
    tableAria: "Table of Q, K, V and attention",
    intro:
      "Row i holds q and the output h; column j holds the k and v stored above. The intersection is the weight made from qᵢ · kⱼ, and adding up the v above with each row's weights gives h (the same orientation as softmax(QKᵀ/√d)V).",
    introCausal:
      "The × in the upper right is the causal mask: the q of the upper rows does not read columns that came later.",
    introBidir:
      "With bidirectional attention the × disappear, and the q of the upper rows also reads columns that came later.",
    inputHeader: "input x → k, v",
    cacheTitle: (kind: string) => `${kind} cache`,
    recomputeTitle: (kind: string) => `${kind} (rebuilt)`,
    storedNote: (cols: number) => `Stored and reused (${cols} columns)`,
    recomputeNote: "Rebuilt from scratch every time",
    inputColumn: "Input x",
    qNoteCausal: "Replaced at every step",
    qNoteBidir: "Also uses the upper rows' q",
    weightsHeader: "weights a = softmax(q·k / √d)",
    outputHeader: "Output",
    whyHeader: "Why?",
    play: "▶ Play",
    pause: "⏸ Pause",
    prevAria: "Back one phase",
    nextAria: "Forward one phase",
    reset: "⟲ Reset",
    modeAria: "Mode",
    withCache: "With KV cache",
    withoutCache: "No cache",
    directionAria: "Attention direction",
    causalLabel: "Causal mask",
    bidirLabel: "Bidirectional",
    speed: "Speed",
    positionAria: "Playback position",
    positionValue: (step: number, phaseIndex: number, label: string) =>
      `Step ${step}, phase ${phaseIndex} (${label})`,
    stepLabel: (step: number, n: number) => `Step ${step} / ${n}`,
    costThis: "k, v computed at this step:",
    costCumulative: "Cumulative so far:",
    costWith: (n: number) => `with cache ${n} pairs`,
    costWithout: (n: number) => `without ${n} pairs`,
    count: (n: number) => `${n} pairs`,
  },
  es: {
    tokenAria: "Secuencia de tokens",
    phaseAria: "Fases dentro de un paso",
    tableAria: "Tabla de Q, K, V y la atención",
    intro:
      "La fila i contiene q y la salida h; la columna j contiene los k y v guardados arriba. La intersección es el peso creado a partir de qᵢ · kⱼ, y sumando los v de arriba con los pesos de cada fila se obtiene h (la misma orientación que softmax(QKᵀ/√d)V).",
    introCausal:
      "La × de la esquina superior derecha es la máscara causal: la q de las filas superiores no lee las columnas que llegaron después.",
    introBidir:
      "Con atención bidireccional las × desaparecen, y la q de las filas superiores también lee las columnas que llegaron después.",
    inputHeader: "entrada x → k, v",
    cacheTitle: (kind: string) => `Caché de ${kind}`,
    recomputeTitle: (kind: string) => `${kind} (reconstruido)`,
    storedNote: (cols: number) => `Guardado y reutilizado (${cols} columnas)`,
    recomputeNote: "Se reconstruye todo cada vez",
    inputColumn: "Entrada x",
    qNoteCausal: "Se sustituye en cada paso",
    qNoteBidir: "También usa las q de las filas superiores",
    weightsHeader: "pesos a = softmax(q·k / √d)",
    outputHeader: "Salida",
    whyHeader: "¿Por qué?",
    play: "▶ Reproducir",
    pause: "⏸ Pausa",
    prevAria: "Retroceder una fase",
    nextAria: "Avanzar una fase",
    reset: "⟲ Reiniciar",
    modeAria: "Modo",
    withCache: "Con caché KV",
    withoutCache: "Sin caché",
    directionAria: "Dirección de la atención",
    causalLabel: "Máscara causal",
    bidirLabel: "Bidireccional",
    speed: "Velocidad",
    positionAria: "Posición de reproducción",
    positionValue: (step: number, phaseIndex: number, label: string) =>
      `Paso ${step}, fase ${phaseIndex} (${label})`,
    stepLabel: (step: number, n: number) => `Paso ${step} / ${n}`,
    costThis: "k, v calculados en este paso:",
    costCumulative: "Acumulado hasta ahora:",
    costWith: (n: number) => `con caché ${n} pares`,
    costWithout: (n: number) => `sin caché ${n} pares`,
    count: (n: number) => `${n} pares`,
  },
} as const;

// ---------------------------------------------------------------- parts

/**
 * 注意の行列の 1 行分（行 i の q_i が、列 j = 1 … n の k_j, v_j を読むか）。
 * セルは表のグリッドに直接並べ、上の k_j, v_j と同じ列に置く。
 */
function MaskCells({
  i,
  n,
  step,
  phase,
  causal,
  attention,
}: {
  i: number;
  n: number;
  step: number;
  phase: number;
  causal: boolean;
  attention: AttentionStep;
}) {
  return (
    <>
      {Array.from({ length: n }, (_, jdx) => {
        const j = jdx + 1;
        const state = maskCellState(i, j, step, phase, causal);
        const active = state === "active";
        // softmax 以降は、q_t の行の濃さを重み a_tj にする
        const opacity =
          active && phase >= 3
            ? 0.3 + 0.7 * Math.min(1, attention.weights[jdx] * 2)
            : undefined;
        const value = !active
          ? ""
          : phase >= 3
            ? fmt(attention.weights[jdx])
            : fmt(attention.scores[jdx], 1);
        return (
          <span
            key={j}
            data-mask={state}
            data-mask-cell={`${i},${j}`}
            className={cx(maskCellBase, maskCell[state])}
            style={opacity === undefined ? undefined : { opacity }}
          >
            {state === "masked" || state === "blocked" ? (
              "×"
            ) : (
              <span className={css({ [BELOW_NUMERIC]: { display: "none" } })}>
                {value}
              </span>
            )}
          </span>
        );
      })}
    </>
  );
}

/**
 * ベクトル 1 本。q は横（行ベクトル）、k, v は縦（Kᵀ, V の列）に並べる。
 * 幅が足りないときは 1 ブロックだけ出す。
 */
function Cells({
  values,
  className,
  show = true,
  vertical = false,
}: {
  values: readonly number[];
  className: string;
  show?: boolean;
  vertical?: boolean;
}) {
  return (
    <span
      className={css({
        display: "inline-flex",
        gap: 1,
        flexDirection: vertical ? "column" : "row",
      })}
    >
      {values.map((v, j) => (
        <span
          key={j}
          className={cx(
            cellBase,
            className,
            vertical && css({ [WIDE]: { h: "1.2rem" } }),
            j > 0 && css({ [BELOW_NUMERIC]: { display: "none" } }),
          )}
        >
          <span className={css({ [BELOW_NUMERIC]: { display: "none" } })}>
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
  lang = "ja",
}: {
  tokens: readonly string[];
  step: number;
  onSelect: (step: number) => void;
  lang?: Lang;
}) {
  return (
    <div
      role="list"
      aria-label={STRINGS[lang].tokenAria}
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

function PhaseIndicator({
  phase,
  lang = "ja",
}: {
  phase: number;
  lang?: Lang;
}) {
  return (
    <div
      role="list"
      aria-label={STRINGS[lang].phaseAria}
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
          {idx + 1}. {PHASE_LABELS[lang][idx]}
        </div>
      ))}
    </div>
  );
}

/*
 * 地の文は JSX テキストではなく文字列リテラルで書く。JSX テキストを
 * 整形ツールが折り返すと、改行が半角スペースとして描画されてしまうため。
 * CAPTIONS は言語ごとの断片集で、ja の断片が従来の文と一致する。
 */
const CAPTIONS = {
  ja: {
    noCacheProject: (t: number) => (
      <>
        {"キャッシュがないので、"}
        <Sym base="x" sub={1} /> … <Sym base="x" sub={t} />
        {` の ${t} 個すべてから q, k, v を作り直す（オレンジ）。でも前からあった入力は前のステップと同じなので、作り直した k, v も前と同じ値になる。`}
      </>
    ),
    firstProject: () => (
      <>
        {"最初のトークン "}
        <Sym base="x" sub={1} />
        {" から "}
        <Sym base="q" sub={1} />, <Sym base="k" sub={1} />,{" "}
        <Sym base="v" sub={1} />
        {
          " を作る。q は行（左）、k と v は列（上）に置く。どれも入力 x₁ だけから作られる。"
        }
      </>
    ),
    newProject: (t: number, causal: boolean) => (
      <>
        {"新しいトークン "}
        <Sym base="x" sub={t} />
        {
          " が来て、q の行が下に 1 本、k, v の列が右に 1 本増える。作るのはこの 1 組だけ。前からある列の k, v は入力 "
        }
        <Sym base="x" sub={1} /> … <Sym base="x" sub={t - 1} />
        {
          " だけから作ったもので、その入力は何も変わっていない。だから前のステップの値をそのまま使ってよい。"
        }
        {causal
          ? ""
          : "この層の k, v は入力だけで決まるので、双方向でもここまでは同じ。"}
      </>
    ),
    noCacheAppend: (t: number) =>
      `作り直した ${t} 列の K, V を一時的に使う。このステップが終わると捨てられ、次のステップでまた同じ値を作り直す。`,
    cacheAppend: (t: number) => (
      <>
        <Sym base="k" sub={t} />, <Sym base="v" sub={t} />
        {
          " を右端の列に保存する。この先トークンが何個増えても、この列の入力は変わらないので値も変わらない。"
        }
        <Sym base="q" sub={t} />
        {
          " は保存しない。q を使うのは自分の行の出力を作るときだけで、それはこのステップで終わるから。"
        }
      </>
    ),
    noCacheScore: (tri: number) =>
      `プレフィックス全体をフォワードし直すので、過去の q も含めて注意行列の下三角 ${tri} 個を全部計算する。使うのは最終行だけ。`,
    cacheScore: (t: number) => (
      <>
        <Sym base="q" sub={t} />
        {t === 1
          ? " が k₁ の列を読む（紫の行、交点が q·k / √d のスコア）。"
          : ` が k₁ … k${toSub(t)} の列を読む（紫の行、交点が q·k / √d のスコア）。新しい列 k${toSub(t)}, v${toSub(t)} を上の行の q₁ … q${toSub(t - 1)} が読む欄は、因果マスクが × で塞いでいる。上の行の q が読む k, v は前のステップと同じなので、その出力 h も変わらない。`}
      </>
    ),
    softmaxCaption: () => (
      <>
        {"スコアに softmax をかけて重み "}
        <Sym base="a" sub="j" />
        {
          " にする（合計 1）。紫の行の濃さが重み。上の行の q は新しい列を読まないので、その重みも前のステップのまま。ここまでは K だけを使い、V は次の加重和で初めて使う。"
        }
      </>
    ),
    outputCaption: (t: number) => (
      <>
        {"紫の行の重みで上の v の列を足し合わせ、行の右端に出力 "}
        <Sym base="h" sub={t} /> = Σ <Sym base="a" sub="j" />
        <Sym base="v" sub="j" />
        {
          " を得る。h は次の層の入力で、次の層の k, v はここから作られる。上の行の h は変わらないので、次の層の k, v も保存しておける。"
        }
      </>
    ),
    bidirScore: (t: number) => (
      <>
        <Sym base="q" sub={t} />
        {` が k₁ … k${toSub(t)} を読むだけでなく、マスクがないので上の行の q₁ … q${toSub(t - 1)} も新しい `}
        <Sym base="k" sub={t} />, <Sym base="v" sub={t} />
        {` の列を読む（列 ${t} のオレンジ）。だから過去の q も捨てられない。`}
      </>
    ),
    bidirSoftmax: () =>
      "どの行の softmax にも新しい列の項が加わり、分母が増える。上の行の重みも全部変わる。",
    bidirOutput: (t: number) => (
      <>
        {"上の行の出力 "}
        <Sym base="h" sub={1} /> … <Sym base="h" sub={t - 1} />
        {
          " も変わる（オレンジ）。この層の k, v は入力 x から作るので変わらないが、h を入力にする次の層の k, v は全部作り直しになる。"
        }
      </>
    ),
  },
  en: {
    noCacheProject: (t: number) => (
      <>
        {"With no cache, "}
        <Sym base="x" sub={1} /> … <Sym base="x" sub={t} />
        {` — q, k, v are rebuilt from all ${t} of them (orange). But the inputs that were already there are the same as in the previous step, so the rebuilt k, v have the same values as before.`}
      </>
    ),
    firstProject: () => (
      <>
        {"From the first token "}
        <Sym base="x" sub={1} />
        {", build "}
        <Sym base="q" sub={1} />, <Sym base="k" sub={1} />,{" "}
        <Sym base="v" sub={1} />
        {
          ". q goes in a row (left), k and v in columns (top). All of them are built from the input x₁ alone."
        }
      </>
    ),
    newProject: (t: number, causal: boolean) => (
      <>
        {"A new token "}
        <Sym base="x" sub={t} />
        {
          " arrives, adding one q row below and one k, v column to the right. Only this one set is built. The k, v of the existing columns were built from the inputs "
        }
        <Sym base="x" sub={1} /> … <Sym base="x" sub={t - 1} />
        {
          " alone, and those inputs have not changed at all. So the values from the previous step can be used as-is."
        }
        {causal
          ? ""
          : "This layer's k, v are determined by the inputs alone, so it is the same up to here even with bidirectional attention."}
      </>
    ),
    noCacheAppend: (t: number) =>
      `The rebuilt ${t} columns of K, V are used temporarily. When this step ends they are discarded, and the same values are rebuilt again at the next step.`,
    cacheAppend: (t: number) => (
      <>
        <Sym base="k" sub={t} />, <Sym base="v" sub={t} />
        {
          " are stored in the rightmost column. However many tokens come later, this column's input never changes, so its values never change either."
        }
        <Sym base="q" sub={t} />
        {
          " is not stored. q is used only to produce its own row's output, and that ends with this step."
        }
      </>
    ),
    noCacheScore: (tri: number) =>
      `The whole prefix is forwarded again, so all ${tri} cells of the lower triangle of the attention matrix, including past q, are computed. Only the last row is used.`,
    cacheScore: (t: number) => (
      <>
        <Sym base="q" sub={t} />
        {t === 1
          ? " reads the column of k₁ (the purple row; the intersections are the q·k / √d scores)."
          : ` reads the columns k₁ … k${toSub(t)} (the purple row; the intersections are the q·k / √d scores). The cells where the upper rows' q₁ … q${toSub(t - 1)} would read the new column k${toSub(t)}, v${toSub(t)} are blocked by the causal mask with a ×. The k, v that the upper rows' q read are the same as in the previous step, so their outputs h do not change either.`}
      </>
    ),
    softmaxCaption: () => (
      <>
        {"Apply softmax to the scores to get the weights "}
        <Sym base="a" sub="j" />
        {
          " (summing to 1). The intensity of the purple row is the weight. The upper rows' q do not read the new column, so their weights also stay as in the previous step. Up to here only K is used; V is first used in the next weighted sum."
        }
      </>
    ),
    outputCaption: (t: number) => (
      <>
        {
          "Add up the v columns above with the weights of the purple row, and get the output "
        }
        <Sym base="h" sub={t} /> = Σ <Sym base="a" sub="j" />
        <Sym base="v" sub="j" />
        {
          " at the right end of the row. h is the next layer's input, and the next layer's k, v are built from it. The upper rows' h do not change, so the next layer's k, v can also be stored."
        }
      </>
    ),
    bidirScore: (t: number) => (
      <>
        <Sym base="q" sub={t} />
        {` reads k₁ … k${toSub(t)}, and with no mask the upper rows' q₁ … q${toSub(t - 1)} also read the new column of `}
        <Sym base="k" sub={t} />, <Sym base="v" sub={t} />
        {` (the orange of column ${t}). So past q cannot be discarded either.`}
      </>
    ),
    bidirSoftmax: () =>
      "A term for the new column is added to every row's softmax, increasing the denominator. All of the upper rows' weights change too.",
    bidirOutput: (t: number) => (
      <>
        {"The upper rows' outputs "}
        <Sym base="h" sub={1} /> … <Sym base="h" sub={t - 1} />
        {
          " also change (orange). This layer's k, v are built from the input x, so they do not change, but the k, v of the next layer, which takes h as input, all have to be rebuilt."
        }
      </>
    ),
  },
  es: {
    noCacheProject: (t: number) => (
      <>
        {"Sin caché, "}
        <Sym base="x" sub={1} /> … <Sym base="x" sub={t} />
        {`: se rehacen q, k, v a partir de los ${t} (naranja). Pero las entradas que ya estaban son las mismas que en el paso anterior, así que los k, v rehechos tienen los mismos valores que antes.`}
      </>
    ),
    firstProject: () => (
      <>
        {"A partir del primer token "}
        <Sym base="x" sub={1} />
        {" se crean "}
        <Sym base="q" sub={1} />, <Sym base="k" sub={1} />,{" "}
        <Sym base="v" sub={1} />
        {
          ". q se coloca en una fila (izquierda) y k y v en columnas (arriba). Todos se crean solo a partir de la entrada x₁."
        }
      </>
    ),
    newProject: (t: number, causal: boolean) => (
      <>
        {"Llega un nuevo token "}
        <Sym base="x" sub={t} />
        {
          " y se añade una fila de q abajo y una columna de k, v a la derecha. Solo se crea este conjunto. Los k, v de las columnas anteriores se crearon solo a partir de las entradas "
        }
        <Sym base="x" sub={1} /> … <Sym base="x" sub={t - 1} />
        {
          " y esas entradas no han cambiado en absoluto. Por eso se pueden usar tal cual los valores del paso anterior."
        }
        {causal
          ? ""
          : "Los k, v de esta capa se determinan solo por las entradas, así que hasta aquí es igual incluso con atención bidireccional."}
      </>
    ),
    noCacheAppend: (t: number) =>
      `Se usan temporalmente las ${t} columnas rehechas de K, V. Cuando termina este paso se descartan, y en el paso siguiente se rehacen los mismos valores.`,
    cacheAppend: (t: number) => (
      <>
        <Sym base="k" sub={t} />, <Sym base="v" sub={t} />
        {
          " se guardan en la columna del extremo derecho. Vengan los tokens que vengan después, la entrada de esta columna no cambia, así que sus valores tampoco cambian."
        }
        <Sym base="q" sub={t} />
        {
          " no se guarda. q solo se usa para producir la salida de su propia fila, y eso termina en este paso."
        }
      </>
    ),
    noCacheScore: (tri: number) =>
      `Se vuelve a propagar todo el prefijo, así que se calculan las ${tri} celdas del triángulo inferior de la matriz de atención, incluidas las q anteriores. Solo se usa la última fila.`,
    cacheScore: (t: number) => (
      <>
        <Sym base="q" sub={t} />
        {t === 1
          ? " lee la columna de k₁ (la fila morada; las intersecciones son las puntuaciones q·k / √d)."
          : ` lee las columnas k₁ … k${toSub(t)} (la fila morada; las intersecciones son las puntuaciones q·k / √d). Las celdas en las que las q₁ … q${toSub(t - 1)} de las filas superiores leerían la nueva columna k${toSub(t)}, v${toSub(t)} están bloqueadas por la máscara causal con una ×. Los k, v que leen las q de las filas superiores son los mismos que en el paso anterior, así que sus salidas h tampoco cambian.`}
      </>
    ),
    softmaxCaption: () => (
      <>
        {"Se aplica softmax a las puntuaciones para obtener los pesos "}
        <Sym base="a" sub="j" />
        {
          " (que suman 1). La intensidad de la fila morada es el peso. Las q de las filas superiores no leen la columna nueva, así que sus pesos también se quedan como en el paso anterior. Hasta aquí solo se usa K; V se usa por primera vez en la siguiente suma ponderada."
        }
      </>
    ),
    outputCaption: (t: number) => (
      <>
        {
          "Se suman las columnas de v de arriba con los pesos de la fila morada y se obtiene la salida "
        }
        <Sym base="h" sub={t} /> = Σ <Sym base="a" sub="j" />
        <Sym base="v" sub="j" />
        {
          " en el extremo derecho de la fila. h es la entrada de la capa siguiente, y los k, v de la capa siguiente se crean a partir de ella. Las h de las filas superiores no cambian, así que los k, v de la capa siguiente también se pueden guardar."
        }
      </>
    ),
    bidirScore: (t: number) => (
      <>
        <Sym base="q" sub={t} />
        {` lee k₁ … k${toSub(t)} y, al no haber máscara, las q₁ … q${toSub(t - 1)} de las filas superiores también leen la nueva columna de `}
        <Sym base="k" sub={t} />, <Sym base="v" sub={t} />
        {` (el naranja de la columna ${t}). Por eso las q anteriores tampoco se pueden descartar.`}
      </>
    ),
    bidirSoftmax: () =>
      "A la softmax de cada fila se le añade un término de la columna nueva y el denominador aumenta. Todos los pesos de las filas superiores cambian también.",
    bidirOutput: (t: number) => (
      <>
        {"Las salidas de las filas superiores "}
        <Sym base="h" sub={1} /> … <Sym base="h" sub={t - 1} />
        {
          " también cambian (naranja). Los k, v de esta capa se crean a partir de la entrada x, así que no cambian, pero los k, v de la capa siguiente, que toma h como entrada, hay que rehacerlos todos."
        }
      </>
    ),
  },
} as const;

function phaseCaption(
  step: number,
  phase: number,
  useCache: boolean,
  causal: boolean,
  lang: Lang = "ja",
): ReactNode {
  const c = CAPTIONS[lang];
  const t = step;
  const tri = (t * (t + 1)) / 2;
  if (!causal && t > 1 && phase >= 2)
    return bidirectionalCaption(t, phase, lang);
  switch (phase) {
    case 0:
      if (!useCache) return c.noCacheProject(t);
      if (t === 1) return c.firstProject();
      return c.newProject(t, causal);
    case 1:
      if (!useCache) return c.noCacheAppend(t);
      return c.cacheAppend(t);
    case 2:
      if (!useCache) return c.noCacheScore(tri);
      return c.cacheScore(t);
    case 3:
      return c.softmaxCaption();
    default:
      return c.outputCaption(t);
  }
}

/** 双方向の注意で、上の行が新しい行を読んでしまうときの説明。 */
function bidirectionalCaption(
  t: number,
  phase: number,
  lang: Lang = "ja",
): ReactNode {
  const c = CAPTIONS[lang];
  switch (phase) {
    case 2:
      return c.bidirScore(t);
    case 3:
      return c.bidirSoftmax();
    default:
      return c.bidirOutput(t);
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
 * Q, K, V と注意の行列を softmax(QKᵀ)V と同じ向きに並べた表。この可視化の主役。
 *
 *   - 行 i: 入力 x_i → q_i（左）、注意の重み a_i·（中央）、出力 h_i（右）
 *   - 列 j: 上に保存した k_j と v_j（縦のベクトル）。見出しの x_j から作る
 *
 * 交点 (i, j) は q_i · k_j から作る重み。行 i の重みで上の v の列を足すと h_i。
 * 因果マスクで塞がれた右上には × を置く。
 */
function QkvTable({
  model,
  step,
  phase,
  useCache,
  causal,
  attention,
  lang = "ja",
}: {
  model: ToyModel;
  step: number;
  phase: number;
  useCache: boolean;
  causal: boolean;
  attention: AttentionStep;
  lang?: Lang;
}) {
  const t = STRINGS[lang];
  // 列数はグリッドの定義（repeat(8, …)）と合わせる。Panda は静的な値しか
  // 抽出できないので、トークン数はここで固定する。
  const n = 8;
  const storedCols = phase === 0 ? step - 1 : step;
  const headerNote = css({
    fontSize: "2xs",
    color: "text.secondary",
    whiteSpace: "nowrap",
  });
  // 上の見出し行で、左側（入力 x・矢印・Q の列）をまとめて使うラベル
  const leftLabel = css({
    gridColumn: "1 / 3",
    [MID]: { gridColumn: "1 / 4" },
    justifySelf: "end",
    textAlign: "right",
  });
  const kvClass = (j: number, kind: "k" | "v") => {
    const kv = rowState(j, step, phase, useCache);
    return kv === "new"
      ? cx(roleCell[kind], phase === 1 && kvEnter)
      : kv === "cached"
        ? roleCell[kind]
        : kv === "recompute"
          ? recomputeCell
          : ghostCell;
  };
  // q·k と softmax は K だけ、加重和は V だけを使う
  const focus: "k" | "v" | null =
    phase === 2 || phase === 3 ? "k" : phase === 4 ? "v" : null;
  const kvFocus = (j: number, kind: "k" | "v") =>
    focus === null || j > step ? undefined : kind === focus ? "read" : "idle";
  const kvVisible = (j: number) => {
    const kv = rowState(j, step, phase, useCache);
    return kv !== "future" && kv !== "pending";
  };

  return (
    <section className={panel} aria-label={t.tableAria} data-testid="qkv-table">
      <div
        className={css({
          fontSize: "xs",
          color: "text.secondary",
          mb: 2,
          px: 1,
        })}
      >
        {t.intro}
        {causal ? t.introCausal : t.introBidir}
      </div>
      <div className={css({ overflowX: "auto", pb: 1 })}>
        <div
          className={css({
            display: "grid",
            // x | Q | 列 1 … n | h
            gridTemplateColumns: "auto auto repeat(8, auto) auto",
            alignItems: "center",
            columnGap: 1,
            rowGap: 0.5,
            minW: "min-content",
            // x | → | Q | 列 1 … n | h | なぜ？
            [MID]: {
              gridTemplateColumns:
                "auto auto auto repeat(8, auto) auto minmax(5rem, 1fr)",
              rowGap: 1,
            },
            [WIDE]: {
              gridTemplateColumns:
                "auto auto auto repeat(8, auto) auto minmax(8rem, 1fr)",
              columnGap: 1.5,
            },
          })}
        >
          {/* 見出し 1: 列 j の入力 x_j。k_j, v_j はここだけから作る */}
          <span className={cx(leftLabel, headerNote)}>{t.inputHeader}</span>
          {model.tokens.map((tok, jdx) => {
            const j = jdx + 1;
            return (
              <span
                key={tok + j}
                title={tok}
                className={cx(
                  css({
                    justifySelf: "center",
                    fontSize: "2xs",
                    lineHeight: 1.2,
                    textAlign: "center",
                    rounded: "sm",
                    px: 0.5,
                  }),
                  j > step
                    ? css({ color: "text.tertiary", opacity: 0.5 })
                    : j === step && phase === 0
                      ? css({
                          color: "text.primary",
                          bg: "accent.muted",
                          fontWeight: "bold",
                        })
                      : css({ color: "text.secondary" }),
                )}
              >
                <Sym base="x" sub={j} />
                <br />↓
              </span>
            );
          })}
          <span />
          <span className={wideOnly} />

          {/* 見出し 2, 3: 保存した k_j, v_j（Kᵀ と V の列） */}
          {(["k", "v"] as const).map((kind) => (
            <div key={kind} className={css({ display: "contents" })}>
              <span className={leftLabel}>
                <ColumnHeader
                  role={kind}
                  title={
                    useCache
                      ? t.cacheTitle(kind.toUpperCase())
                      : t.recomputeTitle(kind.toUpperCase())
                  }
                  note={useCache ? t.storedNote(storedCols) : t.recomputeNote}
                />
              </span>
              {model.tokens.map((tok, jdx) => {
                const j = jdx + 1;
                const kv = rowState(j, step, phase, useCache);
                const f = kvFocus(j, kind);
                return (
                  <span
                    key={`${kind}-${j}-${kv}`}
                    data-kv-state={kind === "k" ? kv : undefined}
                    data-kv-focus={f}
                    className={cx(
                      css({ justifySelf: "center", rounded: "sm" }),
                      f === "read" && readFocus,
                      f === "idle" && readIdle,
                    )}
                  >
                    <Cells
                      vertical
                      values={
                        kind === "k" ? model.keys[jdx] : model.values[jdx]
                      }
                      className={kvClass(j, kind)}
                      show={kvVisible(j)}
                    />
                  </span>
                );
              })}
              <span />
              <span className={wideOnly} />
            </div>
          ))}

          {/* 見出し 4: 行の列名 */}
          <span className={cx(headerNote, css({ pt: 2 }))}>
            {t.inputColumn}
          </span>
          <span className={cx(wideOnly, headerNote, css({ pt: 2 }))}>× W</span>
          <span className={css({ pt: 2 })}>
            <ColumnHeader
              role="q"
              title="Q"
              note={
                !useCache
                  ? t.recomputeNote
                  : causal
                    ? t.qNoteCausal
                    : t.qNoteBidir
              }
            />
          </span>
          <span
            className={cx(
              css({
                gridColumn: "span 8",
                pt: 2,
                pb: 1,
                fontSize: "xs",
                fontWeight: "bold",
                color: "text.primary",
                textAlign: "center",
                borderBottomWidth: 1,
                borderColor: "border.default",
                whiteSpace: "nowrap",
              }),
              focus === "k" && formulaActive,
            )}
          >
            {t.weightsHeader}
          </span>
          <span
            className={cx(
              css({
                pt: 2,
                fontSize: "xs",
                fontWeight: "bold",
                color: "text.primary",
                whiteSpace: "nowrap",
                [WIDE]: { fontSize: "sm" },
              }),
              focus === "v" && formulaActive,
            )}
          >
            {t.outputHeader}
            <span
              className={css({
                display: "block",
                fontFamily: "mono",
                fontWeight: "normal",
                color: "text.secondary",
              })}
            >
              h = a·V
            </span>
          </span>
          <span className={cx(wideOnly, headerNote, css({ pt: 2 }))}>
            {t.whyHeader}
          </span>

          {model.tokens.map((tok, idx) => {
            const i = idx + 1;
            const qs = queryState(i, step, phase, useCache, causal);
            const hs = outputState(i, step, phase, causal);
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

                {/* x_i → q_i */}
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
                          ? css({ color: "accent.primary", fontWeight: "bold" })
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

                {/* 重み a_ij: 行 i の q が列 j の k, v を読むか。× が因果マスク */}
                <MaskCells
                  i={i}
                  n={n}
                  step={step}
                  phase={phase}
                  causal={causal}
                  attention={attention}
                />

                {/* 出力 h_i = Σ_j a_ij v_j: 次の層の入力 */}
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
                    lang={lang}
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
const ROW_NOTES = {
  ja: {
    saveColumn: "＋ k, v を列に保存",
    readsColumns: (step: number) => `k₁ … k${toSub(step)} を読む`,
    outputH: "h を出力",
    hChanges: "h が変わる → 次の層の k, v は作り直し",
    weightsChange: "新しい列も読む → 重みが変わる",
    sameValue: "作り直しても前回と同じ値",
    qDone: "入力は同じ → k, v 不変 ／ q は役目終了",
    kvUnchanged: "入力は同じ → k, v 不変",
    storedAt: (i: number) => `k, v は step ${i} で保存したまま`,
    maskedNew: "新しい列は × で読まない",
    hKept: "h も前のまま",
  },
  en: {
    saveColumn: "+ Save k, v as a column",
    readsColumns: (step: number) => `Reads k₁ … k${toSub(step)}`,
    outputH: "Outputs h",
    hChanges: "h changes → the next layer's k, v are rebuilt",
    weightsChange: "Reads the new column too → the weights change",
    sameValue: "Rebuilt, but the same values as before",
    qDone: "Same input → k, v unchanged / q is done",
    kvUnchanged: "Same input → k, v unchanged",
    storedAt: (i: number) => `k, v stay as stored at step ${i}`,
    maskedNew: "Does not read the new column (×)",
    hKept: "h stays as before too",
  },
  es: {
    saveColumn: "+ Guardar k, v como columna",
    readsColumns: (step: number) => `Lee k₁ … k${toSub(step)}`,
    outputH: "Emite h",
    hChanges: "h cambia → los k, v de la capa siguiente se rehacen",
    weightsChange: "También lee la columna nueva → los pesos cambian",
    sameValue: "Se rehace, pero con los mismos valores que antes",
    qDone: "Misma entrada → k, v sin cambios / q ha terminado",
    kvUnchanged: "Misma entrada → k, v sin cambios",
    storedAt: (i: number) => `k, v se quedan como se guardaron en el paso ${i}`,
    maskedNew: "No lee la columna nueva (×)",
    hKept: "h también se queda como antes",
  },
} as const;

export function rowNote(
  i: number,
  step: number,
  phase: number,
  useCache: boolean,
  causal = true,
  lang: Lang = "ja",
): string | null {
  const t = ROW_NOTES[lang];
  if (i > step) return null;
  const scoring = phase === 2 || phase === 3;
  if (i === step) {
    if (phase === 0) return null;
    if (phase === 1) return useCache ? t.saveColumn : null;
    if (scoring) return t.readsColumns(step);
    return t.outputH;
  }
  if (!causal && phase >= 2) {
    return phase >= 4 ? t.hChanges : t.weightsChange;
  }
  if (!useCache && phase < 2) return t.sameValue;
  switch (phase) {
    case 0:
      return causal && i === step - 1 ? t.qDone : t.kvUnchanged;
    case 1:
      return t.storedAt(i);
    case 2:
    case 3:
      return t.maskedNew;
    default:
      return t.hKept;
  }
}

function RowNote({
  i,
  step,
  phase,
  useCache,
  causal,
  lang = "ja",
}: {
  i: number;
  step: number;
  phase: number;
  useCache: boolean;
  causal: boolean;
  lang?: Lang;
}) {
  const note = rowNote(i, step, phase, useCache, causal, lang);
  if (!note) return null;
  const alarm = !causal && i < step && phase >= 2;
  const tone =
    !useCache || alarm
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
function CostSummary({
  step,
  useCache,
  lang = "ja",
}: {
  step: number;
  useCache: boolean;
  lang?: Lang;
}) {
  const t = STRINGS[lang];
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
        {t.costThis}
        <span className={useCache ? strong : undefined}>
          {t.costWith(kvProjectionsAt(step, true))}
        </span>
        {" / "}
        <span className={useCache ? undefined : strong}>
          {t.costWithout(kvProjectionsAt(step, false))}
        </span>
      </span>
      <span>
        {t.costCumulative}
        <span className={useCache ? strong : undefined}>
          {t.count(cumulativeKvProjections(step, true))}
        </span>
        {" / "}
        <span className={useCache ? undefined : strong}>
          {t.count(cumulativeKvProjections(step, false))}
        </span>
      </span>
    </div>
  );
}

// ---------------------------------------------------------------- main

export function KvCacheAnimator({ lang = "ja" }: { lang?: Lang }) {
  const t = STRINGS[lang];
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

  const advance = useCallback(
    () => setPos((p) => Math.min(p + 1, lastPos)),
    [lastPos],
  );
  // 手動の前後は再生を止める。止めないと、末尾で止まった後に ◀ を押した
  // 瞬間に playing が残っていて自動再生が再開してしまう。
  const forward = useCallback(() => {
    setPlaying(false);
    advance();
  }, [advance]);
  const backward = useCallback(() => {
    setPlaying(false);
    setPos((p) => Math.max(p - 1, 0));
  }, []);

  // 末尾に達したら再生は自然に止まる（state は変えずに派生させる）。
  const isPlaying = playing && pos < lastPos;

  useEffect(() => {
    if (!isPlaying) return;
    const id = window.setTimeout(advance, BASE_INTERVAL / speed);
    return () => window.clearTimeout(id);
  }, [isPlaying, pos, speed, advance]);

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
            {isPlaying ? t.pause : t.play}
          </button>
          <button
            type="button"
            className={button}
            onClick={backward}
            disabled={pos === 0}
            aria-label={t.prevAria}
          >
            ◀
          </button>
          <button
            type="button"
            className={button}
            onClick={forward}
            disabled={pos === lastPos}
            aria-label={t.nextAria}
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
            {t.reset}
          </button>
          <div
            role="group"
            aria-label={t.modeAria}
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
              {t.withCache}
            </button>
            <button
              type="button"
              className={segment}
              aria-pressed={!useCache}
              onClick={() => setUseCache(false)}
            >
              {t.withoutCache}
            </button>
          </div>
          <div
            role="group"
            aria-label={t.directionAria}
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
              {t.causalLabel}
            </button>
            <button
              type="button"
              className={segment}
              aria-pressed={!causal}
              onClick={() => setCausal(false)}
            >
              {t.bidirLabel}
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
            {t.speed}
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
          aria-label={t.positionAria}
          aria-valuetext={t.positionValue(
            step,
            phase + 1,
            PHASE_LABELS[lang][phase],
          )}
          className={css({ w: "full", accentColor: "accent.primary" })}
        />

        <TokenStrip
          tokens={model.tokens}
          step={step}
          lang={lang}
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
            {t.stepLabel(step, n)}
          </span>
          <PhaseIndicator phase={phase} lang={lang} />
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
          {phaseCaption(step, phase, useCache, causal, lang)}
        </div>

        <QkvTable
          model={model}
          step={step}
          phase={phase}
          useCache={useCache}
          causal={causal}
          attention={attention}
          lang={lang}
        />

        <CostSummary step={step} useCache={useCache} lang={lang} />
      </div>
    </div>
  );
}
