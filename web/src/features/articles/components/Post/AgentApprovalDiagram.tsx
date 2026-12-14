import { css, cx } from "@/styled-system/css";

import type { Lang } from "./lang";

/**
 * AgentApprovalDiagram — BloodHound の攻撃パス分析記事の Alloy 節で使う
 * 静的な SVG 図解。
 *
 * Alloy で検査するモデルの具体例として、攻撃者のメール（UntrustedSource）を
 * 取り込んだエージェントが機密データを読み、外部送信（ExternalSink）に至る
 * 小さなグラフを2つ並べる。
 *
 * - 左「安全な設計」: 外部送信へのエッジは承認からしか出ていないので、
 *   承認が choke point になり「外部送信は必ず承認を経由する」という主張が成立する
 * - 右「迂回のある設計」: 同じグラフに agent → sink の直接エッジを1本足しただけで、
 *   承認を経由しない経路ができ、Alloy は反例を返す
 *
 * インタラクションは持たない。警告は色だけでなく、線の太さとラベル（迂回路）でも
 * 表現する。依存を増やさないため描画は素の SVG + PandaCSS。
 */

/* ------------------------------------------------------------------ */
/* モデルのデータ                                                       */
/* ------------------------------------------------------------------ */

export type ApprovalNodeId = "mail" | "agent" | "data" | "approval" | "sink";

export interface ApprovalNode {
  id: ApprovalNodeId;
  /** ノードの表示名。 */
  label: string;
  /** Alloy モデル上の種別（あるものだけ）。 */
  kind?: "UntrustedSource" | "ExternalSink";
}

export interface ApprovalEdge {
  from: ApprovalNodeId;
  to: ApprovalNodeId;
  /** エッジの説明ラベル。 */
  label: string;
  /** 承認を経由しない迂回路かどうか。 */
  bypass?: boolean;
}

export interface ApprovalPanel {
  id: "safe" | "bypass";
  /** パネルの見出し。 */
  title: string;
  /** パネル下の1行説明。 */
  description: string;
  edges: readonly ApprovalEdge[];
  /** 承認を choke point として強調するか。 */
  highlightChokePoint: boolean;
}

export const APPROVAL_NODES: readonly ApprovalNode[] = [
  { id: "mail", label: "攻撃者のメール", kind: "UntrustedSource" },
  { id: "agent", label: "エージェント" },
  { id: "data", label: "機密データ" },
  { id: "approval", label: "承認" },
  { id: "sink", label: "外部送信", kind: "ExternalSink" },
];

/** 両パネル共通のエッジ。外部送信へは承認からしか到達できない。 */
export const SAFE_EDGES: readonly ApprovalEdge[] = [
  { from: "mail", to: "agent", label: "取り込む" },
  { from: "agent", to: "data", label: "読む" },
  { from: "agent", to: "approval", label: "送信前に承認" },
  { from: "approval", to: "sink", label: "承認後に送信" },
];

/** 右パネルで追加する、承認を経由しない直接の送信経路。 */
export const BYPASS_EDGE: ApprovalEdge = {
  from: "agent",
  to: "sink",
  label: "迂回路",
  bypass: true,
};

export const PANELS: readonly ApprovalPanel[] = [
  {
    id: "safe",
    title: "安全な設計: 主張が成立",
    description: "外部送信は必ず承認を経由する",
    edges: SAFE_EDGES,
    highlightChokePoint: true,
  },
  {
    id: "bypass",
    title: "迂回のある設計: 反例が返る",
    description: "承認を経由しない直接の送信経路がある",
    edges: [...SAFE_EDGES, BYPASS_EDGE],
    highlightChokePoint: false,
  },
];

/* ------------------------------------------------------------------ */
/* 多言語表示（ja は上の定数がそのまま既定）                                */
/* ------------------------------------------------------------------ */

const NODE_LABELS: Record<
  Exclude<Lang, "ja">,
  Record<ApprovalNodeId, string>
> = {
  en: {
    mail: "Attacker's email",
    agent: "Agent",
    data: "Confidential data",
    approval: "Approval",
    sink: "External sending",
  },
  es: {
    mail: "Correo del atacante",
    agent: "Agente",
    data: "Datos confidenciales",
    approval: "Aprobación",
    sink: "Envío externo",
  },
};

const EDGE_LABELS: Record<Exclude<Lang, "ja">, Record<string, string>> = {
  en: {
    "mail->agent": "Ingests",
    "agent->data": "Reads",
    "agent->approval": "Approval before sending",
    "approval->sink": "Sends after approval",
    "agent->sink": "Bypass",
  },
  es: {
    "mail->agent": "Incorpora",
    "agent->data": "Lee",
    "agent->approval": "Aprobación antes de enviar",
    "approval->sink": "Envía tras la aprobación",
    "agent->sink": "Desvío",
  },
};

const PANEL_TEXT: Record<
  Exclude<Lang, "ja">,
  Record<ApprovalPanel["id"], { title: string; description: string }>
> = {
  en: {
    safe: {
      title: "Safe design: the claim holds",
      description: "External sending always goes through approval",
    },
    bypass: {
      title: "Design with a bypass: a counterexample is returned",
      description: "There is a direct sending path that skips approval",
    },
  },
  es: {
    safe: {
      title: "Diseño seguro: la afirmación se cumple",
      description: "El envío externo siempre pasa por la aprobación",
    },
    bypass: {
      title: "Diseño con un desvío: se devuelve un contraejemplo",
      description:
        "Existe una ruta de envío directa que no pasa por la aprobación",
    },
  },
};

const GROUP_ARIA: Record<Lang, string> = {
  ja: "承認を経由する設計と迂回のある設計の比較図",
  en: "Diagram comparing a design that goes through approval with one that has a bypass",
  es: "Diagrama que compara un diseño que pasa por la aprobación con uno que tiene un desvío",
};

function nodesFor(lang: Lang): readonly ApprovalNode[] {
  if (lang === "ja") return APPROVAL_NODES;
  const labels = NODE_LABELS[lang];
  return APPROVAL_NODES.map((n) => ({ ...n, label: labels[n.id] }));
}

function edgesFor(
  lang: Lang,
  edges: readonly ApprovalEdge[],
): readonly ApprovalEdge[] {
  if (lang === "ja") return edges;
  const labels = EDGE_LABELS[lang];
  return edges.map((e) => ({
    ...e,
    label: labels[`${e.from}->${e.to}`] ?? e.label,
  }));
}

function panelsFor(lang: Lang): readonly ApprovalPanel[] {
  if (lang === "ja") return PANELS;
  const text = PANEL_TEXT[lang];
  return PANELS.map((panel) => ({
    ...panel,
    title: text[panel.id].title,
    description: text[panel.id].description,
    edges: edgesFor(lang, panel.edges),
  }));
}

/* ------------------------------------------------------------------ */
/* レイアウト                                                           */
/* ------------------------------------------------------------------ */

const VIEW_W = 340;
const VIEW_H = 290;
const NODE_W = 116;
const NODE_H = 50;
/** 矢印の先端をノードの枠から少し離す余白。 */
const EDGE_GAP = 3;

interface Point {
  x: number;
  y: number;
}

/** ノードの中心座標。左列が mail → agent → data、右列が approval → sink。 */
const LAYOUT: Record<ApprovalNodeId, Point> = {
  mail: { x: 76, y: 40 },
  agent: { x: 76, y: 145 },
  data: { x: 76, y: 250 },
  approval: { x: 264, y: 90 },
  sink: { x: 264, y: 225 },
};

/** 中心 c から点 toward へ向かう直線が、ノードの矩形の枠と交わる点。 */
function clipToNode(c: Point, toward: Point, gap: number): Point {
  const dx = toward.x - c.x;
  const dy = toward.y - c.y;
  const hw = NODE_W / 2 + gap;
  const hh = NODE_H / 2 + gap;
  const t = Math.min(
    dx === 0 ? Number.POSITIVE_INFINITY : hw / Math.abs(dx),
    dy === 0 ? Number.POSITIVE_INFINITY : hh / Math.abs(dy),
  );
  return { x: c.x + dx * t, y: c.y + dy * t };
}

/** エッジを、両端ノードの枠で切り詰めた線分にする。 */
export function edgeSegment(edge: ApprovalEdge): { a: Point; b: Point } {
  const from = LAYOUT[edge.from];
  const to = LAYOUT[edge.to];
  return {
    a: clipToNode(from, to, 0),
    b: clipToNode(to, from, EDGE_GAP),
  };
}

/* ------------------------------------------------------------------ */
/* スタイル                                                             */
/* ------------------------------------------------------------------ */

/** パネルごとに `-${panel.id}` を付けて ID の重複を避ける。 */
const ARROW_ID = "agent-approval-diagram-arrow";
const ARROW_BYPASS_ID = "agent-approval-diagram-arrow-bypass";

const wrapper = css({
  my: 6,
  p: 4,
  borderWidth: 1,
  borderColor: "border.default",
  rounded: "xl",
  bg: "bg.surface",
  color: "text.primary",
});

const panelGrid = css({
  display: "grid",
  gridTemplateColumns: { base: "1fr", md: "1fr 1fr" },
  gap: 4,
});

const panelFigure = css({
  m: 0,
  display: "flex",
  flexDirection: "column",
  gap: 2,
});

const panelTitle = css({
  m: 0,
  fontWeight: "bold",
  fontSize: "sm",
  textAlign: "center",
});

const panelCaption = css({
  fontSize: "sm",
  color: "text.secondary",
  textAlign: "center",
});

const svgStyle = css({
  display: "block",
  width: "100%",
  height: "auto",
  maxWidth: "400px",
  mx: "auto",
  userSelect: "none",
});

const edgeLine = css({
  stroke: "text.tertiary",
  strokeWidth: 1.5,
  fill: "none",
});

const edgeLineBypass = css({
  stroke: "warning.text",
  strokeWidth: 3.5,
});

const edgeLabel = css({
  fill: "text.secondary",
  fontSize: "11px",
  stroke: "bg.surface",
  strokeWidth: 4,
  strokeLinejoin: "round",
  paintOrder: "stroke",
});

const bypassBadgeRect = css({
  fill: "warning.bg",
  stroke: "warning.text",
  strokeWidth: 1.5,
});

const bypassBadgeText = css({
  fill: "warning.text",
  fontSize: "12px",
  fontWeight: "bold",
});

const arrowHead = css({ fill: "text.tertiary" });
const arrowHeadBypass = css({ fill: "warning.text" });

const nodeRect = css({
  fill: "bg.surface",
  stroke: "text.tertiary",
  strokeWidth: 1.5,
});

const nodeRectChokePoint = css({
  fill: "accent.muted",
  stroke: "accent.primary",
  strokeWidth: 3,
});

const kindText = css({
  fill: "text.secondary",
  fontSize: "10px",
  letterSpacing: "0.02em",
});

const labelText = css({ fill: "text.primary", fontSize: "13px" });

const chokePointText = css({
  fill: "accent.hover",
  fontSize: "10px",
  fontWeight: "bold",
});

/* ------------------------------------------------------------------ */
/* 描画                                                                 */
/* ------------------------------------------------------------------ */

function NodeView({
  node,
  chokePoint,
}: {
  node: ApprovalNode;
  chokePoint: boolean;
}) {
  const center = LAYOUT[node.id];
  const x = center.x - NODE_W / 2;
  const y = center.y - NODE_H / 2;
  /** 種別や注記があれば2行、なければ1行で中央に置く。 */
  const hasSubLine = Boolean(node.kind) || chokePoint;
  return (
    <g data-node-id={node.id} data-choke-point={chokePoint ? "true" : "false"}>
      <rect
        x={x}
        y={y}
        width={NODE_W}
        height={NODE_H}
        rx={node.kind ? 4 : 10}
        className={cx(nodeRect, chokePoint && nodeRectChokePoint)}
      />
      {node.kind && (
        <text x={center.x} y={y + 17} textAnchor="middle" className={kindText}>
          {node.kind}
        </text>
      )}
      <text
        x={center.x}
        y={node.kind ? y + 35 : hasSubLine ? y + 22 : center.y + 5}
        textAnchor="middle"
        className={labelText}
        fontWeight={chokePoint ? "bold" : undefined}
      >
        {node.label}
      </text>
      {chokePoint && (
        <text
          x={center.x}
          y={y + 39}
          textAnchor="middle"
          className={chokePointText}
        >
          choke point
        </text>
      )}
    </g>
  );
}

function EdgeView({
  edge,
  panelId,
}: {
  edge: ApprovalEdge;
  panelId: ApprovalPanel["id"];
}) {
  const { a, b } = edgeSegment(edge);
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const bypass = Boolean(edge.bypass);
  const badgeW = 52;
  const badgeH = 20;
  return (
    <g
      data-edge={`${edge.from}->${edge.to}`}
      data-bypass={bypass ? "true" : "false"}
    >
      <line
        x1={a.x}
        y1={a.y}
        x2={b.x}
        y2={b.y}
        className={cx(edgeLine, bypass && edgeLineBypass)}
        markerEnd={`url(#${bypass ? ARROW_BYPASS_ID : ARROW_ID}-${panelId})`}
      />
      {bypass ? (
        <g>
          <rect
            x={mx - badgeW / 2}
            y={my - badgeH / 2}
            width={badgeW}
            height={badgeH}
            rx={badgeH / 2}
            className={bypassBadgeRect}
          />
          <text
            x={mx}
            y={my + 4}
            textAnchor="middle"
            className={bypassBadgeText}
          >
            {edge.label}
          </text>
        </g>
      ) : (
        <text x={mx} y={my + 4} textAnchor="middle" className={edgeLabel}>
          {edge.label}
        </text>
      )}
    </g>
  );
}

function PanelView({
  panel,
  nodes,
}: {
  panel: ApprovalPanel;
  nodes: readonly ApprovalNode[];
}) {
  return (
    <figure className={panelFigure} data-panel={panel.id}>
      <p className={panelTitle}>{panel.title}</p>
      <svg
        className={svgStyle}
        viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
        role="img"
        aria-label={`${panel.title}。${panel.description}。`}
      >
        <defs>
          <marker
            id={`${ARROW_ID}-${panel.id}`}
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto-start-reverse"
          >
            <path d="M 0 0 L 10 5 L 0 10 z" className={arrowHead} />
          </marker>
          <marker
            id={`${ARROW_BYPASS_ID}-${panel.id}`}
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="4"
            markerHeight="4"
            orient="auto-start-reverse"
          >
            <path d="M 0 0 L 10 5 L 0 10 z" className={arrowHeadBypass} />
          </marker>
        </defs>

        {panel.edges.map((e) => (
          <EdgeView key={`${e.from}->${e.to}`} edge={e} panelId={panel.id} />
        ))}

        {nodes.map((n) => (
          <NodeView
            key={n.id}
            node={n}
            chokePoint={panel.highlightChokePoint && n.id === "approval"}
          />
        ))}
      </svg>
      <figcaption className={panelCaption}>{panel.description}</figcaption>
    </figure>
  );
}

export function AgentApprovalDiagram({ lang = "ja" }: { lang?: Lang }) {
  const nodes = nodesFor(lang);
  return (
    <div className={wrapper} role="group" aria-label={GROUP_ARIA[lang]}>
      <div className={panelGrid}>
        {panelsFor(lang).map((p) => (
          <PanelView key={p.id} panel={p} nodes={nodes} />
        ))}
      </div>
    </div>
  );
}
