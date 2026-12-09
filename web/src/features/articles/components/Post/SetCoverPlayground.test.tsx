import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import {
  SetCoverPlayground,
  computeGreSteps,
  computeGreedySteps,
  computeHgsSteps,
  computeIlpSteps,
} from "./SetCoverPlayground";

const EXAMPLE_TESTS = [
  { id: "T1", covers: [1, 2, 3, 4] },
  { id: "T2", covers: [5, 6, 7, 8] },
  { id: "T3", covers: [1, 3, 5, 7, 8] },
  { id: "T4", covers: [2, 4] },
  { id: "T5", covers: [6, 8] },
];
const EXAMPLE_REQUIREMENTS = [1, 2, 3, 4, 5, 6, 7, 8];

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

describe("Post/SetCoverPlayground HGS steps", () => {
  it("selects T3, T1, T2 in order via multiplicity groups", () => {
    const steps = computeHgsSteps(EXAMPLE_TESTS, EXAMPLE_REQUIREMENTS);
    expect(steps.map((s) => s.testIds)).toEqual([["T3"], ["T1"], ["T2"]]);
    expect(steps.every((s) => s.kind === "select")).toBe(true);
    expect(steps[0].newlyCovered).toEqual([1, 3, 5, 7, 8]);
    expect(steps[steps.length - 1].coveredAfter).toEqual(EXAMPLE_REQUIREMENTS);
    expect(steps[steps.length - 1].selectedAfter).toEqual(["T3", "T1", "T2"]);
  });
});

describe("Post/SetCoverPlayground GRE steps", () => {
  it("removes T4 and T5 as redundant, then determines T1 and T2 as essential", () => {
    const steps = computeGreSteps(EXAMPLE_TESTS, EXAMPLE_REQUIREMENTS);
    const removals = steps.filter((s) => s.kind === "remove");
    const selections = steps.filter((s) => s.kind === "select");
    expect(removals.map((s) => s.testIds)).toEqual([["T4"], ["T5"]]);
    expect(removals[0].note).toMatch(/T4 を除去しました/);
    expect(removals[0].note).toMatch(/T1 に包含されるため/);
    expect(removals[1].note).toMatch(/T5 を除去しました/);
    expect(removals[1].note).toMatch(/T2 に包含されるため/);
    expect(selections.map((s) => s.testIds)).toEqual([["T1"], ["T2"]]);
    expect(selections[0].note).toMatch(/essential/);
    expect(steps[steps.length - 1].selectedAfter).toEqual(["T1", "T2"]);
    expect(steps[steps.length - 1].coveredAfter).toEqual(EXAMPLE_REQUIREMENTS);
    expect(steps[steps.length - 1].removedAfter).toEqual(["T4", "T5"]);
  });
});

describe("Post/SetCoverPlayground ILP steps", () => {
  it("shows that one test covers at most 5/8, then confirms T1 + T2 as optimal", () => {
    const steps = computeIlpSteps(EXAMPLE_TESTS, EXAMPLE_REQUIREMENTS);
    expect(steps).toHaveLength(2);
    expect(steps[0].kind).toBe("explore");
    expect(steps[0].testIds).toEqual(["T3"]);
    expect(steps[0].note).toMatch(/最大でも 5\/8 までしか覆えず/);
    expect(steps[0].coveredAfter).toEqual([1, 3, 5, 7, 8]);
    expect(steps[0].selectedAfter).toEqual([]);
    expect(steps[1].kind).toBe("select");
    expect(steps[1].testIds).toEqual(["T1", "T2"]);
    expect(steps[1].selectedAfter).toEqual(["T1", "T2"]);
    expect(steps[1].coveredAfter).toEqual(EXAMPLE_REQUIREMENTS);
    expect(steps[1].note).toMatch(/最適解です/);
  });
});

describe("Post/SetCoverPlayground algorithm tabs", () => {
  it("switches the heading, steps and summary when the HGS tab is selected", () => {
    render(<SetCoverPlayground />);
    fireEvent.click(screen.getByRole("tab", { name: "HGS" }));
    expect(screen.getByText("HGSによる集合被覆のステップ再生")).toBeTruthy();
    expect(screen.getByText(/未被覆: 8 件/)).toBeTruthy();
    const next = screen.getByText("次へ");
    fireEvent.click(next);
    expect(screen.getByText(/ステップ 1: T3 を選択しました/)).toBeTruthy();
    fireEvent.click(next);
    fireEvent.click(next);
    expect(screen.getByText(/未被覆: 0 件/)).toBeTruthy();
    expect(screen.getByText("HGS解")).toBeTruthy();
    expect(screen.getByText(/T3 \+ T1 \+ T2 の 3 本/)).toBeTruthy();
    expect(screen.getByText(/T1 \+ T2 の 2 本でも/)).toBeTruthy();
  });

  it("resets the step position when switching tabs", () => {
    render(<SetCoverPlayground />);
    fireEvent.click(screen.getByText("次へ"));
    expect(screen.getByText(/未被覆: 3 件/)).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "GRE" }));
    expect(screen.getByText(/未被覆: 8 件/)).toBeTruthy();
    expect(screen.queryByText("貪欲解")).toBeNull();
  });

  it("greys out removed rows and finishes with two tests on the GRE tab", () => {
    render(<SetCoverPlayground />);
    fireEvent.click(screen.getByRole("tab", { name: "GRE" }));
    const next = screen.getByText("次へ");
    fireEvent.click(next);
    expect(
      screen.getByText(
        /ステップ 1: T4 を除去しました（被覆集合が T1 に包含されるため）/,
      ),
    ).toBeTruthy();
    expect(screen.getByText("除去済み")).toBeTruthy();
    expect(screen.getByText(/未被覆: 8 件/)).toBeTruthy();
    fireEvent.click(next);
    fireEvent.click(next);
    fireEvent.click(next);
    expect(screen.getByText(/未被覆: 0 件/)).toBeTruthy();
    expect(screen.getByText("GRE解")).toBeTruthy();
    expect(screen.getByText(/T1 \+ T2 の 2 本で全要求を/)).toBeTruthy();
    expect(screen.getByText(/この結果と一致します/)).toBeTruthy();
  });

  it("replays the exhaustive search and shows the optimum on the ILP tab", () => {
    render(<SetCoverPlayground />);
    fireEvent.click(screen.getByRole("tab", { name: "ILP（最適解）" }));
    expect(
      screen.getByText(/実際のILPソルバはこれを整数線形計画として解きます/),
    ).toBeTruthy();
    const next = screen.getByText("次へ");
    fireEvent.click(next);
    expect(screen.getByText(/ステップ 1: 1 本では最大でも 5\/8/)).toBeTruthy();
    expect(screen.getByText(/未被覆: 3 件/)).toBeTruthy();
    fireEvent.click(next);
    expect(screen.getByText(/ステップ 2: 2 本の組合せを探索し/)).toBeTruthy();
    expect(screen.getByText(/未被覆: 0 件/)).toBeTruthy();
    expect(screen.getByText("ILP解（最適解）")).toBeTruthy();
    expect(screen.getByText(/T1 \+ T2 の 2 本で全要求を/)).toBeTruthy();
  });
});
