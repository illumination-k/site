import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import {
  ApprovalMetricTimeline,
  LANES,
  PERIODS,
  PERIOD_IDS,
  STATES,
  STATE_IDS,
  cellRect,
  lanesFor,
  periodsFor,
} from "./ApprovalMetricTimeline";
import { ApprovalMetricTimelineIsland } from "./ApprovalMetricTimelineIsland";

function cell(container: HTMLElement, key: string): Element {
  const el = container.querySelector(`[data-cell='${key}']`);
  if (!el) throw new Error(`cell ${key} not found`);
  return el;
}

function detail(container: HTMLElement): Element {
  const el = container.querySelector("[data-detail]");
  if (!el) throw new Error("detail box not found");
  return el;
}

describe("Post/ApprovalMetricTimeline data", () => {
  it("defines five periods in chronological order with their models", () => {
    expect(PERIODS.map((p) => p.id)).toEqual(PERIOD_IDS);
    expect(PERIODS.map((p) => p.label)).toEqual([
      "2023",
      "2024",
      "2025前半",
      "2025後半",
      "2026",
    ]);
    expect(PERIODS[3].models).toBe("GPT-5／Claude 4系");
  });

  it("defines five lanes, each with a cell for every period", () => {
    expect(LANES.map((l) => l.id)).toEqual([
      "generator",
      "verification",
      "meta",
      "deployment",
      "authority",
    ]);
    for (const lane of LANES) {
      expect(Object.keys(lane.cells).sort()).toEqual([...PERIOD_IDS].sort());
      for (const pid of PERIOD_IDS) {
        expect(STATE_IDS).toContain(lane.cells[pid].state);
        expect(lane.cells[pid].description.length).toBeGreaterThan(0);
      }
    }
  });

  it("includes 変質 in the state vocabulary and uses it where specified", () => {
    expect(STATE_IDS).toHaveLength(7);
    expect(STATES.transformed.label).toBe("変質");
    const states = (id: string) =>
      PERIOD_IDS.map((pid) => LANES.find((l) => l.id === id)?.cells[pid].state);
    expect(states("generator")).toEqual([
      "effective",
      "effective",
      "weakened",
      "expired",
      "expired",
    ]);
    expect(states("meta")).toEqual(["empty", "empty", "new", "new", "new"]);
    expect(states("deployment")).toEqual([
      "effective",
      "effective",
      "effective",
      "transformed",
      "empty",
    ]);
    expect(states("authority")).toEqual([
      "premise",
      "premise",
      "weakened",
      "transformed",
      "transformed",
    ]);
  });

  it("keeps states identical across languages and translates every text", () => {
    for (const lang of ["en", "es"] as const) {
      const lanes = lanesFor(lang);
      lanes.forEach((lane, j) => {
        for (const pid of PERIOD_IDS) {
          expect(lane.cells[pid].state).toBe(LANES[j].cells[pid].state);
          expect(lane.cells[pid].description).not.toBe(
            LANES[j].cells[pid].description,
          );
        }
      });
      expect(periodsFor(lang).map((p) => p.id)).toEqual(PERIOD_IDS);
    }
  });

  it("cellRect lays cells out without overlap", () => {
    const a = cellRect(0, 0);
    const right = cellRect(1, 0);
    const below = cellRect(0, 1);
    expect(a.x + a.width).toBeLessThan(right.x);
    expect(a.y + a.height).toBeLessThan(below.y);
  });
});

describe("Post/ApprovalMetricTimeline rendering", () => {
  it("renders period headers, lane names, and 25 labelled cells", () => {
    const { container } = render(<ApprovalMetricTimeline />);
    expect(screen.getByText("2025後半")).toBeTruthy();
    expect(screen.getByText("GPT-4o／Claude 3.5")).toBeTruthy();
    expect(screen.getByText("生成器の指標")).toBeTruthy();
    expect(screen.getByText("主体・権限")).toBeTruthy();

    const cells = container.querySelectorAll("[data-cell]");
    expect(cells).toHaveLength(25);
    for (const el of cells) {
      const state = el.getAttribute("data-state") as keyof typeof STATES;
      // 色だけに頼らず、必ず状態ラベルがテキストで出ている。
      expect(el.textContent).toBe(STATES[state].label);
    }
  });

  it("shows a legend entry with label and meaning for every state", () => {
    const { container } = render(<ApprovalMetricTimeline />);
    const items = container.querySelectorAll("[data-legend]");
    expect(Array.from(items).map((i) => i.getAttribute("data-legend"))).toEqual(
      STATE_IDS,
    );
    expect(
      container.querySelector("[data-legend='empty']")?.textContent,
    ).toContain("実測が存在しない");
  });

  it("shows the hint until a cell is selected", () => {
    const { container } = render(<ApprovalMetricTimeline />);
    expect(detail(container).textContent).toContain("セルをクリック");
    expect(container.querySelector("[data-selected='true']")).toBeNull();
  });

  it("shows the description below the chart when a cell is clicked, and toggles off", () => {
    const { container } = render(<ApprovalMetricTimeline />);
    const target = cell(container, "verification-p2025h2");
    fireEvent.click(target);

    expect(target.getAttribute("data-selected")).toBe("true");
    expect(target.getAttribute("aria-pressed")).toBe("true");
    const box = detail(container);
    expect(box.textContent).toContain(
      "検証・1階 × 2025後半（GPT-5／Claude 4系）",
    );
    expect(box.textContent).toContain("c-CRAB 32.1%");
    expect(
      box
        .querySelector("[data-detail-state]")
        ?.getAttribute("data-detail-state"),
    ).toBe("weakened");

    fireEvent.click(cell(container, "meta-p2023"));
    expect(target.getAttribute("data-selected")).toBe("false");
    expect(detail(container).textContent).toContain("存在しない");

    fireEvent.click(cell(container, "meta-p2023"));
    expect(container.querySelector("[data-selected='true']")).toBeNull();
    expect(detail(container).textContent).toContain("セルをクリック");
  });

  it("selects a cell with the keyboard", () => {
    const { container } = render(<ApprovalMetricTimeline />);
    const target = cell(container, "deployment-p2025h2");
    expect(target.getAttribute("tabindex")).toBe("0");
    fireEvent.keyDown(target, { key: "Enter" });
    expect(detail(container).textContent).toContain("DORA 2025");
    fireEvent.keyDown(target, { key: " " });
    expect(target.getAttribute("data-selected")).toBe("false");
  });

  it("wraps the timeline in an island mount point", () => {
    const { container } = render(<ApprovalMetricTimelineIsland />);
    expect(
      container.querySelector("[data-island='approval-metric-timeline']"),
    ).not.toBeNull();
  });
});

describe("Post/ApprovalMetricTimeline i18n", () => {
  const KANA = /[぀-んァ-ヶ]/;

  function expectNoJapanese(container: HTMLElement) {
    expect(container.textContent).not.toMatch(KANA);
    for (const el of container.querySelectorAll("[aria-label]")) {
      expect(el.getAttribute("aria-label")).not.toMatch(KANA);
    }
  }

  it("renders English without Japanese UI strings", () => {
    const { container } = render(<ApprovalMetricTimeline lang="en" />);
    expectNoJapanese(container);
    expect(screen.getByText("Late 2025")).toBeTruthy();
    fireEvent.click(cell(container, "authority-p2025h2"));
    expectNoJapanese(container);
    expect(detail(container).textContent).toContain("Anthropic");
  });

  it("renders Spanish without Japanese UI strings", () => {
    const { container } = render(<ApprovalMetricTimeline lang="es" />);
    expectNoJapanese(container);
    expect(screen.getByText("Métricas del generador")).toBeTruthy();
    fireEvent.click(cell(container, "generator-p2026"));
    expectNoJapanese(container);
  });
});
