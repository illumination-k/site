import { useState } from "react";

import { css, cx } from "@/styled-system/css";

import type { Lang } from "./lang";

/**
 * A2ADelegationFlow: A2A 入門記事のための、委任フローを段階式に示す図解。
 *
 * クライアントエージェントがサーバエージェントへ仕事を委任してから成果物を
 * 受け取るまでを7ステップ（発見 → 送信 → 受理 → 実行 → 観測 → 聞き返し →
 * 終了）に分け、ステップごとに「誰が動くか」と「その時点で Task がどの状態か」を
 * 示す。Task の状態遷移はサーバ側の責務として描き、クライアントは状態を観測し、
 * 必要に応じて Message で応答する側として描く。
 *
 * 状態チップは状態の種別（進行中 / 中断 / 終端）で色分けし、色だけに頼らないよう
 * 種別名のテキストもチップと詳細パネルの両方に出す。
 *
 * ステップ列は flex-wrap で折り返すため、モバイル幅（360px 程度）でも横スクロール
 * しない。詳細パネルは選択中ステップの情報を省略せずに全て表示する。
 *
 * 依存を増やさないため描画は素の HTML + SVG（矢印の装飾のみ）+ PandaCSS。
 * 文言は現時点で ja のみ。他言語は ja にフォールバックする。
 */

/* ------------------------------------------------------------------ */
/* データ                                                               */
/* ------------------------------------------------------------------ */

export type FlowStepId =
  | "discovery"
  | "send"
  | "accept"
  | "execute"
  | "observe"
  | "input"
  | "complete";

/** この図に登場する Task の状態。 */
export type TaskState =
  "SUBMITTED" | "WORKING" | "INPUT_REQUIRED" | "COMPLETED";

/**
 * 状態の種別。
 *
 * - active: 進行中（サーバが処理を進めている）。
 * - interrupted: 中断（クライアントからの入力や認証を待って一時停止している）。
 * - terminal: 終端（これ以上遷移せず、再開できない）。
 */
export type StateKind = "active" | "interrupted" | "terminal";

/** そのステップで動く主体。 */
export type Actor = "client" | "server" | "both";

export interface FlowBranch {
  /** 方式名。 */
  name: string;
  /** 方式の説明。 */
  description: string;
}

export interface FlowLoopBack {
  /** 戻り先のステップ。 */
  to: readonly FlowStepId[];
  /** ステップ列に添える短い注記。 */
  label: string;
}

export interface FlowStep {
  id: FlowStepId;
  /** 見出し。 */
  title: string;
  actor: Actor;
  /** その時点の Task の状態。Task がまだ無いステップは null。 */
  state: TaskState | null;
  /** 状態の種別。state が null のステップは null。 */
  kind: StateKind | null;
  /** state が null のときに詳細パネルへ出す補足。 */
  stateNote?: string;
  /** 説明。 */
  description: string;
  /** 補足。 */
  note?: string;
  /** 分岐（選択肢）。 */
  branches?: readonly FlowBranch[];
  /** 再開後に戻るステップ。 */
  loopBack?: FlowLoopBack;
}

export const FLOW_STEPS: readonly FlowStep[] = [
  {
    id: "discovery",
    title: "発見",
    actor: "client",
    state: null,
    kind: null,
    stateNote: "Task はまだ作成されていない",
    description:
      "相手の Agent Card を /.well-known/agent-card.json から取得し、提供スキル、認証方式、対応するプロトコルバインディングを確認します。",
  },
  {
    id: "send",
    title: "送信",
    actor: "client",
    state: null,
    kind: null,
    stateNote: "Task はまだ作成されていない",
    description:
      "依頼内容を Message として SendMessage で送ります。身元情報や資格情報は Message 本体ではなく HTTP ヘッダで送信します。",
  },
  {
    id: "accept",
    title: "受理",
    actor: "server",
    state: "SUBMITTED",
    kind: "active",
    description:
      "サーバが Task を作成し、サーバ生成の taskId を割り当てます。SUBMITTED は「提出され受理された」状態です。",
    note: "単純な対話では Task を作成せず、直接 Message で応答する場合もあります。",
  },
  {
    id: "execute",
    title: "実行",
    actor: "server",
    state: "WORKING",
    kind: "active",
    description:
      "サーバ内部で処理を進めます。内部の思考、計画、ツール実装は共有されず、クライアントからは見えません（Opaque Execution）。",
  },
  {
    id: "observe",
    title: "観測",
    actor: "client",
    state: "WORKING",
    kind: "active",
    description: "進捗の受け取り方は3方式あります。",
    branches: [
      { name: "Polling", description: "GetTask で定期的に取得します。" },
      {
        name: "Streaming",
        description:
          "送信時に SendStreamingMessage を使うか、既存の Task には SubscribeToTask でリアルタイムに受信します。",
      },
      {
        name: "Push通知",
        description:
          "クライアントが登録した Webhook へサーバが HTTP POST で通知します。",
      },
    ],
  },
  {
    id: "input",
    title: "聞き返し",
    actor: "both",
    state: "INPUT_REQUIRED",
    kind: "interrupted",
    description:
      "追加情報が必要な場合にだけ現れるステップです。情報が足りないとサーバが判断すると Task は一時停止します。クライアントが同じ taskId への Message で回答すると、同じ Task が再開します。",
    note: "追加の認証が必要な場合は AUTH_REQUIRED（中断）になります。",
    loopBack: {
      to: ["execute", "observe"],
      label: "再開後は 4・5 へ戻る",
    },
  },
  {
    id: "complete",
    title: "終了",
    actor: "both",
    state: "COMPLETED",
    kind: "terminal",
    description:
      "サーバが処理を完了させると Task は COMPLETED になり、クライアントは Task に紐づく Artifact として成果物を受け取ります。終端状態の Task は再開できません。",
    note: "失敗した場合は FAILED、取り消された場合は CANCELED、受理されなかった場合は REJECTED が終端状態になります。",
  },
];

/* ------------------------------------------------------------------ */
/* 文言                                                                 */
/* ------------------------------------------------------------------ */

interface UiStrings {
  groupAria: string;
  stepsAria: string;
  actorLabel: string;
  stateLabel: string;
  noState: string;
  noteLabel: string;
  branchesLabel: string;
  loopBackLabel: string;
  prev: string;
  next: string;
  stepCounter: (current: number, total: number) => string;
  actors: Record<Actor, string>;
  kinds: Record<StateKind, string>;
  /** 戻り先ステップの説明文。 */
  loopBackText: (
    targets: readonly { index: number; title: string }[],
  ) => string;
}

const STRINGS: Partial<Record<Lang, UiStrings>> & { ja: UiStrings } = {
  ja: {
    groupAria: "A2A の委任フロー（段階式の図解）",
    stepsAria: "委任フローのステップ",
    actorLabel: "主体",
    stateLabel: "Task の状態",
    noState: "なし",
    noteLabel: "補足",
    branchesLabel: "3つの方式",
    loopBackLabel: "再開後",
    prev: "前へ",
    next: "次へ",
    stepCounter: (current, total) => `ステップ ${current} / ${total}`,
    actors: {
      client: "クライアント",
      server: "サーバ",
      both: "サーバとクライアント",
    },
    kinds: {
      active: "進行中",
      interrupted: "中断",
      terminal: "終端",
    },
    loopBackText: (targets) =>
      `Task が再開すると、${targets
        .map((t) => `${t.title}（ステップ${t.index + 1}）`)
        .join("と")}に戻ります。`,
  },
};

function stringsFor(lang: Lang): UiStrings {
  return STRINGS[lang] ?? STRINGS.ja;
}

/* ------------------------------------------------------------------ */
/* スタイル                                                             */
/* ------------------------------------------------------------------ */

const wrapper = css({
  my: 6,
  p: 4,
  borderWidth: 1,
  borderColor: "border.default",
  rounded: "xl",
  bg: "bg.surface",
  color: "text.primary",
  fontSize: "sm",
  minW: 0,
});

const focusRing = {
  outline: "2px solid",
  outlineColor: "accent.hover",
  outlineOffset: "2px",
} as const;

const stepList = css({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: 1.5,
  listStyle: "none",
  m: 0,
  p: 0,
});

const stepItem = css({
  display: "flex",
  alignItems: "center",
  gap: 1.5,
  minW: 0,
  maxW: "100%",
});

const stepButton = css({
  display: "flex",
  flexDirection: "column",
  alignItems: "flex-start",
  gap: 1,
  minW: 0,
  maxW: "100%",
  px: 2.5,
  py: 1.5,
  borderWidth: 1,
  borderColor: "border.default",
  rounded: "lg",
  bg: "bg.elevated",
  color: "text.primary",
  textAlign: "left",
  cursor: "pointer",
  transition: "border-color 0.15s, background 0.15s",
  _hover: { borderColor: "accent.primary" },
  _focusVisible: focusRing,
  "&[aria-current='step']": {
    borderColor: "accent.primary",
    bg: "accent.muted",
    boxShadow: "0 0 0 1px var(--colors-accent-primary)",
  },
});

const stepHead = css({
  display: "flex",
  alignItems: "baseline",
  gap: 1,
  fontWeight: "semibold",
});

const stepNumber = css({
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  minW: "1.25rem",
  h: "1.25rem",
  rounded: "full",
  bg: "bg.surface",
  borderWidth: 1,
  borderColor: "border.default",
  fontSize: "xs",
  fontVariantNumeric: "tabular-nums",
});

const stepActor = css({
  fontSize: "xs",
  color: "text.secondary",
});

const chipBase = css({
  display: "inline-flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: 1,
  maxW: "100%",
  px: 1.5,
  py: 0.5,
  rounded: "md",
  fontSize: "xs",
  lineHeight: "tight",
  overflowWrap: "anywhere",
});

const chipState = css({
  fontFamily: "mono",
  fontWeight: "semibold",
});

const chipKind: Record<StateKind, string> = {
  active: css({ bg: "a2aFlow.activeBg", color: "a2aFlow.activeText" }),
  interrupted: css({
    bg: "a2aFlow.interruptedBg",
    color: "a2aFlow.interruptedText",
  }),
  terminal: css({ bg: "a2aFlow.terminalBg", color: "a2aFlow.terminalText" }),
};

const arrow = css({
  flexShrink: 0,
  color: "text.tertiary",
});

const loopBackNote = css({
  display: "inline-flex",
  alignItems: "center",
  gap: 1,
  fontSize: "xs",
  color: "a2aFlow.interruptedText",
  whiteSpace: "nowrap",
});

const detailPanel = css({
  mt: 4,
  p: 4,
  borderWidth: 1,
  borderColor: "border.default",
  rounded: "lg",
  bg: "bg.page",
  minW: 0,
  overflowWrap: "anywhere",
});

const detailTitle = css({
  m: 0,
  fontSize: "md",
  fontWeight: "bold",
});

const detailMeta = css({
  display: "grid",
  gridTemplateColumns: "auto 1fr",
  columnGap: 3,
  rowGap: 1,
  mt: 2,
  mb: 3,
  "& dt": { color: "text.secondary", fontWeight: "semibold" },
  "& dd": { m: 0, minW: 0 },
});

const detailText = css({ m: 0, lineHeight: "relaxed" });

const subHeading = css({
  mt: 3,
  mb: 1,
  fontSize: "xs",
  fontWeight: "semibold",
  color: "text.secondary",
});

const branchList = css({
  display: "grid",
  gridTemplateColumns: { base: "1fr", md: "repeat(3, minmax(0, 1fr))" },
  gap: 2,
  listStyle: "none",
  m: 0,
  p: 0,
});

const branchItem = css({
  p: 2.5,
  borderWidth: 1,
  borderColor: "border.default",
  rounded: "md",
  bg: "bg.surface",
  "& strong": { display: "block", mb: 0.5 },
});

const noteBox = css({
  mt: 3,
  px: 3,
  py: 2,
  borderLeftWidth: 3,
  borderColor: "accent.primary",
  bg: "bg.surface",
  rounded: "sm",
});

const loopBackBox = css({
  mt: 3,
  px: 3,
  py: 2,
  borderLeftWidth: 3,
  borderColor: "a2aFlow.interruptedText",
  bg: "a2aFlow.interruptedBg",
  color: "text.primary",
  rounded: "sm",
  display: "flex",
  alignItems: "flex-start",
  gap: 2,
});

const navRow = css({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 2,
  mt: 3,
});

const navButton = css({
  px: 3,
  py: 1.5,
  borderWidth: 1,
  borderColor: "border.default",
  rounded: "md",
  bg: "bg.elevated",
  color: "text.primary",
  cursor: "pointer",
  _hover: { borderColor: "accent.primary" },
  _focusVisible: focusRing,
  _disabled: {
    opacity: 0.45,
    cursor: "not-allowed",
    _hover: { borderColor: "border.default" },
  },
});

const counter = css({
  color: "text.secondary",
  fontSize: "xs",
  fontVariantNumeric: "tabular-nums",
});

/* ------------------------------------------------------------------ */
/* 部品                                                                 */
/* ------------------------------------------------------------------ */

function StateChip({
  state,
  kind,
  t,
  testId,
}: {
  state: TaskState;
  kind: StateKind;
  t: UiStrings;
  testId: string;
}) {
  return (
    <span
      className={cx(chipBase, chipKind[kind])}
      data-testid={testId}
      data-state-kind={kind}
    >
      <span className={chipState}>{state}</span>
      <span aria-hidden="true">·</span>
      <span>{t.kinds[kind]}</span>
    </span>
  );
}

function ForwardArrow() {
  return (
    <svg
      className={arrow}
      width="14"
      height="14"
      viewBox="0 0 14 14"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M2 7h9M7.5 3.5 11 7l-3.5 3.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ReturnArrow() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 14 14"
      aria-hidden="true"
      focusable="false"
      style={{ flexShrink: 0 }}
    >
      <path
        d="M12 3v3.5a2.5 2.5 0 0 1-2.5 2.5H2.5M5.5 6 2.5 9l3 3"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* 本体                                                                 */
/* ------------------------------------------------------------------ */

export function A2ADelegationFlow({ lang = "ja" }: { lang?: Lang }) {
  const t = stringsFor(lang);
  const steps = FLOW_STEPS;
  const [selected, setSelected] = useState(0);
  const step = steps[selected];

  const loopTargets = step.loopBack
    ? step.loopBack.to.map((id) => {
        const index = steps.findIndex((s) => s.id === id);
        return { index, title: steps[index].title };
      })
    : [];

  return (
    <div className={wrapper} role="group" aria-label={t.groupAria}>
      <ol className={stepList} aria-label={t.stepsAria}>
        {steps.map((s, i) => (
          <li key={s.id} className={stepItem}>
            <button
              type="button"
              className={stepButton}
              data-step-id={s.id}
              aria-current={i === selected ? "step" : undefined}
              onClick={() => setSelected(i)}
            >
              <span className={stepHead}>
                <span className={stepNumber}>{i + 1}</span>
                <span>{s.title}</span>
              </span>
              <span className={stepActor}>{t.actors[s.actor]}</span>
              {s.state && s.kind ? (
                <StateChip
                  state={s.state}
                  kind={s.kind}
                  t={t}
                  testId="a2a-flow-step-chip"
                />
              ) : null}
            </button>
            {s.loopBack ? (
              <span className={loopBackNote} data-testid="a2a-flow-loop-back">
                <ReturnArrow />
                {s.loopBack.label}
              </span>
            ) : null}
            {i < steps.length - 1 ? <ForwardArrow /> : null}
          </li>
        ))}
      </ol>

      <section
        className={detailPanel}
        data-testid="a2a-flow-detail"
        data-step-id={step.id}
        aria-live="polite"
      >
        <h4 className={detailTitle}>
          {selected + 1}. {step.title}
        </h4>
        <dl className={detailMeta}>
          <dt>{t.actorLabel}</dt>
          <dd data-testid="a2a-flow-detail-actor">{t.actors[step.actor]}</dd>
          <dt>{t.stateLabel}</dt>
          <dd data-testid="a2a-flow-detail-state">
            {step.state && step.kind ? (
              <StateChip
                state={step.state}
                kind={step.kind}
                t={t}
                testId="a2a-flow-detail-chip"
              />
            ) : (
              <span>
                {t.noState}
                {step.stateNote ? `（${step.stateNote}）` : null}
              </span>
            )}
          </dd>
        </dl>

        <p className={detailText}>{step.description}</p>

        {step.branches ? (
          <>
            <p className={subHeading}>{t.branchesLabel}</p>
            <ul className={branchList} data-testid="a2a-flow-branches">
              {step.branches.map((b) => (
                <li key={b.name} className={branchItem}>
                  <strong>{b.name}</strong>
                  {b.description}
                </li>
              ))}
            </ul>
          </>
        ) : null}

        {step.note ? (
          <p className={noteBox} data-testid="a2a-flow-detail-note">
            <strong>{t.noteLabel}: </strong>
            {step.note}
          </p>
        ) : null}

        {step.loopBack ? (
          <p className={loopBackBox} data-testid="a2a-flow-detail-loop-back">
            <ReturnArrow />
            <span>{t.loopBackText(loopTargets)}</span>
          </p>
        ) : null}
      </section>

      <div className={navRow}>
        <button
          type="button"
          className={navButton}
          onClick={() => setSelected((i) => Math.max(0, i - 1))}
          disabled={selected === 0}
        >
          ← {t.prev}
        </button>
        <span className={counter} data-testid="a2a-flow-counter">
          {t.stepCounter(selected + 1, steps.length)}
        </span>
        <button
          type="button"
          className={navButton}
          onClick={() => setSelected((i) => Math.min(steps.length - 1, i + 1))}
          disabled={selected === steps.length - 1}
        >
          {t.next} →
        </button>
      </div>
    </div>
  );
}
