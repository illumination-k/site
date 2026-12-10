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
  w: { base: "1.05rem", sm: "2.3rem", md: "2.6rem" },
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
            {` の ${t} トークンすべてから q, k, v を作り直す（オレンジ）。過去の k, v は前のステップと同じ値で、過去の q はそもそも使わない。`}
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
            {" を作る。キャッシュはまだ空。"}
          </>
        );
      }
      return (
        <>
          {"新しいトークン "}
          <Sym base="x" sub={t} />
          {" だけから "}
          <Sym base="q" sub={t} />, <Sym base="k" sub={t} />,{" "}
          <Sym base="v" sub={t} />
          {" を作る。Q 列では "}
          <Sym base="q" sub={t - 1} />
          {" が消えて "}
          <Sym base="q" sub={t} />
          {` に入れ替わる。K, V 列の ${t - 1} 行は前のステップから残ったまま。`}
        </>
      );
    case 1:
      if (!useCache) {
        return `作り直した ${t} 行の K, V を一時的に使う。このステップが終わると捨てられ、次のステップでまた作り直す。`;
      }
      return (
        <>
          <Sym base="k" sub={t} />, <Sym base="v" sub={t} />
          {` を K, V キャッシュの末尾に保存する（${t} 行目）。`}
          <Sym base="q" sub={t} />
          {" は保存しない。次のステップでは別の q を使うから。"}
        </>
      );
    case 2:
      if (!useCache) {
        return `プレフィックス全体をフォワードし直すので、過去の q も含めて注意行列の下三角 ${tri} 個を全部計算する。使うのは最終行だけ。`;
      }
      return (
        <>
          {"いまの "}
          <Sym base="q" sub={t} />
          {` 1 本を、保存済みの k₁ … k${toSub(t)} の ${t} 本すべてと掛け合わせる：`}
          <Sym base="s" sub="i" /> = <Sym base="q" sub={t} />·
          <Sym base="k" sub="i" /> / √<i>d</i>
          {"。"}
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
  const rowLabel = css({
    fontFamily: "mono",
    fontSize: { base: "2xs", sm: "xs" },
    textAlign: "right",
    whiteSpace: "nowrap",
  });
  const mono = css({
    fontFamily: "mono",
    fontSize: "2xs",
    color: "text.primary",
    fontVariantNumeric: "tabular-nums",
    whiteSpace: "nowrap",
  });

  return (
    <section
      className={panel}
      aria-label="Q, K, V の表"
      data-testid="qkv-table"
    >
      <div className={css({ overflowX: "auto", pb: 1 })}>
        <div
          className={css({
            display: "grid",
            gridTemplateColumns: {
              base: "auto auto auto auto",
              sm: "auto auto auto minmax(3rem, auto) auto minmax(5rem, auto) auto",
            },
            alignItems: "center",
            columnGap: { base: 1.5, md: 3 },
            rowGap: { base: 0.5, sm: 1 },
            minW: "max-content",
          })}
        >
          {/* header */}
          <span />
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
          <span
            className={cx(
              wideOnly,
              css({ fontSize: "xs", color: "text.secondary" }),
            )}
          >
            {phase >= 2 ? (
              <>
                <Sym base="q" sub={step} />·<Sym base="k" sub="i" />
              </>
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
          <span
            className={cx(
              wideOnly,
              css({ fontSize: "xs", color: "text.secondary" }),
            )}
          >
            {phase >= 3 ? "重み a" : ""}
          </span>
          <span className={wideOnly} />

          {model.tokens.map((tok, idx) => {
            const i = idx + 1;
            const qs = queryState(i, step, phase, useCache);
            const kv = rowState(i, step, phase, useCache);
            const kvVisible = kv !== "future" && kv !== "pending";
            const isCurrent = i === step;
            const weight = attention.weights[idx];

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

            return (
              <div
                key={tok + i}
                data-row={i}
                className={css({ display: "contents" })}
              >
                <span
                  className={cx(
                    rowLabel,
                    isCurrent
                      ? css({ fontWeight: "bold", color: "accent.primary" })
                      : i > step && css({ color: "text.tertiary" }),
                  )}
                >
                  {i}:{tok}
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

                <span
                  className={cx(
                    wideOnly,
                    mono,
                    css({ color: "gallery.q", fontWeight: "bold" }),
                  )}
                >
                  {phase >= 2 && i <= step ? fmt(attention.scores[idx]) : ""}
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

                <span
                  className={cx(
                    wideOnly,
                    mono,
                    css({ display: "flex", alignItems: "center", gap: 1.5 }),
                  )}
                >
                  {phase >= 3 && i <= step && (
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
                </span>

                <span className={wideOnly}>
                  <RowBadge
                    qs={qs}
                    kv={kv}
                    i={i}
                    phase={phase}
                    useCache={useCache}
                  />
                </span>
              </div>
            );
          })}

          {/* 出力 o_t: 保存済みの V の加重和 */}
          <span className={cx(rowLabel, css({ pt: 1 }))}>
            {"出力 "}
            <Sym base="o" sub={step} />
          </span>
          <span
            className={css({ gridColumn: { base: "2 / 4", sm: "2 / 5" } })}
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
              css({
                gridColumn: "6 / 8",
                fontSize: "xs",
                color: "text.secondary",
              }),
            )}
          >
            {phase >= 4 ? "= Σ aᵢ vᵢ" : ""}
          </span>
        </div>
      </div>
    </section>
  );
}

function RowBadge({
  qs,
  kv,
  i,
  phase,
  useCache,
}: {
  qs: QueryState;
  kv: RowState;
  i: number;
  phase: number;
  useCache: boolean;
}) {
  if (!useCache && kv === "recompute") {
    return (
      <span
        className={cx(
          badge,
          css({ borderColor: "gallery.recompute", color: "text.secondary" }),
        )}
      >
        q, k, v 再計算
      </span>
    );
  }
  if (kv === "new" && useCache) {
    return (
      <span
        key={`saved-${i}-${phase === 1}`}
        className={cx(
          badge,
          css({ borderColor: "gallery.k", color: "text.primary" }),
          phase === 1 && css({ animation: "fadeIn 0.6s", ...noMotion }),
        )}
      >
        ＋ k, v を保存
      </span>
    );
  }
  if (kv === "cached") {
    return (
      <span
        className={cx(
          badge,
          css({ borderColor: "border.default", color: "text.secondary" }),
        )}
      >
        {qs === "leaving" ? "q を破棄・k, v は保持" : `step ${i} で保存`}
      </span>
    );
  }
  return null;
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
