import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  DOMAINS,
  ELEMENTS,
  IdealSandboxDiagram,
  MAX_LOG_TICKS,
  SCENARIOS,
  elementLabel,
  elementsForDomain,
  elementsForScenario,
  pointAlong,
  scenarioById,
  scenarioFrame,
} from "./IdealSandboxDiagram";

const ELEMENT_LABELS = [
  "モデル＋薄いハーネス（bash／メーター）",
  "作業領域（FS）",
  "作業用 transcript",
  "egress gateway／ブローカー",
  "ネットワーク許可リスト・プロキシ",
  "承認ゲート",
  "不変ログ（ホスト側）",
  "ライフサイクル管理（スナップショット／pause・resume）",
  "資源の上限（時間・トークン・予算）",
];

const DOMAIN_LABELS = [
  "ファイルシステム",
  "ネットワーク",
  "資格情報",
  "時間・資源・状態",
  "記録",
  "承認",
];

const GUIDE = /領域を選ぶと、その領域で「何を決めるか」/;

function elementNode(container: HTMLElement, id: string): Element {
  const node = container.querySelector(`[data-element-id='${id}']`);
  if (!node) throw new Error(`element ${id} not found`);
  return node;
}

function highlightedIds(container: HTMLElement): string[] {
  return Array.from(
    container.querySelectorAll("[data-highlighted='true']"),
  ).map((n) => n.getAttribute("data-element-id") ?? "");
}

describe("Post/IdealSandboxDiagram data", () => {
  it("defines nine elements and six domains with the expected mapping", () => {
    expect(ELEMENTS.map(elementLabel)).toEqual(ELEMENT_LABELS);
    expect(DOMAINS.map((d) => d.label)).toEqual(DOMAIN_LABELS);
    expect(elementsForDomain("filesystem")).toEqual(["workspace"]);
    expect(elementsForDomain("network")).toEqual(["proxy"]);
    expect(elementsForDomain("credentials")).toEqual(["gateway"]);
    expect(elementsForDomain("resources")).toEqual(["lifecycle", "limits"]);
    expect(elementsForDomain("record")).toEqual(["transcript", "log"]);
    expect(elementsForDomain("approval")).toEqual(["approval"]);
  });
});

describe("Post/IdealSandboxDiagram", () => {
  it("renders all nine element labels, six domain buttons and the guide", () => {
    const { container } = render(<IdealSandboxDiagram />);
    for (const el of ELEMENTS) {
      expect(elementNode(container, el.id).textContent).toBe(elementLabel(el));
    }
    for (const label of ELEMENT_LABELS.slice(1)) {
      expect(screen.getByRole("button", { name: label })).toBeTruthy();
    }
    for (const label of DOMAIN_LABELS) {
      const button = screen.getByRole("button", { name: label });
      expect(button.getAttribute("aria-pressed")).toBe("false");
    }
    expect(screen.getByText(GUIDE)).toBeTruthy();
    expect(highlightedIds(container)).toEqual([]);
    expect(container.querySelectorAll("[data-dimmed='true']")).toHaveLength(0);
  });

  it("shows the credentials description and highlights the gateway", () => {
    const { container } = render(<IdealSandboxDiagram />);
    fireEvent.click(screen.getByRole("button", { name: "資格情報" }));
    expect(
      screen
        .getByRole("button", { name: "資格情報" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    expect(
      screen.getByText("モデルが資格情報を保持するかどうか。"),
    ).toBeTruthy();
    expect(
      screen.getByText(/egress gateway が通信時に認証情報を注入する/),
    ).toBeTruthy();
    expect(screen.queryByText(GUIDE)).toBeNull();
    expect(highlightedIds(container)).toEqual(["gateway"]);
    expect(
      elementNode(container, "workspace").getAttribute("data-dimmed"),
    ).toBe("true");
    expect(elementNode(container, "model").getAttribute("data-dimmed")).toBe(
      "false",
    );
  });

  it("follows the selection when switching to another domain", () => {
    const { container } = render(<IdealSandboxDiagram />);
    fireEvent.click(screen.getByRole("button", { name: "資格情報" }));
    fireEvent.click(screen.getByRole("button", { name: "記録" }));
    expect(screen.getByText("何が起きたかの記録をどこに残すか。")).toBeTruthy();
    expect(
      screen.queryByText("モデルが資格情報を保持するかどうか。"),
    ).toBeNull();
    expect(highlightedIds(container)).toEqual(["transcript", "log"]);
    expect(
      screen
        .getByRole("button", { name: "資格情報" })
        .getAttribute("aria-pressed"),
    ).toBe("false");
    expect(
      screen.getByRole("button", { name: "記録" }).getAttribute("aria-pressed"),
    ).toBe("true");
  });

  it("selects the domain when an SVG element is clicked", () => {
    const { container } = render(<IdealSandboxDiagram />);
    fireEvent.click(elementNode(container, "limits"));
    expect(
      screen.getByText("タイムアウト、資源の上限、巻き戻しの可否。"),
    ).toBeTruthy();
    expect(highlightedIds(container)).toEqual(["lifecycle", "limits"]);
    expect(
      screen
        .getByRole("button", { name: "時間・資源・状態" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    fireEvent.click(elementNode(container, "proxy"));
    expect(screen.getByText("到達できるネットワークの宛先。")).toBeTruthy();
    expect(highlightedIds(container)).toEqual(["proxy"]);
  });

  it("clears the selection when the same domain is clicked again", () => {
    const { container } = render(<IdealSandboxDiagram />);
    const chip = screen.getByRole("button", { name: "承認" });
    fireEvent.click(chip);
    expect(highlightedIds(container)).toEqual(["approval"]);
    fireEvent.click(chip);
    expect(chip.getAttribute("aria-pressed")).toBe("false");
    expect(highlightedIds(container)).toEqual([]);
    expect(screen.getByText(GUIDE)).toBeTruthy();

    fireEvent.click(elementNode(container, "approval"));
    fireEvent.click(elementNode(container, "approval"));
    expect(highlightedIds(container)).toEqual([]);
    expect(screen.getByText(GUIDE)).toBeTruthy();
  });
});

const SCENARIO_IDS = [
  "execute",
  "approval-flow",
  "record-flow",
  "pause-resume",
];

function wrapperNode(container: HTMLElement): Element {
  const node = container.querySelector("[data-selected-scenario]");
  if (!node) throw new Error("wrapper not found");
  return node;
}

function scenarioChip(container: HTMLElement, id: string): HTMLElement {
  const node = container.querySelector<HTMLElement>(`[data-scenario='${id}']`);
  if (!node) throw new Error(`scenario chip ${id} not found`);
  return node;
}

function dimmedIds(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll("[data-dimmed='true']")).map(
    (n) => n.getAttribute("data-element-id") ?? "",
  );
}

function mockMatchMedia(matches: boolean) {
  const original = window.matchMedia;
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: vi.fn((query: string) => ({
      matches,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
  return () => {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: original,
    });
  };
}

describe("Post/IdealSandboxDiagram scenario data", () => {
  it("defines four scenarios with related elements and steps", () => {
    expect(SCENARIOS.map((s) => s.id)).toEqual(SCENARIO_IDS);
    expect(SCENARIOS.map((s) => s.label)).toEqual([
      "通常の実行",
      "承認が要る操作",
      "記録",
      "pause／resume",
    ]);
    expect(elementsForScenario("execute")).toEqual(["model", "gateway"]);
    expect(elementsForScenario("approval-flow")).toEqual(["model", "approval"]);
    expect(elementsForScenario("record-flow")).toEqual(["transcript", "log"]);
    expect(elementsForScenario("pause-resume")).toEqual([
      "workspace",
      "lifecycle",
    ]);
    const elementIds = new Set(ELEMENTS.map((e) => e.id));
    for (const s of SCENARIOS) {
      expect(s.steps.length).toBeGreaterThanOrEqual(3);
      expect(s.stepStarts).toHaveLength(s.steps.length);
      for (const id of s.elements) expect(elementIds.has(id)).toBe(true);
      const pathIds = new Set(s.paths.map((p) => p.id));
      for (const m of s.motions) expect(pathIds.has(m.path)).toBe(true);
    }
  });

  it("execute uses a separately coloured credential dot", () => {
    const kinds = scenarioById("execute").motions.map((m) => m.kind);
    expect(kinds).toContain("credential");
    expect(kinds).toContain("normal");
  });

  it("pointAlong interpolates along a polyline", () => {
    const pts = [
      [0, 0],
      [10, 0],
      [10, 10],
    ] as const;
    expect(pointAlong(pts, 0)).toEqual([0, 0]);
    expect(pointAlong(pts, 0.25)).toEqual([5, 0]);
    expect(pointAlong(pts, 0.75)).toEqual([10, 5]);
    expect(pointAlong(pts, 1)).toEqual([10, 10]);
    expect(pointAlong(pts, 2)).toEqual([10, 10]);
  });

  it("scenarioFrame reports waiting only while stopped at the gate", () => {
    const s = scenarioById("approval-flow");
    const [from, to] = s.waiting ?? [0, 0];
    expect(scenarioFrame(s, from - 1).waiting).toBe(false);
    expect(scenarioFrame(s, from).waiting).toBe(true);
    expect(scenarioFrame(s, from).step).toBe(1);
    expect(scenarioFrame(s, to).waiting).toBe(false);
    // 停止中のドットはゲートの中心（境界中心線 x=432）に留まる
    expect(scenarioFrame(s, (from + to) / 2).dots[0]).toEqual([432, 320]);
  });

  it("scenarioFrame stacks log ticks up to the maximum", () => {
    const s = scenarioById("record-flow");
    const arrival = s.arrivalAt ?? 0;
    expect(scenarioFrame(s, 0).ticks).toBe(0);
    expect(scenarioFrame(s, arrival).ticks).toBe(1);
    expect(scenarioFrame(s, s.duration + arrival).ticks).toBe(2);
    expect(scenarioFrame(s, s.duration * 10 + arrival).ticks).toBe(
      MAX_LOG_TICKS,
    );
  });
});

describe("Post/IdealSandboxDiagram scenarios", () => {
  let restore: (() => void) | null = null;
  afterEach(() => {
    restore?.();
    restore = null;
  });

  it("renders four scenario chips, none pressed initially", () => {
    const { container } = render(<IdealSandboxDiagram />);
    const group = screen.getByRole("group", { name: "シナリオの選択" });
    expect(group.querySelectorAll("button[data-scenario]")).toHaveLength(4);
    for (const id of SCENARIO_IDS) {
      expect(scenarioChip(container, id).getAttribute("aria-pressed")).toBe(
        "false",
      );
    }
    expect(wrapperNode(container).getAttribute("data-selected-scenario")).toBe(
      "",
    );
    expect(container.querySelectorAll("[data-flow-path]")).toHaveLength(0);
  });

  it("highlights related elements and shows steps when selected", () => {
    const { container } = render(<IdealSandboxDiagram />);
    fireEvent.click(scenarioChip(container, "execute"));
    expect(
      scenarioChip(container, "execute").getAttribute("aria-pressed"),
    ).toBe("true");
    expect(wrapperNode(container).getAttribute("data-selected-scenario")).toBe(
      "execute",
    );
    expect(highlightedIds(container)).toEqual(["model", "gateway"]);
    expect(dimmedIds(container)).toEqual([
      "workspace",
      "transcript",
      "proxy",
      "approval",
      "log",
      "lifecycle",
      "limits",
    ]);
    for (const step of scenarioById("execute").steps) {
      expect(screen.getByText(step)).toBeTruthy();
    }
    expect(screen.queryByText(GUIDE)).toBeNull();
  });

  it("clears the scenario when the same chip is clicked again", () => {
    const { container } = render(<IdealSandboxDiagram />);
    const chip = scenarioChip(container, "record-flow");
    fireEvent.click(chip);
    fireEvent.click(chip);
    expect(chip.getAttribute("aria-pressed")).toBe("false");
    expect(wrapperNode(container).getAttribute("data-selected-scenario")).toBe(
      "",
    );
    expect(highlightedIds(container)).toEqual([]);
    expect(dimmedIds(container)).toEqual([]);
    expect(screen.getByText(GUIDE)).toBeTruthy();
    expect(container.querySelectorAll("[data-flow-path]")).toHaveLength(0);
  });

  it("follows the selection when switching to another scenario", () => {
    const { container } = render(<IdealSandboxDiagram />);
    fireEvent.click(scenarioChip(container, "execute"));
    fireEvent.click(scenarioChip(container, "pause-resume"));
    expect(highlightedIds(container)).toEqual(["workspace", "lifecycle"]);
    expect(
      scenarioChip(container, "execute").getAttribute("aria-pressed"),
    ).toBe("false");
    expect(
      scenarioChip(container, "pause-resume").getAttribute("aria-pressed"),
    ).toBe("true");
    expect(
      screen.getByText("ライフサイクル管理側に退避する（pause）"),
    ).toBeTruthy();
    expect(
      screen.queryByText("egress gateway が資格情報を注入する"),
    ).toBeNull();
    expect(
      container.querySelectorAll("[data-flow-path='execute']"),
    ).toHaveLength(0);
    expect(
      container.querySelectorAll("[data-flow-path='pause-resume']").length,
    ).toBeGreaterThan(0);
  });

  it("keeps scenario and domain selection mutually exclusive", () => {
    const { container } = render(<IdealSandboxDiagram />);
    fireEvent.click(scenarioChip(container, "approval-flow"));
    fireEvent.click(screen.getByRole("button", { name: "ネットワーク" }));
    expect(wrapperNode(container).getAttribute("data-selected-scenario")).toBe(
      "",
    );
    expect(
      scenarioChip(container, "approval-flow").getAttribute("aria-pressed"),
    ).toBe("false");
    expect(highlightedIds(container)).toEqual(["proxy"]);
    expect(container.querySelectorAll("[data-flow-path]")).toHaveLength(0);
    expect(container.querySelectorAll("[data-flow-dot]")).toHaveLength(0);

    fireEvent.click(scenarioChip(container, "record-flow"));
    expect(
      screen
        .getByRole("button", { name: "ネットワーク" })
        .getAttribute("aria-pressed"),
    ).toBe("false");
    expect(wrapperNode(container).getAttribute("data-selected-domain")).toBe(
      "",
    );
    expect(highlightedIds(container)).toEqual(["transcript", "log"]);
    expect(screen.queryByText("到達できるネットワークの宛先。")).toBeNull();
  });

  it("draws flow paths and animated dots for the selected scenario", () => {
    const { container } = render(<IdealSandboxDiagram />);
    expect(wrapperNode(container).getAttribute("data-motion")).toBe("animated");
    fireEvent.click(scenarioChip(container, "execute"));
    const paths = container.querySelectorAll("[data-flow-path='execute']");
    expect(paths).toHaveLength(scenarioById("execute").paths.length);
    for (const p of paths) expect(p.getAttribute("d")).toMatch(/^M /);
    const dots = container.querySelectorAll("[data-flow-dot='execute']");
    expect(dots).toHaveLength(scenarioById("execute").motions.length);
    expect(
      container.querySelectorAll("[data-dot-kind='credential']"),
    ).toHaveLength(1);
    expect(container.querySelector("[data-waiting='true']")).toBeNull();
  });

  it("shows static paths without dots under prefers-reduced-motion", () => {
    restore = mockMatchMedia(true);
    const { container } = render(<IdealSandboxDiagram />);
    expect(wrapperNode(container).getAttribute("data-motion")).toBe("reduced");
    expect(wrapperNode(container).getAttribute("data-playing")).toBe("false");
    fireEvent.click(scenarioChip(container, "approval-flow"));
    const paths = container.querySelectorAll(
      "[data-flow-path='approval-flow']",
    );
    expect(paths.length).toBeGreaterThan(0);
    for (const p of paths) {
      expect(p.getAttribute("data-motion")).toBe("reduced");
    }
    expect(container.querySelectorAll("[data-flow-dot]")).toHaveLength(0);
    expect(container.querySelector("[data-waiting='true']")).toBeNull();
    for (const step of scenarioById("approval-flow").steps) {
      expect(screen.getByText(step)).toBeTruthy();
    }
  });

  it("stays animated when matchMedia does not match", () => {
    restore = mockMatchMedia(false);
    const { container } = render(<IdealSandboxDiagram />);
    expect(wrapperNode(container).getAttribute("data-motion")).toBe("animated");
  });
});

describe("Post/IdealSandboxDiagram i18n", () => {
  const KANA = /[぀-んァ-ヶ]/;

  function expectNoJapanese(container: HTMLElement) {
    expect(container.textContent).not.toMatch(KANA);
    for (const el of container.querySelectorAll("[aria-label]")) {
      expect(el.getAttribute("aria-label")).not.toMatch(KANA);
    }
  }

  it("renders English without Japanese UI strings", () => {
    const { container } = render(<IdealSandboxDiagram lang="en" />);
    expectNoJapanese(container);
    expect(screen.getByRole("button", { name: "Credentials" })).toBeTruthy();
  });

  it("renders Spanish without Japanese UI strings", () => {
    const { container } = render(<IdealSandboxDiagram lang="es" />);
    expectNoJapanese(container);
    expect(screen.getByRole("button", { name: "Credenciales" })).toBeTruthy();
  });
});
