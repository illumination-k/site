import type { KeyboardEvent } from "react";
import { useEffect, useRef, useState } from "react";

import { css, cx } from "@/styled-system/css";

import type { Lang } from "./lang";

/**
 * IdealSandboxDiagram — 「痩せるハーネス、太るサンドボックス」記事用の
 * インタラクティブな SVG 図。
 *
 * ホストの中に点線境界の sandbox があり、その内側・境界上・外側に要素を
 * 配置して「理想の sandbox 像」を描く。境界上の egress gateway／ブローカー
 * とネットワーク許可リスト・プロキシを通してのみ外部と通信し、資格情報は
 * 内側に置かないことを配置で示す。
 *
 * 第4章の対応表の6領域を選ぶと、関係する要素がハイライトされ、その領域で
 * 「何を決めるか」「執行の仕組み」「現状」が説明パネルに表示される。
 *
 * さらに4つのシナリオ（通常の実行・承認・記録・pause／resume）を選ぶと、
 * 経路に沿ってドットが動き、流れを追える。prefers-reduced-motion では
 * ドットを出さず、経路の静止表示と手順テキストで流れを示す。
 *
 * 依存を増やさないため描画は素の SVG + PandaCSS。
 */

export type DomainId =
  | "filesystem"
  | "network"
  | "credentials"
  | "resources"
  | "record"
  | "approval";

interface DomainInfo {
  id: DomainId;
  /** チップと説明パネルの見出し。 */
  label: string;
  /** 決めること。 */
  decides: string;
  /** 執行の仕組み。 */
  mechanism: string;
  /** 現状。 */
  status: string;
}

export const DOMAINS: readonly DomainInfo[] = [
  {
    id: "filesystem",
    label: "ファイルシステム",
    decides: "ファイルシステムの読み書き範囲。",
    mechanism:
      "Seatbelt、bubblewrap、Landlock LSM、gVisor、microVM といった OS・カーネル・VM の隔離機構。",
    status:
      "書き込みの隔離は作業ディレクトリ中心に進展している一方、読み取り側はデフォルトが広い製品が残ります。",
  },
  {
    id: "network",
    label: "ネットワーク",
    decides: "到達できるネットワークの宛先。",
    mechanism:
      "直接の出口を塞ぎ、プロキシで許可ドメインを検証する、またはカーネルレベルで通信を制限する。",
    status: "デフォルト拒否＋ドメインの明示許可が定着しつつあります。",
  },
  {
    id: "credentials",
    label: "資格情報",
    decides: "モデルが資格情報を保持するかどうか。",
    mechanism:
      "サンドボックスの外に置いたブローカーや egress gateway が通信時に認証情報を注入する。",
    status:
      "ローカル CLI では環境変数やローカルファイルの参照と隣り合わせになりやすい一方、内側に資格情報を持たせない基盤実装も登場しています。",
  },
  {
    id: "resources",
    label: "時間・資源・状態",
    decides: "タイムアウト、資源の上限、巻き戻しの可否。",
    mechanism:
      "上限のホスト側での強制、環境のスナップショットと復元、pause／resume によるライフサイクル管理。",
    status:
      "ローカル CLI ではハーネス側の機能が中心で、基盤側が担い始めています。",
  },
  {
    id: "record",
    label: "記録",
    decides: "何が起きたかの記録をどこに残すか。",
    mechanism: "作業用履歴から分離された、ホスト側・外部の不変ログ。",
    status:
      "ローカルファイルへの保存が主流で削除や停止が可能なため、外部の不変ログとして切り出す設計はこれからの論点です。",
  },
  {
    id: "approval",
    label: "承認",
    decides: "静的な隔離境界を越える操作を誰が許可するか。",
    mechanism: "編集可能な履歴から分離された承認ゲートと、承認状態の検証。",
    status:
      "ハーネス側の承認ポリシーや permission モードに残っており、Codex のように sandbox の設定と承認ポリシーを分離する構成も採られています。",
  },
];

type Placement = "inside" | "boundary" | "outside";

interface ElementInfo {
  id: string;
  /** 表示行。連結したものが要素のラベルになる。 */
  lines: readonly string[];
  placement: Placement;
  /** 対応する領域。null はどの領域にも属さない中心要素。 */
  domain: DomainId | null;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** SVG 座標系（viewBox）の寸法。 */
const VIEW_W = 760;
const VIEW_H = 500;

/** ホスト領域と sandbox 境界の矩形。sandbox の右辺が境界上要素の中心線。 */
const HOST = { x: 8, y: 8, w: 590, h: 484 };
const SANDBOX = { x: 32, y: 52, w: 400, h: 320 };
const BOUNDARY_X = SANDBOX.x + SANDBOX.w;
const BOUNDARY_W = 176;
const EXTERNAL = { x: 622, y: 84, w: 128, h: 226 };

export const ELEMENTS: readonly ElementInfo[] = [
  {
    id: "model",
    lines: ["モデル＋薄いハーネス", "（bash／メーター）"],
    placement: "inside",
    domain: null,
    x: 52,
    y: 96,
    w: 260,
    h: 64,
  },
  {
    id: "workspace",
    lines: ["作業領域（FS）"],
    placement: "inside",
    domain: "filesystem",
    x: 52,
    y: 292,
    w: 124,
    h: 56,
  },
  {
    id: "transcript",
    lines: ["作業用 transcript"],
    placement: "inside",
    domain: "record",
    x: 188,
    y: 292,
    w: 124,
    h: 56,
  },
  {
    id: "gateway",
    lines: ["egress gateway／", "ブローカー"],
    placement: "boundary",
    domain: "credentials",
    x: BOUNDARY_X - BOUNDARY_W / 2,
    y: 82,
    w: BOUNDARY_W,
    h: 56,
  },
  {
    id: "proxy",
    lines: ["ネットワーク", "許可リスト・プロキシ"],
    placement: "boundary",
    domain: "network",
    x: BOUNDARY_X - BOUNDARY_W / 2,
    y: 182,
    w: BOUNDARY_W,
    h: 56,
  },
  {
    id: "approval",
    lines: ["承認ゲート"],
    placement: "boundary",
    domain: "approval",
    x: BOUNDARY_X - BOUNDARY_W / 2,
    y: 292,
    w: BOUNDARY_W,
    h: 56,
  },
  {
    id: "log",
    lines: ["不変ログ", "（ホスト側）"],
    placement: "outside",
    domain: "record",
    x: 20,
    y: 402,
    w: 156,
    h: 64,
  },
  {
    id: "lifecycle",
    lines: ["ライフサイクル管理", "（スナップショット／pause・resume）"],
    placement: "outside",
    domain: "resources",
    x: 188,
    y: 402,
    w: 214,
    h: 64,
  },
  {
    id: "limits",
    lines: ["資源の上限", "（時間・トークン・予算）"],
    placement: "outside",
    domain: "resources",
    x: 414,
    y: 402,
    w: 172,
    h: 64,
  },
];

/** 要素の表示ラベル（全行の連結）。 */
export function elementLabel(el: ElementInfo): string {
  return el.lines.join("");
}

/** 指定した領域に関連する要素の id 一覧を返す純粋関数。 */
export function elementsForDomain(domain: DomainId): string[] {
  return ELEMENTS.filter((e) => e.domain === domain).map((e) => e.id);
}

/* ------------------------------------------------------------------ */
/* シナリオ（流れのアニメーション）                                     */
/* ------------------------------------------------------------------ */

export type ScenarioId =
  "execute" | "approval-flow" | "record-flow" | "pause-resume";

/** SVG 座標系上の点。 */
export type Point = readonly [number, number];

/** ドットの種類。資格情報ドットは通常ドットと色で区別する。 */
export type DotKind = "normal" | "credential";

interface FlowPathInfo {
  /** 経路の識別子。data-flow-segment 属性に出す。 */
  id: string;
  /** 折れ線の頂点列。 */
  points: readonly Point[];
}

interface DotMotion {
  /** 沿って動く経路の id。 */
  path: string;
  kind: DotKind;
  /** 表示し始める時刻（ms）。省略時は start。start までは出発点で待機する。 */
  appear?: number;
  /** 移動を始める時刻（ms）。 */
  start: number;
  /** 移動を終える時刻（ms）。 */
  end: number;
  /** 表示を終える時刻（ms）。省略時は end。end 以降は到着点で待機する。 */
  until?: number;
  /** true なら経路を終点から始点へ逆向きにたどる。 */
  reverse?: boolean;
}

interface ScenarioInfo {
  id: ScenarioId;
  /** チップと説明パネルの見出し。 */
  label: string;
  /** 説明パネルに順に表示する手順。 */
  steps: readonly string[];
  /** ハイライトする要素の id。 */
  elements: readonly string[];
  /** 描画する経路。 */
  paths: readonly FlowPathInfo[];
  /** 1周期の長さ（ms）。周期ごとに繰り返す。 */
  duration: number;
  /** steps の各手順が始まる周期内の時刻（ms）。 */
  stepStarts: readonly number[];
  /** ドットの動き。 */
  motions: readonly DotMotion[];
  /** 承認待ちで停止している周期内の区間（ms）。 */
  waiting?: readonly [number, number];
  /** 不変ログへドットが到達する周期内の時刻（ms）。 */
  arrivalAt?: number;
}

/** 不変ログ内に積み上げる ✓ の上限。 */
export const MAX_LOG_TICKS = 3;

export const SCENARIOS: readonly ScenarioInfo[] = [
  {
    id: "execute",
    label: "通常の実行",
    steps: [
      "モデルが bash からリクエストを送る",
      "egress gateway が資格情報を注入する",
      "外部 API に到達し、結果がモデルに戻る",
    ],
    elements: ["model", "gateway"],
    paths: [
      // モデル → gateway（境界中心線 x=432 まで）
      {
        id: "execute-request",
        points: [
          [312, 110],
          [432, 110],
        ],
      },
      // gateway → 外部
      {
        id: "execute-egress",
        points: [
          [432, 110],
          [520, 110],
          [622, 130],
          [670, 150],
        ],
      },
      // gateway 内で資格情報が合流し、外部へ向かう（往路のすぐ上を並走）
      {
        id: "execute-credential",
        points: [
          [432, 98],
          [520, 98],
          [622, 118],
          [670, 138],
        ],
      },
      // 外部 → gateway → モデル（復路は往路の少し下）
      {
        id: "execute-return",
        points: [
          [670, 166],
          [622, 144],
          [520, 126],
          [312, 126],
        ],
      },
    ],
    duration: 5200,
    stepStarts: [0, 900, 2300],
    motions: [
      {
        path: "execute-request",
        kind: "normal",
        start: 0,
        end: 900,
        until: 1300,
      },
      {
        path: "execute-egress",
        kind: "normal",
        start: 1300,
        end: 2300,
        until: 2500,
      },
      {
        path: "execute-credential",
        kind: "credential",
        appear: 900,
        start: 1300,
        end: 2300,
        until: 2500,
      },
      {
        path: "execute-return",
        kind: "normal",
        start: 2600,
        end: 3800,
        until: 4000,
      },
    ],
  },
  {
    id: "approval-flow",
    label: "承認が要る操作",
    steps: [
      "境界を越える操作が承認ゲートに届く",
      "承認待ちで停止する",
      "承認されると通過する",
    ],
    elements: ["model", "approval"],
    paths: [
      // モデル → 承認ゲート（既存の破線に沿う）
      {
        id: "approval-request",
        points: [
          [252, 160],
          [252, 278],
          [432, 278],
          [432, 320],
        ],
      },
      // 承認ゲート → 境界の外側（外部の下部あたり）
      {
        id: "approval-pass",
        points: [
          [432, 320],
          [610, 320],
          [686, 296],
        ],
      },
    ],
    duration: 5000,
    stepStarts: [0, 1300, 2500],
    waiting: [1300, 2500],
    motions: [
      {
        path: "approval-request",
        kind: "normal",
        start: 0,
        end: 1300,
        until: 2500,
      },
      {
        path: "approval-pass",
        kind: "normal",
        start: 2500,
        end: 3600,
        until: 3800,
      },
    ],
  },
  {
    id: "record-flow",
    label: "記録",
    steps: [
      "作業用 transcript のコピーがホスト側へ送られる",
      "不変ログに追記される",
      "元の transcript が編集されてもログは変わらない",
    ],
    elements: ["transcript", "log"],
    paths: [
      // transcript → 不変ログ（既存の破線経路 M 218,348 V 384 H 98 V 402 に沿う）
      {
        id: "record-copy",
        points: [
          [218, 336],
          [218, 384],
          [98, 384],
          [98, 410],
        ],
      },
    ],
    duration: 3600,
    stepStarts: [0, 1600, 2600],
    arrivalAt: 1600,
    motions: [
      {
        path: "record-copy",
        kind: "normal",
        appear: 0,
        start: 300,
        end: 1600,
        until: 1800,
      },
    ],
  },
  {
    id: "pause-resume",
    label: "pause／resume",
    steps: [
      "作業領域のスナップショットを取る",
      "ライフサイクル管理側に退避する（pause）",
      "復元して作業を再開する（resume）",
    ],
    elements: ["workspace", "lifecycle"],
    paths: [
      // workspace ⇄ lifecycle の往復
      {
        id: "snapshot",
        points: [
          [146, 340],
          [146, 376],
          [295, 376],
          [295, 410],
        ],
      },
    ],
    duration: 5200,
    stepStarts: [0, 600, 3000],
    motions: [
      // 退避して lifecycle 側に留まる
      {
        path: "snapshot",
        kind: "normal",
        appear: 0,
        start: 600,
        end: 1800,
        until: 3000,
      },
      // 復元して workspace へ戻る
      {
        path: "snapshot",
        kind: "normal",
        start: 3000,
        end: 4200,
        until: 4400,
        reverse: true,
      },
    ],
  },
];

/** id からシナリオを引く。 */
export function scenarioById(id: ScenarioId): ScenarioInfo {
  const found = SCENARIOS.find((s) => s.id === id);
  if (!found) throw new Error(`unknown scenario: ${id}`);
  return found;
}

/** 指定したシナリオに関連する要素の id 一覧を返す純粋関数。 */
export function elementsForScenario(id: ScenarioId): string[] {
  return [...scenarioById(id).elements];
}

/** 折れ線の頂点列を SVG path の d 属性に変換する。 */
export function pathD(points: readonly Point[]): string {
  return points
    .map(([x, y], i) => `${i === 0 ? "M" : "L"} ${x} ${y}`)
    .join(" ");
}

/**
 * 折れ線上で、全長に対する割合 progress（0〜1）の位置にある点を返す純粋関数。
 * getPointAtLength に頼らないので jsdom でも同じ結果になる。
 */
export function pointAlong(points: readonly Point[], progress: number): Point {
  if (points.length === 0) return [0, 0];
  if (points.length === 1) return points[0];
  const segs = points.slice(1).map((p, i) => {
    const q = points[i];
    return Math.hypot(p[0] - q[0], p[1] - q[1]);
  });
  const total = segs.reduce((a, b) => a + b, 0);
  let rest = Math.min(Math.max(progress, 0), 1) * total;
  for (let i = 0; i < segs.length; i++) {
    const len = segs[i];
    if (rest <= len || i === segs.length - 1) {
      const t = len === 0 ? 0 : Math.min(rest / len, 1);
      const [x0, y0] = points[i];
      const [x1, y1] = points[i + 1];
      return [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t];
    }
    rest -= len;
  }
  return points[points.length - 1];
}

export interface ScenarioFrame {
  /** 現在の手順（steps の添字）。 */
  step: number;
  /** 承認待ちで停止中か。 */
  waiting: boolean;
  /** 不変ログに積み上がった ✓ の数（最大 MAX_LOG_TICKS）。 */
  ticks: number;
  /** motions と同じ並びのドット位置。非表示なら null。 */
  dots: (Point | null)[];
}

/**
 * 再生開始からの経過時間 elapsed（ms）におけるシナリオの状態を返す純粋関数。
 * 周期 duration で繰り返し、✓ の数だけは周期をまたいで積み上がる。
 */
export function scenarioFrame(
  scenario: ScenarioInfo,
  elapsed: number,
): ScenarioFrame {
  const total = Math.max(elapsed, 0);
  const t = total % scenario.duration;

  let step = 0;
  scenario.stepStarts.forEach((s, i) => {
    if (t >= s) step = i;
  });

  const waiting =
    scenario.waiting !== undefined &&
    t >= scenario.waiting[0] &&
    t < scenario.waiting[1];

  let ticks = 0;
  if (scenario.arrivalAt !== undefined) {
    const arrivals =
      Math.floor(total / scenario.duration) + (t >= scenario.arrivalAt ? 1 : 0);
    ticks = Math.min(arrivals, MAX_LOG_TICKS);
  }

  const dots = scenario.motions.map((m): Point | null => {
    const from = m.appear ?? m.start;
    const to = m.until ?? m.end;
    if (t < from || t >= to) return null;
    const path = scenario.paths.find((p) => p.id === m.path);
    if (!path) return null;
    const span = m.end - m.start;
    const raw = span <= 0 ? 1 : (t - m.start) / span;
    const progress = Math.min(Math.max(raw, 0), 1);
    return pointAlong(path.points, m.reverse ? 1 - progress : progress);
  });

  return { step, waiting, ticks, dots };
}

/* ------------------------------------------------------------------ */
/* 多言語表示（ja は DOMAINS / ELEMENTS / SCENARIOS がそのまま既定）         */
/* ------------------------------------------------------------------ */

const DOMAIN_TEXT: Record<
  Exclude<Lang, "ja">,
  Record<DomainId, Omit<DomainInfo, "id">>
> = {
  en: {
    filesystem: {
      label: "File system",
      decides: "The read/write scope of the file system.",
      mechanism:
        "OS, kernel and VM isolation mechanisms such as Seatbelt, bubblewrap, Landlock LSM, gVisor and microVMs.",
      status:
        "Write isolation is progressing, centred on the working directory, while some products still default to broad read access.",
    },
    network: {
      label: "Network",
      decides: "Which network destinations can be reached.",
      mechanism:
        "Block direct egress and verify allowed domains through a proxy, or restrict traffic at the kernel level.",
      status:
        "Deny-by-default plus explicit domain allowlists are becoming established.",
    },
    credentials: {
      label: "Credentials",
      decides: "Whether the model holds credentials.",
      mechanism:
        "A broker or egress gateway placed outside the sandbox injects the credentials at communication time.",
      status:
        "Local CLIs tend to sit next to environment variables and local file references, while platform implementations that keep no credentials inside are also appearing.",
    },
    resources: {
      label: "Time, resources and state",
      decides: "Timeouts, resource limits, and whether rollback is possible.",
      mechanism:
        "Host-side enforcement of limits, environment snapshots and restore, and lifecycle management via pause/resume.",
      status:
        "With local CLIs this is mostly harness-side functionality, and platforms are starting to take it over.",
    },
    record: {
      label: "Record",
      decides: "Where to keep the record of what happened.",
      mechanism:
        "An immutable log on the host side / externally, separated from the working history.",
      status:
        "Storing records in local files, which can be deleted or stopped, is still the norm, so splitting this out as an external immutable log is an open design topic.",
    },
    approval: {
      label: "Approval",
      decides:
        "Who approves operations that cross the static isolation boundary.",
      mechanism:
        "An approval gate separated from the editable history, and verification of the approval state.",
      status:
        "This still lives in harness-side approval policies and permission modes; setups like Codex separate the sandbox configuration from the approval policy.",
    },
  },
  es: {
    filesystem: {
      label: "Sistema de archivos",
      decides: "El ámbito de lectura y escritura del sistema de archivos.",
      mechanism:
        "Mecanismos de aislamiento de SO, kernel y VM como Seatbelt, bubblewrap, Landlock LSM, gVisor y microVM.",
      status:
        "El aislamiento de escritura avanza centrado en el directorio de trabajo, mientras que algunos productos siguen teniendo por defecto un acceso de lectura amplio.",
    },
    network: {
      label: "Red",
      decides: "A qué destinos de red se puede llegar.",
      mechanism:
        "Bloquear la salida directa y verificar los dominios permitidos mediante un proxy, o restringir el tráfico a nivel de kernel.",
      status:
        "El rechazo por defecto junto con la autorización explícita de dominios se está consolidando.",
    },
    credentials: {
      label: "Credenciales",
      decides: "Si el modelo conserva credenciales.",
      mechanism:
        "Un broker o egress gateway situado fuera del sandbox inyecta la información de autenticación al comunicarse.",
      status:
        "En las CLI locales es fácil quedar junto a variables de entorno y referencias a archivos locales, mientras que también aparecen implementaciones de plataforma que no guardan credenciales en el interior.",
    },
    resources: {
      label: "Tiempo, recursos y estado",
      decides:
        "Los tiempos límite, los límites de recursos y si es posible revertir.",
      mechanism:
        "Imposición de límites desde el lado del host, instantáneas y restauración del entorno, y gestión del ciclo de vida con pause/resume.",
      status:
        "En las CLI locales se centra en funciones del lado del harness, y el lado de la plataforma está empezando a asumirlo.",
    },
    record: {
      label: "Registro",
      decides: "Dónde guardar el registro de lo que ocurrió.",
      mechanism:
        "Un registro inmutable en el lado del host o externo, separado del historial de trabajo.",
      status:
        "Lo habitual sigue siendo guardarlo en archivos locales, que se pueden borrar o detener, así que separarlo como registro externo inmutable es un tema de diseño pendiente.",
    },
    approval: {
      label: "Aprobación",
      decides:
        "Quién aprueba las operaciones que cruzan el límite de aislamiento estático.",
      mechanism:
        "Una puerta de aprobación separada del historial editable y la verificación del estado de aprobación.",
      status:
        "Sigue estando en las políticas de aprobación y los modos de permiso del lado del harness; también hay configuraciones como la de Codex, que separa la configuración del sandbox de la política de aprobación.",
    },
  },
};

const ELEMENT_LINES: Record<Exclude<Lang, "ja">, Record<string, string[]>> = {
  en: {
    model: ["Model + thin harness", "(bash / meter)"],
    workspace: ["Workspace (FS)"],
    transcript: ["Working transcript"],
    gateway: ["egress gateway /", "broker"],
    proxy: ["Network", "allowlist / proxy"],
    approval: ["Approval gate"],
    log: ["Immutable log", "(host side)"],
    lifecycle: ["Lifecycle management", "(snapshot / pause / resume)"],
    limits: ["Resource limits", "(time, tokens, budget)"],
  },
  es: {
    model: ["Modelo + harness ligero", "(bash / medidor)"],
    workspace: ["Área de trabajo (FS)"],
    transcript: ["Transcript de trabajo"],
    gateway: ["egress gateway /", "broker"],
    proxy: ["Red", "lista de permitidos / proxy"],
    approval: ["Puerta de aprobación"],
    log: ["Registro inmutable", "(lado del host)"],
    lifecycle: ["Gestión del ciclo de vida", "(instantánea / pause / resume)"],
    limits: ["Límites de recursos", "(tiempo, tokens, presupuesto)"],
  },
};

const SCENARIO_TEXT: Record<
  Exclude<Lang, "ja">,
  Record<ScenarioId, { label: string; steps: string[] }>
> = {
  en: {
    execute: {
      label: "Normal execution",
      steps: [
        "The model sends a request from bash",
        "The egress gateway injects the credentials",
        "It reaches the external API, and the result returns to the model",
      ],
    },
    "approval-flow": {
      label: "Operation needing approval",
      steps: [
        "The operation crossing the boundary reaches the approval gate",
        "It stops, waiting for approval",
        "Once approved, it passes through",
      ],
    },
    "record-flow": {
      label: "Record",
      steps: [
        "A copy of the working transcript is sent to the host side",
        "It is appended to the immutable log",
        "Even if the original transcript is edited, the log does not change",
      ],
    },
    "pause-resume": {
      label: "pause / resume",
      steps: [
        "Take a snapshot of the workspace",
        "Move it aside to lifecycle management (pause)",
        "Restore it and resume the work (resume)",
      ],
    },
  },
  es: {
    execute: {
      label: "Ejecución normal",
      steps: [
        "El modelo envía una solicitud desde bash",
        "El egress gateway inyecta las credenciales",
        "Llega a la API externa y el resultado vuelve al modelo",
      ],
    },
    "approval-flow": {
      label: "Operación que requiere aprobación",
      steps: [
        "La operación que cruza el límite llega a la puerta de aprobación",
        "Se detiene a la espera de aprobación",
        "Cuando se aprueba, pasa",
      ],
    },
    "record-flow": {
      label: "Registro",
      steps: [
        "Se envía una copia del transcript de trabajo al lado del host",
        "Se añade al registro inmutable",
        "Aunque se edite el transcript original, el registro no cambia",
      ],
    },
    "pause-resume": {
      label: "pause / resume",
      steps: [
        "Se toma una instantánea del área de trabajo",
        "Se aparta a la gestión del ciclo de vida (pause)",
        "Se restaura y se reanuda el trabajo (resume)",
      ],
    },
  },
};

function domainsFor(lang: Lang): readonly DomainInfo[] {
  if (lang === "ja") return DOMAINS;
  const text = DOMAIN_TEXT[lang];
  return DOMAINS.map((d) => ({ id: d.id, ...text[d.id] }));
}

function elementsFor(lang: Lang): readonly ElementInfo[] {
  if (lang === "ja") return ELEMENTS;
  const lines = ELEMENT_LINES[lang];
  return ELEMENTS.map((el) => ({ ...el, lines: lines[el.id] ?? el.lines }));
}

function scenariosFor(lang: Lang): readonly ScenarioInfo[] {
  if (lang === "ja") return SCENARIOS;
  const text = SCENARIO_TEXT[lang];
  return SCENARIOS.map((sc) => ({ ...sc, ...text[sc.id] }));
}

function scenarioByIdFor(lang: Lang, id: ScenarioId): ScenarioInfo {
  const found = scenariosFor(lang).find((s) => s.id === id);
  if (!found) throw new Error(`unknown scenario: ${id}`);
  return found;
}

const STRINGS = {
  ja: {
    domainGroupAria: "領域の選択",
    scenarioGroupAria: "シナリオの選択",
    flowLabel: "流れを見る:",
    scenarioAriaPrefix: "シナリオ: ",
    svgAria: "理想の sandbox 像の図",
    host: "ホスト",
    noCredentialsInside: "内側に資格情報を置かない",
    external: "外部",
    externalSub: "（API・Web）",
    credentialsNote: "資格情報は境界の外側で注入",
    waiting: "承認待ち",
    decidesLabel: "決めること",
    mechanismLabel: "執行の仕組み",
    statusLabel: "現状",
    guide:
      "領域を選ぶと、その領域で「何を決めるか」「執行の仕組み」「現状」が表示されます。",
  },
  en: {
    domainGroupAria: "Select a domain",
    scenarioGroupAria: "Select a scenario",
    flowLabel: "Watch the flow:",
    scenarioAriaPrefix: "Scenario: ",
    svgAria: "Diagram of the ideal sandbox",
    host: "Host",
    noCredentialsInside: "No credentials are placed inside",
    external: "External",
    externalSub: "(API / Web)",
    credentialsNote: "Credentials are injected outside the boundary",
    waiting: "Waiting for approval",
    decidesLabel: "What to decide",
    mechanismLabel: "Enforcement mechanism",
    statusLabel: "Current state",
    guide:
      "Select a domain to see what to decide, the enforcement mechanism, and the current state for that domain.",
  },
  es: {
    domainGroupAria: "Selección de ámbito",
    scenarioGroupAria: "Selección de escenario",
    flowLabel: "Ver el flujo:",
    scenarioAriaPrefix: "Escenario: ",
    svgAria: "Diagrama del sandbox ideal",
    host: "Host",
    noCredentialsInside: "No se colocan credenciales en el interior",
    external: "Externo",
    externalSub: "(API / Web)",
    credentialsNote: "Las credenciales se inyectan fuera del límite",
    waiting: "Esperando aprobación",
    decidesLabel: "Qué decidir",
    mechanismLabel: "Mecanismo de ejecución",
    statusLabel: "Estado actual",
    guide:
      "Al seleccionar un ámbito se muestra qué decidir en ese ámbito, el mecanismo de ejecución y el estado actual.",
  },
} as const;

export type MotionMode = "animated" | "reduced";

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

const ARROW_ID = "ideal-sandbox-diagram-arrow";

const wrapper = css({
  my: 6,
  p: 4,
  borderWidth: 1,
  borderColor: "border.default",
  rounded: "xl",
  bg: "bg.surface",
  color: "text.primary",
});

const chipRow = css({
  display: "flex",
  gap: 2,
  flexWrap: "wrap",
  alignItems: "center",
  mb: 3,
});

const chip = css({
  px: 3,
  py: 1,
  rounded: "full",
  borderWidth: 1,
  borderColor: "border.default",
  bg: "bg.surface",
  color: "text.secondary",
  fontSize: "sm",
  cursor: "pointer",
  _hover: { borderColor: "accent.primary" },
});

const chipActive = css({
  px: 3,
  py: 1,
  rounded: "full",
  borderWidth: 1,
  borderColor: "accent.primary",
  bg: "accent.muted",
  color: "text.primary",
  fontSize: "sm",
  fontWeight: "bold",
  cursor: "pointer",
});

const svgStyle = css({
  display: "block",
  width: "100%",
  height: "auto",
  maxWidth: "760px",
  mx: "auto",
  userSelect: "none",
});

const hostRect = css({
  fill: "bg.elevated",
  stroke: "text.tertiary",
  strokeWidth: 1.5,
});

const sandboxRect = css({
  fill: "bg.surface",
  stroke: "text.secondary",
  strokeWidth: 2,
  strokeDasharray: "8 6",
});

const externalRect = css({
  fill: "none",
  stroke: "text.tertiary",
  strokeWidth: 1.5,
  strokeDasharray: "3 4",
});

const regionLabel = css({
  fill: "text.secondary",
  fontSize: "14px",
  fontWeight: "bold",
});

const noteText = css({ fill: "text.secondary", fontSize: "10.5px" });

const connector = css({
  stroke: "text.tertiary",
  strokeWidth: 1.5,
  fill: "none",
});

const arrowHead = css({ fill: "text.tertiary" });

const elementGroup = css({
  transition: "opacity 0.2s",
  outline: "none",
  "&[data-clickable='true']": { cursor: "pointer" },
  "&[data-dimmed='true']": { opacity: 0.3 },
  "&:focus-visible rect": { stroke: "accent.hover", strokeWidth: 3 },
});

const boxNormal = css({
  fill: "bg.surface",
  stroke: "text.tertiary",
  strokeWidth: 1.5,
  transition: "fill 0.2s, stroke 0.2s",
});

const boxCenter = css({
  fill: "bg.elevated",
  stroke: "text.secondary",
  strokeWidth: 2,
});

const boxHighlighted = css({
  fill: "accent.muted",
  stroke: "accent.primary",
  strokeWidth: 3,
});

const boxText = css({ fill: "text.primary", fontSize: "13px" });
const boxSubText = css({ fill: "text.secondary", fontSize: "10.5px" });

const panel = css({
  mt: 3,
  p: 3,
  rounded: "lg",
  borderWidth: 1,
  borderColor: "border.default",
  bg: "bg.elevated",
  fontSize: "sm",
});

const dl = css({
  display: "grid",
  gridTemplateColumns: "auto 1fr",
  columnGap: 3,
  rowGap: 1.5,
  my: 1,
  "& dt": { fontWeight: "bold", color: "text.secondary", whiteSpace: "nowrap" },
  "& dd": { m: 0 },
});

const scenarioRowLabel = css({
  fontSize: "xs",
  color: "text.secondary",
  fontWeight: "bold",
});

/** シナリオの経路。静止表示（reduced）では濃く描いて流れを示す。 */
const flowPath = css({
  stroke: "accent.primary",
  strokeWidth: 3,
  fill: "none",
  strokeLinecap: "round",
  strokeLinejoin: "round",
  opacity: 0.4,
  "&[data-motion='reduced']": { opacity: 0.9, strokeDasharray: "6 4" },
});

const dotNormal = css({
  fill: "text.secondary",
  stroke: "bg.surface",
  strokeWidth: 1.5,
});

const dotCredential = css({
  fill: "warning.text",
  stroke: "bg.surface",
  strokeWidth: 1.5,
});

const pulseRect = css({
  fill: "none",
  stroke: "accent.primary",
  strokeWidth: 3,
});

const waitingText = css({
  fill: "accent.hover",
  fontSize: "12px",
  fontWeight: "bold",
});

const tickText = css({
  fill: "accent.hover",
  fontSize: "12px",
  fontWeight: "bold",
});

const stepList = css({
  my: 1,
  pl: 5,
  listStyleType: "decimal",
  "& li": { color: "text.secondary", my: 0.5 },
  "& li[data-step-active='true']": {
    color: "text.primary",
    fontWeight: "bold",
  },
});

function ElementBox({
  el,
  highlighted,
  dimmed,
  waiting = false,
  onSelect,
}: {
  el: ElementInfo;
  highlighted: boolean;
  dimmed: boolean;
  /** 承認待ちで停止中か。true の間だけ枠がパルスする。 */
  waiting?: boolean;
  onSelect: (domain: DomainId) => void;
}) {
  const clickable = el.domain !== null;
  const cx0 = el.x + el.w / 2;
  const lineHeight = 17;
  const firstY = el.y + el.h / 2 - ((el.lines.length - 1) * lineHeight) / 2;
  const onKeyDown = (e: KeyboardEvent<SVGGElement>) => {
    if (!el.domain) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onSelect(el.domain);
    }
  };
  return (
    <g
      className={elementGroup}
      data-element-id={el.id}
      data-placement={el.placement}
      data-highlighted={highlighted ? "true" : "false"}
      data-dimmed={dimmed ? "true" : "false"}
      data-clickable={clickable ? "true" : "false"}
      data-waiting={waiting ? "true" : undefined}
      role={clickable ? "button" : undefined}
      tabIndex={clickable ? 0 : undefined}
      aria-label={elementLabel(el)}
      onClick={el.domain ? () => onSelect(el.domain as DomainId) : undefined}
      onKeyDown={clickable ? onKeyDown : undefined}
    >
      <rect
        x={el.x}
        y={el.y}
        width={el.w}
        height={el.h}
        rx={8}
        className={cx(
          boxNormal,
          el.domain === null && boxCenter,
          highlighted && boxHighlighted,
        )}
      />
      {waiting && (
        <rect
          x={el.x - 4}
          y={el.y - 4}
          width={el.w + 8}
          height={el.h + 8}
          rx={11}
          className={pulseRect}
          aria-hidden="true"
          data-pulse="true"
        >
          <animate
            attributeName="stroke-opacity"
            values="1;0.15;1"
            dur="0.8s"
            repeatCount="indefinite"
          />
        </rect>
      )}
      <text textAnchor="middle" dominantBaseline="middle">
        {el.lines.map((line, i) => (
          <tspan
            key={line}
            x={cx0}
            y={firstY + i * lineHeight}
            className={i === 0 ? boxText : boxSubText}
          >
            {line}
          </tspan>
        ))}
      </text>
    </g>
  );
}

interface FrameState {
  step: number;
  waiting: boolean;
  ticks: number;
}

const INITIAL_FRAME: FrameState = { step: 0, waiting: false, ticks: 0 };

export function IdealSandboxDiagram({ lang = "ja" }: { lang?: Lang }) {
  const t = STRINGS[lang];
  const domains = domainsFor(lang);
  const elements = elementsFor(lang);
  const scenarios = scenariosFor(lang);
  const [selected, setSelected] = useState<DomainId | null>(null);
  const [scenarioId, setScenarioId] = useState<ScenarioId | null>(null);
  // SSR とハイドレーションを一致させるため初期値は animated とし、マウント後に判定する。
  const [motion, setMotion] = useState<MotionMode>("animated");
  const [inView, setInView] = useState(true);
  const [frame, setFrame] = useState<FrameState>(INITIAL_FRAME);

  const rootRef = useRef<HTMLDivElement>(null);
  const dotRefs = useRef<(SVGCircleElement | null)[]>([]);
  /** 現在のシナリオの再生経過時間（ms）。画面外で止めた分は進めない。 */
  const elapsedRef = useRef(0);

  // 領域とシナリオは排他。どちらかを選ぶともう一方は解除される。
  const toggle = (id: DomainId) => {
    setScenarioId(null);
    setSelected((cur) => (cur === id ? null : id));
  };

  const toggleScenario = (id: ScenarioId) => {
    setSelected(null);
    elapsedRef.current = 0;
    setFrame(INITIAL_FRAME);
    setScenarioId((cur) => (cur === id ? null : id));
  };

  // prefers-reduced-motion の判定と追従。matchMedia が無い環境では animated のまま。
  useEffect(() => {
    if (
      typeof window === "undefined" ||
      typeof window.matchMedia !== "function"
    )
      return;
    const mql = window.matchMedia(REDUCED_MOTION_QUERY);
    if (!mql) return;
    const update = () => setMotion(mql.matches ? "reduced" : "animated");
    update();
    if (typeof mql.addEventListener !== "function") return;
    mql.addEventListener("change", update);
    return () => mql.removeEventListener("change", update);
  }, []);

  // 図が画面外の間は再生を止める。IntersectionObserver が無ければ常に表示扱い。
  useEffect(() => {
    const node = rootRef.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => {
      for (const entry of entries) setInView(entry.isIntersecting);
    });
    io.observe(node);
    return () => io.disconnect();
  }, []);

  const scenario = scenarioId ? scenarioByIdFor(lang, scenarioId) : null;
  const animated = motion === "animated";
  const playing = scenario !== null && animated && inView;

  // rAF ループ。ドットの位置は DOM を直接更新し、手順・承認待ち・✓ の数だけ
  // state に反映する（変化したときのみ再描画）。依存が変わると cleanup で
  // 必ず cancelAnimationFrame するので、古いアニメーションは残らない。
  useEffect(() => {
    if (!playing || scenarioId === null) return;
    if (typeof window.requestAnimationFrame !== "function") return;
    const current = scenarioByIdFor(lang, scenarioId);
    let raf = 0;
    let last: number | null = null;
    const tick = (now: number) => {
      if (last !== null) elapsedRef.current += now - last;
      last = now;
      const f = scenarioFrame(current, elapsedRef.current);
      f.dots.forEach((p, i) => {
        const node = dotRefs.current[i];
        if (!node) return;
        if (p) {
          node.setAttribute("cx", String(p[0]));
          node.setAttribute("cy", String(p[1]));
          node.setAttribute("visibility", "visible");
        } else {
          node.setAttribute("visibility", "hidden");
        }
      });
      setFrame((cur) =>
        cur.step === f.step &&
        cur.waiting === f.waiting &&
        cur.ticks === f.ticks
          ? cur
          : { step: f.step, waiting: f.waiting, ticks: f.ticks },
      );
      raf = window.requestAnimationFrame(tick);
    };
    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [playing, scenarioId, lang]);

  const info = domains.find((d) => d.id === selected) ?? null;
  const highlightedIds = new Set(
    scenarioId
      ? elementsForScenario(scenarioId)
      : selected
        ? elementsForDomain(selected)
        : [],
  );
  const anySelected = selected !== null || scenarioId !== null;
  const waiting = scenario !== null && animated && frame.waiting;
  const ticks = scenario?.arrivalAt !== undefined && animated ? frame.ticks : 0;

  const gateway = elements.find((e) => e.id === "gateway");
  const proxy = elements.find((e) => e.id === "proxy");
  const approval = elements.find((e) => e.id === "approval");
  const model = elements.find((e) => e.id === "model");
  const transcript = elements.find((e) => e.id === "transcript");
  const log = elements.find((e) => e.id === "log");

  return (
    <div
      ref={rootRef}
      className={wrapper}
      data-selected-domain={selected ?? ""}
      data-selected-scenario={scenarioId ?? ""}
      data-motion={motion}
      data-playing={playing ? "true" : "false"}
    >
      <div className={chipRow} role="group" aria-label={t.domainGroupAria}>
        {domains.map((d) => (
          <button
            key={d.id}
            type="button"
            aria-pressed={d.id === selected}
            data-domain={d.id}
            className={d.id === selected ? chipActive : chip}
            onClick={() => toggle(d.id)}
          >
            {d.label}
          </button>
        ))}
      </div>

      <div className={chipRow} role="group" aria-label={t.scenarioGroupAria}>
        <span className={scenarioRowLabel} aria-hidden="true">
          {t.flowLabel}
        </span>
        {scenarios.map((s) => (
          <button
            key={s.id}
            type="button"
            aria-pressed={s.id === scenarioId}
            // 「記録」は領域チップと同名なので、アクセシブル名で区別する。
            aria-label={`${t.scenarioAriaPrefix}${s.label}`}
            data-scenario={s.id}
            className={s.id === scenarioId ? chipActive : chip}
            onClick={() => toggleScenario(s.id)}
          >
            {s.label}
          </button>
        ))}
      </div>

      <svg
        className={svgStyle}
        viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
        role="group"
        aria-label={t.svgAria}
      >
        <defs>
          <marker
            id={ARROW_ID}
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto-start-reverse"
          >
            <path d="M 0 0 L 10 5 L 0 10 z" className={arrowHead} />
          </marker>
        </defs>

        {/* ホスト領域 */}
        <rect
          x={HOST.x}
          y={HOST.y}
          width={HOST.w}
          height={HOST.h}
          rx={14}
          className={hostRect}
        />
        <text x={HOST.x + 14} y={HOST.y + 24} className={regionLabel}>
          {t.host}
        </text>

        {/* sandbox 境界（点線） */}
        <rect
          x={SANDBOX.x}
          y={SANDBOX.y}
          width={SANDBOX.w}
          height={SANDBOX.h}
          rx={12}
          className={sandboxRect}
        />
        <text x={SANDBOX.x + 12} y={SANDBOX.y + 24} className={regionLabel}>
          sandbox
        </text>
        <text x={SANDBOX.x + 12} y={SANDBOX.y + 222} className={noteText}>
          {t.noCredentialsInside}
        </text>

        {/* 外部（API・Web） */}
        <rect
          x={EXTERNAL.x}
          y={EXTERNAL.y}
          width={EXTERNAL.w}
          height={EXTERNAL.h}
          rx={12}
          className={externalRect}
        />
        <text
          x={EXTERNAL.x + EXTERNAL.w / 2}
          y={EXTERNAL.y + EXTERNAL.h / 2}
          textAnchor="middle"
          className={regionLabel}
        >
          <tspan x={EXTERNAL.x + EXTERNAL.w / 2} dy="-0.4em">
            {t.external}
          </tspan>
          <tspan
            x={EXTERNAL.x + EXTERNAL.w / 2}
            dy="1.4em"
            className={noteText}
          >
            {t.externalSub}
          </tspan>
        </text>

        {/* 接続: 通信は gateway／プロキシ経由、境界越えは承認ゲート、記録はホスト側へ */}
        {model && gateway && proxy && approval && (
          <g aria-hidden="true">
            <line
              x1={model.x + model.w}
              y1={gateway.y + gateway.h / 2}
              x2={gateway.x}
              y2={gateway.y + gateway.h / 2}
              className={connector}
              markerEnd={`url(#${ARROW_ID})`}
            />
            <path
              d={`M ${model.x + model.w - 40} ${model.y + model.h} V ${proxy.y + proxy.h / 2} H ${proxy.x}`}
              className={connector}
              markerEnd={`url(#${ARROW_ID})`}
            />
            <path
              d={`M ${model.x + 200} ${model.y + model.h} V ${approval.y - 14} H ${approval.x + 30} V ${approval.y}`}
              className={connector}
              strokeDasharray="4 3"
              markerEnd={`url(#${ARROW_ID})`}
            />
            <line
              x1={gateway.x + gateway.w}
              y1={gateway.y + gateway.h / 2}
              x2={EXTERNAL.x}
              y2={gateway.y + gateway.h / 2 + 20}
              className={connector}
              markerEnd={`url(#${ARROW_ID})`}
            />
            <line
              x1={proxy.x + proxy.w}
              y1={proxy.y + proxy.h / 2}
              x2={EXTERNAL.x}
              y2={proxy.y + proxy.h / 2}
              className={connector}
              markerEnd={`url(#${ARROW_ID})`}
            />
            <text
              x={gateway.x + gateway.w / 2}
              y={gateway.y + gateway.h + 16}
              textAnchor="middle"
              className={noteText}
            >
              {t.credentialsNote}
            </text>
          </g>
        )}
        {transcript && log && (
          <path
            aria-hidden="true"
            d={`M ${transcript.x + 30} ${transcript.y + transcript.h} V ${transcript.y + transcript.h + 36} H ${log.x + log.w / 2} V ${log.y}`}
            className={connector}
            strokeDasharray="4 3"
            markerEnd={`url(#${ARROW_ID})`}
          />
        )}

        {elements.map((el) => {
          const highlighted = highlightedIds.has(el.id);
          const dimmed = anySelected && el.domain !== null && !highlighted;
          return (
            <ElementBox
              key={el.id}
              el={el}
              highlighted={highlighted}
              dimmed={dimmed}
              waiting={waiting && el.id === "approval"}
              onSelect={toggle}
            />
          );
        })}

        {/* シナリオの経路と、経路に沿って動くドット */}
        {scenario && (
          <g aria-hidden="true" data-flow={scenario.id}>
            {scenario.paths.map((p) => (
              <path
                key={p.id}
                d={pathD(p.points)}
                className={flowPath}
                data-flow-path={scenario.id}
                data-flow-segment={p.id}
                data-motion={motion}
              />
            ))}
            {animated &&
              scenario.motions.map((m, i) => (
                <circle
                  // シナリオが変わると作り直し、古いドットを残さない。
                  key={`${scenario.id}-${i}`}
                  ref={(node) => {
                    dotRefs.current[i] = node;
                  }}
                  r={6}
                  visibility="hidden"
                  className={
                    m.kind === "credential" ? dotCredential : dotNormal
                  }
                  data-flow-dot={scenario.id}
                  data-dot-kind={m.kind}
                />
              ))}
          </g>
        )}

        {approval && waiting && (
          <text
            x={approval.x + approval.w / 2}
            y={approval.y + approval.h + 16}
            textAnchor="middle"
            className={waitingText}
            data-waiting-label="true"
          >
            {t.waiting}
          </text>
        )}

        {log && ticks > 0 && (
          <g aria-hidden="true" data-log-ticks={ticks}>
            {Array.from({ length: ticks }, (_, i) => (
              <text
                key={`tick-${i}`}
                x={log.x + log.w - 36 + i * 11}
                y={log.y + 16}
                className={tickText}
              >
                ✓
              </text>
            ))}
          </g>
        )}
      </svg>

      <div className={panel} aria-live="polite" data-testid="domain-panel">
        {scenario ? (
          <>
            <p className={css({ fontWeight: "bold", my: 1 })}>
              {scenario.label}
            </p>
            <ol className={stepList} data-scenario-steps={scenario.id}>
              {scenario.steps.map((s, i) => (
                <li
                  key={s}
                  data-step-active={
                    animated && i === frame.step ? "true" : "false"
                  }
                >
                  {s}
                </li>
              ))}
            </ol>
          </>
        ) : info ? (
          <>
            <p className={css({ fontWeight: "bold", my: 1 })}>{info.label}</p>
            <dl className={dl}>
              <dt>{t.decidesLabel}</dt>
              <dd>{info.decides}</dd>
              <dt>{t.mechanismLabel}</dt>
              <dd>{info.mechanism}</dd>
              <dt>{t.statusLabel}</dt>
              <dd>{info.status}</dd>
            </dl>
          </>
        ) : (
          <p className={css({ my: 1, color: "text.secondary" })}>{t.guide}</p>
        )}
      </div>
    </div>
  );
}
