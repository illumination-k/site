import { useMemo, useState } from "react";

import { css } from "@/styled-system/css";

/**
 * SetCoverPlayground — テストスイート最小化の記事用インタラクティブ可視化。
 *
 * テスト×要求の被覆行列の上で、集合被覆の解法（貪欲法 / HGS / GRE /
 * ILP＝最適解）を切り替えながら、各アルゴリズムがテストを1本ずつ
 * 選んだり除去したりする過程をステップ再生する。例は貪欲解（3本）と
 * 最適解（2本）が一致しない古典的なパターンで、「大きく覆うテストを
 * 先に取ることが最適とは限らない」ことを目で見せる。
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

/** ステップの種類。select=選択、remove=除去（GRE）、explore=探索の提示（ILP）。 */
export type StepKind = "select" | "remove" | "explore";

/**
 * 全アルゴリズム共通のステップ表現。UI の再生（前へ/次へ/リセット、
 * 選択行ハイライト、被覆セル色付け、未被覆数表示）はこの形だけで
 * 駆動できる。
 */
export interface AlgorithmStep {
  kind: StepKind;
  /** このステップで主役となるテスト（選択・除去・探索対象）。 */
  testIds: readonly string[];
  /** このステップで新規に覆われた要求。 */
  newlyCovered: readonly number[];
  /** このステップ終了時点で覆われている要求（累積）。 */
  coveredAfter: readonly number[];
  /** このステップ終了時点で選択済みのテスト（累積、選択順）。 */
  selectedAfter: readonly string[];
  /** このステップ終了時点で除去済みのテスト（累積、GRE 用）。 */
  removedAfter: readonly string[];
  /** 注記文（「ステップ N: 」の接頭辞はコンポーネント側で付ける）。 */
  note: string;
}

function formatReqs(reqs: readonly number[]): string {
  return reqs.map((r) => `R${r}`).join(", ");
}

/**
 * HGS（Harrold–Gupta–Soffa）を実行する純粋関数。
 *
 * 要求を「それを覆うテストの本数（多重度）」でグループ化し、
 * 多重度の小さいグループから順に処理する。各グループでは、
 * そのグループの未マーク要求を最も多く覆うテストを選び（同点の
 * 場合は多重度のより高いグループでの被覆数、それも同点なら
 * テスト番号順でタイブレーク）、選んだテストが覆う要求を
 * すべてマークする。
 *
 * この例では多重度は R1〜R7 が2、R8 だけが3。多重度2のグループで
 * T1 と T3 が4件ずつ覆って同点になるが、タイブレーク（多重度3の
 * R8 の被覆）で T3 が勝って最初に選ばれ、続いて T1、T2 の順に進み、
 * 貪欲法と同じ3本（T3 → T1 → T2）になる。
 */
export function computeHgsSteps(
  tests: readonly TestCase[],
  requirements: readonly number[],
): AlgorithmStep[] {
  const multiplicity = new Map<number, number>(
    requirements.map((r) => [
      r,
      tests.filter((t) => t.covers.includes(r)).length,
    ]),
  );
  /** 多重度の小さいグループから処理する。 */
  const groupValues = [...new Set(multiplicity.values())].sort((a, b) => a - b);
  const steps: AlgorithmStep[] = [];
  const marked = new Set<number>();
  const chosen: string[] = [];
  const chosenSet = new Set<string>();

  for (const g of groupValues) {
    for (;;) {
      const unmarkedInGroup = requirements.filter(
        (r) => multiplicity.get(r) === g && !marked.has(r),
      );
      if (unmarkedInGroup.length === 0) break;
      let best: TestCase | null = null;
      let bestScore = -1;
      let bestTie = -1;
      for (const t of tests) {
        if (chosenSet.has(t.id)) continue;
        const score = t.covers.filter((r) =>
          unmarkedInGroup.includes(r),
        ).length;
        if (score === 0) continue;
        /** タイブレーク: 多重度のより高いグループでの被覆数。 */
        const tie = t.covers.filter(
          (r) => (multiplicity.get(r) ?? 0) > g,
        ).length;
        if (score > bestScore || (score === bestScore && tie > bestTie)) {
          best = t;
          bestScore = score;
          bestTie = tie;
        }
      }
      if (!best) break;
      chosenSet.add(best.id);
      chosen.push(best.id);
      const newly = best.covers.filter((r) => !marked.has(r));
      for (const r of best.covers) marked.add(r);
      steps.push({
        kind: "select",
        testIds: [best.id],
        newlyCovered: newly,
        coveredAfter: requirements.filter((r) => marked.has(r)),
        selectedAfter: [...chosen],
        removedAfter: [],
        note: `${best.id} を選択しました（多重度 ${g} のグループで未マークの要求を最も多く覆うため。新規に覆う要求: ${formatReqs(newly)}）。`,
      });
    }
  }
  return steps;
}

/**
 * GRE（削減規則の反復適用）を実行する純粋関数。
 *
 * 次の2規則を、適用できるものがなくなるまで反復する。各ラウンドでは
 * redundant 除去を essential 確定より先に適用する。
 * - redundant 除去: 被覆集合が他の1本のテストに包含されるテストは、
 *   その1本で代替できるため除去する。
 * - essential 確定: ある要求を残りのうち1本だけが覆う場合、その
 *   テストは必須（essential）として選択を確定する。
 * 規則で決まらない残りには貪欲法を適用する。
 *
 * この例では T4（T1 に包含）と T5（T2 に包含）が除去され、それにより
 * T1・T2 が essential として確定し、最適解の2本で完了する。
 */
export function computeGreSteps(
  tests: readonly TestCase[],
  requirements: readonly number[],
): AlgorithmStep[] {
  const steps: AlgorithmStep[] = [];
  const removed = new Set<string>();
  const chosen: string[] = [];
  const chosenSet = new Set<string>();
  const covered = new Set<number>();

  const remaining = () =>
    tests.filter((t) => !removed.has(t.id) && !chosenSet.has(t.id));
  const snapshot = (
    kind: StepKind,
    testIds: readonly string[],
    newly: readonly number[],
    note: string,
  ): AlgorithmStep => ({
    kind,
    testIds,
    newlyCovered: newly,
    coveredAfter: requirements.filter((r) => covered.has(r)),
    selectedAfter: [...chosen],
    removedAfter: tests.filter((t) => removed.has(t.id)).map((t) => t.id),
    note,
  });

  while (covered.size < requirements.length) {
    /** redundant 除去: 残りの他の1本に包含されるテストを探す。 */
    let removedOne = false;
    for (const t of remaining()) {
      const container = remaining().find(
        (o) => o.id !== t.id && t.covers.every((r) => o.covers.includes(r)),
      );
      if (container) {
        removed.add(t.id);
        steps.push(
          snapshot(
            "remove",
            [t.id],
            [],
            `${t.id} を除去しました（被覆集合が ${container.id} に包含されるため）。`,
          ),
        );
        removedOne = true;
        break;
      }
    }
    if (removedOne) continue;

    /** essential 確定: 未被覆の要求を残りの1本だけが覆う場合。 */
    let determined = false;
    for (const r of requirements) {
      if (covered.has(r)) continue;
      const coverers = remaining().filter((t) => t.covers.includes(r));
      if (coverers.length === 1) {
        const t = coverers[0];
        chosenSet.add(t.id);
        chosen.push(t.id);
        const newly = t.covers.filter((x) => !covered.has(x));
        for (const x of t.covers) covered.add(x);
        steps.push(
          snapshot(
            "select",
            [t.id],
            newly,
            `${t.id} を essential として確定しました（R${r} を覆う残りのテストがこの1本だけのため。新規に覆う要求: ${formatReqs(newly)}）。`,
          ),
        );
        determined = true;
        break;
      }
    }
    if (determined) continue;

    /** 規則で決まらない残りは貪欲法で選ぶ。 */
    let best: TestCase | null = null;
    let bestNew: number[] = [];
    for (const t of remaining()) {
      const fresh = t.covers.filter((r) => !covered.has(r));
      if (fresh.length > bestNew.length) {
        best = t;
        bestNew = fresh;
      }
    }
    if (!best || bestNew.length === 0) break;
    chosenSet.add(best.id);
    chosen.push(best.id);
    for (const r of bestNew) covered.add(r);
    steps.push(
      snapshot(
        "select",
        [best.id],
        bestNew,
        `${best.id} を選択しました（削減規則では決まらないため貪欲法で選択。新規に覆う要求: ${formatReqs(bestNew)}）。`,
      ),
    );
  }
  return steps;
}

/** items から k 個を選ぶ組合せを列挙する。 */
function combinations<T>(items: readonly T[], k: number): T[][] {
  if (k === 0) return [[]];
  if (items.length < k) return [];
  const [head, ...rest] = items;
  return [
    ...combinations(rest, k - 1).map((c) => [head, ...c]),
    ...combinations(rest, k),
  ];
}

/**
 * 最適解の探索を全探索で提示する純粋関数（ILP の等価な提示）。
 *
 * 本数 k = 1, 2, … の順に全組合せを調べ、k 本で全被覆できない間は
 * 「最大でも何件までしか覆えない」ことを示す探索ステップを、
 * 全被覆できる組合せが見つかったら確定ステップを返す。
 */
export function computeIlpSteps(
  tests: readonly TestCase[],
  requirements: readonly number[],
): AlgorithmStep[] {
  const steps: AlgorithmStep[] = [];
  for (let k = 1; k <= tests.length; k++) {
    const combos = combinations(tests, k);
    let bestCombo: readonly TestCase[] = [];
    let bestCover = new Set<number>();
    let found: readonly TestCase[] | null = null;
    for (const combo of combos) {
      const cover = new Set(combo.flatMap((t) => t.covers));
      if (cover.size > bestCover.size) {
        bestCover = cover;
        bestCombo = combo;
      }
      if (requirements.every((r) => cover.has(r))) {
        found = combo;
        break;
      }
    }
    if (!found) {
      const coveredAfter = requirements.filter((r) => bestCover.has(r));
      steps.push({
        kind: "explore",
        testIds: bestCombo.map((t) => t.id),
        newlyCovered: coveredAfter,
        coveredAfter,
        selectedAfter: [],
        removedAfter: [],
        note: `${k} 本では最大でも ${bestCover.size}/${requirements.length} までしか覆えず、全被覆はできません（最大は ${bestCombo.map((t) => t.id).join(" + ")} の ${bestCover.size} 件）。`,
      });
      continue;
    }
    const coveredAfter = [...requirements];
    steps.push({
      kind: "select",
      testIds: found.map((t) => t.id),
      newlyCovered: coveredAfter,
      coveredAfter,
      selectedAfter: found.map((t) => t.id),
      removedAfter: [],
      note: `${k} 本の組合せを探索し、${found.map((t) => t.id).join(" + ")} が全要求を覆うことを確認しました。${k - 1} 本では不可能なため、これが最適解です。`,
    });
    break;
  }
  return steps;
}

/** 貪欲法の GreedyStep 列を共通の AlgorithmStep 列へ変換する。 */
function greedyToAlgorithmSteps(
  greedy: readonly GreedyStep[],
): AlgorithmStep[] {
  const selected: string[] = [];
  return greedy.map((s) => {
    selected.push(s.testId);
    return {
      kind: "select",
      testIds: [s.testId],
      newlyCovered: s.newlyCovered,
      coveredAfter: s.coveredAfter,
      selectedAfter: [...selected],
      removedAfter: [],
      note: `${s.testId} を選択しました（新規に覆う要求: ${formatReqs(s.newlyCovered)}）。`,
    };
  });
}

type AlgorithmId = "greedy" | "hgs" | "gre" | "ilp";

interface AlgorithmInfo {
  id: AlgorithmId;
  /** タブのラベル。 */
  tabLabel: string;
  /** 見出し。 */
  heading: string;
  /** アルゴリズムの説明文。 */
  description: string;
  /** ステップ0（未開始）の注記。 */
  initialNote: string;
  /** 最終サマリ1枚目の見出し。 */
  resultLabel: string;
  /** 最終サマリ2枚目（最適解カード）の補足文。結果が最適解と一致する場合は使わない。 */
  comparisonNote: string;
}

const ALGORITHMS: readonly AlgorithmInfo[] = [
  {
    id: "greedy",
    tabLabel: "貪欲法",
    heading: "貪欲法による集合被覆のステップ再生",
    description:
      "行がテスト、列が要求（R1〜R8）です。● はそのテストが覆う要求を表します。貪欲法は各ステップで「まだ覆われていない要求を最も多く覆うテスト」を選びます（同点の場合は番号の小さい方を優先します）。",
    initialNote:
      "まだテストを選んでいません。「次へ」で貪欲法の選択を再生します。",
    resultLabel: "貪欲解",
    comparisonNote:
      "最初に最も大きく覆う T3 を選んだことが、かえって1本多い解につながりました。貪欲法は最適解を 保証しません。",
  },
  {
    id: "hgs",
    tabLabel: "HGS",
    heading: "HGSによる集合被覆のステップ再生",
    description:
      "HGS（Harrold–Gupta–Soffa）は、要求を「それを覆うテストの本数（多重度）」でグループ化し、多重度の小さいグループから処理します。各グループでは未マークの要求を最も多く覆うテストを選び、そのテストが覆う要求をすべてマークします（同点の場合は多重度のより高いグループでの被覆数、次にテスト番号で決めます）。",
    initialNote:
      "まだテストを選んでいません。「次へ」でHGSの選択を再生します。",
    resultLabel: "HGS解",
    comparisonNote:
      "HGS もこの例では貪欲法と同じく、最適解より1本多い解になりました。",
  },
  {
    id: "gre",
    tabLabel: "GRE",
    heading: "GREによる集合被覆のステップ再生",
    description:
      "GRE は削減規則を反復適用します。被覆集合が他の1本に包含されるテストは redundant として除去し、ある要求を残りのうち1本だけが覆うテストは essential として選択を確定します。規則で決まらない残りには貪欲法を使います。除去されたテストは行がグレーアウトします。",
    initialNote:
      "まだ何も処理していません。「次へ」でGREの削減規則の適用を再生します。",
    resultLabel: "GRE解",
    comparisonNote: "",
  },
  {
    id: "ilp",
    tabLabel: "ILP（最適解）",
    heading: "ILP（最適解）による集合被覆のステップ再生",
    description:
      "本数ごとに全組合せを探索し、最小の被覆が何本かを確定させる過程を再生します。実際のILPソルバはこれを整数線形計画として解きます。全探索はその等価な提示です。",
    initialNote:
      "まだ探索を始めていません。「次へ」で全探索の過程を再生します。",
    resultLabel: "ILP解（最適解）",
    comparisonNote:
      "実際のILPソルバはこれを整数線形計画として解きます。全探索はその等価な提示です。",
  },
];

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

const tabButton = css({
  px: 3,
  py: 1.5,
  rounded: "md",
  borderWidth: 1,
  borderColor: "border.default",
  bg: "bg.surface",
  color: "text.secondary",
  fontSize: "sm",
  cursor: "pointer",
});

const tabButtonActive = css({
  px: 3,
  py: 1.5,
  rounded: "md",
  borderWidth: 1,
  borderColor: "border.default",
  bg: "bg.elevated",
  color: "text.primary",
  fontSize: "sm",
  fontWeight: "bold",
  cursor: "pointer",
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
  const stepsByAlgorithm = useMemo<Record<AlgorithmId, AlgorithmStep[]>>(
    () => ({
      greedy: greedyToAlgorithmSteps(computeGreedySteps(TESTS, REQUIREMENTS)),
      hgs: computeHgsSteps(TESTS, REQUIREMENTS),
      gre: computeGreSteps(TESTS, REQUIREMENTS),
      ilp: computeIlpSteps(TESTS, REQUIREMENTS),
    }),
    [],
  );
  const [algorithm, setAlgorithm] = useState<AlgorithmId>("greedy");
  /** 0 = まだ何も選んでいない状態。steps.length で全ステップ完了。 */
  const [step, setStep] = useState(0);

  const info = ALGORITHMS.find((a) => a.id === algorithm) ?? ALGORITHMS[0];
  const steps = stepsByAlgorithm[algorithm];
  const current: AlgorithmStep | null = step === 0 ? null : steps[step - 1];

  const coveredSoFar: ReadonlySet<number> = new Set(
    current?.coveredAfter ?? [],
  );
  const selectedIds: readonly string[] = current?.selectedAfter ?? [];
  const removedIds: readonly string[] = current?.removedAfter ?? [];
  const uncovered = REQUIREMENTS.length - coveredSoFar.size;
  const finished = step === steps.length;
  const matchesOptimal =
    selectedIds.length === OPTIMAL.length &&
    OPTIMAL.every((id) => selectedIds.includes(id));

  const currentNote = current
    ? `ステップ ${step}: ${current.note}`
    : info.initialNote;

  const switchAlgorithm = (id: AlgorithmId) => {
    setAlgorithm(id);
    setStep(0);
  };

  return (
    <div className={wrapper}>
      <div className={buttonRow} role="tablist" aria-label="アルゴリズム切替">
        {ALGORITHMS.map((a) => (
          <button
            key={a.id}
            type="button"
            role="tab"
            aria-selected={a.id === algorithm}
            className={a.id === algorithm ? tabButtonActive : tabButton}
            onClick={() => switchAlgorithm(a.id)}
          >
            {a.tabLabel}
          </button>
        ))}
      </div>
      <p className={css({ fontWeight: "bold", my: 1 })}>{info.heading}</p>
      <p className={css({ color: "text.secondary", fontSize: "sm", my: 1 })}>
        {info.description}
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
              const isRemoved = removedIds.includes(t.id);
              const isCurrent =
                current !== null && current.testIds.includes(t.id);
              const rowStyle = isRemoved
                ? {
                    color: "#9ca3af",
                    textDecoration: "line-through",
                    opacity: 0.55,
                  }
                : isSelected
                  ? { backgroundColor: "#fef9c3" }
                  : isCurrent
                    ? { backgroundColor: "#e0f2fe" }
                    : undefined;
              return (
                <tr key={t.id} style={rowStyle}>
                  <th>{t.id}</th>
                  {REQUIREMENTS.map((r) => {
                    const covers = t.covers.includes(r);
                    const newly = isCurrent && current.newlyCovered.includes(r);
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
                    {isRemoved
                      ? "除去済み"
                      : isSelected
                        ? `${selectedIds.indexOf(t.id) + 1} 番目に選択`
                        : isCurrent && current.kind === "explore"
                          ? "探索中"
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
            <p className={css({ fontWeight: "bold", my: 1 })}>
              {info.resultLabel}
            </p>
            <p className={css({ my: 1, fontSize: "sm" })}>
              {selectedIds.join(" + ")} の {selectedIds.length} 本で全要求を
              覆いました。
            </p>
          </div>
          <div className={summaryCard}>
            <p className={css({ fontWeight: "bold", my: 1 })}>最適解</p>
            <p className={css({ my: 1, fontSize: "sm" })}>
              {matchesOptimal ? (
                <>
                  {OPTIMAL.join(" + ")} の {OPTIMAL.length} 本が最適解で、
                  この結果と一致します。{info.comparisonNote}
                </>
              ) : (
                <>
                  {OPTIMAL.join(" + ")} の {OPTIMAL.length} 本でも全要求を
                  覆えます。{info.comparisonNote}
                </>
              )}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
