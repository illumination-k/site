import { useState } from "react";

import { css, cx } from "@/styled-system/css";

import type { Lang } from "./lang";

/**
 * McpExtensionMap — MCP 拡張記事のための、全体像を1図で示すインタラクティブな図解。
 *
 * 心臓部は2つ。
 *
 * - 分離の必然性: 2026-07-28 コアが意図的に持たなかった性質を、拡張が
 *   4つの群（接続の前 / 行為者と信頼 / 媒体と宛先 / 状態と時間）に分かれて
 *   引き受ける。群は段の色帯とテキストラベルの両方で示す（色だけに頼らない）。
 * - 連携: 仕事のライフサイクル7段（発見 → 認可 → 知識 → 実行 → 反応 →
 *   受け渡し → 提示）の流れ。
 *
 * 上段のコアカードと下段の段ボタンはどれも button 要素で、選択した対象の詳細
 * （拡張ごとの識別子と段階、コアに含めた場合に何が起きるか、前後とのつながり）を
 * 下部のパネルに表示する。依存を増やさないため描画は素の HTML + PandaCSS。
 */

/* ------------------------------------------------------------------ */
/* データ                                                               */
/* ------------------------------------------------------------------ */

/** 拡張がコアの外に置かれた理由（必然性グループ）。 */
export type GroupId = "before" | "trust" | "medium" | "state";

export type StageId =
  "cards" | "auth" | "skills" | "execution" | "events" | "files" | "apps";

/** 拡張の成熟段階。 */
export type Maturity = "Stable" | "Beta" | "Experimental" | "Core";

export interface ExtensionEntry {
  /** 拡張名（言語共通）。 */
  name: string;
  /** 識別子の表示文字列。 */
  identifier: string;
  /**
   * 識別子が仕様上まだ定まっていない場合の根拠となる SEP 番号。
   * あれば識別子は「未記載（SEP-xxxx）」相当の文言で表示する。
   */
  unlistedSep?: string;
  stage: Maturity;
  /** 段階の行き先（Beta から Core へ取り込まれる予定など）。 */
  destination?: Maturity;
  /** 公式拡張かどうか。 */
  official: boolean;
}

export interface Stage {
  id: StageId;
  /** 段名。 */
  name: string;
  group: GroupId;
  extensions: readonly ExtensionEntry[];
  /** コアに含めた場合に何が起きるか。 */
  ifInCore: string;
  /** 「コアに含めた場合」が特定の拡張についての話なら、その拡張名。 */
  ifInCoreScope?: string;
  /** 前後とのつながり。 */
  connection: string;
  /** 段の主体がコア側にある場合、その仕組みの名前（tools/call など）。 */
  coreBase?: string;
  /** 段についての補足。 */
  note?: string;
  /** 公式拡張がない空白の段として破線で描くか。 */
  dashed: boolean;
  /** 空白の段であることを示す短い文言。 */
  gapNote?: string;
}

export const GROUP_IDS: readonly GroupId[] = [
  "before",
  "trust",
  "medium",
  "state",
];

export const CORE_PREMISES: readonly string[] = [
  "stateless",
  "同期的な要求と応答",
  "tools・resources・prompts",
  "モデルコンテキスト経由",
  "接続が始まってから動く",
];

export const STAGES: readonly Stage[] = [
  {
    id: "cards",
    name: "発見",
    group: "before",
    extensions: [
      {
        name: "Server Cards",
        identifier: "未記載（SEP-2127）",
        unlistedSep: "SEP-2127",
        stage: "Beta",
        official: true,
      },
    ],
    ifInCore:
      "コアが定義できるのは接続後に交わされるメッセージだけであり、接続前にサーバーの素性や対応機能を知る仕組みは、その対象範囲の外にあります。発見の仕組みは、接続の外側に静的な文書として置くしかありません。",
    connection:
      "流れの出発点です。ここで得た接続先と素性の情報が、次の認可でどの方式で臨むかを決める材料になります。",
    dashed: false,
  },
  {
    id: "auth",
    name: "認可",
    group: "trust",
    extensions: [
      {
        name: "Enterprise-Managed Authorization",
        identifier: "io.modelcontextprotocol/enterprise-managed-authorization",
        stage: "Stable",
        official: true,
      },
      {
        name: "OAuth Client Credentials",
        identifier: "io.modelcontextprotocol/oauth-client-credentials",
        stage: "Stable",
        official: true,
      },
    ],
    ifInCore:
      "すべての実装に企業 IdP との連携や machine-to-machine 認証への対応が義務づけられ、個人利用の軽量なローカルサーバーでも認可まわりの適合コストが上がります。組織ごとに異なり改訂も速い認可ポリシーが、半年周期のコアの改訂サイクルに縛られます。",
    connection:
      "Server Cards で得た情報を受けて、接続前に認可方式を選べます。認可が成立して初めて、後段の知識の取得や実行が組織の運用に載ります。",
    dashed: false,
  },
  {
    id: "skills",
    name: "知識",
    group: "medium",
    extensions: [
      {
        name: "Skills over MCP",
        identifier: "io.modelcontextprotocol/skills",
        stage: "Beta",
        official: true,
      },
    ],
    ifInCore:
      "手順書をツール定義と一体化すると、個々の呼び出しでは使わない知識まで毎回の文脈に入り、モデルのコンテキストを消費します。知識だけを更新したい場合でも、サーバー実装の変更と切り離せなくなります。",
    connection:
      "認可済みの接続の上で SKILL.md を読み込み、後段の実行でツールをどの手順と順序で使うかを決めます。",
    dashed: false,
  },
  {
    id: "execution",
    name: "実行",
    group: "state",
    extensions: [
      {
        name: "Tasks",
        identifier: "io.modelcontextprotocol/tasks",
        stage: "Beta",
        destination: "Core",
        official: true,
      },
    ],
    ifInCore:
      "すべてのサーバーとクライアントに、タスクの永続化、ポーリングへの応答、キャンセルの処理が必須になります。その結果、2026-07-28 仕様が得た stateless な水平展開、つまりロードバランサの配下でスティッキーセッションなしに並べられる性質が失われます。",
    ifInCoreScope: "Tasks",
    connection:
      "Skills の手順に従って tools/call で仕事を始めます。長時間の仕事は Tasks のハンドルとして後段へ受け渡され、進行中の状態は提示の段から参照されます。",
    coreBase: "tools/call",
    note: "この段の主体はコアの tools/call です。Tasks は仕事が長時間化した場合の拡張で、Elicitation はコア側の仕組みであり拡張ではありません。",
    dashed: false,
  },
  {
    id: "events",
    name: "反応",
    group: "state",
    extensions: [
      {
        name: "Events",
        identifier: "io.modelcontextprotocol/events",
        stage: "Beta",
        official: true,
      },
    ],
    ifInCore:
      "要求応答だけを行う単純なサーバーにまで、購読の管理、カーソルの保持、配信の再試行や webhook の受け口の実装が波及します。サーバー起点の通知を届けるために、常時接続を維持する前提が戻ってきます。",
    connection:
      "上流システムの変化を通知し、実行の段で新しい Tasks を起動する起点になります。呼ばれるのを待つ流れが、変化に反応する流れへ反転する段です。",
    dashed: false,
  },
  {
    id: "files",
    name: "受け渡し",
    group: "medium",
    extensions: [
      {
        name: "Files",
        identifier: "io.modelcontextprotocol/files",
        stage: "Experimental",
        official: false,
      },
    ],
    ifInCore:
      "ファイルのバイト列をモデルのコンテキストに通す形が標準になると、大きなデータを受け渡すたびにコンテキストとコストを消費します。モデルを通さないデータの通り道は、コアではなく draft 段階の試作として検証が進んでいます。",
    connection:
      "ツールへの入力ファイルと、実行で生まれた大きな成果物の両方を、モデルを通さずに受け渡す段です。この図では実行の後ろに置いていますが、実際には実行の前後両側にまたがります。試作は公式の File Uploads WG が進めていますが、公式拡張一覧に載る拡張はまだ存在せず、ライフサイクルの中で空白になっている唯一の段です。",
    dashed: true,
    gapNote: "公式拡張はまだない空白",
  },
  {
    id: "apps",
    name: "提示",
    group: "medium",
    extensions: [
      {
        name: "MCP Apps",
        identifier: "io.modelcontextprotocol/ui",
        stage: "Stable",
        official: true,
      },
    ],
    ifInCore:
      "すべてのホストに sandboxed iframe の描画基盤と、そのセキュリティ境界の実装が必須になります。画面を持たない CLI やバックグラウンドで動くクライアントは、その時点でコアに適合できなくなります。",
    connection:
      "Tasks のハンドルを参照すれば進行中の仕事の状態を表示でき、完了後は同じ画面で結果を吟味できます。流れの終端で、人間の目と手に戻る段です。",
    dashed: false,
  },
];

/* ------------------------------------------------------------------ */
/* 多言語表示（ja は上の定数がそのまま既定）                                */
/* ------------------------------------------------------------------ */

type StageText = Pick<
  Stage,
  "name" | "ifInCore" | "connection" | "note" | "gapNote"
>;

const STAGE_TEXT: Record<Exclude<Lang, "ja">, Record<StageId, StageText>> = {
  en: {
    cards: {
      name: "Discovery",
      ifInCore:
        "The core can only define the messages exchanged after a connection is established; a way to learn a server's identity and supported features before connecting lies outside its scope. Discovery has no choice but to live outside the connection, as a static document.",
      connection:
        "This is the starting point of the flow. The connection target and identity information obtained here become the material for deciding which method to use in the next stage, authorization.",
    },
    auth: {
      name: "Authorization",
      ifInCore:
        "Every implementation would be required to integrate with enterprise IdPs and support machine-to-machine authentication, raising the authorization-related conformance cost even for lightweight local servers for personal use. Authorization policies, which differ per organization and change quickly, would be bound to the core's six-month revision cycle.",
      connection:
        "Using the information obtained from Server Cards, the authorization method can be chosen before connecting. Only once authorization succeeds do the later stages, such as acquiring knowledge and execution, fit into the organization's operations.",
    },
    skills: {
      name: "Knowledge",
      ifInCore:
        "If procedure documents were merged with tool definitions, knowledge not needed for a given call would enter the context every time, consuming the model's context. Even when you only want to update the knowledge, it could not be separated from changes to the server implementation.",
      connection:
        "On top of the authorized connection, it loads SKILL.md and decides in which procedure and order the tools will be used in the later execution stage.",
    },
    execution: {
      name: "Execution",
      ifInCore:
        "Every server and client would be required to persist tasks, respond to polling, and handle cancellation. As a result, the stateless horizontal scaling gained in the 2026-07-28 specification, that is, the ability to run instances behind a load balancer without sticky sessions, would be lost.",
      connection:
        "Work begins with tools/call, following the procedure from Skills. Long-running work is handed to later stages as a Tasks handle, and its in-progress state is referenced from the presentation stage.",
      note: "The main actor in this stage is the core's tools/call. Tasks is the extension for when work becomes long-running, and Elicitation is a mechanism on the core side, not an extension.",
    },
    events: {
      name: "Reaction",
      ifInCore:
        "The implementation of subscription management, cursor retention, delivery retries, and webhook endpoints would spread even to simple servers that only do request and response. To deliver server-initiated notifications, the assumption of maintaining a persistent connection would come back.",
      connection:
        "It notifies changes in upstream systems and becomes the trigger that starts new Tasks in the execution stage. This is the stage where a flow that waits to be called is inverted into one that reacts to change.",
    },
    files: {
      name: "Handoff",
      ifInCore:
        "If passing file bytes through the model's context became the standard, every handoff of large data would consume context and cost. A data path that bypasses the model is being validated not in the core but as a draft-stage prototype.",
      connection:
        "This stage hands over both input files for tools and large artifacts produced during execution, without going through the model. It is drawn after execution in this map, but in practice it spans both sides of execution. A prototype is being developed by the official File Uploads WG, but no extension listed in the official extensions overview exists yet, making this the only stage in the lifecycle that remains a gap.",
      gapNote: "A gap with no official extension yet",
    },
    apps: {
      name: "Presentation",
      ifInCore:
        "Every host would be required to provide a rendering foundation for sandboxed iframes and to implement its security boundary. CLIs without a screen and clients running in the background would immediately become unable to conform to the core.",
      connection:
        "By referencing the Tasks handle, the state of in-progress work can be displayed, and after completion the results can be examined on the same screen. At the end of the flow, this is the stage that returns to human eyes and hands.",
    },
  },
  es: {
    cards: {
      name: "Descubrimiento",
      ifInCore:
        "El núcleo solo puede definir los mensajes que se intercambian después de establecer la conexión; un mecanismo para conocer la identidad y las funciones compatibles de un servidor antes de conectarse queda fuera de su alcance. El descubrimiento solo puede ubicarse fuera de la conexión, como un documento estático.",
      connection:
        "Es el punto de partida del flujo. La información sobre el destino de conexión y la identidad obtenida aquí sirve de base para decidir con qué método se aborda la siguiente etapa, la autorización.",
    },
    auth: {
      name: "Autorización",
      ifInCore:
        "Todas las implementaciones estarían obligadas a integrarse con el IdP empresarial y a admitir la autenticación machine-to-machine, lo que elevaría el coste de conformidad en torno a la autorización incluso para servidores locales ligeros de uso personal. Las políticas de autorización, que varían según la organización y cambian con rapidez, quedarían atadas al ciclo de revisión semestral del núcleo.",
      connection:
        "Con la información obtenida de Server Cards, se puede elegir el método de autorización antes de conectarse. Solo cuando la autorización se completa, las etapas posteriores, como la obtención de conocimiento y la ejecución, se integran en la operación de la organización.",
    },
    skills: {
      name: "Conocimiento",
      ifInCore:
        "Si los manuales de procedimiento se unificaran con las definiciones de herramientas, incluso el conocimiento que no se usa en una llamada concreta entraría en el contexto cada vez, consumiendo el contexto del modelo. Aunque solo se quisiera actualizar el conocimiento, no podría separarse de los cambios en la implementación del servidor.",
      connection:
        "Sobre la conexión ya autorizada, carga SKILL.md y decide con qué procedimiento y en qué orden se usarán las herramientas en la etapa de ejecución posterior.",
    },
    execution: {
      name: "Ejecución",
      ifInCore:
        "Todos los servidores y clientes tendrían que implementar obligatoriamente la persistencia de tareas, la respuesta al sondeo (polling) y el manejo de cancelaciones. Como resultado, se perdería el escalado horizontal stateless que obtuvo la especificación 2026-07-28, es decir, la capacidad de ejecutar instancias detrás de un balanceador de carga sin sesiones persistentes (sticky sessions).",
      connection:
        "El trabajo comienza con tools/call siguiendo el procedimiento de Skills. El trabajo de larga duración se entrega a las etapas posteriores como un identificador (handle) de Tasks, y su estado en curso se consulta desde la etapa de presentación.",
      note: "El protagonista de esta etapa es tools/call del núcleo. Tasks es la extensión para cuando el trabajo se prolonga, y Elicitation es un mecanismo del lado del núcleo, no una extensión.",
    },
    events: {
      name: "Reacción",
      ifInCore:
        "La gestión de suscripciones, la conservación de cursores, los reintentos de entrega y la implementación de receptores de webhook se extenderían incluso a servidores simples que solo realizan solicitud y respuesta. Para entregar notificaciones iniciadas por el servidor, volvería la premisa de mantener una conexión permanente.",
      connection:
        "Notifica los cambios en los sistemas upstream y se convierte en el punto de partida para lanzar nuevas Tasks en la etapa de ejecución. Es la etapa en la que un flujo que espera ser llamado se invierte en uno que reacciona a los cambios.",
    },
    files: {
      name: "Entrega",
      ifInCore:
        "Si se estandarizara el paso de los bytes de los archivos por el contexto del modelo, cada intercambio de datos grandes consumiría contexto y coste. Una vía de datos que no pasa por el modelo se está validando no en el núcleo, sino como un prototipo en fase draft.",
      connection:
        "Es la etapa que entrega tanto los archivos de entrada para las herramientas como los artefactos grandes generados en la ejecución, sin pasar por el modelo. En este mapa se dibuja detrás de la ejecución, pero en la práctica abarca ambos lados de la ejecución. El prototipo lo desarrolla el File Uploads WG oficial, pero todavía no existe ninguna extensión incluida en la lista oficial de extensiones, y es la única etapa del ciclo de vida que queda como un vacío.",
      gapNote: "Un vacío sin extensión oficial todavía",
    },
    apps: {
      name: "Presentación",
      ifInCore:
        "Todos los hosts tendrían que contar obligatoriamente con una base de renderizado para iframes sandboxed y con la implementación de su frontera de seguridad. Las CLI sin pantalla y los clientes que funcionan en segundo plano dejarían de poder ajustarse al núcleo en ese mismo momento.",
      connection:
        "Al consultar el identificador (handle) de Tasks, se puede mostrar el estado del trabajo en curso y, una vez completado, examinar los resultados en la misma pantalla. Al final del flujo, es la etapa que vuelve a los ojos y las manos de las personas.",
    },
  },
};

const STRINGS = {
  ja: {
    groupAria: "MCP コアと拡張の全体像",
    lifecycleAria: "仕事のライフサイクル7段",
    legendAria: "必然性グループの凡例",
    legendTitle: "色はコアの外に置かれた理由（必然性グループ）",
    groups: {
      before: "接続の前",
      trust: "行為者と信頼",
      medium: "媒体と宛先",
      state: "状態と時間",
    } satisfies Record<GroupId, string>,
    coreTitle: "MCP コア（2026-07-28）",
    premisesLabel: "コアの前提",
    premises: CORE_PREMISES,
    guide:
      "上段はコアが前提とする性質、下段は仕事のライフサイクルの7段です。各段の色帯とラベルは、その拡張がコアの外に置かれた理由（必然性グループ）を表します。段を選ぶと、ここに拡張の詳細、コアに含めた場合に何が起きるか、前後の段とのつながりが表示されます。",
    stageNumber: (n: number) => `${n}`,
    unlisted: (sep: string) => `未記載（${sep}）`,
    unofficial: "公式ではない",
    coreBase: (name: string) => `主体: コアの ${name}`,
    extensionsHeading: "拡張",
    ifInCoreHeading: (scope?: string) =>
      scope
        ? `コアに含めた場合（${scope} について）に何が起きるか`
        : "コアに含めた場合に何が起きるか",
    connectionHeading: "前後とのつながり",
  },
  en: {
    groupAria: "Overview of the MCP core and its extensions",
    lifecycleAria: "The seven stages of the work lifecycle",
    legendAria: "Legend of the necessity groups",
    legendTitle: "Color shows why it lives outside the core (necessity group)",
    groups: {
      before: "Before connecting",
      trust: "Actors and trust",
      medium: "Medium and destination",
      state: "State and time",
    } satisfies Record<GroupId, string>,
    coreTitle: "MCP core (2026-07-28)",
    premisesLabel: "Core premises",
    premises: [
      "stateless",
      "Synchronous request and response",
      "tools, resources, prompts",
      "Via the model context",
      "Runs once a connection starts",
    ],
    guide:
      "The top row shows the properties the core assumes, and the bottom row shows the seven stages of the work lifecycle. The color band and label on each stage indicate why that extension was placed outside the core (its necessity group). Select a stage to see the extension details here, what would happen if it were included in the core, and how it connects to the stages before and after it.",
    stageNumber: (n: number) => `${n}`,
    unlisted: (sep: string) => `Not listed (${sep})`,
    unofficial: "Not official",
    coreBase: (name: string) => `Main actor: core ${name}`,
    extensionsHeading: "Extensions",
    ifInCoreHeading: (scope?: string) =>
      scope
        ? `What would happen if it were in the core (about ${scope})`
        : "What would happen if it were in the core",
    connectionHeading: "Connections to the stages before and after",
  },
  es: {
    groupAria: "Panorama del núcleo de MCP y sus extensiones",
    lifecycleAria: "Las siete etapas del ciclo de vida del trabajo",
    legendAria: "Leyenda de los grupos de necesidad",
    legendTitle:
      "El color indica por qué queda fuera del núcleo (grupo de necesidad)",
    groups: {
      before: "Antes de la conexión",
      trust: "Actores y confianza",
      medium: "Medio y destino",
      state: "Estado y tiempo",
    } satisfies Record<GroupId, string>,
    coreTitle: "Núcleo de MCP (2026-07-28)",
    premisesLabel: "Premisas del núcleo",
    premises: [
      "stateless",
      "Solicitud y respuesta síncronas",
      "tools, resources, prompts",
      "A través del contexto del modelo",
      "Funciona una vez iniciada la conexión",
    ],
    guide:
      "La fila superior muestra las propiedades que el núcleo da por supuestas, y la inferior, las siete etapas del ciclo de vida del trabajo. La banda de color y la etiqueta de cada etapa indican por qué esa extensión se situó fuera del núcleo (su grupo de necesidad). Al seleccionar una etapa, aquí se muestran los detalles de la extensión, qué ocurriría si se incluyera en el núcleo y cómo se conecta con las etapas anterior y posterior.",
    stageNumber: (n: number) => `${n}`,
    unlisted: (sep: string) => `No indicado (${sep})`,
    unofficial: "No oficial",
    coreBase: (name: string) => `Protagonista: ${name} del núcleo`,
    extensionsHeading: "Extensiones",
    ifInCoreHeading: (scope?: string) =>
      scope
        ? `Qué ocurriría si estuviera en el núcleo (sobre ${scope})`
        : "Qué ocurriría si estuviera en el núcleo",
    connectionHeading: "Conexión con las etapas anterior y posterior",
  },
} as const;

type Strings = (typeof STRINGS)[Lang];

export function stagesFor(lang: Lang): readonly Stage[] {
  const t = STRINGS[lang];
  const withIdentifiers = (stage: Stage): Stage => ({
    ...stage,
    extensions: stage.extensions.map((e) =>
      e.unlistedSep ? { ...e, identifier: t.unlisted(e.unlistedSep) } : e,
    ),
  });
  if (lang === "ja") return STAGES.map(withIdentifiers);
  const text = STAGE_TEXT[lang];
  return STAGES.map((s) => withIdentifiers({ ...s, ...text[s.id] }));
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
});

const focusRing = {
  outline: "2px solid",
  outlineColor: "accent.hover",
  outlineOffset: "2px",
} as const;

const coreCard = css({
  display: "flex",
  flexDirection: "column",
  gap: 2,
  w: "full",
  p: 3,
  rounded: "lg",
  borderWidth: 1,
  borderColor: "border.default",
  bg: "bg.elevated",
  color: "text.primary",
  textAlign: "left",
  cursor: "pointer",
  _hover: { borderColor: "accent.primary" },
  _focusVisible: focusRing,
  "&[aria-pressed='true']": {
    borderColor: "accent.primary",
    borderWidth: 2,
  },
});

const coreTitleStyle = css({ fontWeight: "bold", fontSize: "md" });

const premisesLabel = css({ fontSize: "xs", color: "text.secondary" });

const premiseRow = css({
  display: "flex",
  flexWrap: "wrap",
  gap: 2,
});

const premiseChip = css({
  px: 2.5,
  py: 0.5,
  rounded: "full",
  borderWidth: 1,
  borderColor: "border.default",
  bg: "bg.surface",
  fontSize: "xs",
});

const lifecycleRow = css({
  display: "flex",
  flexDirection: { base: "column", md: "row" },
  flexWrap: { md: "wrap" },
  alignItems: "stretch",
  rowGap: 2,
  mt: 4,
});

const lifecycleItem = css({
  display: "flex",
  flexDirection: { base: "column", md: "row" },
  alignItems: { base: "stretch", md: "center" },
  flex: { md: "1 1 11rem" },
  minWidth: 0,
});

const arrow = css({
  color: "text.tertiary",
  fontSize: "lg",
  textAlign: "center",
  lineHeight: 1,
  px: { md: 1 },
  py: { base: 1, md: 0 },
});

const arrowDown = css({ display: { base: "inline", md: "none" } });
const arrowRight = css({ display: { base: "none", md: "inline" } });

const stageButton = css({
  position: "relative",
  display: "flex",
  flexDirection: "column",
  gap: 1.5,
  flex: "1 1 auto",
  minWidth: { md: "9rem" },
  overflow: "hidden",
  pt: 3,
  pb: 2.5,
  px: 2.5,
  rounded: "lg",
  borderWidth: 1,
  borderColor: "border.default",
  bg: "bg.surface",
  color: "text.primary",
  textAlign: "left",
  cursor: "pointer",
  _hover: { borderColor: "accent.primary" },
  _focusVisible: focusRing,
  "&[aria-pressed='true']": {
    borderColor: "accent.primary",
    bg: "accent.muted",
    boxShadow: "0 0 0 1px var(--colors-accent-primary)",
  },
});

const stageButtonDashed = css({
  borderStyle: "dashed",
  borderWidth: 2,
  borderColor: "text.tertiary",
  bg: "bg.page",
});

const band = css({
  position: "absolute",
  top: 0,
  left: 0,
  right: 0,
  h: "5px",
});

const groupBg: Record<GroupId, string> = {
  before: css({ bg: "mcpMap.before" }),
  trust: css({ bg: "mcpMap.trust" }),
  medium: css({ bg: "mcpMap.medium" }),
  state: css({ bg: "mcpMap.state" }),
};

const stageTitle = css({ fontWeight: "bold", fontSize: "sm" });

const stageNumber = css({
  display: "inline-block",
  minW: "1.4em",
  mr: 1,
  color: "text.secondary",
  fontFamily: "mono",
});

const groupLabel = css({
  display: "inline-flex",
  alignItems: "center",
  gap: 1,
  fontSize: "xs",
  color: "text.secondary",
});

const swatch = css({
  display: "inline-block",
  w: "0.7rem",
  h: "0.7rem",
  rounded: "sm",
  flexShrink: 0,
});

const extensionBlock = css({
  display: "flex",
  flexDirection: "column",
  gap: 0.5,
});

const extensionName = css({ fontWeight: "semibold", fontSize: "sm" });

const identifierStyle = css({
  fontFamily: "mono",
  fontSize: "0.6875rem",
  color: "text.secondary",
  overflowWrap: "anywhere",
});

const identifierUnlisted = css({ fontFamily: "sans", fontStyle: "italic" });

const badgeRow = css({
  display: "flex",
  flexWrap: "wrap",
  gap: 1,
  alignItems: "center",
});

const badgeBase = css({
  display: "inline-block",
  px: 1.5,
  py: "1px",
  rounded: "md",
  borderWidth: 1,
  fontSize: "0.6875rem",
  fontWeight: "bold",
  lineHeight: 1.4,
});

const badgeByMaturity: Record<Maturity, string> = {
  Stable: css({
    borderColor: "accent.primary",
    color: "accent.hover",
    bg: "accent.muted",
  }),
  Beta: css({
    borderColor: "border.default",
    color: "text.primary",
    bg: "bg.elevated",
  }),
  Experimental: css({
    borderColor: "warning.text",
    color: "warning.text",
    bg: "warning.bg",
    borderStyle: "dashed",
  }),
  Core: css({
    borderColor: "text.tertiary",
    color: "text.secondary",
    bg: "bg.surface",
  }),
};

const unofficialBadge = css({
  borderColor: "text.tertiary",
  color: "text.secondary",
  borderStyle: "dashed",
});

const gapNoteStyle = css({
  fontSize: "xs",
  fontWeight: "bold",
  color: "warning.text",
});

const coreBaseStyle = css({ fontSize: "xs", color: "text.secondary" });

const legend = css({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  columnGap: 4,
  rowGap: 1,
  mt: 3,
  fontSize: "xs",
  color: "text.secondary",
});

const legendTitle = css({ w: "full", fontWeight: "bold" });

const legendItem = css({
  display: "inline-flex",
  alignItems: "center",
  gap: 1.5,
});

const panel = css({
  mt: 4,
  p: 3,
  rounded: "lg",
  borderWidth: 1,
  borderColor: "border.default",
  bg: "bg.elevated",
  fontSize: "sm",
  "& p": { my: 1, px: 0 },
});

const panelHeading = css({ fontWeight: "bold", fontSize: "md" });

const sectionTitle = css({
  mt: 3,
  fontWeight: "bold",
  color: "text.secondary",
  fontSize: "xs",
  letterSpacing: "0.02em",
});

const panelExtensions = css({
  display: "flex",
  flexDirection: "column",
  gap: 2,
  my: 2,
});

const panelExtension = css({
  display: "flex",
  flexDirection: "column",
  gap: 0.5,
  p: 2,
  rounded: "md",
  borderWidth: 1,
  borderColor: "border.default",
  bg: "bg.surface",
});

const panelExtensionDashed = css({
  borderStyle: "dashed",
  borderColor: "text.tertiary",
});

/* ------------------------------------------------------------------ */
/* 描画                                                                 */
/* ------------------------------------------------------------------ */

type Selection = "core" | StageId;

function MaturityBadges({ ext, t }: { ext: ExtensionEntry; t: Strings }) {
  return (
    <span className={badgeRow}>
      <span
        className={cx(badgeBase, badgeByMaturity[ext.stage])}
        data-maturity={ext.stage}
      >
        {ext.destination ? `${ext.stage} → ${ext.destination}` : ext.stage}
      </span>
      {!ext.official && (
        <span className={cx(badgeBase, unofficialBadge)}>{t.unofficial}</span>
      )}
    </span>
  );
}

function Identifier({ ext }: { ext: ExtensionEntry }) {
  return (
    <span
      className={cx(identifierStyle, ext.unlistedSep && identifierUnlisted)}
    >
      {ext.identifier}
    </span>
  );
}

function GroupLabel({ group, t }: { group: GroupId; t: Strings }) {
  return (
    <span className={groupLabel} data-group={group}>
      <span className={cx(swatch, groupBg[group])} aria-hidden="true" />
      {t.groups[group]}
    </span>
  );
}

function StageButton({
  stage,
  index,
  selected,
  onSelect,
  t,
}: {
  stage: Stage;
  index: number;
  selected: boolean;
  onSelect: (id: StageId) => void;
  t: Strings;
}) {
  return (
    <button
      type="button"
      className={cx(stageButton, stage.dashed && stageButtonDashed)}
      aria-pressed={selected}
      data-stage-id={stage.id}
      data-group={stage.group}
      data-dashed={stage.dashed ? "true" : "false"}
      onClick={() => onSelect(stage.id)}
    >
      <span className={cx(band, groupBg[stage.group])} aria-hidden="true" />
      <span className={stageTitle}>
        <span className={stageNumber}>{t.stageNumber(index + 1)}</span>
        {stage.name}
      </span>
      <GroupLabel group={stage.group} t={t} />
      {stage.coreBase && (
        <span className={coreBaseStyle}>{t.coreBase(stage.coreBase)}</span>
      )}
      {stage.extensions.map((ext) => (
        <span key={ext.name} className={extensionBlock}>
          <span className={extensionName}>{ext.name}</span>
          <Identifier ext={ext} />
          <MaturityBadges ext={ext} t={t} />
        </span>
      ))}
      {stage.gapNote && <span className={gapNoteStyle}>{stage.gapNote}</span>}
    </button>
  );
}

function StageDetail({
  stage,
  index,
  t,
}: {
  stage: Stage;
  index: number;
  t: Strings;
}) {
  return (
    <>
      <p className={panelHeading}>
        {t.stageNumber(index + 1)}. {stage.name}
      </p>
      <p>
        <GroupLabel group={stage.group} t={t} />
      </p>
      {stage.note && <p data-testid="mcp-stage-note">{stage.note}</p>}

      <p className={sectionTitle}>{t.extensionsHeading}</p>
      <div className={panelExtensions}>
        {stage.extensions.map((ext) => (
          <div
            key={ext.name}
            className={cx(panelExtension, stage.dashed && panelExtensionDashed)}
          >
            <span className={extensionName}>{ext.name}</span>
            <Identifier ext={ext} />
            <MaturityBadges ext={ext} t={t} />
          </div>
        ))}
      </div>
      {stage.gapNote && <p className={gapNoteStyle}>{stage.gapNote}</p>}

      <p className={sectionTitle}>{t.ifInCoreHeading(stage.ifInCoreScope)}</p>
      <p data-testid="mcp-stage-if-in-core">{stage.ifInCore}</p>

      <p className={sectionTitle}>{t.connectionHeading}</p>
      <p data-testid="mcp-stage-connection">{stage.connection}</p>
    </>
  );
}

export function McpExtensionMap({ lang = "ja" }: { lang?: Lang }) {
  const t = STRINGS[lang];
  const stages = stagesFor(lang);
  const [selection, setSelection] = useState<Selection>("core");

  const selectedIndex = stages.findIndex((s) => s.id === selection);
  const selectedStage = selectedIndex >= 0 ? stages[selectedIndex] : null;

  return (
    <div className={wrapper} role="group" aria-label={t.groupAria}>
      <button
        type="button"
        className={coreCard}
        aria-pressed={selection === "core"}
        data-testid="mcp-core-card"
        onClick={() => setSelection("core")}
      >
        <span className={coreTitleStyle}>{t.coreTitle}</span>
        <span className={premisesLabel}>{t.premisesLabel}</span>
        <span className={premiseRow}>
          {t.premises.map((p) => (
            <span key={p} className={premiseChip} data-premise>
              {p}
            </span>
          ))}
        </span>
      </button>

      <div className={lifecycleRow} role="list" aria-label={t.lifecycleAria}>
        {stages.map((stage, i) => (
          <div key={stage.id} className={lifecycleItem} role="listitem">
            <StageButton
              stage={stage}
              index={i}
              selected={selection === stage.id}
              onSelect={setSelection}
              t={t}
            />
            {i < stages.length - 1 && (
              <span className={arrow} aria-hidden="true">
                <span className={arrowDown}>↓</span>
                <span className={arrowRight}>→</span>
              </span>
            )}
          </div>
        ))}
      </div>

      <div className={legend} role="group" aria-label={t.legendAria}>
        <span className={legendTitle}>{t.legendTitle}</span>
        {GROUP_IDS.map((g) => (
          <span key={g} className={legendItem} data-legend-group={g}>
            <span className={cx(swatch, groupBg[g])} aria-hidden="true" />
            {t.groups[g]}
          </span>
        ))}
      </div>

      <div
        className={panel}
        aria-live="polite"
        data-testid="mcp-extension-detail"
      >
        {selectedStage ? (
          <StageDetail stage={selectedStage} index={selectedIndex} t={t} />
        ) : (
          <>
            <p className={panelHeading}>{t.coreTitle}</p>
            <p className={css({ color: "text.secondary" })}>{t.guide}</p>
          </>
        )}
      </div>
    </div>
  );
}
