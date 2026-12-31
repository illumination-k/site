import { useState } from "react";

import { css, cx } from "@/styled-system/css";

import type { Lang } from "./lang";

/**
 * ApprovalMetricTimeline — 「AIエージェントが書いたコード、コードレビューの
 * 承認は何で置き換わるのか」記事の第1章で使うスイムレーン型タイムライン。
 *
 * 横軸に5期（時間と代表モデルの世代）、縦に5レーン（生成器・検証・メタ・
 * 展開/結果・主体/権限）を取り、各セルに「その期にその種の指標が根拠として
 * どういう状態だったか」を置く。セルをクリック／タップすると、図の下に
 * その期の短い説明を表示する（選択状態はコンポーネント内 state）。
 *
 * 状態は色だけに依存させず、必ずセル内にテキストラベルを表示する。
 * 色は semantic token 経由なのでダークモードにも追従する。
 * 依存を増やさないため描画は素の SVG + PandaCSS。
 */

/* ------------------------------------------------------------------ */
/* モデルのデータ                                                       */
/* ------------------------------------------------------------------ */

export type PeriodId = "p2023" | "p2024" | "p2025h1" | "p2025h2" | "p2026";

export type LaneId =
  "generator" | "verification" | "meta" | "deployment" | "authority";

export type MetricState =
  | "effective"
  | "weakened"
  | "expired"
  | "new"
  | "empty"
  | "premise"
  | "transformed";

export interface TimelinePeriod {
  id: PeriodId;
  /** 時期（見出し1行目）。 */
  label: string;
  /** 代表モデル（見出し2行目）。 */
  models: string;
}

export interface TimelineCell {
  state: MetricState;
  /** クリック時に図の下へ表示する短い説明。 */
  description: string;
}

export interface TimelineLane {
  id: LaneId;
  /** レーン名。 */
  name: string;
  /** レーン名の下に出す補足（代表的な指標）。 */
  sub: string;
  cells: Record<PeriodId, TimelineCell>;
}

export interface StateInfo {
  /** セルに表示する状態ラベル。 */
  label: string;
  /** 凡例に出す意味。 */
  meaning: string;
}

export const PERIOD_IDS: readonly PeriodId[] = [
  "p2023",
  "p2024",
  "p2025h1",
  "p2025h2",
  "p2026",
];

export const STATE_IDS: readonly MetricState[] = [
  "effective",
  "weakened",
  "expired",
  "new",
  "empty",
  "premise",
  "transformed",
];

export const PERIODS: readonly TimelinePeriod[] = [
  { id: "p2023", label: "2023", models: "GPT-4／Claude 2" },
  { id: "p2024", label: "2024", models: "GPT-4o／Claude 3.5" },
  { id: "p2025h1", label: "2025前半", models: "Claude 3.7／o3" },
  { id: "p2025h2", label: "2025後半", models: "GPT-5／Claude 4系" },
  { id: "p2026", label: "2026", models: "フロンティア" },
];

export const STATES: Record<MetricState, StateInfo> = {
  effective: { label: "有効", meaning: "根拠として機能" },
  weakened: { label: "弱体化", meaning: "飽和・限界が見え始める" },
  expired: { label: "失効", meaning: "根拠にならない" },
  new: { label: "新規", meaning: "この期に登場" },
  empty: { label: "空", meaning: "実測が存在しない" },
  premise: { label: "前提", meaning: "当然の前提だった" },
  transformed: { label: "変質", meaning: "指標の意味や形が変わる" },
};

export const LANES: readonly TimelineLane[] = [
  {
    id: "generator",
    name: "生成器の指標",
    sub: "PR数・体感・ベンチマーク",
    cells: {
      p2023: {
        state: "effective",
        description: "生成量とベンチマークが進捗の代理指標だった",
      },
      p2024: {
        state: "effective",
        description: "SWE-bench等のベンチマークがモデル比較の中心",
      },
      p2025h1: {
        state: "weakened",
        description: "ベンチマークの飽和が進む。自律時間の測定（METR）が始まる",
      },
      p2025h2: {
        state: "expired",
        description:
          "METRのRCTで体感と実測の乖離を実証。量と体感は根拠にならない",
      },
      p2026: {
        state: "expired",
        description: "生成量は下流への入力圧としてのみ意味を持つ",
      },
    },
  },
  {
    id: "verification",
    name: "検証・1階",
    sub: "テスト通過・レビュー",
    cells: {
      p2023: {
        state: "effective",
        description: "テスト通過と人のレビューが品質の根拠",
      },
      p2024: { state: "effective", description: "AIレビューの導入が始まる" },
      p2025h1: {
        state: "weakened",
        description: "生成量の増加で人のレビュー帯域が飽和し始める（AIDev）",
      },
      p2025h2: {
        state: "weakened",
        description:
          "AIレビューの検出率の不足（c-CRAB 32.1%）。通過率単独は失効",
      },
      p2026: {
        state: "weakened",
        description: "検証自体は残るが、単独では根拠にならない",
      },
    },
  },
  {
    id: "meta",
    name: "メタ・2階",
    sub: "検証器を測る",
    cells: {
      p2023: { state: "empty", description: "存在しない" },
      p2024: { state: "empty", description: "存在しない" },
      p2025h1: {
        state: "new",
        description: "監視可能性の測定が始まる（Baker et al.）",
      },
      p2025h2: {
        state: "new",
        description:
          "ゲート回避率（ImpossibleBench）とmutation score（Meta ACH）が登場",
      },
      p2026: {
        state: "new",
        description: "根拠の重心がここへ移る。ただし本番実測はまだ薄い",
      },
    },
  },
  {
    id: "deployment",
    name: "展開・結果",
    sub: "DORA・本番指標",
    cells: {
      p2023: {
        state: "effective",
        description: "DORA 4指標で結果を測る枠組みが確立",
      },
      p2024: {
        state: "effective",
        description: "DORAにAI導入の調査が加わる",
      },
      p2025h1: { state: "effective", description: "4指標での測定は継続" },
      p2025h2: {
        state: "transformed",
        description: "DORA 2025でAI導入と不安定性の相関。ただし相関分析",
      },
      p2026: {
        state: "empty",
        description: "自律デプロイ・自律修復の本番実測は公表なし",
      },
    },
  },
  {
    id: "authority",
    name: "主体・権限",
    sub: "承認・職務分離",
    cells: {
      p2023: { state: "premise", description: "人の承認が当然の前提" },
      p2024: {
        state: "premise",
        description: "人の承認が前提のまま生成量が増える",
      },
      p2025h1: {
        state: "weakened",
        description: "承認がボトルネックとして顕在化",
      },
      p2025h2: {
        state: "transformed",
        description: "リスク階層つきの承認撤廃が当事者実践に（Anthropic）",
      },
      p2026: {
        state: "transformed",
        description: "当事者実践が蓄積するが、根拠は自己申告のまま",
      },
    },
  },
];

/* ------------------------------------------------------------------ */
/* 多言語表示（ja は上の定数がそのまま既定）                                */
/* ------------------------------------------------------------------ */

type OtherLang = Exclude<Lang, "ja">;

const PERIOD_TEXT: Record<
  OtherLang,
  Record<PeriodId, { label: string; models: string }>
> = {
  en: {
    p2023: { label: "2023", models: "GPT-4 / Claude 2" },
    p2024: { label: "2024", models: "GPT-4o / Claude 3.5" },
    p2025h1: { label: "Early 2025", models: "Claude 3.7 / o3" },
    p2025h2: { label: "Late 2025", models: "GPT-5 / Claude 4" },
    p2026: { label: "2026", models: "Frontier" },
  },
  es: {
    p2023: { label: "2023", models: "GPT-4 / Claude 2" },
    p2024: { label: "2024", models: "GPT-4o / Claude 3.5" },
    p2025h1: { label: "2025 (1.er sem.)", models: "Claude 3.7 / o3" },
    p2025h2: { label: "2025 (2.º sem.)", models: "GPT-5 / Claude 4" },
    p2026: { label: "2026", models: "Frontera" },
  },
};

const STATE_TEXT: Record<OtherLang, Record<MetricState, StateInfo>> = {
  en: {
    effective: { label: "Effective", meaning: "works as evidence" },
    weakened: {
      label: "Weakening",
      meaning: "saturation and limits begin to show",
    },
    expired: { label: "Expired", meaning: "no longer evidence" },
    new: { label: "New", meaning: "appears in this period" },
    empty: { label: "Empty", meaning: "no measurements exist" },
    premise: { label: "Premise", meaning: "taken for granted" },
    transformed: {
      label: "Transformed",
      meaning: "the metric changes meaning or form",
    },
  },
  es: {
    effective: { label: "Vigente", meaning: "funciona como evidencia" },
    weakened: {
      label: "Debilitado",
      meaning: "empiezan a verse la saturación y los límites",
    },
    expired: { label: "Caducado", meaning: "ya no sirve de evidencia" },
    new: { label: "Nuevo", meaning: "aparece en este periodo" },
    empty: { label: "Vacío", meaning: "no existen mediciones" },
    premise: { label: "Premisa", meaning: "se daba por supuesto" },
    transformed: {
      label: "Transformado",
      meaning: "la métrica cambia de sentido o de forma",
    },
  },
};

const LANE_TEXT: Record<
  OtherLang,
  Record<
    LaneId,
    { name: string; sub: string; descriptions: Record<PeriodId, string> }
  >
> = {
  en: {
    generator: {
      name: "Generator metrics",
      sub: "PRs · feel · benchmarks",
      descriptions: {
        p2023: "Output volume and benchmarks served as proxies for progress",
        p2024: "Benchmarks such as SWE-bench were central to comparing models",
        p2025h1:
          "Benchmarks saturate. Measuring autonomous task length (METR) begins",
        p2025h2:
          "METR's RCT demonstrates the gap between perceived and measured speed. Volume and perception are no longer evidence",
        p2026:
          "Output volume matters only as input pressure on downstream stages",
      },
    },
    verification: {
      name: "Verification · L1",
      sub: "Tests passing · review",
      descriptions: {
        p2023: "Passing tests and human review were the evidence of quality",
        p2024: "AI review starts being adopted",
        p2025h1:
          "Growing output starts to saturate human review bandwidth (AIDev)",
        p2025h2:
          "AI review's detection rate falls short (c-CRAB 32.1%). Pass rate alone has expired",
        p2026: "Verification remains, but is not evidence on its own",
      },
    },
    meta: {
      name: "Meta · L2",
      sub: "Measuring verifiers",
      descriptions: {
        p2023: "Did not exist",
        p2024: "Did not exist",
        p2025h1: "Measuring monitorability begins (Baker et al.)",
        p2025h2:
          "Gate-evasion rate (ImpossibleBench) and mutation score (Meta ACH) appear",
        p2026:
          "The center of gravity of evidence shifts here, but production measurements are still thin",
      },
    },
    deployment: {
      name: "Deploy & outcomes",
      sub: "DORA · production",
      descriptions: {
        p2023:
          "The DORA four key metrics establish a framework for measuring outcomes",
        p2024: "DORA adds research on AI adoption",
        p2025h1: "Measurement with the four metrics continues",
        p2025h2:
          "DORA 2025 finds a correlation between AI adoption and instability, but only as a correlational analysis",
        p2026:
          "No published production measurements of autonomous deployment or remediation",
      },
    },
    authority: {
      name: "Actor & authority",
      sub: "Approval · SoD",
      descriptions: {
        p2023: "Human approval was taken for granted",
        p2024: "Output grows while human approval remains the premise",
        p2025h1: "Approval surfaces as the bottleneck",
        p2025h2:
          "Removing approval with risk tiers becomes a first-party practice (Anthropic)",
        p2026:
          "First-party practice accumulates, but the evidence remains self-reported",
      },
    },
  },
  es: {
    generator: {
      name: "Métricas del generador",
      sub: "PR · percepción · benchmarks",
      descriptions: {
        p2023:
          "El volumen generado y los benchmarks servían como indicadores indirectos del progreso",
        p2024:
          "Benchmarks como SWE-bench eran el eje de la comparación entre modelos",
        p2025h1:
          "Los benchmarks se saturan. Comienza la medición del tiempo de trabajo autónomo (METR)",
        p2025h2:
          "El ECA de METR demuestra la brecha entre la percepción y la medición. Ni el volumen ni la percepción sirven de evidencia",
        p2026:
          "El volumen generado solo importa como presión de entrada sobre las etapas posteriores",
      },
    },
    verification: {
      name: "Verificación · N1",
      sub: "Pruebas · revisión",
      descriptions: {
        p2023:
          "Pasar las pruebas y la revisión humana eran la evidencia de calidad",
        p2024: "Empieza la adopción de la revisión por IA",
        p2025h1:
          "El aumento del volumen empieza a saturar la capacidad de revisión humana (AIDev)",
        p2025h2:
          "La tasa de detección de la revisión por IA es insuficiente (c-CRAB 32,1 %). La tasa de aprobación por sí sola ha caducado",
        p2026:
          "La verificación sigue existiendo, pero por sí sola no es evidencia",
      },
    },
    meta: {
      name: "Meta · N2",
      sub: "Medir los verificadores",
      descriptions: {
        p2023: "No existía",
        p2024: "No existía",
        p2025h1: "Comienza la medición de la monitorizabilidad (Baker et al.)",
        p2025h2:
          "Aparecen la tasa de evasión de compuertas (ImpossibleBench) y el mutation score (Meta ACH)",
        p2026:
          "El centro de gravedad de la evidencia se desplaza aquí, aunque las mediciones en producción siguen siendo escasas",
      },
    },
    deployment: {
      name: "Despliegue y resultados",
      sub: "DORA · producción",
      descriptions: {
        p2023:
          "Las cuatro métricas clave de DORA establecen un marco para medir resultados",
        p2024: "DORA incorpora la investigación sobre la adopción de IA",
        p2025h1: "Continúa la medición con las cuatro métricas",
        p2025h2:
          "DORA 2025 encuentra una correlación entre la adopción de IA y la inestabilidad, aunque es un análisis correlacional",
        p2026:
          "No hay mediciones publicadas en producción del despliegue ni de la corrección autónomos",
      },
    },
    authority: {
      name: "Actor y autoridad",
      sub: "Aprobación · separación",
      descriptions: {
        p2023: "La aprobación humana se daba por supuesta",
        p2024:
          "El volumen crece mientras la aprobación humana sigue siendo la premisa",
        p2025h1: "La aprobación se revela como el cuello de botella",
        p2025h2:
          "Eliminar la aprobación con niveles de riesgo pasa a ser práctica de los propios actores (Anthropic)",
        p2026:
          "La práctica de los propios actores se acumula, pero la evidencia sigue siendo autodeclarada",
      },
    },
  },
};

const STRINGS: Record<
  Lang,
  {
    groupAria: string;
    svgAria: string;
    legendAria: string;
    hint: string;
    /** 詳細欄の見出し（レーン × 期）。 */
    heading: (lane: string, period: TimelinePeriod) => string;
  }
> = {
  ja: {
    groupAria:
      "承認の根拠となる指標の状態を、時期とモデルの世代ごとに並べたタイムライン",
    svgAria: "指標カテゴリ（縦）と時期（横）のタイムライン",
    legendAria: "状態の凡例",
    hint: "セルをクリック／タップすると、その期の説明がここに表示されます。",
    heading: (lane, p) => `${lane} × ${p.label}（${p.models}）`,
  },
  en: {
    groupAria:
      "Timeline of the state of the metrics behind approval, by period and model generation",
    svgAria: "Timeline of metric categories (rows) and periods (columns)",
    legendAria: "Legend of states",
    hint: "Click or tap a cell to show its explanation here.",
    heading: (lane, p) => `${lane} × ${p.label} (${p.models})`,
  },
  es: {
    groupAria:
      "Línea temporal del estado de las métricas que respaldan la aprobación, por periodo y generación de modelos",
    svgAria:
      "Línea temporal de categorías de métricas (filas) y periodos (columnas)",
    legendAria: "Leyenda de estados",
    hint: "Haz clic o toca una celda para ver aquí su explicación.",
    heading: (lane, p) => `${lane} × ${p.label} (${p.models})`,
  },
};

export function periodsFor(lang: Lang): readonly TimelinePeriod[] {
  if (lang === "ja") return PERIODS;
  const text = PERIOD_TEXT[lang];
  return PERIODS.map((p) => ({ ...p, ...text[p.id] }));
}

export function statesFor(lang: Lang): Record<MetricState, StateInfo> {
  return lang === "ja" ? STATES : STATE_TEXT[lang];
}

export function lanesFor(lang: Lang): readonly TimelineLane[] {
  if (lang === "ja") return LANES;
  const text = LANE_TEXT[lang];
  return LANES.map((lane) => {
    const tr = text[lane.id];
    const cells = Object.fromEntries(
      PERIOD_IDS.map((pid) => [
        pid,
        { ...lane.cells[pid], description: tr.descriptions[pid] },
      ]),
    ) as Record<PeriodId, TimelineCell>;
    return { ...lane, name: tr.name, sub: tr.sub, cells };
  });
}

/* ------------------------------------------------------------------ */
/* レイアウト                                                           */
/* ------------------------------------------------------------------ */

const LANE_W = 180;
const COL_W = 124;
const HEADER_H = 52;
const ROW_H = 58;
const PAD = 8;
const CELL_GAP = 3;
const VIEW_W = LANE_W + PERIOD_IDS.length * COL_W + PAD;
const VIEW_H = HEADER_H + LANES.length * ROW_H + PAD;

/** セルの矩形（期 i・レーン j）。 */
export function cellRect(
  periodIndex: number,
  laneIndex: number,
): { x: number; y: number; width: number; height: number } {
  return {
    x: LANE_W + periodIndex * COL_W + CELL_GAP,
    y: HEADER_H + laneIndex * ROW_H + CELL_GAP + 1,
    width: COL_W - CELL_GAP * 2,
    height: ROW_H - (CELL_GAP + 1) * 2,
  };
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
});

const scroller = css({ overflowX: "auto" });

const svgStyle = css({
  display: "block",
  width: "100%",
  height: "auto",
  // 狭い画面では viewBox で縮小し、文字が潰れる手前で横スクロールに切り替える。
  minWidth: "560px",
  maxWidth: `${VIEW_W}px`,
  mx: "auto",
  userSelect: "none",
});

const headerYear = css({
  fill: "text.primary",
  fontSize: "13px",
  fontWeight: "bold",
});

const headerModels = css({ fill: "text.secondary", fontSize: "10.5px" });

const laneName = css({
  fill: "text.primary",
  fontSize: "12.5px",
  fontWeight: "bold",
});

const laneSub = css({ fill: "text.secondary", fontSize: "10.5px" });

const gridLine = css({ stroke: "border.default", strokeWidth: 1 });

const timeArrow = css({ fill: "text.tertiary" });

const cellGroup = css({
  cursor: "pointer",
  outline: "none",
  "&:hover rect": { strokeWidth: 2.5 },
  "&:focus-visible rect": {
    stroke: "accent.primary",
    strokeWidth: 3,
  },
});

const cellSelected = css({
  stroke: "accent.primary",
  strokeWidth: 3,
});

const cellLabel = css({ fontSize: "13px", fontWeight: "bold" });

/**
 * 状態ごとの塗り・枠・文字色。色は補助で、区別は必ずラベルで行う。
 * 「空」と「失効」は線種（破線）でも区別する。
 */
const STATE_STYLE: Record<
  MetricState,
  { rect: string; text: string; dash?: string }
> = {
  effective: {
    rect: css({ fill: "accent.muted", stroke: "accent.primary" }),
    text: css({ fill: "accent.hover" }),
  },
  weakened: {
    rect: css({ fill: "warning.bg", stroke: "warning.text" }),
    text: css({ fill: "warning.text" }),
  },
  expired: {
    rect: css({ fill: "bg.elevated", stroke: "text.tertiary" }),
    text: css({ fill: "text.secondary" }),
    dash: "6 3",
  },
  new: {
    rect: css({ fill: "aiGenerated.bg", stroke: "aiGenerated.text" }),
    text: css({ fill: "aiGenerated.text" }),
  },
  empty: {
    rect: css({ fill: "bg.surface", stroke: "text.tertiary" }),
    text: css({ fill: "text.tertiary" }),
    dash: "2 3",
  },
  premise: {
    rect: css({ fill: "draft.bg", stroke: "draft.text" }),
    text: css({ fill: "draft.text" }),
  },
  transformed: {
    rect: css({ fill: "bg.surface", stroke: "kvCache.recompute" }),
    text: css({ fill: "text.primary" }),
  },
};

const cellRectBase = css({ strokeWidth: 1.5 });

const legendList = css({
  display: "flex",
  flexWrap: "wrap",
  gap: 3,
  mt: 3,
  p: 0,
  listStyle: "none",
  fontSize: "xs",
  color: "text.secondary",
});

const legendItem = css({
  display: "inline-flex",
  alignItems: "center",
  gap: 1.5,
});

const legendLabel = css({ fontWeight: "bold", color: "text.primary" });

const detailBox = css({
  mt: 3,
  p: 3,
  rounded: "lg",
  bg: "bg.elevated",
  fontSize: "sm",
  color: "text.primary",
  minH: "4.5em",
});

const detailHeading = css({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: 2,
  fontWeight: "bold",
});

const stateBadge = css({
  display: "inline-block",
  px: 2,
  rounded: "full",
  borderWidth: 1,
  fontSize: "xs",
  fontWeight: "bold",
  bg: "bg.surface",
  color: "text.primary",
});

const detailText = css({ mt: 1, color: "text.secondary" });

const hintText = css({ color: "text.tertiary" });

/* ------------------------------------------------------------------ */
/* 描画                                                                 */
/* ------------------------------------------------------------------ */

function StateSwatch({ state }: { state: MetricState }) {
  const s = STATE_STYLE[state];
  return (
    <svg width="22" height="14" aria-hidden="true">
      <rect
        x="1"
        y="1"
        width="20"
        height="12"
        rx="3"
        className={cx(cellRectBase, s.rect)}
        strokeDasharray={s.dash}
      />
    </svg>
  );
}

type CellKey = `${LaneId}-${PeriodId}`;

export function ApprovalMetricTimeline({ lang = "ja" }: { lang?: Lang }) {
  const t = STRINGS[lang];
  const periods = periodsFor(lang);
  const lanes = lanesFor(lang);
  const states = statesFor(lang);
  const [selected, setSelected] = useState<CellKey | null>(null);

  const toggle = (key: CellKey) =>
    setSelected((cur) => (cur === key ? null : key));

  const selectedLane = selected
    ? lanes.find((l) => selected.startsWith(`${l.id}-`))
    : undefined;
  const selectedPeriod =
    selected && selectedLane
      ? periods.find((p) => selected === `${selectedLane.id}-${p.id}`)
      : undefined;
  const selectedCell =
    selectedLane && selectedPeriod
      ? selectedLane.cells[selectedPeriod.id]
      : undefined;

  return (
    <div className={wrapper} role="group" aria-label={t.groupAria}>
      <div className={scroller}>
        <svg
          className={svgStyle}
          viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
          role="group"
          aria-label={t.svgAria}
        >
          <defs>
            <marker
              id="approval-metric-timeline-arrow"
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto"
            >
              <path d="M 0 0 L 10 5 L 0 10 z" className={timeArrow} />
            </marker>
          </defs>

          {/* 時間の向きを示す矢印（見出しの上端） */}
          <line
            x1={LANE_W + CELL_GAP}
            y1={4}
            x2={VIEW_W - PAD}
            y2={4}
            className={gridLine}
            markerEnd="url(#approval-metric-timeline-arrow)"
          />

          {periods.map((p, i) => {
            const cx0 = LANE_W + i * COL_W + COL_W / 2;
            return (
              <g key={p.id} data-period={p.id}>
                <text x={cx0} y={24} textAnchor="middle" className={headerYear}>
                  {p.label}
                </text>
                <text
                  x={cx0}
                  y={41}
                  textAnchor="middle"
                  className={headerModels}
                >
                  {p.models}
                </text>
              </g>
            );
          })}

          {lanes.map((lane, j) => {
            const top = HEADER_H + j * ROW_H;
            return (
              <g key={lane.id} data-lane={lane.id}>
                <line
                  x1={0}
                  y1={top}
                  x2={VIEW_W - PAD}
                  y2={top}
                  className={gridLine}
                />
                <text x={4} y={top + 25} className={laneName}>
                  {lane.name}
                </text>
                <text x={4} y={top + 42} className={laneSub}>
                  {lane.sub}
                </text>

                {periods.map((p, i) => {
                  const cell = lane.cells[p.id];
                  const key: CellKey = `${lane.id}-${p.id}`;
                  const r = cellRect(i, j);
                  const s = STATE_STYLE[cell.state];
                  const isSelected = selected === key;
                  const stateLabel = states[cell.state].label;
                  return (
                    // SVG 内には <button> を置けないので、<g> に role="button" を付ける。
                    <g
                      key={p.id}
                      data-cell={key}
                      data-state={cell.state}
                      data-selected={isSelected ? "true" : "false"}
                      className={cellGroup}
                      role="button"
                      tabIndex={0}
                      aria-pressed={isSelected}
                      aria-label={`${t.heading(lane.name, p)}: ${stateLabel}`}
                      onClick={() => toggle(key)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          toggle(key);
                        }
                      }}
                    >
                      <rect
                        x={r.x}
                        y={r.y}
                        width={r.width}
                        height={r.height}
                        rx={8}
                        className={cx(
                          cellRectBase,
                          s.rect,
                          isSelected && cellSelected,
                        )}
                        strokeDasharray={s.dash}
                      />
                      <text
                        x={r.x + r.width / 2}
                        y={r.y + r.height / 2 + 5}
                        textAnchor="middle"
                        className={cx(cellLabel, s.text)}
                      >
                        {stateLabel}
                      </text>
                    </g>
                  );
                })}
              </g>
            );
          })}
        </svg>
      </div>

      <ul className={legendList} aria-label={t.legendAria}>
        {STATE_IDS.map((id) => (
          <li key={id} className={legendItem} data-legend={id}>
            <StateSwatch state={id} />
            <span className={legendLabel}>{states[id].label}</span>
            <span>
              {lang === "ja"
                ? `（${states[id].meaning}）`
                : `(${states[id].meaning})`}
            </span>
          </li>
        ))}
      </ul>

      <div className={detailBox} aria-live="polite" data-detail>
        {selectedLane && selectedPeriod && selectedCell ? (
          <>
            <div className={detailHeading}>
              <span>{t.heading(selectedLane.name, selectedPeriod)}</span>
              <span
                className={stateBadge}
                data-detail-state={selectedCell.state}
              >
                {states[selectedCell.state].label}
              </span>
            </div>
            <p className={detailText}>{selectedCell.description}</p>
          </>
        ) : (
          <span className={hintText}>{t.hint}</span>
        )}
      </div>
    </div>
  );
}
