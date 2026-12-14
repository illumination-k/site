import type { KeyboardEvent } from "react";
import { useMemo, useState } from "react";

import { css, cx } from "@/styled-system/css";

import type { Lang } from "./lang";

/**
 * AttackPathGraph — BloodHound の攻撃パス分析記事用のインタラクティブな SVG 図。
 *
 * 一般ユーザー2人（alice / bob）を開始点、Domain Admins（Tier 0）を終点とする
 * 分岐つきの小さな権限グラフを描く。直線の連鎖ではなく、複数の経路が
 * 1つのノード（svc_deploy）に合流する「実グラフらしい」形にしてあり、
 * 次の3つの見方を切り替えられる。
 *
 * - 通常表示: 全ノードとエッジ
 * - 最短パスをハイライト: BFS で求めた最短パスだけを強調し、他を薄くする
 * - choke point を切断: 全パスが通るノードを除いたグラフで再計算し、
 *   終点への到達パスが0本になることを示す
 *
 * ノードをクリックすると、そのノードの blast radius（到達可能なノード）を
 * 下部のパネルに表示する。統計（パス総数・最短ホップ数・choke point）は
 * いずれもハードコードせず、下の純粋関数で計算する。
 *
 * 依存を増やさないため描画は素の SVG + PandaCSS。
 */

/* ------------------------------------------------------------------ */
/* グラフのデータ型と通し例                                             */
/* ------------------------------------------------------------------ */

export type NodeKind = "User" | "Group" | "Computer";

export type EdgeKind = "MemberOf" | "AdminTo" | "HasSession" | "GenericAll";

export interface GraphNode {
  id: string;
  kind: NodeKind;
  /** ノードの表示名。 */
  label: string;
  /** 補足（開始点・終点などの役割）。 */
  note?: string;
}

export interface GraphEdge {
  from: string;
  to: string;
  kind: EdgeKind;
}

export interface AttackGraph {
  nodes: readonly GraphNode[];
  edges: readonly GraphEdge[];
}

/**
 * 通し例のグラフ。開始点から Domain Admins への単純パスは3本で、
 * 最短は5ホップ（alice → HelpDesk → WKSTN-01 → ops_admin → svc_deploy →
 * Domain Admins）。svc_deploy は全パスが通る choke point になる。
 */
export const EXAMPLE_GRAPH: AttackGraph = {
  nodes: [
    {
      id: "alice",
      kind: "User",
      label: "alice",
      note: "一般ユーザー（開始点）",
    },
    { id: "bob", kind: "User", label: "bob", note: "一般ユーザー（開始点）" },
    { id: "helpdesk", kind: "Group", label: "HelpDesk" },
    { id: "itops", kind: "Group", label: "IT-Ops" },
    { id: "wkstn01", kind: "Computer", label: "WKSTN-01" },
    { id: "srvapp", kind: "Computer", label: "SRV-APP" },
    { id: "srvdb", kind: "Computer", label: "SRV-DB" },
    { id: "opsadmin", kind: "User", label: "ops_admin" },
    { id: "svcbackup", kind: "User", label: "svc_backup" },
    { id: "svcdeploy", kind: "User", label: "svc_deploy" },
    {
      id: "domainadmins",
      kind: "Group",
      label: "Domain Admins",
      note: "Tier 0（終点）",
    },
  ],
  edges: [
    { from: "alice", to: "helpdesk", kind: "MemberOf" },
    { from: "bob", to: "itops", kind: "MemberOf" },
    { from: "helpdesk", to: "wkstn01", kind: "AdminTo" },
    { from: "itops", to: "srvapp", kind: "AdminTo" },
    { from: "wkstn01", to: "opsadmin", kind: "HasSession" },
    { from: "srvapp", to: "svcbackup", kind: "HasSession" },
    { from: "opsadmin", to: "svcdeploy", kind: "GenericAll" },
    { from: "opsadmin", to: "srvdb", kind: "AdminTo" },
    { from: "srvdb", to: "svcdeploy", kind: "HasSession" },
    { from: "svcbackup", to: "svcdeploy", kind: "GenericAll" },
    { from: "svcdeploy", to: "domainadmins", kind: "MemberOf" },
  ],
};

/** 通し例の開始点（侵害を仮定するノード）。 */
export const EXAMPLE_STARTS: readonly string[] = ["alice", "bob"];

/** 通し例の終点（Tier 0）。 */
export const EXAMPLE_TARGET = "domainadmins";

/* ------------------------------------------------------------------ */
/* グラフアルゴリズム（純粋関数）                                       */
/* ------------------------------------------------------------------ */

/** ノード id → 出ていく辺の先の id 一覧（edges の並び順を保つ）。 */
function adjacency(graph: AttackGraph): Map<string, string[]> {
  const ids = new Set(graph.nodes.map((n) => n.id));
  const adj = new Map<string, string[]>();
  for (const id of ids) adj.set(id, []);
  for (const e of graph.edges) {
    if (!ids.has(e.from) || !ids.has(e.to)) continue;
    adj.get(e.from)?.push(e.to);
  }
  return adj;
}

/**
 * 開始点集合から終点への単純パス（同じノードを2度通らないパス）を
 * DFS ですべて列挙する純粋関数。各パスはノード id の配列で、
 * 開始点と終点を両端に含む。グラフに無い開始点は無視する。
 */
export function findAllPaths(
  graph: AttackGraph,
  starts: readonly string[],
  target: string,
): string[][] {
  const adj = adjacency(graph);
  if (!adj.has(target)) return [];
  const paths: string[][] = [];
  const onPath = new Set<string>();
  const path: string[] = [];

  const dfs = (id: string) => {
    path.push(id);
    onPath.add(id);
    if (id === target) {
      paths.push([...path]);
    } else {
      for (const next of adj.get(id) ?? []) {
        if (!onPath.has(next)) dfs(next);
      }
    }
    onPath.delete(id);
    path.pop();
  };

  for (const s of starts) {
    if (adj.has(s)) dfs(s);
  }
  return paths;
}

/**
 * 開始点集合からの多始点 BFS で、終点への最短パスを1本返す純粋関数。
 * 到達できなければ null。同じ長さのパスが複数ある場合は、starts と
 * edges の並び順で先に見つかったものを返す。
 */
export function findShortestPath(
  graph: AttackGraph,
  starts: readonly string[],
  target: string,
): string[] | null {
  const adj = adjacency(graph);
  if (!adj.has(target)) return null;
  const parent = new Map<string, string | null>();
  const queue: string[] = [];
  for (const s of starts) {
    if (adj.has(s) && !parent.has(s)) {
      parent.set(s, null);
      queue.push(s);
    }
  }
  // for-of は反復中に push された要素もたどるため、そのままキューとして使える。
  for (const id of queue) {
    if (id === target) {
      const path: string[] = [];
      for (let cur: string | null = id; cur !== null;) {
        path.unshift(cur);
        cur = parent.get(cur) ?? null;
      }
      return path;
    }
    for (const next of adj.get(id) ?? []) {
      if (parent.has(next)) continue;
      parent.set(next, id);
      queue.push(next);
    }
  }
  return null;
}

/**
 * あるノードから辺をたどって到達可能なノードの集合を返す純粋関数
 * （そのノード自身は含めない）。これがそのノードの blast radius になる。
 */
export function reachableFrom(graph: AttackGraph, nodeId: string): Set<string> {
  const adj = adjacency(graph);
  const seen = new Set<string>();
  if (!adj.has(nodeId)) return seen;
  const stack = [nodeId];
  while (stack.length > 0) {
    const id = stack.pop() as string;
    for (const next of adj.get(id) ?? []) {
      if (next === nodeId || seen.has(next)) continue;
      seen.add(next);
      stack.push(next);
    }
  }
  return seen;
}

/**
 * 開始点から終点への全パスに共通して現れる中間ノード（choke point）を返す
 * 純粋関数。開始点と終点そのものは除く。パスが1本もなければ空配列。
 * 並びは最初のパス上での順序。
 */
export function findChokePoints(
  graph: AttackGraph,
  starts: readonly string[],
  target: string,
): string[] {
  const paths = findAllPaths(graph, starts, target);
  if (paths.length === 0) return [];
  const excluded = new Set([...starts, target]);
  const [first, ...rest] = paths;
  return first.filter(
    (id) => !excluded.has(id) && rest.every((p) => p.includes(id)),
  );
}

/** 指定したノードと、それに接続する辺を取り除いたグラフを返す純粋関数。 */
export function removeNode(graph: AttackGraph, nodeId: string): AttackGraph {
  return {
    nodes: graph.nodes.filter((n) => n.id !== nodeId),
    edges: graph.edges.filter((e) => e.from !== nodeId && e.to !== nodeId),
  };
}

/** パス（ノード id 列）のホップ数（辺の本数）。 */
export function hopCount(path: readonly string[]): number {
  return Math.max(0, path.length - 1);
}

/* ------------------------------------------------------------------ */
/* 多言語表示（ja は上の通し例と既定文がそのまま）                            */
/* ------------------------------------------------------------------ */

const NODE_NOTES: Record<Exclude<Lang, "ja">, Record<string, string>> = {
  en: {
    alice: "Regular user (start)",
    bob: "Regular user (start)",
    domainadmins: "Tier 0 (target)",
  },
  es: {
    alice: "Usuario común (inicio)",
    bob: "Usuario común (inicio)",
    domainadmins: "Tier 0 (destino)",
  },
};

function graphFor(lang: Lang): AttackGraph {
  if (lang === "ja") return EXAMPLE_GRAPH;
  const notes = NODE_NOTES[lang];
  return {
    ...EXAMPLE_GRAPH,
    nodes: EXAMPLE_GRAPH.nodes.map((n) =>
      notes[n.id] ? { ...n, note: notes[n.id] } : n,
    ),
  };
}

const STRINGS = {
  ja: {
    modes: ["通常表示", "最短パスをハイライト", "choke point を切断"],
    cutSuffix: "（切断済み）",
    cutNote: "切断済み",
    noteWrap: (note: string) => `（${note}）`,
    statsAria: "グラフの統計",
    modesAria: "表示の切替",
    svgAria: "攻撃パスグラフの図",
    pathsTotal: (target: string) => `${target} へのパス総数`,
    pathsValue: (n: number) => `${n} 本`,
    shortestHops: "最短ホップ数",
    hopsValue: (n: number | null) => (n === null ? "到達不能" : `${n} ホップ`),
    none: "なし",
    joiner: "、",
    shortestNote: (hops: number | null, path: string) =>
      `最短パス（${hops} ホップ）: ${path}`,
    noPathNote: (target: string) => `${target} への到達パスはありません。`,
    cutNoteText: (
      cutName: string,
      target: string,
      after: number,
      before: number,
      remains: boolean,
    ) =>
      `${cutName} を切断して再計算すると、開始点から ${target} へのパスは ${after} 本になります（切断前は ${before} 本）。${remains ? "迂回路が残るため、このノードは choke point ではありません。" : ""}`,
    noChokeNote: "全パスに共通する choke point はありません。",
    normalNote: (starts: string, target: string) =>
      `開始点（${starts}）から ${target} への権限グラフです。ノードをクリックすると blast radius を表示します。`,
    hint: "ノードをクリック（またはフォーカスして Enter）すると、そのノードの blast radius（そこから到達可能なノード）を表示します。",
    removedText: (name: string) =>
      `は切断されているため、到達可能なノードはありません。`,
    blastLabel: (name: string) => `${name} の blast radius:`,
    reachableCount: (n: number) => `到達可能なノード ${n} 個`,
    reachesTarget: (target: string) => `（${target} に到達可能）`,
    cannotReachTarget: (target: string) => `（${target} には到達不能）`,
    cutButton: "このノードを切断してみる",
  },
  en: {
    modes: [
      "Normal view",
      "Highlight the shortest path",
      "Cut the choke point",
    ],
    cutSuffix: " (cut)",
    cutNote: "Cut",
    noteWrap: (note: string) => ` (${note})`,
    statsAria: "Graph statistics",
    modesAria: "Switch view",
    svgAria: "Attack path graph diagram",
    pathsTotal: (target: string) => `Total paths to ${target}`,
    pathsValue: (n: number) => `${n}`,
    shortestHops: "Shortest hops",
    hopsValue: (n: number | null) => (n === null ? "Unreachable" : `${n} hops`),
    none: "None",
    joiner: ", ",
    shortestNote: (hops: number | null, path: string) =>
      `Shortest path (${hops} hops): ${path}`,
    noPathNote: (target: string) => `There is no path to ${target}.`,
    cutNoteText: (
      cutName: string,
      target: string,
      after: number,
      before: number,
      remains: boolean,
    ) =>
      `Cutting ${cutName} and recomputing leaves ${after} paths from the starting points to ${target} (was ${before} before the cut).${remains ? " A detour remains, so this node is not a choke point." : ""}`,
    noChokeNote: "There is no choke point shared by all paths.",
    normalNote: (starts: string, target: string) =>
      `Privilege graph from the starting points (${starts}) to ${target}. Click a node to show its blast radius.`,
    hint: "Click a node (or focus it and press Enter) to show its blast radius (the nodes reachable from it).",
    removedText: (_name: string) =>
      `has been cut, so there are no reachable nodes.`,
    blastLabel: (name: string) => `Blast radius of ${name}:`,
    reachableCount: (n: number) => `${n} reachable nodes`,
    reachesTarget: (target: string) => ` (can reach ${target})`,
    cannotReachTarget: (target: string) => ` (cannot reach ${target})`,
    cutButton: "Try cutting this node",
  },
  es: {
    modes: [
      "Vista normal",
      "Resaltar la ruta más corta",
      "Cortar el choke point",
    ],
    cutSuffix: " (cortado)",
    cutNote: "Cortado",
    noteWrap: (note: string) => ` (${note})`,
    statsAria: "Estadísticas del grafo",
    modesAria: "Cambiar la vista",
    svgAria: "Diagrama del grafo de rutas de ataque",
    pathsTotal: (target: string) => `Total de rutas hacia ${target}`,
    pathsValue: (n: number) => `${n}`,
    shortestHops: "Saltos mínimos",
    hopsValue: (n: number | null) =>
      n === null ? "Inalcanzable" : `${n} saltos`,
    none: "Ninguno",
    joiner: ", ",
    shortestNote: (hops: number | null, path: string) =>
      `Ruta más corta (${hops} saltos): ${path}`,
    noPathNote: (target: string) => `No hay ninguna ruta hacia ${target}.`,
    cutNoteText: (
      cutName: string,
      target: string,
      after: number,
      before: number,
      remains: boolean,
    ) =>
      `Al cortar ${cutName} y recalcular, quedan ${after} rutas desde los puntos de inicio hasta ${target} (antes del corte había ${before}).${remains ? " Queda un desvío, así que este nodo no es un choke point." : ""}`,
    noChokeNote: "No hay ningún choke point común a todas las rutas.",
    normalNote: (starts: string, target: string) =>
      `Grafo de privilegios desde los puntos de inicio (${starts}) hasta ${target}. Haz clic en un nodo para mostrar su blast radius.`,
    hint: "Haz clic en un nodo (o enfócalo y pulsa Enter) para mostrar su blast radius (los nodos alcanzables desde él).",
    removedText: (_name: string) =>
      `está cortado, así que no hay nodos alcanzables.`,
    blastLabel: (name: string) => `Blast radius de ${name}:`,
    reachableCount: (n: number) => `${n} nodos alcanzables`,
    reachesTarget: (target: string) => ` (puede llegar a ${target})`,
    cannotReachTarget: (target: string) => ` (no puede llegar a ${target})`,
    cutButton: "Probar a cortar este nodo",
  },
} as const;

type Strings = (typeof STRINGS)[Lang];

/* ------------------------------------------------------------------ */
/* レイアウト                                                           */
/* ------------------------------------------------------------------ */

/** SVG 座標系（viewBox）の寸法。 */
const VIEW_W = 560;
const VIEW_H = 700;

/** ノード矩形の寸法。 */
const NODE_W = 160;
const NODE_H = 52;

/**
 * ノード中心の座標。上から下へ侵害が伝播する向きに並べる。左列が alice 側、
 * 右列が bob 側で、両者が svc_deploy に合流する。
 */
const LAYOUT: Readonly<Record<string, { x: number; y: number }>> = {
  alice: { x: 150, y: 50 },
  bob: { x: 410, y: 50 },
  helpdesk: { x: 150, y: 150 },
  itops: { x: 410, y: 150 },
  wkstn01: { x: 150, y: 250 },
  srvapp: { x: 410, y: 250 },
  opsadmin: { x: 150, y: 350 },
  svcbackup: { x: 410, y: 350 },
  srvdb: { x: 90, y: 450 },
  svcdeploy: { x: 280, y: 550 },
  domainadmins: { x: 280, y: 650 },
};

interface Point {
  x: number;
  y: number;
}

/** 中心 c の矩形の境界上で、点 toward へ向かう直線と交わる点。 */
function borderPoint(c: Point, toward: Point): Point {
  const dx = toward.x - c.x;
  const dy = toward.y - c.y;
  if (dx === 0 && dy === 0) return c;
  const tx = dx === 0 ? Number.POSITIVE_INFINITY : NODE_W / 2 / Math.abs(dx);
  const ty = dy === 0 ? Number.POSITIVE_INFINITY : NODE_H / 2 / Math.abs(dy);
  const t = Math.min(tx, ty);
  return { x: c.x + dx * t, y: c.y + dy * t };
}

/** 辺の描画用の始点・終点（ノード矩形の境界上）。 */
function edgeSegment(e: GraphEdge): { a: Point; b: Point } | null {
  const from = LAYOUT[e.from];
  const to = LAYOUT[e.to];
  if (!from || !to) return null;
  return { a: borderPoint(from, to), b: borderPoint(to, from) };
}

function edgeKey(from: string, to: string): string {
  return `${from}->${to}`;
}

/* ------------------------------------------------------------------ */
/* スタイル                                                             */
/* ------------------------------------------------------------------ */

const ARROW_ID = "attack-path-graph-arrow";
const ARROW_HIGHLIGHT_ID = "attack-path-graph-arrow-highlight";

const wrapper = css({
  my: 6,
  p: 4,
  borderWidth: 1,
  borderColor: "border.default",
  rounded: "xl",
  bg: "bg.surface",
  color: "text.primary",
});

const buttonRow = css({
  display: "flex",
  gap: 2,
  flexWrap: "wrap",
  alignItems: "center",
  my: 3,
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

const statsGrid = css({
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
  gap: 2,
  my: 2,
});

const statCard = css({
  p: 2,
  rounded: "lg",
  borderWidth: 1,
  borderColor: "border.default",
  bg: "bg.elevated",
  "& dt": { fontSize: "xs", color: "text.secondary" },
  "& dd": { m: 0, fontWeight: "bold" },
});

const svgStyle = css({
  display: "block",
  width: "100%",
  height: "auto",
  maxWidth: "560px",
  mx: "auto",
  my: 2,
  userSelect: "none",
});

const edgeGroup = css({
  transition: "opacity 0.2s",
  "&[data-dimmed='true']": { opacity: 0.2 },
  "&[data-cut='true']": { opacity: 0.35 },
});

const edgeLine = css({
  stroke: "text.tertiary",
  strokeWidth: 1.5,
  fill: "none",
});

const edgeLineHighlighted = css({
  stroke: "accent.primary",
  strokeWidth: 3.5,
});

const edgeLineCut = css({ strokeDasharray: "5 4" });

/** 辺ラベル。背景色の縁取りで、線と重なっても読めるようにする。 */
const edgeLabel = css({
  fill: "text.secondary",
  fontSize: "10.5px",
  fontFamily: "mono",
  stroke: "bg.surface",
  strokeWidth: 4,
  strokeLinejoin: "round",
  paintOrder: "stroke",
});

const edgeLabelHighlighted = css({
  fill: "accent.hover",
  fontWeight: "bold",
});

const arrowHead = css({ fill: "text.tertiary" });
const arrowHeadHighlighted = css({ fill: "accent.primary" });

const nodeGroup = css({
  cursor: "pointer",
  outline: "none",
  transition: "opacity 0.2s",
  "&[data-dimmed='true']": { opacity: 0.3 },
  "&:focus-visible rect": { stroke: "accent.hover", strokeWidth: 3 },
});

const nodeRect = css({
  fill: "bg.surface",
  stroke: "text.tertiary",
  strokeWidth: 1.5,
  transition: "fill 0.2s, stroke 0.2s",
});

/** Group は二重枠の外側の枠。 */
const groupOuterRect = css({
  fill: "none",
  stroke: "text.tertiary",
  strokeWidth: 1,
});

const nodeRectTarget = css({
  fill: "warning.bg",
  stroke: "warning.text",
  strokeWidth: 2,
});

const nodeRectHighlighted = css({
  fill: "accent.muted",
  stroke: "accent.primary",
  strokeWidth: 3,
});

const nodeRectSelected = css({
  stroke: "accent.hover",
  strokeWidth: 3,
  strokeDasharray: "none",
});

const nodeRectCut = css({
  fill: "bg.elevated",
  stroke: "text.tertiary",
  strokeDasharray: "5 4",
});

const kindText = css({
  fill: "text.secondary",
  fontSize: "10px",
  fontWeight: "bold",
  letterSpacing: "0.04em",
});

const labelText = css({ fill: "text.primary", fontSize: "13px" });

const labelTextCut = css({
  fill: "text.tertiary",
  textDecoration: "line-through",
});

const noteText = css({ fill: "text.secondary", fontSize: "10px" });

const cutMark = css({
  stroke: "text.tertiary",
  strokeWidth: 2,
});

const panel = css({
  mt: 3,
  p: 3,
  rounded: "lg",
  borderWidth: 1,
  borderColor: "border.default",
  bg: "bg.elevated",
  fontSize: "sm",
  "& p": { my: 1 },
});

/* ------------------------------------------------------------------ */
/* コンポーネント                                                       */
/* ------------------------------------------------------------------ */

export type ViewMode = "normal" | "shortest" | "cut";

const MODES: readonly { id: ViewMode }[] = [
  { id: "normal" },
  { id: "shortest" },
  { id: "cut" },
];

/** 開始点・終点を含めたノードの短い表示名。 */
function nodeName(graph: AttackGraph, id: string): string {
  return graph.nodes.find((n) => n.id === id)?.label ?? id;
}

function NodeBox({
  node,
  center,
  isTarget,
  highlighted,
  dimmed,
  cut,
  selected,
  onSelect,
  t,
}: {
  node: GraphNode;
  center: Point;
  isTarget: boolean;
  highlighted: boolean;
  dimmed: boolean;
  cut: boolean;
  selected: boolean;
  onSelect: (id: string) => void;
  t: Strings;
}) {
  const x = center.x - NODE_W / 2;
  const y = center.y - NODE_H / 2;
  /** 種別ごとに形を変える: User は角丸、Computer は角張った矩形、Group は二重枠。 */
  const rx = node.kind === "User" ? 18 : node.kind === "Computer" ? 2 : 8;
  const onKeyDown = (e: KeyboardEvent<SVGGElement>) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onSelect(node.id);
    }
  };
  return (
    <g
      className={nodeGroup}
      data-node-id={node.id}
      data-kind={node.kind}
      data-highlighted={highlighted ? "true" : "false"}
      data-dimmed={dimmed ? "true" : "false"}
      data-cut={cut ? "true" : "false"}
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      aria-label={`${node.kind}: ${node.label}${node.note ? t.noteWrap(node.note) : ""}${cut ? t.cutSuffix : ""}`}
      onClick={() => onSelect(node.id)}
      onKeyDown={onKeyDown}
    >
      {node.kind === "Group" && (
        <rect
          x={x - 4}
          y={y - 4}
          width={NODE_W + 8}
          height={NODE_H + 8}
          rx={rx + 3}
          className={groupOuterRect}
          strokeDasharray={cut ? "5 4" : undefined}
        />
      )}
      <rect
        x={x}
        y={y}
        width={NODE_W}
        height={NODE_H}
        rx={rx}
        className={cx(
          nodeRect,
          isTarget && nodeRectTarget,
          highlighted && nodeRectHighlighted,
          cut && nodeRectCut,
          selected && nodeRectSelected,
        )}
      />
      <text x={center.x} y={y + 15} textAnchor="middle" className={kindText}>
        {node.kind.toUpperCase()}
      </text>
      <text
        x={center.x}
        y={y + 32}
        textAnchor="middle"
        className={cx(labelText, cut && labelTextCut)}
        fontWeight={highlighted || isTarget ? "bold" : undefined}
      >
        {node.label}
      </text>
      {(node.note || cut) && (
        <text x={center.x} y={y + 46} textAnchor="middle" className={noteText}>
          {cut ? t.cutNote : node.note}
        </text>
      )}
      {cut && (
        <g aria-hidden="true">
          <line
            x1={x + 6}
            y1={y + 6}
            x2={x + NODE_W - 6}
            y2={y + NODE_H - 6}
            className={cutMark}
          />
          <line
            x1={x + NODE_W - 6}
            y1={y + 6}
            x2={x + 6}
            y2={y + NODE_H - 6}
            className={cutMark}
          />
        </g>
      )}
    </g>
  );
}

export function AttackPathGraph({ lang = "ja" }: { lang?: Lang }) {
  const t = STRINGS[lang];
  const graph = graphFor(lang);
  const starts = EXAMPLE_STARTS;
  const target = EXAMPLE_TARGET;

  /** 統計はすべて関数で計算する（ハードコードしない）。 */
  const stats = useMemo(() => {
    const paths = findAllPaths(graph, starts, target);
    const shortest = findShortestPath(graph, starts, target);
    const chokePoints = findChokePoints(graph, starts, target);
    /** choke point が1つならそれを、複数なら先頭を既定の切断対象にする。 */
    const cutNode = chokePoints[0] ?? null;
    return { paths, shortest, chokePoints, cutNode };
  }, [graph, starts, target]);

  const [mode, setMode] = useState<ViewMode>("normal");
  const [selected, setSelected] = useState<string | null>(null);
  /** ノード詳細から個別に指定された切断対象（null なら choke point を切る）。 */
  const [customCut, setCustomCut] = useState<string | null>(null);

  const effectiveCutNode = mode === "cut" ? (customCut ?? stats.cutNode) : null;
  const cutResult = useMemo(() => {
    if (!effectiveCutNode) return null;
    const g = removeNode(graph, effectiveCutNode);
    return { graph: g, paths: findAllPaths(g, starts, target) };
  }, [graph, starts, target, effectiveCutNode]);

  const activeGraph = cutResult ? cutResult.graph : graph;
  const activeIds = new Set(activeGraph.nodes.map((n) => n.id));
  /** 切断表示中に、開始点から到達可能なノード（到達不能なものは薄くする）。 */
  const reachableFromStarts = new Set<string>(starts);
  for (const s of starts) {
    for (const id of reachableFrom(activeGraph, s)) reachableFromStarts.add(id);
  }

  const shortestNodes = new Set(
    mode === "shortest" ? (stats.shortest ?? []) : [],
  );
  const shortestEdges = new Set<string>();
  if (mode === "shortest" && stats.shortest) {
    for (let i = 0; i + 1 < stats.shortest.length; i++) {
      shortestEdges.add(edgeKey(stats.shortest[i], stats.shortest[i + 1]));
    }
  }

  /** 選択中ノードの blast radius（表示中のグラフ上で計算する）。 */
  const blast = (() => {
    if (!selected) return null;
    if (!activeIds.has(selected)) return { removed: true as const };
    const reach = reachableFrom(activeGraph, selected);
    return {
      removed: false as const,
      count: reach.size,
      labels: activeGraph.nodes
        .filter((n) => reach.has(n.id))
        .map((n) => n.label),
      reachesTarget: reach.has(target),
    };
  })();

  const shortestHops = stats.shortest ? hopCount(stats.shortest) : null;
  const chokeNames = stats.chokePoints.map((id) => nodeName(graph, id));
  const targetName = nodeName(graph, target);

  const modeNote =
    mode === "shortest"
      ? stats.shortest
        ? t.shortestNote(
            shortestHops,
            stats.shortest.map((id) => nodeName(graph, id)).join(" → "),
          )
        : t.noPathNote(targetName)
      : mode === "cut"
        ? effectiveCutNode && cutResult
          ? t.cutNoteText(
              nodeName(graph, effectiveCutNode),
              targetName,
              cutResult.paths.length,
              stats.paths.length,
              cutResult.paths.length > 0,
            )
          : t.noChokeNote
        : t.normalNote(
            starts.map((id) => nodeName(graph, id)).join(t.joiner),
            targetName,
          );

  return (
    <div className={wrapper}>
      <dl className={statsGrid} aria-label={t.statsAria}>
        <div className={statCard}>
          <dt>{t.pathsTotal(targetName)}</dt>
          <dd data-stat="paths">{t.pathsValue(stats.paths.length)}</dd>
        </div>
        <div className={statCard}>
          <dt>{t.shortestHops}</dt>
          <dd data-stat="shortest">{t.hopsValue(shortestHops)}</dd>
        </div>
        <div className={statCard}>
          <dt>choke point</dt>
          <dd data-stat="choke">
            {chokeNames.length > 0 ? chokeNames.join(t.joiner) : t.none}
          </dd>
        </div>
      </dl>

      <div className={buttonRow} role="group" aria-label={t.modesAria}>
        {MODES.map((m, i) => (
          <button
            key={m.id}
            type="button"
            aria-pressed={m.id === mode}
            className={m.id === mode ? chipActive : chip}
            onClick={() => {
              setCustomCut(null);
              setMode(m.id);
            }}
            disabled={m.id === "cut" && !stats.cutNode}
          >
            {t.modes[i]}
          </button>
        ))}
      </div>

      <p
        aria-live="polite"
        data-testid="attack-path-mode-note"
        className={css({ my: 2, fontSize: "sm" })}
      >
        {modeNote}
      </p>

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
          <marker
            id={ARROW_HIGHLIGHT_ID}
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="5"
            markerHeight="5"
            orient="auto-start-reverse"
          >
            <path d="M 0 0 L 10 5 L 0 10 z" className={arrowHeadHighlighted} />
          </marker>
        </defs>

        {graph.edges.map((e) => {
          const seg = edgeSegment(e);
          if (!seg) return null;
          const key = edgeKey(e.from, e.to);
          const highlighted = shortestEdges.has(key);
          const cut =
            mode === "cut" && (!activeIds.has(e.from) || !activeIds.has(e.to));
          const dimmed =
            (mode === "shortest" && !highlighted) ||
            (mode === "cut" && !cut && !reachableFromStarts.has(e.to));
          const mx = (seg.a.x + seg.b.x) / 2;
          const my = (seg.a.y + seg.b.y) / 2;
          return (
            <g
              key={key}
              className={edgeGroup}
              data-edge={key}
              data-highlighted={highlighted ? "true" : "false"}
              data-dimmed={dimmed ? "true" : "false"}
              data-cut={cut ? "true" : "false"}
              aria-hidden="true"
            >
              <line
                x1={seg.a.x}
                y1={seg.a.y}
                x2={seg.b.x}
                y2={seg.b.y}
                className={cx(
                  edgeLine,
                  highlighted && edgeLineHighlighted,
                  cut && edgeLineCut,
                )}
                markerEnd={`url(#${highlighted ? ARROW_HIGHLIGHT_ID : ARROW_ID})`}
              />
              <text
                x={mx}
                y={my + 4}
                textAnchor="middle"
                className={cx(edgeLabel, highlighted && edgeLabelHighlighted)}
              >
                {e.kind}
              </text>
            </g>
          );
        })}

        {graph.nodes.map((n) => {
          const center = LAYOUT[n.id];
          if (!center) return null;
          const cut = mode === "cut" && !activeIds.has(n.id);
          const highlighted = shortestNodes.has(n.id);
          const dimmed =
            (mode === "shortest" && !highlighted) ||
            (mode === "cut" && !cut && !reachableFromStarts.has(n.id));
          return (
            <NodeBox
              key={n.id}
              node={n}
              center={center}
              isTarget={n.id === target}
              highlighted={highlighted}
              dimmed={dimmed}
              cut={cut}
              selected={selected === n.id}
              onSelect={(id) => setSelected((cur) => (cur === id ? null : id))}
              t={t}
            />
          );
        })}
      </svg>

      <div className={panel} aria-live="polite" data-testid="blast-radius">
        {!selected || !blast ? (
          <p className={css({ color: "text.secondary" })}>{t.hint}</p>
        ) : blast.removed ? (
          <p>
            <strong>{nodeName(graph, selected)}</strong>{" "}
            {t.removedText(nodeName(graph, selected))}
          </p>
        ) : (
          <>
            <p>
              {lang === "ja" ? (
                <>
                  <strong>{nodeName(graph, selected)}</strong> の blast radius:
                  到達可能なノード {blast.count} 個
                  {blast.reachesTarget
                    ? `（${targetName} に到達可能）`
                    : `（${targetName} には到達不能）`}
                </>
              ) : (
                <>
                  {t.blastLabel(nodeName(graph, selected))}{" "}
                  {t.reachableCount(blast.count)}
                  {blast.reachesTarget
                    ? t.reachesTarget(targetName)
                    : t.cannotReachTarget(targetName)}
                </>
              )}
            </p>
            {blast.labels.length > 0 && (
              <p className={css({ color: "text.secondary" })}>
                {blast.labels.join(t.joiner)}
              </p>
            )}
            {selected !== target && (
              <p>
                <button
                  type="button"
                  className={chip}
                  onClick={() => {
                    setCustomCut(selected);
                    setMode("cut");
                  }}
                >
                  {t.cutButton}
                </button>
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
