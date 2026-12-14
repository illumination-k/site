import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import {
  KvCacheAnimator,
  maskCellState,
  outputState,
  queryState,
  rowNote,
  rowState,
} from "./KvCacheAnimator";

describe("kv-cache rowState", () => {
  it("marks past rows as cached or recomputed depending on the mode", () => {
    expect(rowState(1, 3, 0, true)).toBe("cached");
    expect(rowState(1, 3, 0, false)).toBe("recompute");
    expect(rowState(3, 3, 0, true)).toBe("pending");
    expect(rowState(3, 3, 1, true)).toBe("new");
    expect(rowState(4, 3, 4, true)).toBe("future");
  });
});

describe("kv-cache queryState", () => {
  it("keeps only the current query; the previous one leaves, older ones are gone", () => {
    expect(queryState(3, 3, 0, true)).toBe("current");
    expect(queryState(2, 3, 0, true)).toBe("leaving");
    expect(queryState(2, 3, 1, true)).toBe("discarded");
    expect(queryState(1, 3, 0, true)).toBe("discarded");
    expect(queryState(4, 3, 0, true)).toBe("future");
  });

  it("recomputes past queries without the cache", () => {
    expect(queryState(1, 3, 2, false)).toBe("recompute");
  });

  it("keeps past queries under bidirectional attention", () => {
    expect(queryState(1, 3, 2, true, false)).toBe("reused");
  });
});

describe("kv-cache maskCellState", () => {
  it("draws the causal mask as an upper triangle of crosses", () => {
    // step 3, phase q·k
    expect(maskCellState(3, 1, 3, 2, true)).toBe("active");
    expect(maskCellState(3, 3, 3, 2, true)).toBe("active");
    expect(maskCellState(1, 1, 3, 2, true)).toBe("read");
    expect(maskCellState(1, 2, 3, 2, true)).toBe("masked");
    // the mask is what stops row 1 from reading the new row 3
    expect(maskCellState(1, 3, 3, 2, true)).toBe("blocked");
    expect(maskCellState(1, 3, 3, 0, true)).toBe("masked");
    expect(maskCellState(3, 2, 3, 1, true)).toBe("pending");
    expect(maskCellState(4, 1, 3, 2, true)).toBe("none");
    expect(maskCellState(1, 4, 3, 2, true)).toBe("none");
  });

  it("lets past rows read the new row without the mask", () => {
    expect(maskCellState(1, 2, 3, 2, false)).toBe("read");
    expect(maskCellState(1, 3, 3, 0, false)).toBe("pending");
    expect(maskCellState(1, 3, 3, 2, false)).toBe("leak");
  });
});

describe("kv-cache outputState", () => {
  it("keeps past outputs only under the causal mask", () => {
    expect(outputState(1, 3, 4, true)).toBe("kept");
    expect(outputState(1, 3, 4, false)).toBe("changed");
    expect(outputState(1, 3, 2, false)).toBe("kept");
    expect(outputState(3, 3, 3, true)).toBe("pending");
    expect(outputState(3, 3, 4, true)).toBe("new");
    expect(outputState(4, 3, 4, true)).toBe("future");
  });
});

describe("kv-cache rowNote", () => {
  it("explains why past k, v can be kept when a new token arrives", () => {
    expect(rowNote(1, 3, 0, true)).toBe("入力は同じ → k, v 不変");
    expect(rowNote(2, 3, 0, true)).toBe(
      "入力は同じ → k, v 不変 ／ q は役目終了",
    );
    expect(rowNote(3, 3, 0, true)).toBeNull();
    expect(rowNote(3, 3, 1, true)).toBe("＋ k, v を列に保存");
    expect(rowNote(1, 3, 1, true)).toBe("k, v は step 1 で保存したまま");
    expect(rowNote(1, 3, 2, true)).toBe("新しい列は × で読まない");
    expect(rowNote(3, 3, 2, true)).toBe("k₁ … k₃ を読む");
    expect(rowNote(1, 3, 4, true)).toBe("h も前のまま");
    expect(rowNote(4, 3, 2, true)).toBeNull();
  });

  it("shows that recomputing gives the same values without the cache", () => {
    expect(rowNote(1, 3, 0, false)).toBe("作り直しても前回と同じ値");
    expect(rowNote(3, 3, 0, false)).toBeNull();
  });

  it("says that the next layer must recompute under bidirectional attention", () => {
    expect(rowNote(1, 3, 0, true, false)).toBe("入力は同じ → k, v 不変");
    expect(rowNote(2, 3, 0, true, false)).toBe("入力は同じ → k, v 不変");
    expect(rowNote(1, 3, 2, true, false)).toBe("新しい列も読む → 重みが変わる");
    expect(rowNote(1, 3, 4, true, false)).toBe(
      "h が変わる → 次の層の k, v は作り直し",
    );
  });
});

function rowStates(attr: string) {
  return Array.from(document.querySelectorAll(`[${attr}]`)).map((el) =>
    el.getAttribute(attr),
  );
}

describe("kv-cache KvCacheAnimator", () => {
  it("keeps K/V rows while the query moves to the new token", () => {
    render(<KvCacheAnimator />);
    expect(screen.getByText("ステップ 1 / 8")).toBeTruthy();

    const next = screen.getByRole("button", { name: "1 フェーズ進む" });
    // step 3, phase "k, v を保存"
    for (let i = 0; i < 11; i++) fireEvent.click(next);
    expect(screen.getByText("ステップ 3 / 8")).toBeTruthy();

    expect(rowStates("data-q-state").slice(0, 4)).toEqual([
      "discarded",
      "discarded",
      "current",
      "future",
    ]);
    expect(rowStates("data-kv-state").slice(0, 4)).toEqual([
      "cached",
      "cached",
      "new",
      "future",
    ]);
  });

  it("switches to the recompute mode", () => {
    render(<KvCacheAnimator />);
    fireEvent.click(screen.getByRole("button", { name: /dog/ }));
    fireEvent.click(screen.getByRole("button", { name: "キャッシュなし" }));
    expect(rowStates("data-q-state")[0]).toBe("recompute");
    expect(rowStates("data-kv-state")[0]).toBe("recompute");
  });

  it("shows the causal mask and what changes without it", () => {
    render(<KvCacheAnimator />);
    fireEvent.click(screen.getByRole("button", { name: /brown/ }));
    const next = screen.getByRole("button", { name: "1 フェーズ進む" });
    for (let i = 0; i < 4; i++) fireEvent.click(next); // step 3, 加重和
    // rows are queries, columns are keys/values (softmax(QK^T)V)
    const cells = (pick: (i: number, j: number) => boolean) =>
      Array.from(document.querySelectorAll("[data-mask-cell]"))
        .filter((el) => {
          const [i, j] = (el.getAttribute("data-mask-cell") ?? "").split(",");
          return pick(Number(i), Number(j));
        })
        .map((el) => el.getAttribute("data-mask"));
    // q3 reads k1 … k3
    expect(cells((i, j) => i === 3 && j <= 4)).toEqual([
      "active",
      "active",
      "active",
      "none",
    ]);
    // the mask keeps q1, q2 from reading the new column k3, v3
    const newColumn = () => cells((i, j) => j === 3 && i <= 4);
    expect(newColumn()).toEqual(["blocked", "blocked", "active", "none"]);
    expect(rowStates("data-h-state").slice(0, 3)).toEqual([
      "kept",
      "kept",
      "new",
    ]);

    fireEvent.click(screen.getByRole("button", { name: "双方向" }));
    expect(newColumn()).toEqual(["leak", "leak", "active", "none"]);
    expect(rowStates("data-h-state").slice(0, 3)).toEqual([
      "changed",
      "changed",
      "new",
    ]);
    // the layer's own k, v are still cached
    expect(rowStates("data-kv-state")[0]).toBe("cached");
  });

  it("reads K for the weights and V for the output", () => {
    render(<KvCacheAnimator />);
    fireEvent.click(screen.getByRole("button", { name: /brown/ }));
    const next = screen.getByRole("button", { name: "1 フェーズ進む" });
    const focus = () =>
      Array.from(document.querySelectorAll("[data-kv-focus]")).map((el) =>
        el.getAttribute("data-kv-focus"),
      );
    // phase 0: neither is read yet
    expect(focus()).toEqual([]);
    fireEvent.click(next);
    fireEvent.click(next); // q·k: K columns 1..3 are read, V is idle
    expect(focus()).toEqual(["read", "read", "read", "idle", "idle", "idle"]);
    fireEvent.click(next);
    fireEvent.click(next); // 加重和: V columns are read, K is idle
    expect(focus()).toEqual(["idle", "idle", "idle", "read", "read", "read"]);
  });

  it("does not resume autoplay when stepping back after it finished", () => {
    vi.useFakeTimers();
    try {
      render(<KvCacheAnimator />);
      fireEvent.click(screen.getByRole("button", { name: /再生/ }));
      // play to the very end (8 steps x phases, 1.6s each at 1x);
      // advance one interval at a time so each step's next timer is scheduled
      for (let i = 0; i < 60; i++) {
        act(() => {
          vi.advanceTimersByTime(1600);
        });
      }
      const forwardButton = screen.getByRole("button", {
        name: "1 フェーズ進む",
      }) as HTMLButtonElement;
      expect(forwardButton.disabled).toBe(true);

      fireEvent.click(screen.getByRole("button", { name: "1 フェーズ戻る" }));
      expect(forwardButton.disabled).toBe(false);
      // time passing must not auto-advance back to the end
      act(() => {
        vi.advanceTimersByTime(1600 * 5);
      });
      expect(forwardButton.disabled).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("jumps to a token when it is clicked", () => {
    render(<KvCacheAnimator />);
    fireEvent.click(screen.getByRole("button", { name: /fox/ }));
    expect(screen.getByText("ステップ 4 / 8")).toBeTruthy();
  });
});

describe("kv-cache KvCacheAnimator i18n", () => {
  const KANA = /[぀-んァ-ヶ]/;

  function expectNoJapanese(container: HTMLElement) {
    expect(container.textContent).not.toMatch(KANA);
    for (const el of container.querySelectorAll("[aria-label]")) {
      expect(el.getAttribute("aria-label")).not.toMatch(KANA);
    }
  }

  it("renders English without Japanese UI strings", () => {
    const { container } = render(<KvCacheAnimator lang="en" />);
    expectNoJapanese(container);
    expect(screen.getByText("Step 1 / 8")).toBeTruthy();
  });

  it("renders Spanish without Japanese UI strings", () => {
    const { container } = render(<KvCacheAnimator lang="es" />);
    expectNoJapanese(container);
    expect(screen.getByText("Paso 1 / 8")).toBeTruthy();
  });
});
