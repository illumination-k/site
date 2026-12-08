import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { SetCoverPlayground, computeGreedySteps } from "./SetCoverPlayground";

describe("Post/SetCoverPlayground greedy steps", () => {
  it("selects T3, T1, T2 and ends one test worse than the optimum", () => {
    const tests = [
      { id: "T1", covers: [1, 2, 3, 4] },
      { id: "T2", covers: [5, 6, 7, 8] },
      { id: "T3", covers: [1, 3, 5, 7, 8] },
      { id: "T4", covers: [2, 4] },
      { id: "T5", covers: [6, 8] },
    ];
    const steps = computeGreedySteps(tests, [1, 2, 3, 4, 5, 6, 7, 8]);
    expect(steps.map((s) => s.testId)).toEqual(["T3", "T1", "T2"]);
    expect(steps[0].newlyCovered).toEqual([1, 3, 5, 7, 8]);
    expect(steps[steps.length - 1].coveredAfter).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8,
    ]);
    expect(steps.length).toBe(3);
  });
});

describe("Post/SetCoverPlayground", () => {
  it("renders the matrix and starts with nothing covered", () => {
    const { container } = render(<SetCoverPlayground />);
    expect(screen.getByText("貪欲法による集合被覆のステップ再生")).toBeTruthy();
    expect(container.querySelector("table")).toBeTruthy();
    expect(screen.getByText(/未被覆: 8 件/)).toBeTruthy();
  });

  it("advances the greedy selection and shows the optimum comparison at the end", () => {
    render(<SetCoverPlayground />);
    const next = screen.getByText("次へ");
    fireEvent.click(next);
    expect(screen.getByText(/ステップ 1: T3 を選択しました/)).toBeTruthy();
    expect(screen.getByText(/未被覆: 3 件/)).toBeTruthy();
    fireEvent.click(next);
    fireEvent.click(next);
    expect(screen.getByText(/未被覆: 0 件/)).toBeTruthy();
    expect(screen.getByText("貪欲解")).toBeTruthy();
    expect(screen.getByText("最適解")).toBeTruthy();
    expect(screen.getByText(/T3 \+ T1 \+ T2 の 3 本/)).toBeTruthy();
    expect(screen.getByText(/T1 \+ T2 の 2 本でも/)).toBeTruthy();
  });

  it("goes back and resets the playback", () => {
    render(<SetCoverPlayground />);
    fireEvent.click(screen.getByText("次へ"));
    fireEvent.click(screen.getByText("前へ"));
    expect(screen.getByText(/未被覆: 8 件/)).toBeTruthy();
    fireEvent.click(screen.getByText("次へ"));
    fireEvent.click(screen.getByText("リセット"));
    expect(screen.getByText(/未被覆: 8 件/)).toBeTruthy();
    expect(screen.queryByText("貪欲解")).toBeNull();
  });
});
