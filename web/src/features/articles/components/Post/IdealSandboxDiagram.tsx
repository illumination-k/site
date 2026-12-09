import type { KeyboardEvent } from "react";
import { useState } from "react";

import { css, cx } from "@/styled-system/css";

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

function ElementBox({
  el,
  highlighted,
  dimmed,
  onSelect,
}: {
  el: ElementInfo;
  highlighted: boolean;
  dimmed: boolean;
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

export function IdealSandboxDiagram() {
  const [selected, setSelected] = useState<DomainId | null>(null);

  const toggle = (id: DomainId) =>
    setSelected((cur) => (cur === id ? null : id));

  const info = DOMAINS.find((d) => d.id === selected) ?? null;
  const highlightedIds = new Set(selected ? elementsForDomain(selected) : []);

  const gateway = ELEMENTS.find((e) => e.id === "gateway");
  const proxy = ELEMENTS.find((e) => e.id === "proxy");
  const approval = ELEMENTS.find((e) => e.id === "approval");
  const model = ELEMENTS.find((e) => e.id === "model");
  const transcript = ELEMENTS.find((e) => e.id === "transcript");
  const log = ELEMENTS.find((e) => e.id === "log");

  return (
    <div className={wrapper} data-selected-domain={selected ?? ""}>
      <div className={chipRow} role="group" aria-label="領域の選択">
        {DOMAINS.map((d) => (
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

      <svg
        className={svgStyle}
        viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
        role="group"
        aria-label="理想の sandbox 像の図"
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
          ホスト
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
          内側に資格情報を置かない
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
            外部
          </tspan>
          <tspan
            x={EXTERNAL.x + EXTERNAL.w / 2}
            dy="1.4em"
            className={noteText}
          >
            （API・Web）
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
              資格情報は境界の外側で注入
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

        {ELEMENTS.map((el) => {
          const highlighted = highlightedIds.has(el.id);
          const dimmed =
            selected !== null && el.domain !== null && !highlighted;
          return (
            <ElementBox
              key={el.id}
              el={el}
              highlighted={highlighted}
              dimmed={dimmed}
              onSelect={toggle}
            />
          );
        })}
      </svg>

      <div className={panel} aria-live="polite" data-testid="domain-panel">
        {info ? (
          <>
            <p className={css({ fontWeight: "bold", my: 1 })}>{info.label}</p>
            <dl className={dl}>
              <dt>決めること</dt>
              <dd>{info.decides}</dd>
              <dt>執行の仕組み</dt>
              <dd>{info.mechanism}</dd>
              <dt>現状</dt>
              <dd>{info.status}</dd>
            </dl>
          </>
        ) : (
          <p className={css({ my: 1, color: "text.secondary" })}>
            領域を選ぶと、その領域で「何を決めるか」「執行の仕組み」「現状」が表示されます。
          </p>
        )}
      </div>
    </div>
  );
}
