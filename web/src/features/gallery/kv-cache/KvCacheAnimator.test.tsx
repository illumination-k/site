import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { KvCacheAnimator, matrixCellState, rowState } from "./KvCacheAnimator";

describe("gallery/kv-cache rowState", () => {
  it("marks past rows as cached or recomputed depending on the mode", () => {
    expect(rowState(1, 3, 0, true)).toBe("cached");
    expect(rowState(1, 3, 0, false)).toBe("recompute");
    expect(rowState(3, 3, 0, true)).toBe("pending");
    expect(rowState(3, 3, 1, true)).toBe("new");
    expect(rowState(4, 3, 4, true)).toBe("future");
  });
});

describe("gallery/kv-cache matrixCellState", () => {
  it("masks the upper triangle", () => {
    expect(matrixCellState(2, 3, 5, 4, true)).toBe("masked");
  });

  it("computes only the last row with the cache", () => {
    expect(matrixCellState(3, 1, 3, 2, true)).toBe("current");
    expect(matrixCellState(2, 1, 3, 2, true)).toBe("past");
  });

  it("recomputes the whole lower triangle without the cache", () => {
    expect(matrixCellState(2, 1, 3, 2, false)).toBe("recompute");
    // before the score phase nothing has been computed yet in this step
    expect(matrixCellState(3, 1, 3, 1, false)).toBe("future");
  });
});

describe("gallery/kv-cache KvCacheAnimator", () => {
  it("steps through phases and switches modes", () => {
    render(<KvCacheAnimator />);
    expect(screen.getByText("ステップ 1 / 8")).toBeTruthy();

    const next = screen.getByRole("button", { name: "1 フェーズ進む" });
    for (let i = 0; i < 5; i++) fireEvent.click(next);
    expect(screen.getByText("ステップ 2 / 8")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "キャッシュなし" }));
    expect(
      screen.getByRole("region", { name: "K（毎ステップ作り直す）" }),
    ).toBeTruthy();
  });

  it("jumps to a token when it is clicked", () => {
    render(<KvCacheAnimator />);
    fireEvent.click(screen.getByRole("button", { name: /fox/ }));
    expect(screen.getByText("ステップ 4 / 8")).toBeTruthy();
  });
});
