import { useMemo, useState } from "react";

import { css } from "@/styled-system/css";

/**
 * SetCoverPlayground — テストスイート最小化の記事用インタラクティブ可視化。
 *
 * テスト×要求の被覆行列の上で、集合被覆に対する貪欲法が
 * 「まだ覆われていない要求を最も多く覆うテスト」を1本ずつ選ぶ過程を
 * ステップ再生する。例は貪欲解（3本）と最適解（2本）が一致しない
 * 古典的なパターンで、「大きく覆うテストを先に取ることが最適とは
 * 限らない」ことを目で見せる。
 *
 * 依存を増やさないため描画は素の HTML テーブル + PandaCSS。
 */

/** 要求の総数（R1..R8）。 */
const REQUIREMENTS = [1, 2, 3, 4, 5, 6, 7, 8] as const;

interface TestCase {
  id: string;
  /** このテストが覆う要求の集合。 */
  covers: readonly number[];
}

/**
 * 通し例の被覆行列。T3 は単独で5件を覆うため貪欲法が最初に選ぶが、
 * 最適解は T1 + T2 の2本であり、T3 は最適解に含まれない。
 */
const TESTS: readonly TestCase[] = [
  { id: "T1", covers: [1, 2, 3, 4] },
  { id: "T2", covers: [5, 6, 7, 8] },
  { id: "T3", covers: [1, 3, 5, 7, 8] },
  { id: "T4", covers: [2, 4] },
  { id: "T5", covers: [6, 8] },
];

/** 最適解（ILP / 全探索で得られる最小被覆）。 */
const OPTIMAL: readonly string[] = ["T1", "T2"];

export interface GreedyStep {
  /** このステップで選択されたテストの id。 */
  testId: string;
  /** このステップで新規に覆われた要求。 */
  newlyCovered: readonly number[];
  /** このステップ終了時点で覆われている要求（累積）。 */
  coveredAfter: readonly number[];
}

/**
 * 貪欲法を実行し、各ステップの選択と被覆の推移を返す純粋関数。
 * 同点の場合は TESTS の並び順（テスト番号の小さい方）を優先する。
 */
export function computeGreedySteps(
  tests: readonly TestCase[],
  requirements: readonly number[],
): GreedyStep[] {
  const steps: GreedyStep[] = [];
  const covered = new Set<number>();
  const chosen = new Set<string>();
  while (covered.size < requirements.length) {
    let best: TestCase | null = null;
    let bestNew: number[] = [];
    for (const t of tests) {
      if (chosen.has(t.id)) continue;
      const fresh = t.covers.filter((r) => !covered.has(r));
      if (fresh.length > bestNew.length) {
        best = t;
        bestNew = fresh;
      }
    }
    if (!best || bestNew.length === 0) break;
    chosen.add(best.id);
    for (const r of bestNew) covered.add(r);
    steps.push({
      testId: best.id,
      newlyCovered: bestNew,
      coveredAfter: requirements.filter((r) => covered.has(r)),
    });
  }
  return steps;
}

const wrapper = css({
  my: 6,
  p: 4,
  borderWidth: 1,
  borderColor: "border.default",
  rounded: "xl",
  bg: "bg.surface",
});

const buttonRow = css({
  display: "flex",
  gap: 2,
  flexWrap: "wrap",
  alignItems: "center",
  my: 3,
});

const button = css({
  px: 3,
  py: 1.5,
  rounded: "md",
  borderWidth: 1,
  borderColor: "border.default",
  bg: "bg.elevated",
  color: "text.primary",
  fontSize: "sm",
  cursor: "pointer",
  _disabled: { opacity: 0.4, cursor: "default" },
});

const tableWrap = css({ overflowX: "auto", my: 3 });

const table = css({
  borderCollapse: "collapse",
  fontSize: "sm",
  "& th, & td": {
    borderWidth: 1,
    borderColor: "border.default",
    px: 2.5,
    py: 1.5,
    textAlign: "center",
    whiteSpace: "nowrap",
  },
});

const summaryGrid = css({
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
  gap: 3,
  mt: 4,
});

const summaryCard = css({
  p: 3,
  rounded: "lg",
  borderWidth: 1,
  borderColor: "border.default",
  bg: "bg.elevated",
});

export function SetCoverPlayground() {
  const steps = useMemo(() => computeGreedySteps(TESTS, REQUIREMENTS), []);
  /** 0 = まだ何も選んでいない状態。steps.length で全ステップ完了。 */
  const [step, setStep] = useState(0);

  const coveredSoFar: ReadonlySet<number> =
    step === 0 ? new Set() : new Set(steps[step - 1].coveredAfter);
  const selectedIds: readonly string[] = steps
    .slice(0, step)
    .map((s) => s.testId);
  const uncovered = REQUIREMENTS.length - coveredSoFar.size;
  const finished = step === steps.length;

  const currentNote =
    step === 0
      ? "まだテストを選んでいません。「次へ」で貪欲法の選択を再生します。"
      : `ステップ ${step}: ${steps[step - 1].testId} を選択しました（新規に覆う要求: ${steps[step - 1].newlyCovered.map((r) => `R${r}`).join(", ")}）。`;

  return (
    <div className={wrapper}>
      <p className={css({ fontWeight: "bold", my: 1 })}>
        貪欲法による集合被覆のステップ再生
      </p>
      <p className={css({ color: "text.secondary", fontSize: "sm", my: 1 })}>
        行がテスト、列が要求（R1〜R8）です。● はそのテストが覆う要求を表します。
        貪欲法は各ステップで「まだ覆われていない要求を最も多く覆うテスト」を
        選びます（同点の場合は番号の小さい方を優先します）。
      </p>

      <div className={tableWrap}>
        <table className={table}>
          <thead>
            <tr>
              <th>テスト</th>
              {REQUIREMENTS.map((r) => (
                <th
                  key={r}
                  style={
                    coveredSoFar.has(r)
                      ? { backgroundColor: "#bbf7d0" }
                      : undefined
                  }
                >
                  R{r}
                </th>
              ))}
              <th>状態</th>
            </tr>
          </thead>
          <tbody>
            {TESTS.map((t) => {
              const isSelected = selectedIds.includes(t.id);
              const isCurrent = step > 0 && steps[step - 1].testId === t.id;
              return (
                <tr
                  key={t.id}
                  style={
                    isSelected ? { backgroundColor: "#fef9c3" } : undefined
                  }
                >
                  <th>{t.id}</th>
                  {REQUIREMENTS.map((r) => {
                    const covers = t.covers.includes(r);
                    const newly =
                      isCurrent && steps[step - 1].newlyCovered.includes(r);
                    return (
                      <td
                        key={r}
                        style={
                          newly
                            ? { backgroundColor: "#86efac", fontWeight: "bold" }
                            : covers && coveredSoFar.has(r)
                              ? { backgroundColor: "#dcfce7" }
                              : undefined
                        }
                      >
                        {covers ? "●" : ""}
                      </td>
                    );
                  })}
                  <td>
                    {isSelected
                      ? `${selectedIds.indexOf(t.id) + 1} 番目に選択`
                      : ""}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <p aria-live="polite" className={css({ my: 2, fontSize: "sm" })}>
        {currentNote}
      </p>
      <p className={css({ my: 1, fontSize: "sm", color: "text.secondary" })}>
        被覆済みの要求: {coveredSoFar.size} / {REQUIREMENTS.length}（未被覆:{" "}
        {uncovered} 件）
      </p>

      <div className={buttonRow}>
        <button
          type="button"
          className={button}
          disabled={step === 0}
          onClick={() => setStep((s) => Math.max(0, s - 1))}
        >
          前へ
        </button>
        <button
          type="button"
          className={button}
          disabled={finished}
          onClick={() => setStep((s) => Math.min(steps.length, s + 1))}
        >
          次へ
        </button>
        <button
          type="button"
          className={button}
          disabled={step === 0}
          onClick={() => setStep(0)}
        >
          リセット
        </button>
        <span className={css({ fontSize: "sm", color: "text.secondary" })}>
          ステップ {step} / {steps.length}
        </span>
      </div>

      {finished && (
        <div className={summaryGrid}>
          <div className={summaryCard}>
            <p className={css({ fontWeight: "bold", my: 1 })}>貪欲解</p>
            <p className={css({ my: 1, fontSize: "sm" })}>
              {selectedIds.join(" + ")} の {selectedIds.length} 本で全要求を
              覆いました。
            </p>
          </div>
          <div className={summaryCard}>
            <p className={css({ fontWeight: "bold", my: 1 })}>最適解</p>
            <p className={css({ my: 1, fontSize: "sm" })}>
              {OPTIMAL.join(" + ")} の {OPTIMAL.length} 本でも全要求を
              覆えます。最初に最も大きく覆う T3 を選んだことが、
              かえって1本多い解につながりました。貪欲法は最適解を 保証しません。
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
