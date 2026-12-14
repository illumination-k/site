import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import {
  APPROVAL_NODES,
  AgentApprovalDiagram,
  BYPASS_EDGE,
  PANELS,
  SAFE_EDGES,
  edgeSegment,
} from "./AgentApprovalDiagram";
import { AgentApprovalDiagramIsland } from "./AgentApprovalDiagramIsland";

function panel(container: HTMLElement, id: string): Element {
  const el = container.querySelector(`[data-panel='${id}']`);
  if (!el) throw new Error(`panel ${id} not found`);
  return el;
}

describe("Post/AgentApprovalDiagram data", () => {
  it("defines the five shared nodes of the Alloy model", () => {
    expect(APPROVAL_NODES.map((n) => n.id)).toEqual([
      "mail",
      "agent",
      "data",
      "approval",
      "sink",
    ]);
    expect(APPROVAL_NODES.find((n) => n.id === "mail")?.kind).toBe(
      "UntrustedSource",
    );
    expect(APPROVAL_NODES.find((n) => n.id === "sink")?.kind).toBe(
      "ExternalSink",
    );
  });

  it("reaches sink only via approval in the safe panel, directly in the bypass panel", () => {
    const [safe, bypass] = PANELS;
    expect(safe.edges).toEqual(SAFE_EDGES);
    expect(safe.edges.filter((e) => e.to === "sink")).toEqual([
      { from: "approval", to: "sink", label: "承認後に送信" },
    ]);
    expect(bypass.edges).toEqual([...SAFE_EDGES, BYPASS_EDGE]);
    expect(BYPASS_EDGE).toMatchObject({ from: "agent", to: "sink" });
  });

  it("edgeSegment clips edges to the node borders", () => {
    const { a, b } = edgeSegment({ from: "mail", to: "agent", label: "" });
    expect(a.x).toBe(b.x);
    // 上のノードの下辺から、下のノードの上辺（矢印の余白込み）まで。
    expect(b.y - a.y).toBeLessThan(105);
    expect(b.y).toBeGreaterThan(a.y);
  });
});

describe("Post/AgentApprovalDiagram rendering", () => {
  it("renders both panel headings and their descriptions", () => {
    render(<AgentApprovalDiagram />);
    expect(screen.getByText("安全な設計: 主張が成立")).toBeTruthy();
    expect(screen.getByText("迂回のある設計: 反例が返る")).toBeTruthy();
    expect(screen.getByText("外部送信は必ず承認を経由する")).toBeTruthy();
    expect(
      screen.getByText("承認を経由しない直接の送信経路がある"),
    ).toBeTruthy();
  });

  it("labels the bypass edge only in the bypass panel", () => {
    const { container } = render(<AgentApprovalDiagram />);
    expect(screen.getAllByText("迂回路")).toHaveLength(1);

    const safe = panel(container, "safe");
    const bypass = panel(container, "bypass");
    expect(safe.querySelectorAll("[data-edge]")).toHaveLength(4);
    expect(bypass.querySelectorAll("[data-edge]")).toHaveLength(5);
    expect(safe.querySelector("[data-bypass='true']")).toBeNull();

    const bypassEdge = bypass.querySelector("[data-bypass='true']");
    expect(bypassEdge?.getAttribute("data-edge")).toBe("agent->sink");
    expect(bypassEdge?.textContent).toContain("迂回路");
  });

  it("emphasises approval as the choke point only in the safe panel", () => {
    const { container } = render(<AgentApprovalDiagram />);
    const safe = panel(container, "safe");
    const bypass = panel(container, "bypass");
    expect(
      safe
        .querySelector("[data-node-id='approval']")
        ?.getAttribute("data-choke-point"),
    ).toBe("true");
    expect(
      bypass
        .querySelector("[data-node-id='approval']")
        ?.getAttribute("data-choke-point"),
    ).toBe("false");
    expect(screen.getAllByText("choke point")).toHaveLength(1);
  });

  it("uses unique arrow marker ids per panel", () => {
    const { container } = render(<AgentApprovalDiagram />);
    const ids = Array.from(container.querySelectorAll("marker")).map(
      (m) => m.id,
    );
    expect(new Set(ids).size).toBe(ids.length);
    for (const line of container.querySelectorAll("line")) {
      const ref = line.getAttribute("marker-end")?.match(/url\(#(.+)\)/)?.[1];
      expect(ids).toContain(ref);
    }
  });

  it("wraps the diagram in an island mount point", () => {
    const { container } = render(<AgentApprovalDiagramIsland />);
    expect(
      container.querySelector("[data-island='agent-approval-diagram']"),
    ).not.toBeNull();
  });
});

describe("Post/AgentApprovalDiagram i18n", () => {
  const KANA = /[぀-んァ-ヶ]/;

  function expectNoJapanese(container: HTMLElement) {
    expect(container.textContent).not.toMatch(KANA);
    for (const el of container.querySelectorAll("[aria-label]")) {
      expect(el.getAttribute("aria-label")).not.toMatch(KANA);
    }
  }

  it("renders English without Japanese UI strings", () => {
    const { container } = render(<AgentApprovalDiagram lang="en" />);
    expectNoJapanese(container);
    expect(screen.getByText("Safe design: the claim holds")).toBeTruthy();
  });

  it("renders Spanish without Japanese UI strings", () => {
    const { container } = render(<AgentApprovalDiagram lang="es" />);
    expectNoJapanese(container);
    expect(
      screen.getByText("Diseño seguro: la afirmación se cumple"),
    ).toBeTruthy();
  });
});
