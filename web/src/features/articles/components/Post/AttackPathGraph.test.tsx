import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import {
  AttackPathGraph,
  EXAMPLE_GRAPH,
  EXAMPLE_STARTS,
  EXAMPLE_TARGET,
  findAllPaths,
  findChokePoints,
  findShortestPath,
  hopCount,
  reachableFrom,
  removeNode,
} from "./AttackPathGraph";
import type { AttackGraph } from "./AttackPathGraph";

describe("Post/AttackPathGraph graph algorithms", () => {
  it("findAllPaths enumerates 3 simple paths that all pass through svc_deploy", () => {
    const paths = findAllPaths(EXAMPLE_GRAPH, EXAMPLE_STARTS, EXAMPLE_TARGET);
    expect(paths).toHaveLength(3);
    for (const p of paths) {
      expect(EXAMPLE_STARTS).toContain(p[0]);
      expect(p[p.length - 1]).toBe(EXAMPLE_TARGET);
      expect(p).toContain("svcdeploy");
    }
    expect(paths).toContainEqual([
      "alice",
      "helpdesk",
      "wkstn01",
      "opsadmin",
      "srvdb",
      "svcdeploy",
      "domainadmins",
    ]);
  });

  it("findShortestPath returns a 5-hop path (6 nodes) via BFS", () => {
    const path = findShortestPath(
      EXAMPLE_GRAPH,
      EXAMPLE_STARTS,
      EXAMPLE_TARGET,
    );
    expect(path).not.toBeNull();
    expect(path).toHaveLength(6);
    expect(hopCount(path ?? [])).toBe(5);
    expect(path).toEqual([
      "alice",
      "helpdesk",
      "wkstn01",
      "opsadmin",
      "svcdeploy",
      "domainadmins",
    ]);
  });

  it("findChokePoints returns only svc_deploy", () => {
    expect(
      findChokePoints(EXAMPLE_GRAPH, EXAMPLE_STARTS, EXAMPLE_TARGET),
    ).toEqual(["svcdeploy"]);
  });

  it("removeNode(svc_deploy) leaves no path to Domain Admins", () => {
    const cut = removeNode(EXAMPLE_GRAPH, "svcdeploy");
    expect(cut.nodes.some((n) => n.id === "svcdeploy")).toBe(false);
    expect(
      cut.edges.some((e) => e.from === "svcdeploy" || e.to === "svcdeploy"),
    ).toBe(false);
    expect(findAllPaths(cut, EXAMPLE_STARTS, EXAMPLE_TARGET)).toHaveLength(0);
    expect(findShortestPath(cut, EXAMPLE_STARTS, EXAMPLE_TARGET)).toBeNull();
    expect(findChokePoints(cut, EXAMPLE_STARTS, EXAMPLE_TARGET)).toEqual([]);
  });

  it("reachableFrom returns the blast radius excluding the node itself", () => {
    expect([...reachableFrom(EXAMPLE_GRAPH, "opsadmin")].sort()).toEqual(
      ["domainadmins", "srvdb", "svcdeploy"].sort(),
    );
    expect(reachableFrom(EXAMPLE_GRAPH, "domainadmins").size).toBe(0);
    expect(reachableFrom(EXAMPLE_GRAPH, "alice").size).toBe(6);
    expect(reachableFrom(EXAMPLE_GRAPH, "missing").size).toBe(0);
  });

  it("handles cycles without looping forever", () => {
    const cyclic: AttackGraph = {
      nodes: [
        { id: "a", kind: "User", label: "a" },
        { id: "b", kind: "Group", label: "b" },
        { id: "t", kind: "Group", label: "t" },
      ],
      edges: [
        { from: "a", to: "b", kind: "MemberOf" },
        { from: "b", to: "a", kind: "GenericAll" },
        { from: "b", to: "t", kind: "MemberOf" },
      ],
    };
    expect(findAllPaths(cyclic, ["a"], "t")).toEqual([["a", "b", "t"]]);
    expect(findShortestPath(cyclic, ["a"], "t")).toEqual(["a", "b", "t"]);
    expect([...reachableFrom(cyclic, "a")].sort()).toEqual(["b", "t"]);
    expect(findChokePoints(cyclic, ["a"], "t")).toEqual(["b"]);
  });
});

describe("Post/AttackPathGraph", () => {
  it("renders the graph and computed statistics", () => {
    const { container } = render(<AttackPathGraph />);
    expect(container.querySelector("svg")).toBeTruthy();
    expect(container.querySelectorAll("[data-node-id]")).toHaveLength(
      EXAMPLE_GRAPH.nodes.length,
    );
    expect(container.querySelectorAll("[data-edge]")).toHaveLength(
      EXAMPLE_GRAPH.edges.length,
    );
    expect(container.querySelector("[data-stat='paths']")?.textContent).toBe(
      "3 本",
    );
    expect(container.querySelector("[data-stat='shortest']")?.textContent).toBe(
      "5 ホップ",
    );
    expect(container.querySelector("[data-stat='choke']")?.textContent).toBe(
      "svc_deploy",
    );
  });

  it("highlights the shortest path and dims the rest", () => {
    const { container } = render(<AttackPathGraph />);
    fireEvent.click(screen.getByText("最短パスをハイライト"));
    const highlighted = [
      ...container.querySelectorAll("[data-node-id][data-highlighted='true']"),
    ].map((el) => el.getAttribute("data-node-id"));
    expect(highlighted).toHaveLength(6);
    expect(
      container.querySelectorAll("[data-edge][data-highlighted='true']"),
    ).toHaveLength(5);
    expect(
      container
        .querySelector("[data-node-id='bob']")
        ?.getAttribute("data-dimmed"),
    ).toBe("true");
    expect(screen.getByTestId("attack-path-mode-note").textContent).toMatch(
      /最短パス（5 ホップ）/,
    );
  });

  it("cuts the choke point and reports zero remaining paths", () => {
    const { container } = render(<AttackPathGraph />);
    fireEvent.click(screen.getByText("choke point を切断"));
    expect(
      container
        .querySelector("[data-node-id='svcdeploy']")
        ?.getAttribute("data-cut"),
    ).toBe("true");
    expect(screen.getByTestId("attack-path-mode-note").textContent).toMatch(
      /svc_deploy を切断して再計算すると.*パスは 0 本/,
    );
    fireEvent.click(screen.getByText("通常表示"));
    expect(container.querySelectorAll("[data-cut='true']")).toHaveLength(0);
  });

  it("cuts a non-choke node and reports the surviving detour paths", () => {
    const { container } = render(<AttackPathGraph />);
    const node = container.querySelector("[data-node-id='srvdb']");
    expect(node).toBeTruthy();
    fireEvent.click(node as Element);
    fireEvent.click(screen.getByText("このノードを切断してみる"));
    expect(screen.getByTestId("attack-path-mode-note").textContent).toMatch(
      /SRV-DB を切断して再計算すると.*パスは 2 本/,
    );
    expect(screen.getByTestId("attack-path-mode-note").textContent).toMatch(
      /choke point ではありません/,
    );
  });

  it("shows the blast radius of a clicked node", () => {
    const { container } = render(<AttackPathGraph />);
    const node = container.querySelector("[data-node-id='opsadmin']");
    expect(node).toBeTruthy();
    fireEvent.click(node as Element);
    const panel = screen.getByTestId("blast-radius");
    expect(panel.textContent).toMatch(/ops_admin の blast radius/);
    expect(panel.textContent).toMatch(/到達可能なノード 3 個/);
    expect(panel.textContent).toMatch(/Domain Admins に到達可能/);
  });

  it("supports keyboard selection and reflects the cut in the blast radius", () => {
    const { container } = render(<AttackPathGraph />);
    fireEvent.click(screen.getByText("choke point を切断"));
    const node = container.querySelector("[data-node-id='opsadmin']");
    fireEvent.keyDown(node as Element, { key: "Enter" });
    const panel = screen.getByTestId("blast-radius");
    expect(panel.textContent).toMatch(/到達可能なノード 1 個/);
    expect(panel.textContent).toMatch(/Domain Admins には到達不能/);
  });
});

describe("Post/AttackPathGraph i18n", () => {
  const KANA = /[぀-んァ-ヶ]/;

  function expectNoJapanese(container: HTMLElement) {
    expect(container.textContent).not.toMatch(KANA);
    for (const el of container.querySelectorAll("[aria-label]")) {
      expect(el.getAttribute("aria-label")).not.toMatch(KANA);
    }
  }

  it("renders English without Japanese UI strings", () => {
    const { container } = render(<AttackPathGraph lang="en" />);
    expectNoJapanese(container);
    expect(screen.getByText("Highlight the shortest path")).toBeTruthy();
  });

  it("renders Spanish without Japanese UI strings", () => {
    const { container } = render(<AttackPathGraph lang="es" />);
    expectNoJapanese(container);
    expect(screen.getByText("Resaltar la ruta más corta")).toBeTruthy();
  });
});
