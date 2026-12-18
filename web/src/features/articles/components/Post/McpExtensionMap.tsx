import { Fragment, useState } from "react";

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
 *   受け渡し → 提示）の流れ。外周の環で順方向を示し、反応 → 実行と提示 → 実行の
 *   戻りは環の内側のフィードバック弧（破線）で示す。
 *
 * 中央のコアと環上の段ボタンはどれも button 要素で、選択した対象の詳細
 * （拡張ごとの識別子と段階、ユースケースのミニ図、コアに含めた場合に何が起きるか、
 * 前後とのつながり、非対応の帰結の分類）を下部のパネルに表示する。ループ図の上の
 * 切替でクライアントの形態を選ぶと、各段ボタンとパネルにその形態での適合度が出る。
 * 依存を増やさないため描画は
 * 素の HTML + SVG（装飾のみ）+ PandaCSS。
 *
 * モバイル幅（md 未満）では環が小さくなり、段ボタンの付随情報（群ラベル、
 * 形態適合度、空白の注記）とコアの前提チップ、フィードバック弧のラベルを
 * 省略する。いずれも選択中の詳細パネル側で確認できる情報であり、md 以上では
 * 従来どおり全て表示する。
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

/**
 * クライアントがその段の拡張に対応しない場合に何が起きるか（非対応の帰結）。
 *
 * - exclusion: 対応しないクライアントは、その仕事の流れから締め出される。
 * - degradation: 仕事は続けられるが、体験や効率が落ちる。
 * - depends-on-use: 帰結の重さが用途によって変わる。
 * - depends-on-scale: 帰結の重さが扱うデータの規模によって変わる。
 */
export type ConsequenceKind =
  "exclusion" | "degradation" | "depends-on-use" | "depends-on-scale";

/** クライアントの形態。 */
export type ClientForm = "desktop" | "web" | "mobile" | "tui" | "sdk";

/** ある形態のクライアントが、その段の拡張に対応する適合度。 */
export type FitLevel = "required" | "possible" | "degraded" | "meaningless";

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
  /** 段階の移行先（Beta から Core へ取り込まれる予定など）。 */
  destination?: Maturity;
  /** 公式拡張かどうか。 */
  official: boolean;
}

/** ユースケースのミニ図の1手順（登場者と、その登場者が行うこと）。 */
export interface UseCaseStep {
  actor: string;
  text: string;
}

/** 段の拡張が使われる具体的な場面。手順は4〜5個。 */
export interface UseCase {
  title: string;
  /** 実例や出典の注記。 */
  source?: string;
  steps: readonly UseCaseStep[];
}

export interface Stage {
  id: StageId;
  /** 段名。 */
  name: string;
  /** 環上のボタンに出す拡張の短縮ラベル（言語共通）。 */
  shortLabel: string;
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
  /** その拡張の具体的なユースケース。 */
  useCases: readonly UseCase[];
  /** クライアントがこの段の拡張に対応しない場合の帰結の分類。 */
  consequenceKind: ConsequenceKind;
  /** クライアントの形態ごとの適合度。 */
  formFit: Record<ClientForm, FitLevel>;
}

export const GROUP_IDS: readonly GroupId[] = [
  "before",
  "trust",
  "medium",
  "state",
];

export const CLIENT_FORMS: readonly ClientForm[] = [
  "desktop",
  "web",
  "mobile",
  "tui",
  "sdk",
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
    shortLabel: "Server Cards",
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
    consequenceKind: "degradation",
    formFit: {
      desktop: "possible",
      web: "possible",
      mobile: "possible",
      tui: "possible",
      sdk: "possible",
    },
    useCases: [
      {
        title: "接続前にサーバーの素性を知る",
        steps: [
          {
            actor: "MCPサーバー",
            text: "/.well-known などに静的な Server Card を公開しておく",
          },
          {
            actor: "クライアント",
            text: "接続先の候補を探して Server Card を取得する",
          },
          {
            actor: "クライアント",
            text: "素性、接続先、対応プロトコルバージョンを読む（ツール一覧は接続後に取得する）",
          },
          {
            actor: "クライアント",
            text: "接続の可否を判断して接続へ進む（認可方式は OAuth のメタデータなどで別途確認する）",
          },
        ],
      },
    ],
  },
  {
    id: "auth",
    name: "認可",
    shortLabel: "EMA · OAuth CC",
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
    consequenceKind: "exclusion",
    formFit: {
      desktop: "possible",
      web: "possible",
      mobile: "possible",
      tui: "possible",
      sdk: "required",
    },
    useCases: [
      {
        title: "従業員は SSO だけで組織のサーバーにつながる",
        source: "実例: Claude の auto-connect（2026年12月1日に一般提供）",
        steps: [
          { actor: "従業員", text: "Okta などの企業 IdP で SSO ログインする" },
          {
            actor: "クライアント",
            text: "SSO の結果を添えて企業 IdP に要求し、ID-JAG を受け取る",
          },
          {
            actor: "MCP側の認可サーバー",
            text: "クライアントから提示された ID-JAG を検証し、アクセストークンを発行する",
          },
          {
            actor: "クライアント",
            text: "個別の OAuth 同意なしに MCP サーバーへ接続する",
          },
        ],
      },
      {
        title: "人のいない夜間バッチがサーバーを呼ぶ",
        steps: [
          {
            actor: "夜間バッチ / CI",
            text: "client credentials で認可サーバーからアクセストークンを取得する",
          },
          {
            actor: "夜間バッチ / CI",
            text: "トークンを添えて、人の同意を経ずにツールを呼び出す",
          },
          {
            actor: "MCPサーバー",
            text: "トークンを検証してツールを実行し、結果を返す",
          },
          { actor: "夜間バッチ / CI", text: "結果を保存して終了する" },
        ],
      },
    ],
  },
  {
    id: "skills",
    name: "知識",
    shortLabel: "Skills over MCP",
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
    consequenceKind: "degradation",
    formFit: {
      desktop: "possible",
      web: "possible",
      mobile: "possible",
      tui: "possible",
      sdk: "possible",
    },
    useCases: [
      {
        title: "サーバーが手順書ごとツールを配る",
        source:
          "実例: Anthropic が 2026年11月24日に発表した Shopify や Atlassian のサーバー",
        steps: [
          {
            actor: "MCPサーバー",
            text: "ツールと一緒にスキル（SKILL.md）を公開する",
          },
          {
            actor: "エージェント",
            text: "必要なときに SKILL.md をオンデマンドで読む",
          },
          {
            actor: "エージェント",
            text: "手順と判断基準に従ってツールの呼び出しを組み立てる",
          },
          {
            actor: "MCPサーバー",
            text: "指示どおりの手順でツールを実行し、結果を返す",
          },
        ],
      },
    ],
  },
  {
    id: "execution",
    name: "実行",
    shortLabel: "Tasks",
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
    consequenceKind: "exclusion",
    formFit: {
      desktop: "possible",
      web: "possible",
      mobile: "degraded",
      tui: "possible",
      sdk: "possible",
    },
    useCases: [
      {
        title: "数時間かかる調査をタスクとして返す",
        source:
          "実例: Anthropic が 2026年11月24日に発表した ZoomInfo のアカウント調査",
        steps: [
          {
            actor: "エージェント",
            text: "tools/call で深いアカウント調査を依頼する",
          },
          {
            actor: "MCPサーバー",
            text: "タスクのハンドル（taskId）を即座に返して接続を解放し、調査を続ける",
          },
          {
            actor: "MCPサーバー",
            text: "数分から数時間、バックグラウンドで調査する",
          },
          {
            actor: "エージェント",
            text: "ハンドルで tasks/get を繰り返して進捗を確認し、完了時に結果を受け取る",
          },
        ],
      },
      {
        title: "実行の途中で人間に確認する（Elicitation）",
        source:
          "実例: Supabase のコスト確認、GitHub のリポジトリ削除前の名前入力",
        steps: [
          {
            actor: "MCPサーバー",
            text: "有料プロジェクトの作成など、高くつく操作に差しかかる",
          },
          {
            actor: "MCPサーバー",
            text: "input_required をクライアントへ返して、人間の確認を求める",
          },
          {
            actor: "人間",
            text: "クライアントの画面で内容を確認して承認し、必要な情報を入力する",
          },
          {
            actor: "クライアント",
            text: "承認内容を添えて再リクエストし、サーバーが処理を再開する",
          },
        ],
      },
    ],
  },
  {
    id: "events",
    name: "反応",
    shortLabel: "Events",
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
    consequenceKind: "depends-on-use",
    formFit: {
      desktop: "possible",
      web: "possible",
      mobile: "degraded",
      tui: "degraded",
      sdk: "possible",
    },
    useCases: [
      {
        title: "上流の変化が次のタスクを起動する",
        steps: [
          {
            actor: "上流システム",
            text: "決済の完了やチケットの状態変化が起きる",
          },
          { actor: "MCPサーバー", text: "変化を検知してイベントを用意する" },
          {
            actor: "クライアント",
            text: "購読済みのイベントを poll、push、webhook のいずれかで受け取る",
          },
          { actor: "エージェント", text: "通知を起点に新しいタスクを起動する" },
        ],
      },
    ],
  },
  {
    id: "files",
    name: "受け渡し",
    shortLabel: "Files",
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
      "ツールへの入力ファイルと、実行で生まれた大きな成果物の両方を、モデルを通さずに受け渡す段です。試作は公式の File Uploads WG が進めていますが、公式拡張一覧に載る拡張はまだ存在せず、ライフサイクルの中で空白になっている唯一の段です。",
    dashed: true,
    gapNote: "公式拡張はまだない空白",
    consequenceKind: "depends-on-scale",
    formFit: {
      desktop: "possible",
      web: "possible",
      mobile: "degraded",
      tui: "possible",
      sdk: "possible",
    },
    useCases: [
      {
        title: "大きな CSV をモデルを通さずに渡す",
        source: "出典: 2026年11月10日の MCP 公式ブログが挙げたユースケース",
        steps: [
          { actor: "利用者", text: "大きな CSV をクライアントに渡す" },
          {
            actor: "クライアント",
            text: "まずメタデータだけを送り、指示された URL へ CSV のバイト列をモデル経由せず直接アップロードする",
          },
          {
            actor: "MCPサーバー（コード実行環境）",
            text: "CSV を処理してレポートを生成する",
          },
          {
            actor: "クライアント",
            text: "モデルを通さずにレポートを取得する",
          },
        ],
      },
    ],
  },
  {
    id: "apps",
    name: "提示",
    shortLabel: "MCP Apps",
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
      "Tasks のハンドルを参照すれば進行中の仕事の状態を表示でき、完了後は同じ画面で結果を吟味できます。人間の目と手に戻る段ですが、終点ではありません。画面での操作が次のツール呼び出しを生み、流れは実行へ戻ります。",
    dashed: false,
    consequenceKind: "degradation",
    formFit: {
      desktop: "possible",
      web: "possible",
      mobile: "degraded",
      tui: "degraded",
      sdk: "meaningless",
    },
    useCases: [
      {
        title: "画面の操作が次のツール呼び出しになる",
        steps: [
          { actor: "MCPサーバー", text: "グラフやフォームの対話画面を返す" },
          {
            actor: "人間",
            text: "画面でパラメータを変えながら結果を吟味する",
          },
          {
            actor: "アプリ",
            text: "操作に応じてクライアント経由で新しいツール呼び出しを発行する",
          },
          { actor: "MCPサーバー", text: "新しい結果を返す" },
          {
            actor: "アプリ / 人間",
            text: "結果で画面が更新され、人間がさらに操作する（ループに戻る）",
          },
        ],
      },
    ],
  },
];

/* ------------------------------------------------------------------ */
/* 多言語表示（ja は上の定数がそのまま既定）                                */
/* ------------------------------------------------------------------ */

type StageText = Pick<
  Stage,
  "name" | "ifInCore" | "connection" | "note" | "gapNote" | "useCases"
>;

const STAGE_TEXT: Record<Exclude<Lang, "ja">, Record<StageId, StageText>> = {
  en: {
    cards: {
      name: "Discovery",
      ifInCore:
        "The core can only define the messages exchanged after a connection is established; a way to learn a server's identity and supported features before connecting lies outside its scope. Discovery has no choice but to live outside the connection, as a static document.",
      connection:
        "This is the starting point of the flow. The connection target and identity information obtained here become the material for deciding which method to use in the next stage, authorization.",
      useCases: [
        {
          title: "Learn a server's identity before connecting",
          steps: [
            {
              actor: "MCP server",
              text: "Publishes a static Server Card in advance at /.well-known or a similar location",
            },
            {
              actor: "Client",
              text: "Looks for candidate servers and fetches their Server Card",
            },
            {
              actor: "Client",
              text: "Reads the identity, endpoint, and supported protocol versions (the tool list is fetched after connecting)",
            },
            {
              actor: "Client",
              text: "Decides whether to connect and proceeds to connect (the authorization method is checked separately, e.g. via OAuth metadata)",
            },
          ],
        },
      ],
    },
    auth: {
      name: "Authorization",
      ifInCore:
        "Every implementation would be required to integrate with enterprise IdPs and support machine-to-machine authentication, raising the authorization-related conformance cost even for lightweight local servers for personal use. Authorization policies, which differ per organization and change quickly, would be bound to the core's six-month revision cycle.",
      connection:
        "Using the information obtained from Server Cards, the authorization method can be chosen before connecting. Only once authorization succeeds do the later stages, such as acquiring knowledge and execution, fit into the organization's operations.",
      useCases: [
        {
          title: "Employees reach the organization's servers with SSO alone",
          source:
            "Example: Claude auto-connect (generally available on December 1, 2026)",
          steps: [
            {
              actor: "Employee",
              text: "Signs in with SSO through an enterprise IdP such as Okta",
            },
            {
              actor: "Client",
              text: "Sends a request to the enterprise IdP with the SSO result and receives an ID-JAG",
            },
            {
              actor: "MCP-side authorization server",
              text: "Validates the ID-JAG presented by the client and issues an access token",
            },
            {
              actor: "Client",
              text: "Connects to the MCP server without individual OAuth consent",
            },
          ],
        },
        {
          title: "An unattended nightly batch calls the server",
          steps: [
            {
              actor: "Nightly batch / CI",
              text: "Obtains an access token from the authorization server with client credentials",
            },
            {
              actor: "Nightly batch / CI",
              text: "Calls tools with the token, without going through human consent",
            },
            {
              actor: "MCP server",
              text: "Validates the token, runs the tool, and returns the result",
            },
            {
              actor: "Nightly batch / CI",
              text: "Saves the results and exits",
            },
          ],
        },
      ],
    },
    skills: {
      name: "Knowledge",
      ifInCore:
        "If procedure documents were merged with tool definitions, knowledge not needed for a given call would enter the context every time, consuming the model's context. Even when you only want to update the knowledge, it could not be separated from changes to the server implementation.",
      connection:
        "On top of the authorized connection, it loads SKILL.md and decides in which procedure and order the tools will be used in the later execution stage.",
      useCases: [
        {
          title:
            "The server distributes its tools together with their procedures",
          source:
            "Example: the Shopify and Atlassian servers announced by Anthropic on November 24, 2026",
          steps: [
            {
              actor: "MCP server",
              text: "Publishes skills (SKILL.md) alongside its tools",
            },
            {
              actor: "Agent",
              text: "Reads SKILL.md on demand when it is needed",
            },
            {
              actor: "Agent",
              text: "Composes tool calls following the procedures and decision criteria",
            },
            {
              actor: "MCP server",
              text: "Runs the tools in the instructed procedure and returns the results",
            },
          ],
        },
      ],
    },
    execution: {
      name: "Execution",
      ifInCore:
        "Every server and client would be required to persist tasks, respond to polling, and handle cancellation. As a result, the stateless horizontal scaling gained in the 2026-07-28 specification, that is, the ability to run instances behind a load balancer without sticky sessions, would be lost.",
      connection:
        "Work begins with tools/call, following the procedure from Skills. Long-running work is handed to later stages as a Tasks handle, and its in-progress state is referenced from the presentation stage.",
      note: "The main actor in this stage is the core's tools/call. Tasks is the extension for when work becomes long-running, and Elicitation is a mechanism on the core side, not an extension.",
      useCases: [
        {
          title: "Return hours-long research as a task",
          source:
            "Example: ZoomInfo account research announced by Anthropic on November 24, 2026",
          steps: [
            {
              actor: "Agent",
              text: "Requests deep account research with tools/call",
            },
            {
              actor: "MCP server",
              text: "Immediately returns a task handle (taskId), releases the connection, and continues the research",
            },
            {
              actor: "MCP server",
              text: "Researches in the background for minutes to hours",
            },
            {
              actor: "Agent",
              text: "Repeatedly calls tasks/get with the handle to check progress, and receives the result on completion",
            },
          ],
        },
        {
          title: "Check with a human in the middle of execution (Elicitation)",
          source:
            "Example: Supabase cost confirmation, and GitHub's name entry before deleting a repository",
          steps: [
            {
              actor: "MCP server",
              text: "Reaches a costly operation, such as creating a paid project",
            },
            {
              actor: "MCP server",
              text: "Returns input_required to the client to ask for human confirmation",
            },
            {
              actor: "Human",
              text: "Reviews the details on the client's screen, approves, and enters the required information",
            },
            {
              actor: "Client",
              text: "Re-sends the request with the approval, and the server resumes processing",
            },
          ],
        },
      ],
    },
    events: {
      name: "Reaction",
      ifInCore:
        "The implementation of subscription management, cursor retention, delivery retries, and webhook endpoints would spread even to simple servers that only do request and response. To deliver server-initiated notifications, the assumption of maintaining a persistent connection would come back.",
      connection:
        "It notifies changes in upstream systems and becomes the trigger that starts new Tasks in the execution stage. This is the stage where a flow that waits to be called is inverted into one that reacts to change.",
      useCases: [
        {
          title: "An upstream change starts the next task",
          steps: [
            {
              actor: "Upstream system",
              text: "A payment completes or a ticket's status changes",
            },
            {
              actor: "MCP server",
              text: "Detects the change and prepares an event",
            },
            {
              actor: "Client",
              text: "Receives subscribed events via poll, push, or webhook",
            },
            {
              actor: "Agent",
              text: "Starts a new task triggered by the notification",
            },
          ],
        },
      ],
    },
    files: {
      name: "Handoff",
      ifInCore:
        "If passing file bytes through the model's context became the standard, every handoff of large data would consume context and cost. A data path that bypasses the model is being validated not in the core but as a draft-stage prototype.",
      connection:
        "This stage hands over both input files for tools and large artifacts produced during execution, without going through the model. A prototype is being developed by the official File Uploads WG, but no extension listed in the official extensions overview exists yet, making this the only stage in the lifecycle that remains a gap.",
      gapNote: "A gap with no official extension yet",
      useCases: [
        {
          title: "Hand over a large CSV without passing it through the model",
          source:
            "Source: a use case cited in the official MCP blog on November 10, 2026",
          steps: [
            { actor: "User", text: "Hands a large CSV to the client" },
            {
              actor: "Client",
              text: "First sends only the metadata, then uploads the CSV bytes directly to the indicated URL without going through the model",
            },
            {
              actor: "MCP server (code execution environment)",
              text: "Processes the CSV and generates a report",
            },
            {
              actor: "Client",
              text: "Retrieves the report without passing it through the model",
            },
          ],
        },
      ],
    },
    apps: {
      name: "Presentation",
      ifInCore:
        "Every host would be required to provide a rendering foundation for sandboxed iframes and to implement its security boundary. CLIs without a screen and clients running in the background would immediately become unable to conform to the core.",
      connection:
        "By referencing the Tasks handle, the state of in-progress work can be displayed, and after completion the results can be examined on the same screen. This stage returns to human eyes and hands, but it is not the end point: actions on the screen produce the next tool call, and the flow returns to execution.",
      useCases: [
        {
          title: "Interactions on screen become the next tool calls",
          steps: [
            {
              actor: "MCP server",
              text: "Returns an interactive screen with charts and forms",
            },
            {
              actor: "Human",
              text: "Examines the results while changing parameters on screen",
            },
            {
              actor: "App",
              text: "Issues new tool calls through the client in response to the interactions",
            },
            { actor: "MCP server", text: "Returns new results" },
            {
              actor: "App / Human",
              text: "The results update the screen, and the human keeps interacting (back to the loop)",
            },
          ],
        },
      ],
    },
  },
  es: {
    cards: {
      name: "Descubrimiento",
      ifInCore:
        "El núcleo solo puede definir los mensajes que se intercambian después de establecer la conexión; un mecanismo para conocer la identidad y las funciones compatibles de un servidor antes de conectarse queda fuera de su alcance. El descubrimiento solo puede ubicarse fuera de la conexión, como un documento estático.",
      connection:
        "Es el punto de partida del flujo. La información sobre el destino de conexión y la identidad obtenida aquí sirve de base para decidir con qué método se aborda la siguiente etapa, la autorización.",
      useCases: [
        {
          title: "Conocer la identidad del servidor antes de conectarse",
          steps: [
            {
              actor: "Servidor MCP",
              text: "Publica de antemano una Server Card estática en /.well-known o en una ubicación similar",
            },
            {
              actor: "Cliente",
              text: "Busca candidatos de servidores a los que conectarse y obtiene su Server Card",
            },
            {
              actor: "Cliente",
              text: "Lee la identidad, el destino de conexión y las versiones de protocolo compatibles (la lista de herramientas se obtiene tras conectarse)",
            },
            {
              actor: "Cliente",
              text: "Decide si se conecta y procede a conectarse (el método de autorización se comprueba por separado, por ejemplo con los metadatos de OAuth)",
            },
          ],
        },
      ],
    },
    auth: {
      name: "Autorización",
      ifInCore:
        "Todas las implementaciones estarían obligadas a integrarse con el IdP empresarial y a admitir la autenticación machine-to-machine, lo que elevaría el coste de conformidad en torno a la autorización incluso para servidores locales ligeros de uso personal. Las políticas de autorización, que varían según la organización y cambian con rapidez, quedarían atadas al ciclo de revisión semestral del núcleo.",
      connection:
        "Con la información obtenida de Server Cards, se puede elegir el método de autorización antes de conectarse. Solo cuando la autorización se completa, las etapas posteriores, como la obtención de conocimiento y la ejecución, se integran en la operación de la organización.",
      useCases: [
        {
          title:
            "Los empleados se conectan a los servidores de la organización solo con SSO",
          source:
            "Ejemplo: auto-connect de Claude (disponible de forma general desde el 1 de diciembre de 2026)",
          steps: [
            {
              actor: "Empleado",
              text: "Inicia sesión con SSO en un IdP empresarial como Okta",
            },
            {
              actor: "Cliente",
              text: "Hace una solicitud al IdP empresarial adjuntando el resultado del SSO y recibe un ID-JAG",
            },
            {
              actor: "Servidor de autorización del lado de MCP",
              text: "Verifica el ID-JAG presentado por el cliente y emite un token de acceso",
            },
            {
              actor: "Cliente",
              text: "Se conecta al servidor MCP sin un consentimiento OAuth individual",
            },
          ],
        },
        {
          title: "Un lote nocturno sin personas llama al servidor",
          steps: [
            {
              actor: "Lote nocturno / CI",
              text: "Obtiene un token de acceso del servidor de autorización con client credentials",
            },
            {
              actor: "Lote nocturno / CI",
              text: "Llama a las herramientas adjuntando el token, sin pasar por el consentimiento de una persona",
            },
            {
              actor: "Servidor MCP",
              text: "Valida el token, ejecuta la herramienta y devuelve el resultado",
            },
            {
              actor: "Lote nocturno / CI",
              text: "Guarda los resultados y termina",
            },
          ],
        },
      ],
    },
    skills: {
      name: "Conocimiento",
      ifInCore:
        "Si los manuales de procedimiento se unificaran con las definiciones de herramientas, incluso el conocimiento que no se usa en una llamada concreta entraría en el contexto cada vez, consumiendo el contexto del modelo. Aunque solo se quisiera actualizar el conocimiento, no podría separarse de los cambios en la implementación del servidor.",
      connection:
        "Sobre la conexión ya autorizada, carga SKILL.md y decide con qué procedimiento y en qué orden se usarán las herramientas en la etapa de ejecución posterior.",
      useCases: [
        {
          title:
            "El servidor distribuye sus herramientas junto con sus manuales de procedimiento",
          source:
            "Ejemplo: los servidores de Shopify y Atlassian anunciados por Anthropic el 24 de noviembre de 2026",
          steps: [
            {
              actor: "Servidor MCP",
              text: "Publica skills (SKILL.md) junto con las herramientas",
            },
            {
              actor: "Agente",
              text: "Lee SKILL.md bajo demanda cuando lo necesita",
            },
            {
              actor: "Agente",
              text: "Construye las llamadas a herramientas siguiendo los procedimientos y criterios de decisión",
            },
            {
              actor: "Servidor MCP",
              text: "Ejecuta las herramientas según el procedimiento indicado y devuelve los resultados",
            },
          ],
        },
      ],
    },
    execution: {
      name: "Ejecución",
      ifInCore:
        "Todos los servidores y clientes tendrían que implementar obligatoriamente la persistencia de tareas, la respuesta al sondeo (polling) y el manejo de cancelaciones. Como resultado, se perdería el escalado horizontal stateless que obtuvo la especificación 2026-07-28, es decir, la capacidad de ejecutar instancias detrás de un balanceador de carga sin sesiones persistentes (sticky sessions).",
      connection:
        "El trabajo comienza con tools/call siguiendo el procedimiento de Skills. El trabajo de larga duración se entrega a las etapas posteriores como un identificador (handle) de Tasks, y su estado en curso se consulta desde la etapa de presentación.",
      note: "El protagonista de esta etapa es tools/call del núcleo. Tasks es la extensión para cuando el trabajo se prolonga, y Elicitation es un mecanismo del lado del núcleo, no una extensión.",
      useCases: [
        {
          title: "Devolver como tarea una investigación de varias horas",
          source:
            "Ejemplo: la investigación de cuentas de ZoomInfo anunciada por Anthropic el 24 de noviembre de 2026",
          steps: [
            {
              actor: "Agente",
              text: "Solicita una investigación profunda de cuentas con tools/call",
            },
            {
              actor: "Servidor MCP",
              text: "Devuelve de inmediato el identificador (handle) de la tarea (taskId), libera la conexión y sigue investigando",
            },
            {
              actor: "Servidor MCP",
              text: "Investiga en segundo plano durante minutos u horas",
            },
            {
              actor: "Agente",
              text: "Llama repetidamente a tasks/get con el identificador para comprobar el progreso y recibe el resultado al terminar",
            },
          ],
        },
        {
          title:
            "Consultar a una persona en mitad de la ejecución (Elicitation)",
          source:
            "Ejemplo: la confirmación de costes de Supabase y la introducción del nombre antes de eliminar un repositorio en GitHub",
          steps: [
            {
              actor: "Servidor MCP",
              text: "Llega a una operación costosa, como crear un proyecto de pago",
            },
            {
              actor: "Servidor MCP",
              text: "Devuelve input_required al cliente para pedir la confirmación de una persona",
            },
            {
              actor: "Persona",
              text: "Revisa el contenido en la pantalla del cliente, lo aprueba e introduce la información necesaria",
            },
            {
              actor: "Cliente",
              text: "Reenvía la solicitud con la aprobación y el servidor reanuda el proceso",
            },
          ],
        },
      ],
    },
    events: {
      name: "Reacción",
      ifInCore:
        "La gestión de suscripciones, la conservación de cursores, los reintentos de entrega y la implementación de receptores de webhook se extenderían incluso a servidores simples que solo realizan solicitud y respuesta. Para entregar notificaciones iniciadas por el servidor, volvería la premisa de mantener una conexión permanente.",
      connection:
        "Notifica los cambios en los sistemas upstream y se convierte en el punto de partida para lanzar nuevas Tasks en la etapa de ejecución. Es la etapa en la que un flujo que espera ser llamado se invierte en uno que reacciona a los cambios.",
      useCases: [
        {
          title: "Un cambio upstream lanza la siguiente tarea",
          steps: [
            {
              actor: "Sistema upstream",
              text: "Se completa un pago o cambia el estado de un ticket",
            },
            {
              actor: "Servidor MCP",
              text: "Detecta el cambio y prepara un evento",
            },
            {
              actor: "Cliente",
              text: "Recibe los eventos suscritos por poll, push o webhook",
            },
            {
              actor: "Agente",
              text: "Lanza una nueva tarea a partir de la notificación",
            },
          ],
        },
      ],
    },
    files: {
      name: "Entrega",
      ifInCore:
        "Si se estandarizara el paso de los bytes de los archivos por el contexto del modelo, cada intercambio de datos grandes consumiría contexto y coste. Una vía de datos que no pasa por el modelo se está validando no en el núcleo, sino como un prototipo en fase draft.",
      connection:
        "Es la etapa que entrega tanto los archivos de entrada para las herramientas como los artefactos grandes generados en la ejecución, sin pasar por el modelo. El prototipo lo desarrolla el File Uploads WG oficial, pero todavía no existe ninguna extensión incluida en la lista oficial de extensiones, y es la única etapa del ciclo de vida que queda como un vacío.",
      gapNote: "Un vacío sin extensión oficial todavía",
      useCases: [
        {
          title: "Entregar un CSV grande sin pasarlo por el modelo",
          source:
            "Fuente: caso de uso citado en el blog oficial de MCP el 10 de noviembre de 2026",
          steps: [
            { actor: "Usuario", text: "Entrega un CSV grande al cliente" },
            {
              actor: "Cliente",
              text: "Primero envía solo los metadatos y luego sube los bytes del CSV directamente a la URL indicada, sin pasar por el modelo",
            },
            {
              actor: "Servidor MCP (entorno de ejecución de código)",
              text: "Procesa el CSV y genera un informe",
            },
            {
              actor: "Cliente",
              text: "Obtiene el informe sin pasarlo por el modelo",
            },
          ],
        },
      ],
    },
    apps: {
      name: "Presentación",
      ifInCore:
        "Todos los hosts tendrían que contar obligatoriamente con una base de renderizado para iframes sandboxed y con la implementación de su frontera de seguridad. Las CLI sin pantalla y los clientes que funcionan en segundo plano dejarían de poder ajustarse al núcleo en ese mismo momento.",
      connection:
        "Al consultar el identificador (handle) de Tasks, se puede mostrar el estado del trabajo en curso y, una vez completado, examinar los resultados en la misma pantalla. Es la etapa que vuelve a los ojos y las manos de las personas, pero no es el punto final: las acciones en la pantalla generan la siguiente llamada a herramientas y el flujo regresa a la ejecución.",
      useCases: [
        {
          title:
            "Las acciones en pantalla se convierten en la siguiente llamada a herramienta",
          steps: [
            {
              actor: "Servidor MCP",
              text: "Devuelve una pantalla interactiva con gráficos y formularios",
            },
            {
              actor: "Persona",
              text: "Examina los resultados mientras cambia parámetros en la pantalla",
            },
            {
              actor: "Aplicación",
              text: "Emite nuevas llamadas a herramientas a través del cliente según las acciones",
            },
            { actor: "Servidor MCP", text: "Devuelve nuevos resultados" },
            {
              actor: "Aplicación / Persona",
              text: "Los resultados actualizan la pantalla y la persona sigue interactuando (vuelve al bucle)",
            },
          ],
        },
      ],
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
      "中央はコアが前提とする性質、周囲の環は仕事のライフサイクルの7段です。流れは提示と反応から実行へ戻るループになっています。各段の色帯とラベルは、その拡張がコアの外に置かれた理由（必然性グループ）を表します。段を選ぶと、ここに拡張の詳細、ユースケースの図、コアに含めた場合に何が起きるか、前後の段とのつながりが表示されます。",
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
    useCaseHeading: "ユースケース",
    feedbackLabel: "実行へ戻る",
    consequenceHeading: "非対応の帰結",
    consequenceKinds: {
      exclusion: "排除型",
      degradation: "劣化型",
      "depends-on-use": "用途依存",
      "depends-on-scale": "規模依存",
    } satisfies Record<ConsequenceKind, string>,
    formHeading: "クライアントの形態",
    forms: {
      desktop: "デスクトップ",
      web: "Web",
      mobile: "モバイル",
      tui: "TUI",
      sdk: "SDK・ヘッドレス",
    } satisfies Record<ClientForm, string>,
    formFitHeading: (form: string) => `クライアントの形態（${form}）での適合度`,
    fits: {
      required: "対応が前提",
      possible: "可能",
      degraded: "劣化する",
      meaningless: "意味を持たない",
    } satisfies Record<FitLevel, string>,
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
      "The center shows the properties the core assumes, and the surrounding ring shows the seven stages of the work lifecycle. The flow forms a loop that returns from presentation and reaction back to execution. The color band and label on each stage indicate why that extension was placed outside the core (its necessity group). Select a stage to see the extension details here, a use-case diagram, what would happen if it were included in the core, and how it connects to the stages before and after it.",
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
    useCaseHeading: "Use cases",
    feedbackLabel: "Back to execution",
    consequenceHeading: "If unsupported",
    consequenceKinds: {
      exclusion: "Exclusion",
      degradation: "Degradation",
      "depends-on-use": "Depends on use",
      "depends-on-scale": "Depends on scale",
    } satisfies Record<ConsequenceKind, string>,
    formHeading: "Client form",
    forms: {
      desktop: "Desktop",
      web: "Web",
      mobile: "Mobile",
      tui: "TUI",
      sdk: "SDK / headless",
    } satisfies Record<ClientForm, string>,
    formFitHeading: (form: string) => `Fit for the client form (${form})`,
    fits: {
      required: "Assumed",
      possible: "Possible",
      degraded: "Degraded",
      meaningless: "Not applicable",
    } satisfies Record<FitLevel, string>,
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
      "El centro muestra las propiedades que el núcleo da por supuestas, y el anillo que lo rodea, las siete etapas del ciclo de vida del trabajo. El flujo forma un bucle que vuelve de la presentación y la reacción a la ejecución. La banda de color y la etiqueta de cada etapa indican por qué esa extensión se situó fuera del núcleo (su grupo de necesidad). Al seleccionar una etapa, aquí se muestran los detalles de la extensión, el diagrama de casos de uso, qué ocurriría si se incluyera en el núcleo y cómo se conecta con las etapas anterior y posterior.",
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
    useCaseHeading: "Casos de uso",
    feedbackLabel: "Volver a la ejecución",
    consequenceHeading: "Si no se admite",
    consequenceKinds: {
      exclusion: "Exclusión",
      degradation: "Degradación",
      "depends-on-use": "Depende del uso",
      "depends-on-scale": "Depende de la escala",
    } satisfies Record<ConsequenceKind, string>,
    formHeading: "Tipo de cliente",
    forms: {
      desktop: "Escritorio",
      web: "Web",
      mobile: "Móvil",
      tui: "TUI",
      sdk: "SDK / sin interfaz",
    } satisfies Record<ClientForm, string>,
    formFitHeading: (form: string) => `Adecuación al tipo de cliente (${form})`,
    fits: {
      required: "Se asume",
      possible: "Posible",
      degraded: "Degradado",
      meaningless: "No aplica",
    } satisfies Record<FitLevel, string>,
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

/** 環の中心からの半径（コンテナ幅に対する %、SVG の viewBox 単位と同じ）。 */
const RING_RADIUS = 36;

/** i 番目の段の角度（度）。cards を真上（-90°）として時計回りに等間隔。 */
function stageAngle(i: number, count: number): number {
  return -90 + (360 / count) * i;
}

function polarPoint(
  angleDeg: number,
  radius: number,
): { x: number; y: number } {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: Math.round((50 + radius * Math.cos(rad)) * 100) / 100,
    y: Math.round((50 + radius * Math.sin(rad)) * 100) / 100,
  };
}

function ringPoint(angleDeg: number): { x: number; y: number } {
  return polarPoint(angleDeg, RING_RADIUS);
}

/** 外周の環とは逆向き（反時計回り）に、環の内側を通って戻るフィードバック弧。 */
export interface FeedbackArc {
  from: StageId;
  to: StageId;
  /** 弧の半径（viewBox 単位）。中心コア（半径約19）の外側に置く。 */
  radius: number;
  /** 弧の中点付近にラベルを出すか。 */
  labeled: boolean;
}

/**
 * 反応 → 実行 と 提示 → 実行 の戻り。2本は反時計回りで区間が重なるため、
 * 半径をずらして描き分ける。
 */
export const FEEDBACK_ARCS: readonly FeedbackArc[] = [
  { from: "events", to: "execution", radius: 23, labeled: false },
  { from: "apps", to: "execution", radius: 26, labeled: true },
];

/** 弧の両端を段のボタンから離すために削る角度（度）。 */
const FEEDBACK_TRIM_DEG = 7;

const loop = css({
  position: "relative",
  w: "full",
  maxW: "40rem",
  aspectRatio: "1",
  mx: "auto",
  mt: 2,
});

const ringLayer = css({
  position: "absolute",
  inset: 0,
  pointerEvents: "none",
  color: "text.tertiary",
  "& svg": { display: "block", w: "full", h: "full" },
});

const feedbackLayer = css({ color: "accent.primary" });

const feedbackLabelStyle = css({
  // モバイル幅では弧の内側にラベルを置く余地がなく、隣接する段ボタンに
  // 隠れてしまうため省略する（弧そのものは残る）。
  display: { base: "none", md: "inline" },
  fontSize: "2.2px",
  fontWeight: "bold",
  fill: "currentColor",
  stroke: "bg.surface",
  strokeWidth: "0.6px",
  paintOrder: "stroke",
});

const coreCard = css({
  position: "absolute",
  left: "50%",
  top: "50%",
  transform: "translate(-50%, -50%)",
  w: "38%",
  aspectRatio: "1",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  gap: { base: 1, md: 1.5 },
  p: { base: 1.5, md: 3 },
  overflow: "hidden",
  rounded: "full",
  borderWidth: 1,
  borderColor: "border.default",
  bg: "bg.elevated",
  color: "text.primary",
  textAlign: "center",
  cursor: "pointer",
  _hover: { borderColor: "accent.primary" },
  _focusVisible: focusRing,
  "&[aria-pressed='true']": {
    borderColor: "accent.primary",
    borderWidth: 2,
  },
});

const coreTitleStyle = css({
  fontWeight: "bold",
  fontSize: { base: "0.625rem", md: "sm" },
  lineHeight: 1.2,
});

const premisesLabel = css({
  display: { base: "none", md: "block" },
  fontSize: "0.6875rem",
  color: "text.secondary",
});

const premiseRow = css({
  // モバイル幅ではコアの円が小さく、チップが円からはみ出すため省略する。
  display: { base: "none", md: "flex" },
  flexWrap: "wrap",
  justifyContent: "center",
  gap: { base: 0.5, md: 1 },
});

const premiseChip = css({
  px: { base: 1, md: 1.5 },
  py: "1px",
  rounded: "full",
  borderWidth: 1,
  borderColor: "border.default",
  bg: "bg.surface",
  fontSize: { base: "0.5rem", md: "0.6875rem" },
  lineHeight: 1.3,
});

const ringItem = css({
  position: "absolute",
  w: "27%",
  transform: "translate(-50%, -50%)",
  display: "flex",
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
  alignItems: "flex-start",
  gap: { base: 0.25, md: 1 },
  w: "full",
  minWidth: 0,
  overflow: "hidden",
  pt: { base: 1.5, md: 2.5 },
  pb: { base: 0.5, md: 2 },
  px: { base: 1, md: 2 },
  rounded: "lg",
  fontSize: { base: "0.625rem", md: "xs" },
  lineHeight: 1.25,
  overflowWrap: "anywhere",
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

const stageTitle = css({
  fontWeight: "bold",
  fontSize: { base: "0.6875rem", md: "sm" },
  // モバイル幅では段名が途中で折り返してボタンが縦に伸び、隣接ボタンと
  // 重なるため、折り返さない（「6 受け渡し」程度の長さは1行に収まる）。
  whiteSpace: { base: "nowrap", md: "normal" },
});

const shortLabelStyle = css({ fontWeight: "semibold" });

/** 環上のボタン内では、バッジや群ラベルをボタンの文字サイズに合わせる。 */
const compact = css({ fontSize: "inherit" });

const compactBadge = css({
  fontSize: { base: "0.5rem", md: "0.625rem" },
  // 狭いボタン内でバッジの文字列が単語の途中で折り返されないようにする。
  whiteSpace: "nowrap",
});

/**
 * 段ボタンの付随情報の包み。モバイル幅ではボタンの高さが隣接ボタンとの
 * 間隔を超えて重なってしまうため表示せず、md 以上では display: contents で
 * 包みを消して従来のレイアウトのまま表示する。
 */
const buttonMeta = css({ display: { base: "none", md: "contents" } });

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

const useCaseBlock = css({
  my: 2,
  p: 2.5,
  rounded: "md",
  borderWidth: 1,
  borderColor: "border.default",
  bg: "bg.surface",
});

const useCaseTitle = css({ fontWeight: "semibold", fontSize: "sm" });

const useCaseSource = css({
  display: "block",
  mt: 0.5,
  fontSize: "xs",
  color: "text.secondary",
});

const flow = css({
  display: "flex",
  flexDirection: { base: "column", md: "row" },
  alignItems: "stretch",
  mt: 2,
});

const flowStep = css({
  display: "flex",
  flexDirection: "column",
  alignItems: "flex-start",
  gap: 1,
  flex: { md: "1 1 0" },
  minWidth: 0,
  p: 2,
  rounded: "md",
  borderWidth: 1,
  borderColor: "border.default",
  bg: "bg.elevated",
  fontSize: "xs",
  lineHeight: 1.5,
  overflowWrap: "anywhere",
});

const actorChip = css({
  display: "inline-block",
  px: 1.5,
  py: "1px",
  rounded: "full",
  borderWidth: 1,
  borderColor: "accent.primary",
  bg: "accent.muted",
  color: "accent.hover",
  fontSize: "0.6875rem",
  fontWeight: "bold",
  lineHeight: 1.4,
});

const flowArrow = css({ alignSelf: "center" });

const consequenceBadge: Record<ConsequenceKind, string> = {
  exclusion: css({
    borderColor: "warning.text",
    color: "warning.text",
    bg: "warning.bg",
  }),
  degradation: css({
    borderColor: "border.default",
    color: "text.primary",
    bg: "bg.elevated",
    borderStyle: "dashed",
  }),
  "depends-on-use": css({
    borderColor: "text.tertiary",
    color: "text.secondary",
    bg: "bg.surface",
  }),
  "depends-on-scale": css({
    borderColor: "text.tertiary",
    color: "text.secondary",
    bg: "bg.surface",
  }),
};

const fitBadge: Record<FitLevel, string> = {
  required: css({
    borderColor: "accent.primary",
    color: "accent.hover",
    bg: "accent.muted",
  }),
  possible: css({
    borderColor: "border.default",
    color: "text.primary",
    bg: "bg.surface",
  }),
  degraded: css({
    borderColor: "warning.text",
    color: "warning.text",
    bg: "warning.bg",
    borderStyle: "dashed",
  }),
  meaningless: css({
    borderColor: "text.tertiary",
    color: "text.secondary",
    bg: "bg.page",
    borderStyle: "dashed",
  }),
};

const labeledLine = css({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: 1.5,
  fontSize: "xs",
  color: "text.secondary",
});

const formSwitch = css({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: 1.5,
  mb: 2,
  fontSize: "xs",
});

const formSwitchTitle = css({
  fontWeight: "bold",
  color: "text.secondary",
  mr: 1,
});

const formButton = css({
  px: 2,
  py: 1,
  rounded: "md",
  borderWidth: 1,
  borderColor: "border.default",
  bg: "bg.surface",
  color: "text.primary",
  fontSize: "xs",
  lineHeight: 1.3,
  cursor: "pointer",
  _hover: { borderColor: "accent.primary" },
  _focusVisible: focusRing,
  "&[aria-pressed='true']": {
    borderColor: "accent.primary",
    bg: "accent.muted",
    color: "accent.hover",
    fontWeight: "bold",
  },
});

/* ------------------------------------------------------------------ */
/* 描画                                                                 */
/* ------------------------------------------------------------------ */

type Selection = "core" | StageId;

function maturityLabel(ext: ExtensionEntry): string {
  return ext.destination ? `${ext.stage} → ${ext.destination}` : ext.stage;
}

function MaturityBadges({
  exts,
  t,
  badgeClassName,
}: {
  exts: readonly ExtensionEntry[];
  t: Strings;
  badgeClassName?: string;
}) {
  // 同じ段階の拡張が並ぶ段（認可など）でもバッジは1つにまとめる。
  const unique = exts.filter(
    (e, i) =>
      exts.findIndex((o) => maturityLabel(o) === maturityLabel(e)) === i,
  );
  return (
    <span className={badgeRow}>
      {unique.map((ext) => (
        <span
          key={maturityLabel(ext)}
          className={cx(badgeBase, badgeByMaturity[ext.stage], badgeClassName)}
          data-maturity={ext.stage}
        >
          {maturityLabel(ext)}
        </span>
      ))}
      {exts.some((e) => !e.official) && (
        <span className={cx(badgeBase, unofficialBadge, badgeClassName)}>
          {t.unofficial}
        </span>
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

function GroupLabel({
  group,
  t,
  className,
}: {
  group: GroupId;
  t: Strings;
  className?: string;
}) {
  return (
    <span className={cx(groupLabel, className)} data-group={group}>
      <span className={cx(swatch, groupBg[group])} aria-hidden="true" />
      {t.groups[group]}
    </span>
  );
}

function FitChip({
  fit,
  t,
  className,
}: {
  fit: FitLevel;
  t: Strings;
  className?: string;
}) {
  return (
    <span
      className={cx(badgeBase, fitBadge[fit], className)}
      data-fit={fit}
      data-testid="mcp-stage-fit-chip"
    >
      {t.fits[fit]}
    </span>
  );
}

function ConsequenceBadge({ kind, t }: { kind: ConsequenceKind; t: Strings }) {
  return (
    <span
      className={cx(badgeBase, consequenceBadge[kind])}
      data-consequence={kind}
    >
      {t.consequenceKinds[kind]}
    </span>
  );
}

/** ループ図の上に置く、クライアントの形態の切替ボタン群。 */
function FormSwitch({
  form,
  onChange,
  t,
}: {
  form: ClientForm;
  onChange: (form: ClientForm) => void;
  t: Strings;
}) {
  return (
    <div
      className={formSwitch}
      role="group"
      aria-label={t.formHeading}
      data-testid="mcp-form-switch"
    >
      <span className={formSwitchTitle}>{t.formHeading}</span>
      {CLIENT_FORMS.map((f) => (
        <button
          key={f}
          type="button"
          className={formButton}
          aria-pressed={form === f}
          data-client-form={f}
          onClick={() => onChange(f)}
        >
          {t.forms[f]}
        </button>
      ))}
    </div>
  );
}

function StageButton({
  stage,
  index,
  selected,
  onSelect,
  form,
  t,
}: {
  stage: Stage;
  index: number;
  selected: boolean;
  onSelect: (id: StageId) => void;
  form: ClientForm;
  t: Strings;
}) {
  const fit = stage.formFit[form];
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
      <span className={shortLabelStyle}>{stage.shortLabel}</span>
      <MaturityBadges
        exts={stage.extensions}
        t={t}
        badgeClassName={compactBadge}
      />
      <span className={buttonMeta}>
        <GroupLabel group={stage.group} t={t} className={compact} />
      </span>
      <span className={buttonMeta}>
        <FitChip fit={fit} t={t} className={compactBadge} />
      </span>
      {stage.gapNote && (
        <span className={buttonMeta}>
          <span className={cx(gapNoteStyle, compact)}>{stage.gapNote}</span>
        </span>
      )}
    </button>
  );
}

/**
 * フィードバック弧1本（環の内側を反時計回りに戻る破線の弧と、その矢印頭）。
 * from 段の角度から to 段の角度へ、角度が減る向きに進む。
 */
function FeedbackArcPath({
  arc,
  stages,
  label,
}: {
  arc: FeedbackArc;
  stages: readonly Stage[];
  label?: string;
}) {
  const count = stages.length;
  const fromIndex = stages.findIndex((s) => s.id === arc.from);
  const toIndex = stages.findIndex((s) => s.id === arc.to);
  if (fromIndex < 0 || toIndex < 0) return null;

  const start = stageAngle(fromIndex, count);
  let end = stageAngle(toIndex, count);
  while (end >= start) end -= 360;
  const a0 = start - FEEDBACK_TRIM_DEG;
  const a1 = end + FEEDBACK_TRIM_DEG;
  const p0 = polarPoint(a0, arc.radius);
  const p1 = polarPoint(a1, arc.radius);
  const largeArc = a0 - a1 > 180 ? 1 : 0;
  // sweep-flag 0: 画面上で反時計回り（角度が減る向き）。
  const d = `M ${p0.x} ${p0.y} A ${arc.radius} ${arc.radius} 0 ${largeArc} 0 ${p1.x} ${p1.y}`;
  // 反時計回りの接線方向は角度 - 90°。
  const headRotation = Math.round((a1 - 90) * 100) / 100;
  const mid = (a0 + a1) / 2;
  const labelPoint = polarPoint(mid, arc.radius + 3);

  return (
    <g data-feedback={`${arc.from}-${arc.to}`}>
      <path
        d={d}
        fill="none"
        stroke="currentColor"
        strokeWidth="0.35"
        strokeDasharray="1.4 0.9"
        strokeLinecap="round"
        data-feedback-arrow
        data-feedback-from={arc.from}
        data-feedback-to={arc.to}
      />
      <path
        d="M -1.2 -1.3 L 1.4 0 L -1.2 1.3 Z"
        fill="currentColor"
        transform={`translate(${p1.x} ${p1.y}) rotate(${headRotation})`}
        data-feedback-head
      />
      {label && (
        <text
          x={labelPoint.x}
          y={labelPoint.y}
          textAnchor="middle"
          dominantBaseline="middle"
          className={feedbackLabelStyle}
          data-feedback-label
        >
          {label}
        </text>
      )}
    </g>
  );
}

/**
 * 環の背面に描く装飾。円環と、段と段の間に置く時計回りの矢印頭に加え、
 * 環の内側に反応・提示から実行へ戻るフィードバック弧を描く。
 */
function LoopRing({ stages, t }: { stages: readonly Stage[]; t: Strings }) {
  const count = stages.length;
  return (
    <div className={ringLayer} aria-hidden="true" data-testid="mcp-loop-ring">
      <svg viewBox="0 0 100 100" focusable="false">
        <circle
          cx="50"
          cy="50"
          r={RING_RADIUS}
          fill="none"
          stroke="currentColor"
          strokeWidth="0.5"
        />
        {stages.map((from, i) => {
          const to = stages[(i + 1) % count];
          const angle = stageAngle(i + 0.5, count);
          const { x, y } = ringPoint(angle);
          return (
            <path
              key={`${from.id}-${to.id}`}
              d="M -1.6 -1.8 L 1.8 0 L -1.6 1.8 Z"
              fill="currentColor"
              transform={`translate(${x} ${y}) rotate(${angle + 90})`}
              data-loop-arrow
              data-from={from.id}
              data-to={to.id}
            />
          );
        })}
        <g className={feedbackLayer}>
          {FEEDBACK_ARCS.map((arc) => (
            <FeedbackArcPath
              key={`${arc.from}-${arc.to}`}
              arc={arc}
              stages={stages}
              label={arc.labeled ? t.feedbackLabel : undefined}
            />
          ))}
        </g>
      </svg>
    </div>
  );
}

function UseCaseFlow({ useCase }: { useCase: UseCase }) {
  return (
    <div className={useCaseBlock} data-testid="mcp-usecase">
      <p className={useCaseTitle}>
        {useCase.title}
        {useCase.source && (
          <span className={useCaseSource}>{useCase.source}</span>
        )}
      </p>
      <div className={flow} role="list" aria-label={useCase.title}>
        {useCase.steps.map((step, i) => (
          <Fragment key={step.text}>
            {i > 0 && (
              <span className={cx(arrow, flowArrow)} aria-hidden="true">
                <span className={arrowDown}>↓</span>
                <span className={arrowRight}>→</span>
              </span>
            )}
            <div
              className={flowStep}
              role="listitem"
              data-testid="mcp-usecase-step"
            >
              <span className={actorChip} data-actor={step.actor}>
                {step.actor}
              </span>
              <span>{step.text}</span>
            </div>
          </Fragment>
        ))}
      </div>
    </div>
  );
}

function StageDetail({
  stage,
  index,
  form,
  t,
}: {
  stage: Stage;
  index: number;
  form: ClientForm;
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
      <p className={labeledLine} data-testid="mcp-stage-consequence">
        <span>{t.consequenceHeading}:</span>
        <ConsequenceBadge kind={stage.consequenceKind} t={t} />
      </p>
      <p className={labeledLine} data-testid="mcp-stage-form-fit">
        <span>{t.formFitHeading(t.forms[form])}:</span>
        <span
          className={cx(badgeBase, fitBadge[stage.formFit[form]])}
          data-fit={stage.formFit[form]}
        >
          {t.fits[stage.formFit[form]]}
        </span>
      </p>
      {stage.coreBase && (
        <p className={coreBaseStyle}>{t.coreBase(stage.coreBase)}</p>
      )}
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
            <MaturityBadges exts={[ext]} t={t} />
          </div>
        ))}
      </div>
      {stage.gapNote && <p className={gapNoteStyle}>{stage.gapNote}</p>}

      <p className={sectionTitle}>{t.useCaseHeading}</p>
      {stage.useCases.map((useCase) => (
        <UseCaseFlow key={useCase.title} useCase={useCase} />
      ))}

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
  const [form, setForm] = useState<ClientForm>("desktop");

  const selectedIndex = stages.findIndex((s) => s.id === selection);
  const selectedStage = selectedIndex >= 0 ? stages[selectedIndex] : null;

  return (
    <div className={wrapper} role="group" aria-label={t.groupAria}>
      <FormSwitch form={form} onChange={setForm} t={t} />

      <div className={loop}>
        <LoopRing stages={stages} t={t} />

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

        <div role="list" aria-label={t.lifecycleAria}>
          {stages.map((stage, i) => {
            const { x, y } = ringPoint(stageAngle(i, stages.length));
            return (
              <div
                key={stage.id}
                className={ringItem}
                role="listitem"
                style={{ left: `${x}%`, top: `${y}%` }}
              >
                <StageButton
                  stage={stage}
                  index={i}
                  selected={selection === stage.id}
                  onSelect={setSelection}
                  form={form}
                  t={t}
                />
              </div>
            );
          })}
        </div>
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
          <StageDetail
            stage={selectedStage}
            index={selectedIndex}
            form={form}
            t={t}
          />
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
