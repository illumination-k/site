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
  "future" | "current" | "leaving" | "discarded" | "recompute";

/**
 * Q 列の行 i の状態。Q は現在のトークンの 1 行しか使わない。
 * キャッシュありでは過去の q は捨てられ（直前の 1 行は消えていく様子を
 * 見せる）、キャッシュなしでは使わないのに作り直される。
 */
export function queryState(
  i: number,
  step: number,
  phase: number,
  useCache: boolean,
): QueryState {
  if (i > step) return "future";
  if (i === step) return "current";
  if (!useCache) return "recompute";
  return i === step - 1 && phase === 0 ? "leaving" : "discarded";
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
  py: { base: 2, md: 4 },
  px: { base: 1.5, sm: 3, md: 4 },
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
  // 狭い画面では数値を省いた色ブロックにして、Q / K / V を一画面に収める。
  w: { base: "1.05rem", sm: "2.2rem", md: "2.4rem" },
  h: { base: 5, sm: 7 },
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
  q: css({ borderColor: "gallery.q", bg: "gallery.q/12" }),
  k: css({ borderColor: "gallery.k", bg: "gallery.k/12" }),
  v: css({ borderColor: "gallery.v", bg: "gallery.v/12" }),
  x: css({ borderColor: "text.tertiary", bg: "bg.elevated" }),
};

const roleSwatch = {
  q: css({ bg: "gallery.q" }),
  k: css({ bg: "gallery.k" }),
  v: css({ bg: "gallery.v" }),
};

const ghostCell = css({
  borderStyle: "dashed",
  borderColor: "border.default",
  bg: "transparent",
  color: "transparent",
});

const recomputeCell = css({
  borderColor: "gallery.recompute",
  bg: "gallery.recompute/15",
});

const noMotion = { _motionReduce: { animation: "none" } } as const;

/** 新しい q が現れる。 */
const qEnter = css({
  animation: "galleryQEnter 0.6s ease-out",
  borderWidth: 2,
  ...noMotion,
});

/** 直前の q が消えていく。 */
const qLeave = css({
  animation: "galleryQLeave 1s ease-in forwards",
  textDecoration: "line-through",
  ...noMotion,
});

/** k, v がキャッシュに滑り込む。 */
const kvEnter = css({
  animation: "galleryKvEnter 0.7s cubic-bezier(0.2, 0.8, 0.2, 1)",
  borderWidth: 2,
  ...noMotion,
});

/** 狭い画面では省く列（スコア・重み・状態）。 */
const wideOnly = css({ hideBelow: "sm" });

const badge = css({
  display: "inline-flex",
  alignItems: "center",
  px: 1.5,
  py: 0.5,
  rounded: "full",
  fontSize: "2xs",
  whiteSpace: "nowrap",
  borderWidth: 1,
});

// ---------------------------------------------------------------- parts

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
        <span key={j} className={cx(cellBase, className)}>
          <span className={css({ hideBelow: "sm" })}>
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
          {` が上の行の k₁ … k${toSub(t)} を読みに行く。読むのは下の行から上の行への一方向だけで、上の行が下の行を読むことはない（因果マスク）。だから新しい行が増えても上の行は変わらない。`}
        </>
      );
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
          {"保存済みの V を重み付きで足し合わせて出力 "}
          <Sym base="o" sub={t} /> = Σ <Sym base="a" sub="i" />
          <Sym base="v" sub="i" />
          {" を得る。"}
          {useCache
            ? "キャッシュありでも、なしと完全に同じ値になる。"
            : "結果はキャッシュありと同じだが、計算量が違う。"}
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
          gap: { base: 1, sm: 1.5 },
          fontSize: { base: "xs", sm: "sm" },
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
        {title}
      </span>
      <span
        className={css({
          fontSize: "2xs",
          color: "text.secondary",
          whiteSpace: { base: "normal", sm: "nowrap" },
          maxW: { base: "5.5rem", sm: "none" },
          lineHeight: "1.3",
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
 * 決まる。スコア列には新しい q が上の行を読む上向きの矢印を引く。
 * 読むのは下から上への一方向だけなので、行が増えても上の行は変わらない。
 */
function QkvTable({
  model,
  step,
  phase,
  useCache,
  attention,
}: {
  model: ToyModel;
  step: number;
  phase: number;
  useCache: boolean;
  attention: AttentionStep;
}) {
  const storedRows = phase === 0 ? step - 1 : step;
  const mono = css({
    fontFamily: "mono",
    fontSize: "2xs",
    color: "text.primary",
    fontVariantNumeric: "tabular-nums",
    whiteSpace: "nowrap",
  });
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
      <p
        className={css({
          fontSize: "xs",
          color: "text.secondary",
          mb: 2,
          px: 1,
        })}
      >
        {"行 i の q, k, v は、同じ行の入力 x"}
        <sub>i</sub>
        {
          " だけから作られる。新しい行は上の行を読むが、上の行が下の行を読むことはない。"
        }
      </p>
      <div className={css({ overflowX: "auto", pb: 1 })}>
        <div
          className={css({
            display: "grid",
            gridTemplateColumns: {
              base: "auto auto auto auto",
              sm: "auto auto auto auto minmax(5.5rem, auto) auto minmax(11rem, auto)",
            },
            alignItems: "center",
            columnGap: { base: 1, md: 2.5 },
            rowGap: { base: 0.5, sm: 1 },
            minW: "max-content",
          })}
        >
          {/* header */}
          <span className={headerNote}>入力 x</span>
          <span className={cx(wideOnly, headerNote)}>× W</span>
          <ColumnHeader
            role="q"
            title="Q"
            note={useCache ? "毎ステップ入れ替わる" : "毎回全部作り直す"}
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
          <span className={cx(wideOnly, headerNote)}>
            {phase === 2 ? (
              <>
                {"↑ "}
                <Sym base="q" sub={step} />
                {"·k が上を読む"}
              </>
            ) : phase >= 3 ? (
              "重み a"
            ) : (
              ""
            )}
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
          <span className={cx(wideOnly, headerNote)}>なぜ？</span>

          {model.tokens.map((tok, idx) => {
            const i = idx + 1;
            const qs = queryState(i, step, phase, useCache);
            const kv = rowState(i, step, phase, useCache);
            const kvVisible = kv !== "future" && kv !== "pending";
            const isCurrent = i === step;
            const arrived = i <= step;
            const weight = attention.weights[idx];
            const reading = phase >= 2 && arrived;

            const qClass =
              qs === "current"
                ? cx(roleCell.q, phase === 0 && qEnter)
                : qs === "leaving"
                  ? cx(roleCell.q, qLeave)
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
                      fontSize: { base: "2xs", sm: "xs" },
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
                      css({ animation: "galleryKvEnter 0.6s", ...noMotion }),
                  )}
                >
                  <span
                    className={css({ color: "text.tertiary", hideBelow: "sm" })}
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
                              color: "gallery.recompute",
                              fontWeight: "bold",
                            })
                        : css({ color: "text.tertiary", opacity: 0.5 }),
                  )}
                >
                  ──▶
                </span>

                {/* Q: key に step を含めて、入れ替わるたびにアニメーションし直す */}
                <span
                  key={`q-${step}-${qs}`}
                  data-q-state={qs}
                  className={cx(
                    css({
                      display: "inline-flex",
                      rounded: "md",
                      p: "2px",
                      transition: "box-shadow",
                      transitionDuration: "normal",
                    }),
                    qs === "current" &&
                      phase === 2 &&
                      css({ boxShadow: "0 0 0 2px var(--colors-gallery-q)" }),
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
                  className={css({ display: "inline-flex", p: "2px" })}
                >
                  <Cells
                    values={model.keys[idx]}
                    className={kvClass("k")}
                    show={kvVisible}
                  />
                </span>

                {/* q_t が上の行を読む: 行 1..t を貫く縦線 + スコア / 重み */}
                <span
                  className={cx(
                    wideOnly,
                    mono,
                    css({
                      alignSelf: "stretch",
                      // rowGap の分だけはみ出して、縦線を行間でも途切れさせない
                      my: -0.5,
                      py: 0.5,
                      display: "flex",
                      alignItems: "center",
                      gap: 1.5,
                      pl: 2,
                      borderLeftWidth: 2,
                      borderLeftColor: "transparent",
                      transition: "border-color",
                      transitionDuration: "normal",
                    }),
                    reading && css({ borderLeftColor: "gallery.q" }),
                  )}
                >
                  {reading && i === 1 && (
                    <span className={css({ color: "gallery.q" })}>▲</span>
                  )}
                  {phase === 2 && arrived && (
                    <span
                      className={css({
                        color: "gallery.q",
                        fontWeight: "bold",
                      })}
                    >
                      {fmt(attention.scores[idx])}
                    </span>
                  )}
                  {phase >= 3 && arrived && (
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
                        style={{ width: `${Math.max(weight * 3, 0.15)}rem` }}
                      />
                      {fmt(weight)}
                    </>
                  )}
                </span>

                <span
                  key={`v-${i}-${kv}`}
                  className={css({ display: "inline-flex", p: "2px" })}
                >
                  <Cells
                    values={model.values[idx]}
                    className={kvClass("v")}
                    show={kvVisible}
                  />
                </span>

                <span className={wideOnly}>
                  <RowNote
                    i={i}
                    step={step}
                    phase={phase}
                    useCache={useCache}
                  />
                </span>
              </div>
            );
          })}

          {/* 出力 o_t: 保存済みの V の加重和 */}
          <span
            className={css({
              fontFamily: "mono",
              fontSize: { base: "2xs", sm: "xs" },
              textAlign: "right",
              whiteSpace: "nowrap",
              pt: 1,
            })}
          >
            {"出力 "}
            <Sym base="o" sub={step} />
          </span>
          <span
            className={css({ gridColumn: { base: "2 / 4", sm: "2 / 6" } })}
          />
          <span
            className={css({
              display: "inline-flex",
              p: "2px",
              transition: "opacity",
              transitionDuration: "normal",
            })}
            style={{ opacity: phase >= 4 ? 1 : 0.3 }}
          >
            <Cells
              values={phase >= 4 ? attention.output : Array(DIM).fill(0)}
              className={phase >= 4 ? cx(roleCell.v, kvEnter) : ghostCell}
              show={phase >= 4}
            />
          </span>
          <span
            className={cx(
              wideOnly,
              css({ fontSize: "xs", color: "text.secondary" }),
            )}
          >
            {phase >= 4 ? "= Σ aᵢ vᵢ" : ""}
          </span>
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
): string | null {
  if (i > step) return null;
  if (!useCache) {
    return i < step ? "作り直しても前回と同じ値" : null;
  }
  if (i === step) return phase >= 1 ? "＋ k, v を保存" : null;
  if (phase === 0) {
    return i === step - 1
      ? "入力は同じ → k, v 不変 ／ q は役目終了"
      : "入力は同じ → k, v 不変";
  }
  return `step ${i} で保存したまま`;
}

function RowNote({
  i,
  step,
  phase,
  useCache,
}: {
  i: number;
  step: number;
  phase: number;
  useCache: boolean;
}) {
  const note = rowNote(i, step, phase, useCache);
  if (!note) return null;
  const tone = !useCache
    ? css({ borderColor: "gallery.recompute", color: "text.secondary" })
    : i === step
      ? css({ borderColor: "gallery.k", color: "text.primary" })
      : phase === 0
        ? css({ borderColor: "accent.primary", color: "text.primary" })
        : css({ borderColor: "border.default", color: "text.tertiary" });
  return (
    <span
      key={`${note}-${phase === 0}`}
      className={cx(
        badge,
        tone,
        (phase <= 1 || !useCache) &&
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
    <p
      className={css({
        fontSize: "xs",
        color: "text.secondary",
        display: "flex",
        flexWrap: "wrap",
        gap: { base: 1, md: 4 },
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
    </p>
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

  return (
    <div
      className={css({
        display: "grid",
        gap: 3,
        p: { base: 2, md: 4 },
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

      <QkvTable
        model={model}
        step={step}
        phase={phase}
        useCache={useCache}
        attention={attention}
      />

      <CostSummary step={step} useCache={useCache} />
    </div>
  );
}
