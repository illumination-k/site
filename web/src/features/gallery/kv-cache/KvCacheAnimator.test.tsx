import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import {
  KvCacheAnimator,
  queryState,
  rowNote,
  rowState,
} from "./KvCacheAnimator";

describe("gallery/kv-cache rowState", () => {
  it("marks past rows as cached or recomputed depending on the mode", () => {
    expect(rowState(1, 3, 0, true)).toBe("cached");
    expect(rowState(1, 3, 0, false)).toBe("recompute");
    expect(rowState(3, 3, 0, true)).toBe("pending");
    expect(rowState(3, 3, 1, true)).toBe("new");
    expect(rowState(4, 3, 4, true)).toBe("future");
  });
});

describe("gallery/kv-cache queryState", () => {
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
});

describe("gallery/kv-cache rowNote", () => {
  it("explains why past k, v can be kept when a new token arrives", () => {
    expect(rowNote(1, 3, 0, true)).toBe("入力は同じ → k, v 不変");
    expect(rowNote(2, 3, 0, true)).toBe(
      "入力は同じ → k, v 不変 ／ q は役目終了",
    );
    expect(rowNote(3, 3, 0, true)).toBeNull();
    expect(rowNote(3, 3, 1, true)).toBe("＋ k, v を保存");
    expect(rowNote(1, 3, 2, true)).toBe("step 1 で保存したまま");
    expect(rowNote(4, 3, 2, true)).toBeNull();
  });

  it("shows that recomputing gives the same values without the cache", () => {
    expect(rowNote(1, 3, 0, false)).toBe("作り直しても前回と同じ値");
    expect(rowNote(3, 3, 0, false)).toBeNull();
  });
});

function rowStates(attr: string) {
  return Array.from(document.querySelectorAll(`[${attr}]`)).map((el) =>
    el.getAttribute(attr),
  );
}

describe("gallery/kv-cache KvCacheAnimator", () => {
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

  it("jumps to a token when it is clicked", () => {
    render(<KvCacheAnimator />);
    fireEvent.click(screen.getByRole("button", { name: /fox/ }));
    expect(screen.getByText("ステップ 4 / 8")).toBeTruthy();
  });
});
