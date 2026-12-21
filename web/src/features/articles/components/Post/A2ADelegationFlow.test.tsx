import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { A2ADelegationFlow, FLOW_STEPS } from "./A2ADelegationFlow";
import type { FlowStepId, StateKind } from "./A2ADelegationFlow";
import { A2ADelegationFlowIsland } from "./A2ADelegationFlowIsland";

function stepButton(container: HTMLElement, id: FlowStepId): HTMLElement {
  const el = container.querySelector<HTMLElement>(
    `button[data-step-id='${id}']`,
  );
  if (!el) throw new Error(`step button ${id} not found`);
  return el;
}

function detail(): HTMLElement {
  return screen.getByTestId("a2a-flow-detail");
}

const ORDER: FlowStepId[] = [
  "discovery",
  "send",
  "accept",
  "execute",
  "observe",
  "input",
  "complete",
];

const EXPECTED_STATES: Record<
  FlowStepId,
  { state: string; kind: StateKind; kindLabel: string } | null
> = {
  discovery: null,
  send: null,
  accept: { state: "SUBMITTED", kind: "active", kindLabel: "進行中" },
  execute: { state: "WORKING", kind: "active", kindLabel: "進行中" },
  observe: { state: "WORKING", kind: "active", kindLabel: "進行中" },
  input: { state: "INPUT_REQUIRED", kind: "interrupted", kindLabel: "中断" },
  complete: { state: "COMPLETED", kind: "terminal", kindLabel: "終端" },
};

describe("Post/A2ADelegationFlow data", () => {
  it("defines seven steps in delegation order", () => {
    expect(FLOW_STEPS).toHaveLength(7);
    expect(FLOW_STEPS.map((s) => s.id)).toEqual(ORDER);
    expect(FLOW_STEPS.map((s) => s.title)).toEqual([
      "発見",
      "送信",
      "受理",
      "実行",
      "観測",
      "聞き返し",
      "終了",
    ]);
  });

  it("pairs every task state with a state kind", () => {
    for (const s of FLOW_STEPS) {
      const expected = EXPECTED_STATES[s.id];
      expect(s.state).toBe(expected?.state ?? null);
      expect(s.kind).toBe(expected?.kind ?? null);
    }
  });

  it("describes SUBMITTED as accepted, not queued", () => {
    const accept = FLOW_STEPS.find((s) => s.id === "accept");
    expect(accept?.description).toContain("受理された");
    expect(FLOW_STEPS.some((s) => s.description.includes("キュー"))).toBe(
      false,
    );
  });

  it("loops the input step back to execute and observe", () => {
    const input = FLOW_STEPS.find((s) => s.id === "input");
    expect(input?.loopBack?.to).toEqual(["execute", "observe"]);
    expect(input?.note).toContain("AUTH_REQUIRED");
  });
});

describe("Post/A2ADelegationFlow interaction", () => {
  it("renders the step buttons in order", () => {
    const { container } = render(<A2ADelegationFlow />);
    const ids = Array.from(
      container.querySelectorAll<HTMLElement>("button[data-step-id]"),
    ).map((el) => el.dataset.stepId);
    expect(ids).toEqual(ORDER);
  });

  it("shows the first step initially", () => {
    const { container } = render(<A2ADelegationFlow />);
    const panel = detail();
    expect(panel.dataset.stepId).toBe("discovery");
    expect(within(panel).getByRole("heading").textContent).toContain("発見");
    expect(panel.textContent).toContain("/.well-known/agent-card.json");
    expect(within(panel).getByTestId("a2a-flow-detail-actor").textContent).toBe(
      "クライアント",
    );
    expect(
      within(panel).getByTestId("a2a-flow-detail-state").textContent,
    ).toContain("なし");
    expect(
      stepButton(container, "discovery").getAttribute("aria-current"),
    ).toBe("step");
    expect(screen.getByRole("button", { name: /前へ/ })).toHaveProperty(
      "disabled",
      true,
    );
  });

  it("switches the detail panel when a step button is clicked", () => {
    const { container } = render(<A2ADelegationFlow />);
    fireEvent.click(stepButton(container, "observe"));
    const panel = detail();
    expect(panel.dataset.stepId).toBe("observe");
    expect(within(panel).getByRole("heading").textContent).toContain("観測");
    const branches = within(panel).getByTestId("a2a-flow-branches");
    expect(branches.textContent).toContain("Polling");
    expect(branches.textContent).toContain("Streaming");
    expect(branches.textContent).toContain("Push通知");
    expect(stepButton(container, "observe").getAttribute("aria-current")).toBe(
      "step",
    );
    expect(
      stepButton(container, "discovery").getAttribute("aria-current"),
    ).toBeNull();

    fireEvent.click(stepButton(container, "input"));
    expect(detail().dataset.stepId).toBe("input");
    expect(
      within(detail()).getByTestId("a2a-flow-detail-actor").textContent,
    ).toBe("サーバとクライアント");
    expect(
      within(detail()).getByTestId("a2a-flow-detail-loop-back").textContent,
    ).toContain("ステップ4");
  });

  it("moves forward and backward with next / prev", () => {
    render(<A2ADelegationFlow />);
    const next = screen.getByRole("button", { name: /次へ/ });
    const prev = screen.getByRole("button", { name: /前へ/ });

    fireEvent.click(next);
    expect(detail().dataset.stepId).toBe("send");
    fireEvent.click(next);
    expect(detail().dataset.stepId).toBe("accept");
    fireEvent.click(prev);
    expect(detail().dataset.stepId).toBe("send");

    for (let i = 0; i < 10; i++) fireEvent.click(next);
    expect(detail().dataset.stepId).toBe("complete");
    expect(next).toHaveProperty("disabled", true);

    for (let i = 0; i < 10; i++) fireEvent.click(prev);
    expect(detail().dataset.stepId).toBe("discovery");
    expect(prev).toHaveProperty("disabled", true);
  });

  it("shows the state chip kind for each step", () => {
    const { container } = render(<A2ADelegationFlow />);
    for (const id of ORDER) {
      const expected = EXPECTED_STATES[id];
      const chip = stepButton(container, id).querySelector<HTMLElement>(
        "[data-testid='a2a-flow-step-chip']",
      );
      if (expected === null) {
        expect(chip).toBeNull();
      } else {
        expect(chip).not.toBeNull();
        expect(chip?.dataset.stateKind).toBe(expected.kind);
        expect(chip?.textContent).toContain(expected.state);
        expect(chip?.textContent).toContain(expected.kindLabel);
      }

      fireEvent.click(stepButton(container, id));
      const detailChip = within(detail()).queryByTestId("a2a-flow-detail-chip");
      if (expected === null) {
        expect(detailChip).toBeNull();
      } else {
        expect(detailChip?.dataset.stateKind).toBe(expected.kind);
        expect(detailChip?.textContent).toContain(expected.state);
        expect(detailChip?.textContent).toContain(expected.kindLabel);
      }
    }
  });

  it("marks the loop back from the input step in the step list", () => {
    const { container } = render(<A2ADelegationFlow />);
    const notes = screen.getAllByTestId("a2a-flow-loop-back");
    expect(notes).toHaveLength(1);
    expect(
      stepButton(container, "input").parentElement?.contains(notes[0]),
    ).toBe(true);
  });

  it("does not mention ListTasks or client claiming", () => {
    const { container } = render(<A2ADelegationFlow />);
    for (const id of ORDER) {
      fireEvent.click(stepButton(container, id));
      expect(container.textContent).not.toContain("ListTasks");
      expect(container.textContent).not.toMatch(/claim|引き受け/i);
      expect(container.textContent).not.toContain("キュー");
    }
  });

  it("wraps the flow in an island mount point", () => {
    const { container } = render(<A2ADelegationFlowIsland />);
    expect(
      container.querySelector("[data-island='a2a-delegation-flow']"),
    ).not.toBeNull();
  });
});
